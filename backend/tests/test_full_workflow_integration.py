import os
import time
import cv2
import numpy as np
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

from main import app
from app.core.config import settings

client = TestClient(app)

SAMPLE_ROAD_PATH = Path(__file__).resolve().parent / "sample_road.jpg"

def create_road_test_video(output_path: str, frames: int = 15, fps: float = 10.0):
    assert SAMPLE_ROAD_PATH.exists()
    img = cv2.imread(str(SAMPLE_ROAD_PATH))
    h, w = img.shape[:2]
    w = w - (w % 2)
    h = h - (h % 2)
    img = cv2.resize(img, (w, h))

    fourcc = cv2.VideoWriter_fourcc(*'mp4v')
    out = cv2.VideoWriter(output_path, fourcc, fps, (w, h))
    for i in range(frames):
        # Shift down to simulate road drive
        M = np.float32([[1, 0, (i % 2)], [0, 1, int(i * 1.5)]])
        f = cv2.warpAffine(img, M, (w, h), borderMode=cv2.BORDER_REFLECT)
        out.write(f)
    out.release()


def test_full_video_detection_user_workflow_14_steps():
    """
    Verifies the complete 14-step end-to-end integration workflow:
    1. User selects a road video.
    2. Frontend/system validates the file (size, format, duration).
    3. Video uploads to the backend.
    4. Backend creates a unique job ID.
    5. Backend starts video processing in background.
    6. Frontend polls processing status.
    7. Backend returns processing progress.
    8. YOLO detects potholes in video frames.
    9. Duplicate detections are suppressed across frames (unique POT-01 maintained).
    10. Backend generates the annotated video.
    11. Frontend fetches completed detection results.
    12. Frontend displays analytics (confidence, PCI score, patch tons).
    13. User plays and downloads the annotated video.
    14. User accesses previous detection history.
    """
    # -------------------------------------------------------------
    # Step 1: User selects a road video
    # -------------------------------------------------------------
    test_video_path = "/tmp/workflow_test_road.mp4"
    create_road_test_video(test_video_path, frames=18, fps=10.0)
    assert os.path.exists(test_video_path)

    # -------------------------------------------------------------
    # Step 2: Validate file properties
    # -------------------------------------------------------------
    file_size = os.path.getsize(test_video_path)
    assert file_size > 0
    assert file_size <= settings.MAX_VIDEO_FILE_SIZE_BYTES

    cap = cv2.VideoCapture(test_video_path)
    assert cap.isOpened()
    fps = cap.get(cv2.CAP_PROP_FPS)
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    duration = total_frames / fps
    cap.release()
    assert duration <= 600.0

    with open(test_video_path, "rb") as f:
        video_bytes = f.read()

    auth_token = "token_citizen_CIT-2026-9041"
    headers = {"Authorization": f"Bearer {auth_token}"}

    # -------------------------------------------------------------
    # Step 3: Video uploads to the backend (Non-blocking)
    # -------------------------------------------------------------
    upload_res = client.post(
        "/api/video-detection/upload",
        headers=headers,
        files={"file": ("dashcam_survey.mp4", video_bytes, "video/mp4")},
        data={"sample_fps": 5.0}
    )
    assert upload_res.status_code == 202
    upload_data = upload_res.json()

    # -------------------------------------------------------------
    # Step 4: Backend creates a unique job ID
    # -------------------------------------------------------------
    job_id = upload_data.get("job_id")
    assert job_id is not None
    assert job_id.startswith("JOB-VID-")
    assert upload_data["original_filename"] == "dashcam_survey.mp4"
    assert upload_data["total_frames"] == 18

    # -------------------------------------------------------------
    # Step 5, 6 & 7: Background processing, status polling, progress
    # -------------------------------------------------------------
    completed = False
    max_wait = 10
    start_poll = time.time()
    last_status = None

    while not completed and (time.time() - start_poll) < max_wait:
        status_res = client.get(f"/api/video-detection/status/{job_id}", headers=headers)
        assert status_res.status_code == 200
        last_status = status_res.json()
        assert last_status["job_id"] == job_id
        assert last_status["total_frames"] == 18
        assert "progress_percentage" in last_status

        if last_status["processing_status"] == "COMPLETED":
            completed = True
            break
        elif last_status["processing_status"] == "FAILED":
            pytest.fail(f"Job failed with error: {last_status.get('error')}")

        time.sleep(0.5)

    assert completed, "Video processing did not complete within timeout"
    assert last_status["progress_percentage"] == 100.0

    # -------------------------------------------------------------
    # Step 8, 9 & 11: YOLO inference, duplicate suppression, results
    # -------------------------------------------------------------
    results_res = client.get(f"/api/video-detection/results/{job_id}", headers=headers)
    assert results_res.status_code == 200
    results = results_res.json()

    assert results["job_id"] == job_id
    assert results["processing_status"] == "COMPLETED"
    assert results["original_filename"] == "dashcam_survey.mp4"

    # Step 9: Verify duplicate suppression: same pothole is tracked under single ID
    unique_potholes = results["unique_pothole_count"]
    assert unique_potholes >= 1

    defects = results["detection_details"]
    assert len(defects) >= 1
    pothole_ids = [d["id"] for d in defects if d["type"] == "Pothole"]
    # Verify IDs are unique (no duplicates in inventory)
    assert len(pothole_ids) == len(set(pothole_ids))
    assert "POT-01" in pothole_ids

    # Step 8 & 9: Verify defect tracking timeline & metadata
    pothole_1 = next(d for d in defects if d["id"] == "POT-01")
    assert pothole_1["first_seen_sec"] is not None
    assert pothole_1["last_seen_sec"] is not None
    assert pothole_1["sightings_count"] is not None
    assert pothole_1["sightings_count"] >= 1
    assert pothole_1["confidence"] > 50.0

    # -------------------------------------------------------------
    # Step 10: Backend generates the annotated video
    # -------------------------------------------------------------
    annotated_url = results["annotated_video_url"]
    assert annotated_url == f"/api/video-detection/annotated-video/{job_id}"

    # Verify physical file on disk
    expected_file = settings.OUTPUTS_DIR / f"annotated_{job_id}.mp4"
    assert expected_file.exists()
    assert expected_file.stat().st_size > 0

    # -------------------------------------------------------------
    # Step 12: Verify analytics (confidence, PCI score, patch tons)
    # -------------------------------------------------------------
    conf_stats = results["confidence_statistics"]
    assert conf_stats["average_confidence"] > 0
    assert conf_stats["max_confidence"] >= conf_stats["average_confidence"]

    sev_stats = results["severity_statistics"]
    assert sev_stats["overall_condition"] in ["Critical", "Poor", "Fair", "Good"]
    assert 0.0 <= sev_stats["pci_score"] <= 100.0

    # -------------------------------------------------------------
    # Step 13: User plays and downloads the annotated video
    # -------------------------------------------------------------
    # 13a. Stream inline video
    stream_res = client.get(f"/api/video-detection/annotated-video/{job_id}")
    assert stream_res.status_code == 200
    assert "video/mp4" in stream_res.headers.get("content-type", "")
    assert stream_res.headers.get("content-disposition") is None  # inline streaming

    # 13b. Download video attachment
    download_res = client.get(f"/api/video-detection/annotated-video/{job_id}?download=true")
    assert download_res.status_code == 200
    assert "attachment" in download_res.headers.get("content-disposition", "")
    assert len(download_res.content) == expected_file.stat().st_size

    # -------------------------------------------------------------
    # Step 14: User accesses previous detection history
    # -------------------------------------------------------------
    history_res = client.get("/api/video-detection/history", headers=headers)
    assert history_res.status_code == 200
    history_data = history_res.json()
    assert "analyses" in history_data
    history_job_ids = [item["job_id"] for item in history_data["analyses"]]
    assert job_id in history_job_ids

    # Clean up test file
    if os.path.exists(test_video_path):
        os.remove(test_video_path)
