import os
import time
import uuid
import logging
import math
from pathlib import Path
from typing import List, Dict, Any, Tuple, Optional
import cv2
import numpy as np
import torch

from app.core.config import settings
from app.services.severity import calculate_defect_severity, severity_estimator
from app.services.yolo_service import yolo_service, SEVERITY_COLORS
from app.services.gpx_service import gpx_service, GPXTrackPoint
from app.schemas.detection import (
    DetectedDefect,
    BoundingBox,
    DefectDimensions,
    GPSCoordinate,
    RoadDamageStats,
    ModelInfo,
    DetectionResponse,
    VideoProcessingStats,
)

logger = logging.getLogger(__name__)


class VideoTrack:
    """
    Represents a unique physical road defect tracked across video frames.
    Maintains persistent tracking ID, velocity motion state, lifetime sightings,
    and highest-confidence detection snapshot.
    """
    def __init__(
        self,
        track_id: str,
        defect_type: str,
        raw_class: str,
        initial_xyxy: List[float],
        initial_conf: float,
        frame_idx: int,
        timestamp_sec: float,
        severity_info: Dict[str, Any],
        frame_bgr: np.ndarray,
    ):
        self.track_id = track_id
        self.defect_type = defect_type
        self.raw_class = raw_class

        # Spatial bounding boxes
        self.current_xyxy = [float(v) for v in initial_xyxy]
        self.best_xyxy = [float(v) for v in initial_xyxy]

        # Velocity state [vx, vy] in pixels per second
        self.velocity = (0.0, 0.0)

        # Confidence and physical metrics
        self.best_conf = float(initial_conf)
        self.best_severity = severity_info

        # Temporal timeline
        self.first_seen_frame = frame_idx
        self.last_seen_frame = frame_idx
        self.first_seen_sec = round(timestamp_sec, 2)
        self.last_seen_sec = round(timestamp_sec, 2)
        self.best_frame_idx = frame_idx
        self.best_timestamp_sec = round(timestamp_sec, 2)

        # Sighting counters
        self.hit_count = 1
        self.missing_count = 0

        # GPS Geotag (if telemetry or GPX track is available)
        self.coordinates: Optional[Dict[str, Any]] = None

        # Keyframe snapshot
        self.best_frame_crop = self._extract_crop(frame_bgr, initial_xyxy)
        self.keyframe_filename: Optional[str] = None

    def _extract_crop(self, frame_bgr: np.ndarray, xyxy: List[float]) -> Optional[np.ndarray]:
        try:
            h, w = frame_bgr.shape[:2]
            x1, y1, x2, y2 = [int(v) for v in xyxy]
            pad_x = int((x2 - x1) * 0.2)
            pad_y = int((y2 - y1) * 0.2)
            cx1 = max(0, x1 - pad_x)
            cy1 = max(0, y1 - pad_y)
            cx2 = min(w, x2 + pad_x)
            cy2 = min(h, y2 + pad_y)
            if cx2 > cx1 and cy2 > cy1:
                return frame_bgr[cy1:cy2, cx1:cx2].copy()
        except Exception:
            pass
        return None

    def predict_xyxy(self, current_time_sec: float) -> List[float]:
        """
        Predicts current bounding box position using linear motion velocity model.
        """
        dt = max(0.0, current_time_sec - self.last_seen_sec)
        vx, vy = self.velocity
        dx = vx * dt
        dy = vy * dt
        return [
            self.current_xyxy[0] + dx,
            self.current_xyxy[1] + dy,
            self.current_xyxy[2] + dx,
            self.current_xyxy[3] + dy,
        ]

    def update(
        self,
        xyxy: List[float],
        conf: float,
        frame_idx: int,
        timestamp_sec: float,
        severity_info: Dict[str, Any],
        frame_bgr: np.ndarray,
    ):
        # Update linear velocity with exponential moving average
        dt = max(0.01, timestamp_sec - self.last_seen_sec)
        old_cx = (self.current_xyxy[0] + self.current_xyxy[2]) / 2.0
        old_cy = (self.current_xyxy[1] + self.current_xyxy[3]) / 2.0
        new_cx = (xyxy[0] + xyxy[2]) / 2.0
        new_cy = (xyxy[1] + xyxy[3]) / 2.0

        raw_vx = (new_cx - old_cx) / dt
        raw_vy = (new_cy - old_cy) / dt

        # Smooth velocity: 60% new observation, 40% historical velocity
        self.velocity = (
            0.6 * raw_vx + 0.4 * self.velocity[0],
            0.6 * raw_vy + 0.4 * self.velocity[1],
        )

        self.current_xyxy = [float(v) for v in xyxy]
        self.last_seen_frame = frame_idx
        self.last_seen_sec = round(timestamp_sec, 2)
        self.hit_count += 1
        self.missing_count = 0

        if conf > self.best_conf:
            self.best_conf = float(conf)
            self.best_xyxy = [float(v) for v in xyxy]
            self.best_severity = severity_info
            self.best_frame_idx = frame_idx
            self.best_timestamp_sec = round(timestamp_sec, 2)
            crop = self._extract_crop(frame_bgr, xyxy)
            if crop is not None:
                self.best_frame_crop = crop

    def mark_missed(self):
        self.missing_count += 1

    @property
    def centroid(self) -> Tuple[float, float]:
        return (
            (self.current_xyxy[0] + self.current_xyxy[2]) / 2.0,
            (self.current_xyxy[1] + self.current_xyxy[3]) / 2.0,
        )


class ByteTrackRoadTracker:
    """
    ByteTrack-compatible Two-Stage Multi-Object Tracker for road distress.
    
    1. First Stage: Matches high-confidence detections (conf >= track_thresh)
       against active tracks using predicted spatial overlap and velocity projection.
    2. Second Stage: Matches low-confidence detections (match_thresh <= conf < track_thresh)
       against remaining unmatched tracks to recover occluded or motion-blurred sightings
       WITHOUT spawning false positive tracks.
    3. Track Initiation: Only unmatched HIGH-confidence detections spawn new tracks.
    """
    def __init__(
        self,
        track_thresh: float = 38.0,
        match_thresh: float = 16.0,
        iou_threshold: float = 0.20,
        max_centroid_dist_ratio: float = 0.18,
        max_disappeared_frames: int = 15,
    ):
        self.track_thresh = track_thresh
        self.match_thresh = match_thresh
        self.iou_threshold = iou_threshold
        self.max_centroid_dist_ratio = max_centroid_dist_ratio
        self.max_disappeared_frames = max_disappeared_frames

        self.active_tracks: List[VideoTrack] = []
        self.completed_tracks: List[VideoTrack] = []

        # Persistent unique ID counters
        self.pothole_counter = 0
        self.crack_counter = 0
        self.other_counter = 0

    @staticmethod
    def _compute_iou(box1: List[float], box2: List[float]) -> float:
        x1 = max(box1[0], box2[0])
        y1 = max(box1[1], box2[1])
        x2 = min(box1[2], box2[2])
        y2 = min(box1[3], box2[3])
        inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
        area1 = (box1[2] - box1[0]) * (box1[3] - box1[1])
        area2 = (box2[2] - box2[0]) * (box2[3] - box2[1])
        union = area1 + area2 - inter
        return inter / union if union > 0 else 0.0

    @staticmethod
    def _compute_containment(box1: List[float], box2: List[float]) -> float:
        x1 = max(box1[0], box2[0])
        y1 = max(box1[1], box2[1])
        x2 = min(box1[2], box2[2])
        y2 = min(box1[3], box2[3])
        inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
        area1 = (box1[2] - box1[0]) * (box1[3] - box1[1])
        area2 = (box2[2] - box2[0]) * (box2[3] - box2[1])
        min_area = min(area1, area2)
        return inter / min_area if min_area > 0 else 0.0

    def _compute_match_score(
        self,
        predicted_box: List[float],
        track: VideoTrack,
        candidate: Dict[str, Any],
        img_w: int,
        img_h: int,
    ) -> float:
        # Class compatibility constraint
        if track.defect_type != candidate["type"]:
            return -1.0

        box2 = candidate["xyxy"]

        # IoU calculation with predicted box
        iou = self._compute_iou(predicted_box, box2)

        # Normalized centroid distance
        tc_x = (predicted_box[0] + predicted_box[2]) / 2.0
        tc_y = (predicted_box[1] + predicted_box[3]) / 2.0
        cc_x = (box2[0] + box2[2]) / 2.0
        cc_y = (box2[1] + box2[3]) / 2.0

        norm_dx = abs(tc_x - cc_x) / float(img_w)
        norm_dy = abs(tc_y - cc_y) / float(img_h)
        centroid_dist = math.sqrt(norm_dx ** 2 + norm_dy ** 2)

        # Containment score for vehicle approach scaling
        containment = self._compute_containment(predicted_box, box2)

        is_match = (
            iou >= self.iou_threshold
            or (containment >= 0.35 and centroid_dist <= self.max_centroid_dist_ratio)
            or (centroid_dist <= 0.08 and iou > 0.05)
        )

        if not is_match:
            return -1.0

        return (iou * 2.5) + (containment * 1.5) + max(0.0, 1.0 - (centroid_dist / self.max_centroid_dist_ratio))

    def update(
        self,
        candidates: List[Dict[str, Any]],
        frame_idx: int,
        timestamp_sec: float,
        frame_bgr: np.ndarray,
    ):
        img_h, img_w = frame_bgr.shape[:2]

        # Partition candidates into High and Low confidence pools (ByteTrack core)
        high_candidates: List[Tuple[int, Dict[str, Any]]] = []
        low_candidates: List[Tuple[int, Dict[str, Any]]] = []

        for idx, cand in enumerate(candidates):
            conf = cand["conf"]
            if conf >= self.track_thresh:
                high_candidates.append((idx, cand))
            elif conf >= self.match_thresh:
                low_candidates.append((idx, cand))

        # Initial frame initialization
        if not self.active_tracks:
            for _, cand in high_candidates:
                self._spawn_track(cand, frame_idx, timestamp_sec, frame_bgr)
            return

        # =========================================================================
        # Stage 1: Associate active tracks with high-confidence detections
        # =========================================================================
        predicted_boxes = [t.predict_xyxy(timestamp_sec) for t in self.active_tracks]
        stage1_scores = []
        for t_idx, track in enumerate(self.active_tracks):
            pred_box = predicted_boxes[t_idx]
            for orig_idx, cand in high_candidates:
                score = self._compute_match_score(pred_box, track, cand, img_w, img_h)
                if score > 0.0:
                    stage1_scores.append((score, t_idx, orig_idx, cand))

        stage1_scores.sort(key=lambda item: item[0], reverse=True)

        matched_tracks_s1 = set()
        matched_candidates_s1 = set()

        for score, t_idx, orig_idx, cand in stage1_scores:
            if t_idx in matched_tracks_s1 or orig_idx in matched_candidates_s1:
                continue
            track = self.active_tracks[t_idx]
            track.update(
                xyxy=cand["xyxy"],
                conf=cand["conf"],
                frame_idx=frame_idx,
                timestamp_sec=timestamp_sec,
                severity_info=cand["severity"],
                frame_bgr=frame_bgr,
            )
            matched_tracks_s1.add(t_idx)
            matched_candidates_s1.add(orig_idx)

        # Unmatched active tracks from Stage 1
        unmatched_tracks_stage1 = [
            t_idx for t_idx in range(len(self.active_tracks)) if t_idx not in matched_tracks_s1
        ]

        # =========================================================================
        # Stage 2: Associate remaining tracks with low-confidence detections
        # =========================================================================
        stage2_scores = []
        for t_idx in unmatched_tracks_stage1:
            track = self.active_tracks[t_idx]
            pred_box = predicted_boxes[t_idx]
            for orig_idx, cand in low_candidates:
                score = self._compute_match_score(pred_box, track, cand, img_w, img_h)
                if score > 0.0:
                    stage2_scores.append((score, t_idx, orig_idx, cand))

        stage2_scores.sort(key=lambda item: item[0], reverse=True)

        matched_tracks_s2 = set()
        for score, t_idx, orig_idx, cand in stage2_scores:
            if t_idx in matched_tracks_s2:
                continue
            track = self.active_tracks[t_idx]
            track.update(
                xyxy=cand["xyxy"],
                conf=cand["conf"],
                frame_idx=frame_idx,
                timestamp_sec=timestamp_sec,
                severity_info=cand["severity"],
                frame_bgr=frame_bgr,
            )
            matched_tracks_s2.add(t_idx)

        # Update remaining unmatched active tracks (mark as missed)
        all_matched_tracks = matched_tracks_s1.union(matched_tracks_s2)
        still_active = []
        for t_idx, track in enumerate(self.active_tracks):
            if t_idx not in all_matched_tracks:
                track.mark_missed()
                if track.missing_count <= self.max_disappeared_frames:
                    still_active.append(track)
                else:
                    self.completed_tracks.append(track)
            else:
                still_active.append(track)
        self.active_tracks = still_active

        # =========================================================================
        # Track Initiation: Only unmatched HIGH-confidence candidates spawn new tracks
        # (Low-confidence candidates are strictly discarded if not matched)
        # =========================================================================
        for orig_idx, cand in high_candidates:
            if orig_idx not in matched_candidates_s1:
                self._spawn_track(cand, frame_idx, timestamp_sec, frame_bgr)

    def _spawn_track(
        self,
        candidate: Dict[str, Any],
        frame_idx: int,
        timestamp_sec: float,
        frame_bgr: np.ndarray,
    ):
        dtype = candidate["type"]
        if dtype == "Pothole":
            self.pothole_counter += 1
            tid = f"POT-{self.pothole_counter:02d}"
        elif "Crack" in dtype:
            self.crack_counter += 1
            tid = f"CRK-{self.crack_counter:02d}"
        else:
            self.other_counter += 1
            tid = f"DEF-{self.other_counter:02d}"

        track = VideoTrack(
            track_id=tid,
            defect_type=dtype,
            raw_class=candidate.get("raw_code", "D40"),
            initial_xyxy=candidate["xyxy"],
            initial_conf=candidate["conf"],
            frame_idx=frame_idx,
            timestamp_sec=timestamp_sec,
            severity_info=candidate["severity"],
            frame_bgr=frame_bgr,
        )
        self.active_tracks.append(track)

    def get_tracks_for_display(self, max_missed: int = 5) -> List[VideoTrack]:
        return [t for t in self.active_tracks if t.missing_count <= max_missed]

    def finalize(self) -> List[VideoTrack]:
        for t in self.active_tracks:
            self.completed_tracks.append(t)
        self.active_tracks = []
        self.completed_tracks.sort(key=lambda t: (t.first_seen_sec, t.first_seen_frame))
        return self.completed_tracks


# Alias for backward compatibility with existing tests
TemporalPotholeTracker = ByteTrackRoadTracker


class VideoService:
    """
    Production-grade AI Video Road Hazard & Pothole Detection Engine.
    Employs ByteTrack multi-object tracking, deterministic visual feature severity estimation,
    GPS/GPX route telemetry mapping, and video segment analytics.
    """
    def __init__(self):
        self.default_sample_fps = 4.0

    @staticmethod
    def _detect_hardware_device() -> str:
        if torch.cuda.is_available():
            return f"NVIDIA CUDA ({torch.cuda.get_device_name(0)})"
        elif hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
            return "Apple Silicon MPS (Metal Performance Shaders)"
        return "CPU (Optimized SIMD / ONNX Runtime)"

    def process_video(
        self,
        video_bytes: Optional[bytes] = None,
        video_path: Optional[str] = None,
        original_filename: str = "road_video.mp4",
        sample_fps: Optional[float] = None,
        max_frames: Optional[int] = None,
        job_id: Optional[str] = None,
        progress_callback: Optional[Any] = None,
        gpx_content: Optional[str] = None,
        gpx_path: Optional[str] = None,
    ) -> DetectionResponse:
        """
        Executes end-to-end video defect detection, ByteTrack tracking, GPS alignment,
        severity estimation, segment analytics, and video encoding.
        """
        start_time = time.perf_counter()
        unique_id = job_id if job_id else f"SCAN-VID-{uuid.uuid4().hex[:8].upper()}"
        clean_filename = os.path.basename(original_filename) if original_filename else "road_video.mp4"

        effective_sample_fps = sample_fps if sample_fps and sample_fps > 0 else self.default_sample_fps

        # 1. Resolve source video file path
        temp_input_path = None
        if video_bytes is not None:
            if len(video_bytes) == 0:
                raise ValueError("The uploaded video file is empty (0 bytes).")
            if len(video_bytes) > settings.MAX_VIDEO_FILE_SIZE_BYTES:
                raise ValueError(
                    f"Video file size exceeds maximum allowed limit of {settings.MAX_VIDEO_FILE_SIZE_MB}MB."
                )
            temp_input_path = settings.OUTPUTS_DIR / f"{unique_id}_{clean_filename}"
            with open(temp_input_path, "wb") as f:
                f.write(video_bytes)
            source_file = str(temp_input_path)
        elif video_path is not None:
            source_file = str(video_path)
            if not os.path.exists(source_file):
                raise ValueError(f"Video file not found at path: {source_file}")
            if os.path.getsize(source_file) == 0:
                raise ValueError("The video file is empty (0 bytes).")
        else:
            raise ValueError("Either video_bytes or video_path must be provided.")

        # 2. Extract GPS telemetry if available (GPX or embedded metadata)
        gpx_points: List[GPXTrackPoint] = []
        gps_source = "NONE"
        if gpx_content:
            gpx_points = gpx_service.parse_gpx_content(gpx_content)
            if gpx_points:
                gps_source = "GPX_TRACK"
        elif gpx_path and os.path.exists(gpx_path):
            gpx_points = gpx_service.parse_gpx_file(gpx_path)
            if gpx_points:
                gps_source = "GPX_TRACK"

        # If no GPX track was provided, inspect video container metadata
        embedded_gps = None
        if not gpx_points:
            embedded_gps = gpx_service.extract_embedded_video_gps(source_file)
            if embedded_gps:
                gps_source = "EMBEDDED_METADATA"

        # 3. Initialize VideoCapture
        cap = cv2.VideoCapture(source_file)
        if not cap.isOpened():
            if temp_input_path and temp_input_path.exists():
                temp_input_path.unlink(missing_ok=True)
            raise ValueError("Could not open uploaded video file with OpenCV. Format may be corrupted or unsupported.")

        fps = cap.get(cv2.CAP_PROP_FPS)
        if not fps or fps <= 0 or np.isnan(fps):
            fps = 25.0

        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        total_frames_reported = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))

        if width <= 0 or height <= 0:
            cap.release()
            if temp_input_path and temp_input_path.exists():
                temp_input_path.unlink(missing_ok=True)
            raise ValueError("Invalid video stream dimensions.")

        frame_step = max(1, int(round(fps / effective_sample_fps))) if effective_sample_fps < fps else 1

        write_w = width - (width % 2)
        write_h = height - (height % 2)

        # 4. Initialize Output VideoWriter
        annotated_video_filename = f"annotated_{unique_id}.mp4"
        annotated_video_path = settings.OUTPUTS_DIR / annotated_video_filename

        writer = None
        for codec_code in ['avc1', 'mp4v']:
            try:
                fourcc = cv2.VideoWriter_fourcc(*codec_code)
                writer = cv2.VideoWriter(str(annotated_video_path), fourcc, fps, (write_w, write_h))
                if writer.isOpened():
                    logger.info(f"VideoWriter initialized with codec {codec_code}")
                    break
            except Exception as e:
                logger.warning(f"Failed to initialize VideoWriter with codec {codec_code}: {e}")

        # 5. Initialize ByteTrack Multi-Object Tracker
        tracker = ByteTrackRoadTracker(
            track_thresh=38.0,
            match_thresh=16.0,
            iou_threshold=0.20,
            max_centroid_dist_ratio=0.18,
            max_disappeared_frames=int(round(effective_sample_fps * 2.5)),
        )

        frame_idx = 0
        processed_frames_count = 0
        total_inference_time_ms = 0.0
        total_io_time_ms = 0.0

        best_overall_frame = None
        best_overall_annotated = None
        best_overall_score = -1.0

        try:
            while cap.isOpened():
                if max_frames and frame_idx >= max_frames:
                    break

                t_read_start = time.perf_counter()
                ret, frame = cap.read()
                total_io_time_ms += (time.perf_counter() - t_read_start) * 1000.0

                if not ret:
                    break

                timestamp_sec = frame_idx / fps
                is_sample_frame = (frame_idx % frame_step == 0)

                # Run YOLO inference on sampled frames
                if is_sample_frame:
                    t_inf_start = time.perf_counter()
                    candidates = yolo_service._collect_candidate_detections(frame)
                    total_inference_time_ms += (time.perf_counter() - t_inf_start) * 1000.0
                    processed_frames_count += 1

                    # Compute physical defect severity metrics for each candidate
                    for cand in candidates:
                        cand["severity"] = severity_estimator.estimate_severity(frame, cand["xyxy"])

                    # Update ByteTrack tracker
                    tracker.update(candidates, frame_idx, timestamp_sec, frame)

                    if progress_callback:
                        try:
                            total_estimate = total_frames_reported if total_frames_reported > 0 else (frame_idx + 1)
                            pct = min(98.0, round(((frame_idx + 1) / max(1, total_estimate)) * 100.0, 1))
                            progress_callback(processed_frames_count, total_estimate, pct)
                        except Exception as cb_err:
                            logger.debug(f"Progress callback error: {cb_err}")

                # 6. Render Video Overlay (Bounding Boxes, Labels & Telemetry HUD)
                annotated_frame = frame.copy()
                visible_tracks = tracker.get_tracks_for_display(max_missed=frame_step * 2)

                frame_max_severity = 0.0
                for track in visible_tracks:
                    x1, y1, x2, y2 = [int(v) for v in track.current_xyxy]
                    x1 = max(0, min(width - 1, x1))
                    y1 = max(0, min(height - 1, y1))
                    x2 = max(0, min(width - 1, x2))
                    y2 = max(0, min(height - 1, y2))

                    sev_label = track.best_severity["label"]
                    sev_score = track.best_severity["score"]
                    frame_max_severity = max(frame_max_severity, sev_score)
                    color = SEVERITY_COLORS.get(sev_label, (40, 204, 255))

                    # Draw bounding box
                    cv2.rectangle(annotated_frame, (x1, y1), (x2, y2), color, 3)

                    # Draw label badge
                    label_str = f"[{track.track_id}] {track.defect_type} ({track.best_conf:.1f}%) [{sev_label}]"
                    font = cv2.FONT_HERSHEY_SIMPLEX
                    font_scale = 0.52
                    font_thick = 1
                    (tw, th), baseline = cv2.getTextSize(label_str, font, font_scale, font_thick)

                    badge_y1 = max(0, y1 - th - 8)
                    badge_y2 = y1
                    badge_x2 = min(width, x1 + tw + 8)
                    cv2.rectangle(annotated_frame, (x1, badge_y1), (badge_x2, badge_y2), color, -1)
                    cv2.putText(
                        annotated_frame,
                        label_str,
                        (x1 + 4, badge_y2 - 4),
                        font,
                        font_scale,
                        (255, 255, 255),
                        font_thick,
                        cv2.LINE_AA,
                    )

                # Render Professional Telemetry HUD at top of frame
                hud_h = 36
                hud_overlay = annotated_frame[0:hud_h, 0:width].copy()
                cv2.rectangle(hud_overlay, (0, 0), (width, hud_h), (20, 24, 30), -1)
                cv2.addWeighted(hud_overlay, 0.75, annotated_frame[0:hud_h, 0:width], 0.25, 0, annotated_frame[0:hud_h, 0:width])

                mm = int(timestamp_sec) // 60
                ss = timestamp_sec % 60
                hud_text = (
                    f"RoadGuard AI  |  Time: {mm:02d}:{ss:04.1f}s  |  "
                    f"Frame: {frame_idx + 1}  |  "
                    f"Tracking: ByteTrack  |  "
                    f"Active: {len(visible_tracks)}  |  "
                    f"Unique Potholes: {tracker.pothole_counter}"
                )
                cv2.putText(
                    annotated_frame,
                    hud_text,
                    (12, 24),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.50,
                    (255, 255, 255),
                    1,
                    cv2.LINE_AA,
                )

                # Write to video writer
                if writer is not None and writer.isOpened():
                    t_write_start = time.perf_counter()
                    if annotated_frame.shape[1] != write_w or annotated_frame.shape[0] != write_h:
                        frame_to_write = cv2.resize(annotated_frame, (write_w, write_h), interpolation=cv2.INTER_LINEAR)
                    else:
                        frame_to_write = annotated_frame
                    writer.write(frame_to_write)
                    total_io_time_ms += (time.perf_counter() - t_write_start) * 1000.0

                # Track keyframe candidate with highest defect severity
                if frame_max_severity > best_overall_score or best_overall_annotated is None:
                    best_overall_score = frame_max_severity
                    best_overall_frame = frame.copy()
                    best_overall_annotated = annotated_frame.copy()

                frame_idx += 1

        finally:
            cap.release()
            if writer is not None:
                writer.release()

        # 7. Finalize Tracker and retrieve distinct physical defects
        unique_tracks = tracker.finalize()

        # Assign GPS coordinates to detected defects if telemetry exists
        for track in unique_tracks:
            if gpx_points:
                track.coordinates = gpx_service.interpolate_coordinate(gpx_points, track.first_seen_sec)
            elif embedded_gps:
                track.coordinates = embedded_gps

        # Save keyframe snapshot for each detected unique pothole
        for track in unique_tracks:
            kf_name = f"keyframe_{unique_id}_{track.track_id}.jpg"
            kf_path = settings.OUTPUTS_DIR / kf_name
            if track.best_frame_crop is not None and track.best_frame_crop.size > 0:
                cv2.imwrite(str(kf_path), track.best_frame_crop, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
                track.keyframe_filename = kf_name

        # Save best overall annotated keyframe
        keyframe_main_filename = f"annotated_{unique_id}.jpg"
        keyframe_main_path = settings.OUTPUTS_DIR / keyframe_main_filename
        if best_overall_annotated is not None:
            cv2.imwrite(str(keyframe_main_path), best_overall_annotated, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
        elif best_overall_frame is not None:
            cv2.imwrite(str(keyframe_main_path), best_overall_frame, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
        else:
            blank = np.zeros((height, width, 3), dtype=np.uint8)
            cv2.putText(blank, "Video Analysis Completed", (width // 4, height // 2),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255, 255, 255), 2)
            cv2.imwrite(str(keyframe_main_path), blank)

        # 8. Compute Defect Inventory and Severity Analytics
        total_frames = frame_idx
        video_duration_sec = round(total_frames / fps, 2) if fps > 0 else 0.0

        detected_defects: List[DetectedDefect] = []
        for track in unique_tracks:
            x1, y1, x2, y2 = track.best_xyxy
            norm_x = round((x1 / width) * 100.0, 2)
            norm_y = round((y1 / height) * 100.0, 2)
            norm_w = round(((x2 - x1) / width) * 100.0, 2)
            norm_h = round(((y2 - y1) / height) * 100.0, 2)

            dims = DefectDimensions(**track.best_severity["dimensions"])

            gps_coord_obj = None
            if track.coordinates:
                gps_coord_obj = GPSCoordinate(
                    latitude=track.coordinates["latitude"],
                    longitude=track.coordinates["longitude"],
                    elevation=track.coordinates.get("elevation"),
                    verified=track.coordinates.get("verified", True),
                    source=track.coordinates.get("source", "GPX_TRACK"),
                )

            defect = DetectedDefect(
                id=track.track_id,
                type=track.defect_type,
                raw_class=track.raw_class,
                severity=track.best_severity["label"],
                severity_score=track.best_severity["score"],
                severity_type=track.best_severity.get("severity_type", "ESTIMATED_VISUAL_PROXY"),
                is_verified=track.best_severity.get("is_verified", False),
                severity_basis=track.best_severity.get("severity_basis", "Visual Feature Morphology Proxy"),
                confidence=round(track.best_conf, 1),
                box=BoundingBox(
                    x=norm_x,
                    y=norm_y,
                    width=norm_w,
                    height=norm_h,
                    xyxy=[round(c, 1) for c in track.best_xyxy],
                ),
                dimensions=dims,
                urgency=track.best_severity["urgency"],
                repairMethod=f"{track.best_severity['repair_method']} (Visible {track.first_seen_sec}s - {track.last_seen_sec}s)",
                firstSeenSec=track.first_seen_sec,
                lastSeenSec=track.last_seen_sec,
                firstSeenFrame=track.first_seen_frame,
                lastSeenFrame=track.last_seen_frame,
                sightingsCount=track.hit_count,
                keyframeUrl=f"/outputs/{track.keyframe_filename}" if track.keyframe_filename else None,
                coordinates=gps_coord_obj,
            )
            detected_defects.append(defect)

        potholes_count = sum(1 for d in detected_defects if d.type == "Pothole")
        cracks_count = sum(1 for d in detected_defects if "Crack" in d.type)
        deterioration_count = sum(1 for d in detected_defects if "Deterioration" in d.type)
        critical_count = sum(1 for d in detected_defects if d.severity == "Critical")
        total_unique_defects = len(detected_defects)

        # Pavement Condition Index (PCI) estimation
        deduct_sum = sum(d.severity_score * 0.35 for d in detected_defects)
        pci = max(10.0, min(100.0, 100.0 - deduct_sum))

        if critical_count > 0 or total_unique_defects >= 4:
            overall_condition = "Critical"
        elif total_unique_defects >= 2:
            overall_condition = "Poor"
        elif total_unique_defects == 1:
            overall_condition = "Fair"
        else:
            overall_condition = "Good"

        hazard_index = min(100.0, (100.0 - pci) * 1.1)
        total_patch_tons = round(sum(d.dimensions.areaCm2 for d in detected_defects) * 0.00025, 2)
        processing_duration_ms = round((time.perf_counter() - start_time) * 1000.0, 1)

        # 9. Advanced Video Analytics Calculations
        confidences = [d.confidence for d in detected_defects]
        avg_confidence = round(float(np.mean(confidences)), 1) if confidences else 0.0
        median_confidence = round(float(np.median(confidences)), 1) if confidences else 0.0
        min_confidence = round(float(np.min(confidences)), 1) if confidences else 0.0
        max_confidence = round(float(np.max(confidences)), 1) if confidences else 0.0
        std_dev_confidence = round(float(np.std(confidences)), 1) if confidences else 0.0

        # Confidence Histogram Bins
        conf_bins = {"0-20%": 0, "20-40%": 0, "40-60%": 0, "60-80%": 0, "80-100%": 0}
        for c in confidences:
            if c < 20.0:
                conf_bins["0-20%"] += 1
            elif c < 40.0:
                conf_bins["20-40%"] += 1
            elif c < 60.0:
                conf_bins["40-60%"] += 1
            elif c < 80.0:
                conf_bins["60-80%"] += 1
            else:
                conf_bins["80-100%"] += 1

        # Detection Frequency
        duration_minutes = max(0.01, video_duration_sec / 60.0)
        defects_per_minute = round(total_unique_defects / duration_minutes, 1)
        potholes_per_minute = round(potholes_count / duration_minutes, 1)
        defects_per_100_frames = round((total_unique_defects / max(1, total_frames)) * 100.0, 2)

        # Segment Analytics (5-second intervals)
        segment_duration = 5.0
        num_segments = max(1, int(math.ceil(video_duration_sec / segment_duration))) if video_duration_sec > 0 else 1
        segment_list = []
        for s_idx in range(num_segments):
            seg_start = s_idx * segment_duration
            seg_end = min(video_duration_sec, (s_idx + 1) * segment_duration)
            seg_defects = [
                d for d in detected_defects
                if d.firstSeenSec is not None and seg_start <= d.firstSeenSec < seg_end
            ]
            seg_potholes = sum(1 for d in seg_defects if d.type == "Pothole")
            seg_cracks = sum(1 for d in seg_defects if "Crack" in d.type)

            peak_sev = "None"
            for sev_candidate in ["Critical", "High", "Medium", "Low"]:
                if any(d.severity == sev_candidate for d in seg_defects):
                    peak_sev = sev_candidate
                    break

            segment_list.append({
                "segment_index": s_idx + 1,
                "start_sec": round(seg_start, 1),
                "end_sec": round(seg_end, 1),
                "unique_potholes": seg_potholes,
                "unique_cracks": seg_cracks,
                "total_defects": len(seg_defects),
                "peak_severity": peak_sev,
                "defect_ids": [d.id for d in seg_defects],
            })

        # Processing Performance Metrics
        effective_fps_throughput = round((total_frames / (processing_duration_ms / 1000.0)), 1) if processing_duration_ms > 0 else 0.0
        avg_inf_ms = round(total_inference_time_ms / max(1, processed_frames_count), 1)

        perf_stats = {
            "total_wall_time_ms": processing_duration_ms,
            "fps_throughput": effective_fps_throughput,
            "total_inference_time_ms": round(total_inference_time_ms, 1),
            "average_inference_ms_per_frame": avg_inf_ms,
            "video_io_time_ms": round(total_io_time_ms, 1),
            "sample_fps": round(effective_sample_fps, 2),
            "hardware_device": self._detect_hardware_device(),
        }

        freq_stats = {
            "defects_per_minute": defects_per_minute,
            "defects_per_100_frames": defects_per_100_frames,
            "potholes_per_minute": potholes_per_minute,
        }

        stats = RoadDamageStats(
            totalDefects=total_unique_defects,
            potholesCount=potholes_count,
            cracksCount=cracks_count,
            deteriorationCount=deterioration_count,
            criticalCount=critical_count,
            overallCondition=overall_condition,
            hazardIndex=round(hazard_index, 1),
            pciScore=round(pci, 1),
            estimatedPatchTons=total_patch_tons,
            scanDurationMs=processing_duration_ms,
        )

        has_gps_flag = (len(gpx_points) > 0) or (embedded_gps is not None)
        video_stats = VideoProcessingStats(
            totalFrames=total_frames,
            processedFrames=processed_frames_count,
            fps=round(fps, 2),
            durationSeconds=video_duration_sec,
            resolution=f"{width}x{height}",
            uniquePotholesCount=potholes_count,
            uniqueCracksCount=cracks_count,
            uniqueDefectsCount=total_unique_defects,
            averageConfidence=avg_confidence,
            processingDurationMs=processing_duration_ms,
            sampleFps=round(effective_sample_fps, 2),
            annotatedVideoUrl=f"/outputs/{annotated_video_filename}",
            trackingAlgorithm="ByteTrack Dual-Stage Association",
            severityMethodology="Deterministic Visual Proxy (Morphology + Shadow + Roughness)",
            performanceStats=perf_stats,
            frequencyStats=freq_stats,
            segmentStats=segment_list,
            hasGps=has_gps_flag,
        )

        model_info = ModelInfo(
            name=yolo_service.model_name,
            version=yolo_service.model_version,
            architecture=yolo_service.architecture,
            inferenceTimeMs=round(total_inference_time_ms, 1),
        )

        return DetectionResponse(
            imageId=unique_id,
            fileName=clean_filename,
            imageUrl=f"/outputs/{unique_id}_{clean_filename}",
            annotatedImageUrl=f"/outputs/{keyframe_main_filename}",
            annotatedVideoUrl=f"/outputs/{annotated_video_filename}",
            videoUrl=f"/outputs/{unique_id}_{clean_filename}",
            analyzedAt=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            defects=detected_defects,
            stats=stats,
            videoStats=video_stats,
            backend="Live YOLO Video Tracking Engine",
            backendEndpoint="/api/detect/video",
            modelInfo=model_info,
        )


# Global service instance
video_service = VideoService()
