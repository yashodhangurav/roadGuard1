import os
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import io
import time
import pytest
import numpy as np
import cv2
from fastapi.testclient import TestClient

from main import app
from app.services.video_service import ByteTrackRoadTracker, VideoTrack, video_service
from app.services.severity import severity_estimator, SEVERITY_TYPE_ESTIMATED
from app.services.gpx_service import gpx_service
from app.database.mongodb import get_video_job

client = TestClient(app)

AUTH_HEADER = {"Authorization": "Bearer CIT-2026-9041"}

SAMPLE_GPX_XML = """<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="RoadGuard Survey">
  <trk>
    <trkseg>
      <trkpt lat="19.076000" lon="72.877700">
        <ele>12.0</ele>
        <time>2026-05-10T10:00:00Z</time>
      </trkpt>
      <trkpt lat="19.078000" lon="72.879700">
        <ele>14.0</ele>
        <time>2026-05-10T10:00:10Z</time>
      </trkpt>
    </trkseg>
  </trk>
</gpx>
"""

def create_synthetic_road_video(file_path: str, num_frames: int = 15, fps: float = 10.0):
    fourcc = cv2.VideoWriter_fourcc(*'mp4v')
    writer = cv2.VideoWriter(file_path, fourcc, fps, (640, 480))
    for i in range(num_frames):
        frame = np.full((480, 640, 3), 70, dtype=np.uint8)
        # Draw asphalt surface
        cv2.line(frame, (0, 240), (640, 240), (40, 40, 40), 2)
        # Moving road pothole
        px = 250 + (i * 4)
        py = 280 + (i * 3)
        cv2.circle(frame, (px, py), 26, (18, 18, 22), -1)
        cv2.ellipse(frame, (px, py), (28, 16), 0, 0, 360, (10, 10, 12), -1)
        writer.write(frame)
    writer.release()


def test_01_bytetrack_two_stage_association_and_low_confidence_rescue():
    """
    Verifies ByteTrack two-stage data association:
    1. High-confidence detection initiates track POT-01.
    2. In next frame, detection confidence drops to 25% (low confidence).
       ByteTrack must RESCUE the track and associate it with POT-01 instead of dropping it or creating a new track.
    3. Low-confidence detections that do NOT match an existing track must NEVER spawn a new track.
    """
    tracker = ByteTrackRoadTracker(
        track_thresh=38.0,
        match_thresh=16.0,
        iou_threshold=0.20,
    )
    dummy_bgr = np.zeros((480, 640, 3), dtype=np.uint8)

    # Frame 0: High-confidence detection (75%)
    cand_frame_0 = [
        {
            "xyxy": [100.0, 150.0, 200.0, 250.0],
            "conf": 75.0,
            "type": "Pothole",
            "raw_code": "D40",
            "severity": {"label": "High", "score": 70.0, "urgency": "Priority (48h)", "repair_method": "Hot patch", "dimensions": {"widthCm": 50, "heightCm": 50, "areaCm2": 2500, "estimatedDepthMm": 45}}
        }
    ]
    tracker.update(cand_frame_0, frame_idx=0, timestamp_sec=0.0, frame_bgr=dummy_bgr)
    assert len(tracker.active_tracks) == 1
    assert tracker.active_tracks[0].track_id == "POT-01"
    assert tracker.active_tracks[0].best_conf == 75.0

    # Frame 1: Low-confidence detection (25%) overlapping the same spatial region
    # ByteTrack stage 2 association MUST salvage this sighting without creating a new track
    cand_frame_1 = [
        {
            "xyxy": [104.0, 152.0, 204.0, 252.0],
            "conf": 25.0,
            "type": "Pothole",
            "raw_code": "D40",
            "severity": {"label": "High", "score": 70.0, "urgency": "Priority (48h)", "repair_method": "Hot patch", "dimensions": {"widthCm": 50, "heightCm": 50, "areaCm2": 2500, "estimatedDepthMm": 45}}
        }
    ]
    tracker.update(cand_frame_1, frame_idx=1, timestamp_sec=0.1, frame_bgr=dummy_bgr)
    assert len(tracker.active_tracks) == 1
    assert tracker.active_tracks[0].track_id == "POT-01"
    assert tracker.active_tracks[0].hit_count == 2
    assert tracker.pothole_counter == 1

    # Frame 2: An isolated low-confidence detection elsewhere (conf = 20%)
    # In ByteTrack, low-confidence candidates that don't match existing tracks are DISCARDED.
    cand_frame_2 = [
        {
            "xyxy": [400.0, 300.0, 500.0, 400.0],
            "conf": 20.0,
            "type": "Pothole",
            "raw_code": "D40",
            "severity": {"label": "Low", "score": 20.0, "urgency": "Monitor", "repair_method": "Seal", "dimensions": {"widthCm": 20, "heightCm": 20, "areaCm2": 400, "estimatedDepthMm": 15}}
        }
    ]
    tracker.update(cand_frame_2, frame_idx=2, timestamp_sec=0.2, frame_bgr=dummy_bgr)
    # The isolated candidate must NOT have spawned a track
    assert tracker.pothole_counter == 1
    all_tracks = tracker.finalize()
    assert len(all_tracks) == 1
    assert all_tracks[0].track_id == "POT-01"


def test_02_severity_classification_distinction():
    """
    Verifies that the severity classification module:
    - Explicitly sets severity_type to 'ESTIMATED_VISUAL_PROXY'
    - Explicitly sets is_verified to False
    - Provides severity_basis documenting the area, shadow contrast, and texture roughness methodology.
    """
    dummy_bgr = np.full((400, 600, 3), 100, dtype=np.uint8)
    # Draw dark cavity
    cv2.circle(dummy_bgr, (300, 200), 40, (20, 20, 20), -1)

    sev = severity_estimator.estimate_severity(dummy_bgr, [260, 160, 340, 240])
    assert sev["severity_type"] == SEVERITY_TYPE_ESTIMATED
    assert sev["is_verified"] is False
    assert "Deterministic Visual Proxy" in sev["severity_basis"]
    assert "visual_features" in sev
    assert "dimensions" in sev
    assert sev["score"] >= 0.0


def test_03_gpx_route_upload_and_gps_interpolation():
    """
    Verifies end-to-end GPS integration:
    - Uploading a video WITH an optional GPX file assigns interpolated GPS coordinates to defects.
    - Verified coordinate source is marked as 'GPX_TRACK'.
    """
    test_video_path = "/tmp/test_gps_survey.mp4"
    create_synthetic_road_video(test_video_path, num_frames=12, fps=10.0)

    with open(test_video_path, "rb") as f_vid:
        vid_bytes = f_vid.read()

    gpx_bytes = SAMPLE_GPX_XML.encode("utf-8")

    upload_res = client.post(
        "/api/video-detection/upload",
        files={
            "file": ("survey_with_gps.mp4", io.BytesIO(vid_bytes), "video/mp4"),
            "gpx_file": ("route.gpx", io.BytesIO(gpx_bytes), "application/gpx+xml"),
        },
        data={"sample_fps": "5.0"},
        headers=AUTH_HEADER,
    )
    assert upload_res.status_code == 202
    data = upload_res.json()
    job_id = data["job_id"]
    assert data["has_gpx"] is True

    # Poll for completion
    completed = False
    for _ in range(25):
        time.sleep(0.3)
        st_res = client.get(f"/api/video-detection/status/{job_id}", headers=AUTH_HEADER)
        if st_res.json()["processing_status"] == "COMPLETED":
            completed = True
            break
        elif st_res.json()["processing_status"] == "FAILED":
            pytest.fail(f"Job failed: {st_res.json().get('error')}")

    assert completed is True

    # Fetch results and verify GPS telemetry
    res = client.get(f"/api/video-detection/results/{job_id}", headers=AUTH_HEADER).json()
    assert res["processing_status"] == "COMPLETED"
    assert res["gps_telemetry"] is not None
    assert res["gps_telemetry"]["has_gps"] is True
    assert res["gps_telemetry"]["gps_source"] == "GPX_TRACK"

    # Verify each defect has verified coordinates
    for defect in res["detection_details"]:
        coords = defect.get("coordinates")
        if coords:
            assert coords["verified"] is True
            assert coords["source"] == "GPX_TRACK"
            assert 19.0 <= coords["latitude"] <= 19.1
            assert 72.8 <= coords["longitude"] <= 72.9


def test_04_zero_fake_gps_when_no_telemetry_provided():
    """
    CRITICAL CONSTRAINT: Never generate fake coordinates from video timestamps.
    When a video is uploaded WITHOUT a GPX file and WITHOUT embedded metadata:
    - has_gps must be False
    - gps_source must be 'NONE'
    - all defect coordinates must be None
    """
    test_video_path = "/tmp/test_no_gps_survey.mp4"
    create_synthetic_road_video(test_video_path, num_frames=12, fps=10.0)

    with open(test_video_path, "rb") as f_vid:
        vid_bytes = f_vid.read()

    upload_res = client.post(
        "/api/video-detection/upload",
        files={
            "file": ("survey_clean.mp4", io.BytesIO(vid_bytes), "video/mp4"),
        },
        data={"sample_fps": "5.0"},
        headers=AUTH_HEADER,
    )
    assert upload_res.status_code == 202
    job_id = upload_res.json()["job_id"]
    assert upload_res.json()["has_gpx"] is False

    # Poll for completion
    for _ in range(25):
        time.sleep(0.3)
        st = client.get(f"/api/video-detection/status/{job_id}", headers=AUTH_HEADER).json()
        if st["processing_status"] == "COMPLETED":
            break

    res = client.get(f"/api/video-detection/results/{job_id}", headers=AUTH_HEADER).json()
    assert res["processing_status"] == "COMPLETED"
    assert res["gps_telemetry"]["has_gps"] is False
    assert res["gps_telemetry"]["gps_source"] == "NONE"

    # Strictly verify zero fake coordinates
    for defect in res["detection_details"]:
        assert defect["coordinates"] is None


def test_05_advanced_video_analytics_and_performance_metrics():
    """
    Verifies the complete suite of advanced video analytics:
    - Detection confidence distribution (mean, median, std_dev, min, max, bins)
    - Detection frequency (defects/min, defects/100 frames)
    - Video segments (5s segments with defect counts and peak severity)
    - Processing performance (wall time, fps throughput, inference latency, hardware accelerator)
    """
    test_video_path = "/tmp/test_analytics_road.mp4"
    create_synthetic_road_video(test_video_path, num_frames=16, fps=10.0)

    with open(test_video_path, "rb") as f_vid:
        vid_bytes = f_vid.read()

    upload_res = client.post(
        "/api/video-detection/upload",
        files={"file": ("analytics_road.mp4", io.BytesIO(vid_bytes), "video/mp4")},
        headers=AUTH_HEADER,
    )
    job_id = upload_res.json()["job_id"]

    for _ in range(25):
        time.sleep(0.3)
        st = client.get(f"/api/video-detection/status/{job_id}", headers=AUTH_HEADER).json()
        if st["processing_status"] == "COMPLETED":
            break

    res = client.get(f"/api/video-detection/results/{job_id}", headers=AUTH_HEADER).json()

    # 1. Confidence Distribution
    conf = res["confidence_statistics"]
    assert "average_confidence" in conf
    assert "median_confidence" in conf
    assert "std_dev_confidence" in conf
    assert "distribution_bins" in conf
    assert isinstance(conf["distribution_bins"], dict)

    # 2. Severity Classification distinction
    sev = res["severity_statistics"]
    assert sev["severity_type"] == "ESTIMATED_VISUAL_PROXY"
    assert sev["is_verified"] is False
    assert "severity_basis" in sev

    # 3. Frequency Stats
    freq = res["detection_frequency"]
    assert freq is not None
    assert "defects_per_minute" in freq
    assert "defects_per_100_frames" in freq
    assert "potholes_per_minute" in freq

    # 4. Segment Analytics
    segments = res["segment_analytics"]
    assert segments is not None
    assert len(segments) >= 1
    assert segments[0]["segment_index"] == 1
    assert "start_sec" in segments[0]
    assert "end_sec" in segments[0]
    assert "peak_severity" in segments[0]

    # 5. Performance Metrics
    perf = res["performance"]
    assert perf is not None
    assert perf["total_wall_time_ms"] > 0
    assert perf["fps_throughput"] > 0
    assert "hardware_device" in perf
    assert res["tracking_algorithm"] == "ByteTrack Dual-Stage Association"
