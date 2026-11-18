import os
import re
import math
import logging
from typing import List, Dict, Any, Optional, Tuple
from datetime import datetime
import xml.etree.ElementTree as ET

logger = logging.getLogger("roadguard.gpx_service")

class GPXTrackPoint:
    def __init__(
        self,
        lat: float,
        lon: float,
        ele: Optional[float] = None,
        timestamp: Optional[datetime] = None,
        elapsed_sec: float = 0.0,
    ):
        self.lat = lat
        self.lon = lon
        self.ele = ele
        self.timestamp = timestamp
        self.elapsed_sec = elapsed_sec

    def to_dict(self) -> Dict[str, Any]:
        return {
            "latitude": round(self.lat, 6),
            "longitude": round(self.lon, 6),
            "elevation": round(self.ele, 1) if self.ele is not None else None,
            "elapsed_sec": round(self.elapsed_sec, 2),
            "timestamp": self.timestamp.isoformat() if self.timestamp else None,
        }


class GPXService:
    """
    Parses GPX route files and extracts GPS telemetry for road survey videos.
    Maps video defect detection timestamps to verified geographic coordinates.
    Strictly follows zero-hallucination policy: if no valid GPS telemetry is present,
    coordinates remain None.
    """

    @staticmethod
    def parse_gpx_content(xml_text: str) -> List[GPXTrackPoint]:
        """
        Parses standard GPX 1.0/1.1 XML content and extracts an ordered list of track points.
        Supports both <trkpt> and <wpt> tags.
        """
        track_points: List[GPXTrackPoint] = []
        try:
            # Remove namespace prefixes for easier XPath querying
            clean_xml = re.sub(r'\sxmlns(:\w+)?="[^"]+"', '', xml_text, count=1)
            root = ET.fromstring(clean_xml)

            # Look for track points in <trk><trkseg><trkpt> or <rte><rtept> or <wpt>
            pt_elements = root.findall(".//trkpt")
            if not pt_elements:
                pt_elements = root.findall(".//rtept")
            if not pt_elements:
                pt_elements = root.findall(".//wpt")

            raw_points: List[Tuple[float, float, Optional[float], Optional[datetime]]] = []
            for pt in pt_elements:
                lat_str = pt.attrib.get("lat")
                lon_str = pt.attrib.get("lon")
                if lat_str is None or lon_str is None:
                    continue
                try:
                    lat = float(lat_str)
                    lon = float(lon_str)
                except ValueError:
                    continue

                ele = None
                ele_elem = pt.find("ele")
                if ele_elem is not None and ele_elem.text:
                    try:
                        ele = float(ele_elem.text.strip())
                    except ValueError:
                        pass

                dt = None
                time_elem = pt.find("time")
                if time_elem is not None and time_elem.text:
                    time_str = time_elem.text.strip()
                    try:
                        # Normalize ISO string
                        time_clean = time_str.replace("Z", "+00:00")
                        dt = datetime.fromisoformat(time_clean)
                    except Exception:
                        pass

                raw_points.append((lat, lon, ele, dt))

            if not raw_points:
                return []

            # Determine temporal baseline (elapsed seconds)
            first_time = next((pt[3] for pt in raw_points if pt[3] is not None), None)

            for idx, (lat, lon, ele, dt) in enumerate(raw_points):
                if dt is not None and first_time is not None:
                    elapsed = (dt - first_time).total_seconds()
                else:
                    # If time tags are absent, assume a default survey recording step (1.0 sec per waypoint)
                    elapsed = float(idx)

                track_points.append(
                    GPXTrackPoint(
                        lat=lat,
                        lon=lon,
                        ele=ele,
                        timestamp=dt,
                        elapsed_sec=max(0.0, elapsed),
                    )
                )

            # Ensure points are strictly monotonic in time
            track_points.sort(key=lambda p: p.elapsed_sec)

        except Exception as e:
            logger.warning(f"Failed to parse GPX content: {e}")

        return track_points

    @classmethod
    def parse_gpx_file(cls, file_path: str) -> List[GPXTrackPoint]:
        if not os.path.exists(file_path):
            return []
        try:
            with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
                content = f.read()
            return cls.parse_gpx_content(content)
        except Exception as e:
            logger.warning(f"Error reading GPX file {file_path}: {e}")
            return []

    @staticmethod
    def extract_embedded_video_gps(video_path: str) -> Optional[Dict[str, Any]]:
        """
        Inspects video container (MP4, MOV) for embedded QuickTime ISO6709 geolocation metadata
        or standard location atoms (e.g. ©xyz, location.ISO6709).
        """
        if not os.path.exists(video_path):
            return None

        try:
            # Read first and last 2MB of file where MP4/MOV metadata moov atom typically resides
            file_size = os.path.getsize(video_path)
            chunks = []
            with open(video_path, "rb") as f:
                chunks.append(f.read(min(2 * 1024 * 1024, file_size)))
                if file_size > 4 * 1024 * 1024:
                    f.seek(max(0, file_size - 2 * 1024 * 1024))
                    chunks.append(f.read(2 * 1024 * 1024))

            combined_raw = b"".join(chunks)

            # 1. Search for ISO-6709 location string: e.g. "+37.7749-122.4194/" or "+37.7749-122.4194+015.000/"
            iso_pattern = rb"([+-]\d{2,3}\.\d{3,8})([+-]\d{2,3}\.\d{3,8})([+-]\d+\.\d+)?[/]"
            match = re.search(iso_pattern, combined_raw)
            if match:
                lat = float(match.group(1).decode("ascii"))
                lon = float(match.group(2).decode("ascii"))
                ele = float(match.group(3).decode("ascii")) if match.group(3) else None
                if -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0:
                    logger.info(f"Extracted embedded ISO6709 coordinates from video: lat={lat}, lon={lon}")
                    return {
                        "latitude": lat,
                        "longitude": lon,
                        "elevation": ele,
                        "verified": True,
                        "source": "EMBEDDED_METADATA",
                    }

            # 2. Search for QuickTime (C)xyz atom
            xyz_idx = combined_raw.find(b"\xa9xyz")
            if xyz_idx != -1 and xyz_idx + 40 < len(combined_raw):
                segment = combined_raw[xyz_idx + 4 : xyz_idx + 60]
                text_match = re.search(rb"([+-]\d{2,3}\.\d{3,8})([+-]\d{2,3}\.\d{3,8})", segment)
                if text_match:
                    lat = float(text_match.group(1).decode("ascii"))
                    lon = float(text_match.group(2).decode("ascii"))
                    if -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0:
                        return {
                            "latitude": lat,
                            "longitude": lon,
                            "elevation": None,
                            "verified": True,
                            "source": "EMBEDDED_METADATA",
                        }

        except Exception as e:
            logger.debug(f"Video GPS metadata scan encountered error: {e}")

        return None

    @staticmethod
    def interpolate_coordinate(
        track_points: List[GPXTrackPoint],
        timestamp_sec: float,
    ) -> Optional[Dict[str, Any]]:
        """
        Interpolates GPS latitude and longitude for a given video timestamp (in seconds).
        Uses linear interpolation between adjacent GPX track points.
        Returns None if no track points exist or timestamp is invalid.
        """
        if not track_points:
            return None

        if len(track_points) == 1:
            pt = track_points[0]
            return {
                "latitude": round(pt.lat, 6),
                "longitude": round(pt.lon, 6),
                "elevation": round(pt.ele, 1) if pt.ele is not None else None,
                "verified": True,
                "source": "GPX_TRACK",
            }

        # Timestamp before first track point
        if timestamp_sec <= track_points[0].elapsed_sec:
            pt = track_points[0]
            return {
                "latitude": round(pt.lat, 6),
                "longitude": round(pt.lon, 6),
                "elevation": round(pt.ele, 1) if pt.ele is not None else None,
                "verified": True,
                "source": "GPX_TRACK",
            }

        # Timestamp after last track point
        if timestamp_sec >= track_points[-1].elapsed_sec:
            pt = track_points[-1]
            return {
                "latitude": round(pt.lat, 6),
                "longitude": round(pt.lon, 6),
                "elevation": round(pt.ele, 1) if pt.ele is not None else None,
                "verified": True,
                "source": "GPX_TRACK",
            }

        # Find surrounding points
        for i in range(len(track_points) - 1):
            p1 = track_points[i]
            p2 = track_points[i + 1]
            if p1.elapsed_sec <= timestamp_sec <= p2.elapsed_sec:
                delta_t = p2.elapsed_sec - p1.elapsed_sec
                if delta_t <= 1e-6:
                    factor = 0.0
                else:
                    factor = (timestamp_sec - p1.elapsed_sec) / delta_t

                interp_lat = p1.lat + factor * (p2.lat - p1.lat)
                interp_lon = p1.lon + factor * (p2.lon - p1.lon)
                interp_ele = None
                if p1.ele is not None and p2.ele is not None:
                    interp_ele = p1.ele + factor * (p2.ele - p1.ele)

                return {
                    "latitude": round(interp_lat, 6),
                    "longitude": round(interp_lon, 6),
                    "elevation": round(interp_ele, 1) if interp_ele is not None else None,
                    "verified": True,
                    "source": "GPX_TRACK",
                }

        return None


# Global singleton
gpx_service = GPXService()
