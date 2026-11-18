import os
import cv2
import numpy as np
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

from main import app
from app.services.video_service import VideoService, TemporalPotholeTracker, VideoTrack
from app.core.config import settings

client = TestClient(app)

def create_synthetic_test_video(output_path: str, num_frames: int = 15, fps: float = 10.0):
    """Generates a small test road video from sample_road.jpg with camera motion."""
    sample_path = Path(__file__).resolve().parent / "sample_road.jpg"
    assert sample_path.exists(), "sample_road.jpg must exist in tests directory"
    base_img = cv2.imread(str(sample_path))
    h, w = base_img.shape[:2]
    
    # Ensure even dimensions for codec
    w = w - (w % 2)
    h = h - (h % 2)
    base_img = cv2.resize(base_img, (w, h))
    
    fourcc = cv2.VideoWriter_fourcc(*'mp4v')
    out = cv2.VideoWriter(output_path, fourcc, fps, (w, h))
    for i in range(num_frames):
        # Translate downward to simulate vehicle moving along road
        M = np.float32([[1, 0, (i % 2)], [0, 1, int(i * 1.5)]])
        frame = cv2.warpAffine(base_img, M, (w, h), borderMode=cv2.BORDER_REFLECT)
        out.write(frame)
    out.release()


def test_temporal_tracker_duplicate_suppression():
    """
    Unit test for TemporalPotholeTracker:
    Verifies that the same pothole observed in consecutive frames is tracked as
    a single physical entity with one unique ID (POT-01), while distinct potholes
    receive separate sequential IDs (POT-02).
    """
    tracker = TemporalPotholeTracker(iou_threshold=0.20, max_centroid_dist_ratio=0.18, max_disappeared_frames=10)
    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    dummy_sev = {
        "score": 65.0,
        "label": "High",
        "urgency": "Immediate",
        "repair_method": "Asphalt patch",
        "dimensions": {"widthCm": 40.0, "heightCm": 35.0, "estimatedDepthMm": 32.0, "areaCm2": 1100.0}
    }

    # Frame 0: Pothole appears at [200, 150, 280, 220]
    cand_f0 = [{
        "xyxy": [200.0, 150.0, 280.0, 220.0],
        "conf": 82.0,
        "type": "Pothole",
        "raw_code": "D40",
        "severity": dummy_sev
    }]
    tracker.update(cand_f0, frame_idx=0, timestamp_sec=0.0, frame_bgr=dummy_frame)
    assert len(tracker.active_tracks) == 1
    assert tracker.active_tracks[0].track_id == "POT-01"
    assert tracker.active_tracks[0].hit_count == 1

    # Frame 2: Same pothole moved slightly to [205, 160, 285, 230] with higher confidence
    cand_f2 = [{
        "xyxy": [205.0, 160.0, 285.0, 230.0],
        "conf": 89.0,
        "type": "Pothole",
        "raw_code": "D40",
        "severity": dummy_sev
    }]
    tracker.update(cand_f2, frame_idx=2, timestamp_sec=0.2, frame_bgr=dummy_frame)
    assert len(tracker.active_tracks) == 1, "Duplicate pothole was incorrectly spawned!"
    assert tracker.active_tracks[0].track_id == "POT-01"
    assert tracker.active_tracks[0].hit_count == 2
    assert tracker.active_tracks[0].best_conf == 89.0

    # Frame 4: Second distinct pothole appears far away on the right side at [500, 300, 560, 350]
    cand_f4 = [
        # Pothole 1 continues
        {
            "xyxy": [210.0, 172.0, 290.0, 242.0],
            "conf": 87.0,
            "type": "Pothole",
            "raw_code": "D40",
            "severity": dummy_sev
        },
        # Pothole 2 new
        {
            "xyxy": [500.0, 300.0, 560.0, 350.0],
            "conf": 76.0,
            "type": "Pothole",
            "raw_code": "D40",
            "severity": dummy_sev
        }
    ]
    tracker.update(cand_f4, frame_idx=4, timestamp_sec=0.4, frame_bgr=dummy_frame)
    assert len(tracker.active_tracks) == 2
    track_ids = {t.track_id for t in tracker.active_tracks}
    assert track_ids == {"POT-01", "POT-02"}

    # Finalize tracks
    completed = tracker.finalize()
    assert len(completed) == 2
    assert completed[0].track_id == "POT-01"
    assert completed[1].track_id == "POT-02"


def test_video_service_processing_and_statistics():
    """
    Tests VideoService end-to-end:
    - Reads video
    - Extracts FPS, resolution, total frames
    - Samples frames at configurable rate
    - Detects potholes and tracks them
    - Generates annotated MP4 video output
    - Generates summary and video statistics
    """
    test_video_path = "/tmp/test_roadguard_video.mp4"
    create_synthetic_test_video(test_video_path, num_frames=16, fps=10.0)
    
    with open(test_video_path, "rb") as f:
        video_bytes = f.read()

    service = VideoService()
    result = service.process_video(
        video_bytes=video_bytes,
        original_filename="road_survey.mp4",
        sample_fps=5.0
    )

    assert result.imageId.startswith("SCAN-VID-")
    assert result.fileName == "road_survey.mp4"
    assert result.backend == "Live YOLO Video Tracking Engine"
    assert result.backendEndpoint == "/api/detect/video"
    
    # Verify video statistics
    assert result.videoStats is not None
    assert result.videoStats.totalFrames == 16
    assert result.videoStats.fps == 10.0
    assert result.videoStats.durationSeconds == 1.6
    assert result.videoStats.sampleFps == 5.0
    assert result.videoStats.processedFrames >= 2
    assert result.videoStats.processingDurationMs > 0
    assert result.videoStats.uniquePotholesCount >= 1
    
    # Verify annotated output video was created
    annotated_rel_path = result.annotatedVideoUrl
    assert annotated_rel_path is not None and annotated_rel_path.endswith(".mp4")
    annotated_full_path = settings.OUTPUTS_DIR / os.path.basename(annotated_rel_path)
    assert annotated_full_path.exists()
    assert annotated_full_path.stat().st_size > 0

    # Verify output video is readable by OpenCV
    cap = cv2.VideoCapture(str(annotated_full_path))
    assert cap.isOpened()
    assert int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) == 16
    cap.release()

    # Verify keyframe image was created
    keyframe_rel_path = result.annotatedImageUrl
    assert keyframe_rel_path is not None and keyframe_rel_path.endswith(".jpg")
    keyframe_full_path = settings.OUTPUTS_DIR / os.path.basename(keyframe_rel_path)
    assert keyframe_full_path.exists()

    # Verify defect tracking timeline attributes
    assert len(result.defects) >= 1
    for defect in result.defects:
        assert defect.id.startswith("POT-") or defect.id.startswith("CRK-") or defect.id.startswith("DEF-")
        assert defect.firstSeenSec is not None
        assert defect.lastSeenSec is not None
        assert defect.firstSeenFrame is not None
        assert defect.lastSeenFrame is not None
        assert defect.sightingsCount is not None and defect.sightingsCount >= 1


def test_video_service_error_handling():
    """Tests error handling for corrupted and empty video inputs."""
    service = VideoService()

    # 1. Empty video
    with pytest.raises(ValueError) as exc1:
        service.process_video(video_bytes=b"", original_filename="empty.mp4")
    assert "empty" in str(exc1.value).lower()

    # 2. Corrupted video bytes
    with pytest.raises(ValueError) as exc2:
        service.process_video(video_bytes=b"NOT_A_VALID_VIDEO_STREAM_DATA", original_filename="corrupted.mp4")
    assert "could not open" in str(exc2.value).lower() or "corrupted" in str(exc2.value).lower()


def test_api_detect_video_endpoint():
    """Tests FastAPI /api/detect/video endpoint HTTP responses and validation."""
    test_video_path = "/tmp/test_api_video.mp4"
    create_synthetic_test_video(test_video_path, num_frames=10, fps=10.0)
    with open(test_video_path, "rb") as f:
        video_bytes = f.read()

    # 1. Unsupported extension
    resp_bad_ext = client.post(
        "/api/detect/video",
        files={"file": ("invalid.txt", b"random content", "text/plain")}
    )
    assert resp_bad_ext.status_code == 415

    # 2. Empty video file
    resp_empty = client.post(
        "/api/detect/video",
        files={"file": ("empty.mp4", b"", "video/mp4")}
    )
    assert resp_empty.status_code == 400

    # 3. Successful video detection upload
    resp_success = client.post(
        "/api/detect/video",
        files={"file": ("dashcam_sample.mp4", video_bytes, "video/mp4")},
        data={"location": "Interstate 280 North"}
    )
    assert resp_success.status_code == 200
    data = resp_success.json()
    assert "imageId" in data
    assert "annotatedVideoUrl" in data
    assert "videoStats" in data
    assert data["videoStats"]["totalFrames"] == 10
    assert data["videoStats"]["uniquePotholesCount"] >= 1
    assert len(data["defects"]) >= 1
