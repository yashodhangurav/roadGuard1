import os
import time
import cv2
import numpy as np
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

from main import app
from app.core.config import settings
from app.database.mongodb import (
    create_video_job_record,
    complete_video_job,
    get_video_job,
)

client = TestClient(app)

SAMPLE_ROAD_PATH = Path(__file__).resolve().parent / "sample_road.jpg"

def generate_test_video(path: str, frames: int = 12, fps: float = 10.0):
    assert SAMPLE_ROAD_PATH.exists()
    img = cv2.imread(str(SAMPLE_ROAD_PATH))
    h, w = img.shape[:2]
    w = w - (w % 2)
    h = h - (h % 2)
    img = cv2.resize(img, (w, h))
    
    fourcc = cv2.VideoWriter_fourcc(*'mp4v')
    out = cv2.VideoWriter(path, fourcc, fps, (w, h))
    for i in range(frames):
        M = np.float32([[1, 0, (i % 2)], [0, 1, int(i * 1.5)]])
        f = cv2.warpAffine(img, M, (w, h), borderMode=cv2.BORDER_REFLECT)
        out.write(f)
    out.release()


def test_01_upload_endpoint_auth_and_validation():
    """Tests POST /api/video-detection/upload authentication and validation constraints."""
    test_video_path = "/tmp/test_upload_validation.mp4"
    generate_test_video(test_video_path, frames=6, fps=10.0)
    with open(test_video_path, "rb") as f:
        vid_bytes = f.read()

    # 1. Reject unauthenticated request (No Authorization header)
    resp_unauth = client.post(
        "/api/video-detection/upload",
        files={"file": ("survey.mp4", vid_bytes, "video/mp4")}
    )
    assert resp_unauth.status_code == 401
    assert "Authentication required" in resp_unauth.json()["detail"]

    # 2. Reject unsupported file extension
    resp_bad_ext = client.post(
        "/api/video-detection/upload",
        headers={"Authorization": "Bearer CIT-2026-9041"},
        files={"file": ("survey.txt", b"not a video", "text/plain")}
    )
    assert resp_bad_ext.status_code == 415
    assert "Unsupported video format" in resp_bad_ext.json()["detail"]

    # 3. Reject empty file
    resp_empty = client.post(
        "/api/video-detection/upload",
        headers={"Authorization": "Bearer CIT-2026-9041"},
        files={"file": ("empty.mp4", b"", "video/mp4")}
    )
    assert resp_empty.status_code == 400
    assert "empty" in resp_empty.json()["detail"].lower()

    # 4. Reject corrupted non-video stream
    resp_corrupt = client.post(
        "/api/video-detection/upload",
        headers={"Authorization": "Bearer CIT-2026-9041"},
        files={"file": ("corrupt.mp4", b"PK\x03\x04corruptedstreamgarbage", "video/mp4")}
    )
    assert resp_corrupt.status_code == 400
    assert "could not open" in resp_corrupt.json()["detail"].lower() or "corrupted" in resp_corrupt.json()["detail"].lower()

    # 5. Successful video upload with Bearer token
    resp_ok = client.post(
        "/api/video-detection/upload",
        headers={"Authorization": "Bearer token_citizen_CIT-2026-9041"},
        files={"file": ("survey_ok.mp4", vid_bytes, "video/mp4")},
        data={"sample_fps": 5.0}
    )
    assert resp_ok.status_code == 202
    data = resp_ok.json()
    assert data["job_id"].startswith("JOB-VID-")
    assert data["processing_status"] == "PENDING"
    assert data["original_filename"] == "survey_ok.mp4"
    assert data["total_frames"] == 6
    assert data["video_duration"] == 0.6


def test_02_status_endpoint():
    """Tests GET /api/video-detection/status/{job_id} live progress querying."""
    # Create test job in repo
    job_id = "JOB-VID-STATUS-TEST-01"
    create_video_job_record(
        job_id=job_id,
        user_id="CIT-2026-9041",
        original_filename="sample_road.mp4",
        video_duration=5.0,
        total_frames=50,
        video_storage_path="/tmp/sample.mp4",
    )

    # 1. Unauthenticated request
    resp_unauth = client.get(f"/api/video-detection/status/{job_id}")
    assert resp_unauth.status_code == 401

    # 2. Non-existent job
    resp_404 = client.get(
        "/api/video-detection/status/JOB-VID-DOES-NOT-EXIST",
        headers={"Authorization": "Bearer CIT-2026-9041"}
    )
    assert resp_404.status_code == 404

    # 3. Forbidden user accessing another user's job
    resp_forbidden = client.get(
        f"/api/video-detection/status/{job_id}",
        headers={"Authorization": "Bearer CIT-OTHER-USER"}
    )
    assert resp_forbidden.status_code == 403

    # 4. Authorized user successfully retrieves status
    resp_ok = client.get(
        f"/api/video-detection/status/{job_id}",
        headers={"Authorization": "Bearer CIT-2026-9041"}
    )
    assert resp_ok.status_code == 200
    st = resp_ok.json()
    assert st["job_id"] == job_id
    assert st["processing_status"] in ["PENDING", "PROCESSING", "COMPLETED"]
    assert st["total_frames"] == 50
    assert "progress_percentage" in st


def test_03_results_endpoint():
    """Tests GET /api/video-detection/results/{job_id} detailed defect metrics and timestamps."""
    job_id = "JOB-VID-RESULTS-TEST-02"
    create_video_job_record(
        job_id=job_id,
        user_id="CIT-2026-9041",
        original_filename="route_survey.mp4",
        video_duration=2.5,
        total_frames=25,
        video_storage_path="/tmp/route_survey.mp4",
    )

    # Mock completion with realistic detection result
    mock_detection_response = {
        "defects": [
            {
                "id": "POT-01",
                "type": "Pothole",
                "raw_class": "D40",
                "severity": "High",
                "severity_score": 75.0,
                "confidence": 88.5,
                "firstSeenSec": 0.2,
                "lastSeenSec": 1.4,
                "firstSeenFrame": 2,
                "lastSeenFrame": 14,
                "sightingsCount": 7,
                "keyframeUrl": f"/outputs/keyframe_{job_id}_POT-01.jpg",
                "box": {"x": 20.0, "y": 40.0, "width": 15.0, "height": 12.0},
                "dimensions": {"widthCm": 45.0, "heightCm": 38.0, "estimatedDepthMm": 35.0, "areaCm2": 1350.0},
                "repairMethod": "Cold asphalt patch",
            }
        ],
        "stats": {
            "totalDefects": 1,
            "potholesCount": 1,
            "cracksCount": 0,
            "criticalCount": 0,
            "overallCondition": "Fair",
            "pciScore": 75.0,
            "hazardIndex": 28.0,
            "estimatedPatchTons": 0.34,
        },
        "videoStats": {
            "totalFrames": 25,
            "processedFrames": 10,
            "fps": 10.0,
            "durationSeconds": 2.5,
            "uniquePotholesCount": 1,
            "uniqueCracksCount": 0,
            "uniqueDefectsCount": 1,
            "averageConfidence": 88.5,
            "processingDurationMs": 240.0,
            "sampleFps": 4.0,
        }
    }
    complete_video_job(
        job_id=job_id,
        detection_response_dict=mock_detection_response,
        annotated_video_ref=f"/api/video-detection/annotated-video/{job_id}",
        annotated_image_ref=f"/outputs/annotated_{job_id}.jpg"
    )

    resp = client.get(
        f"/api/video-detection/results/{job_id}",
        headers={"Authorization": "Bearer CIT-2026-9041"}
    )
    assert resp.status_code == 200
    res = resp.json()
    assert res["job_id"] == job_id
    assert res["processing_status"] == "COMPLETED"
    assert res["unique_pothole_count"] == 1
    assert res["confidence_statistics"]["average_confidence"] == 88.5
    assert res["severity_statistics"]["overall_condition"] == "Fair"
    assert res["severity_statistics"]["pci_score"] == 75.0
    
    # Check itemized detection details
    assert len(res["detection_details"]) == 1
    defect = res["detection_details"][0]
    assert defect["id"] == "POT-01"
    assert defect["type"] == "Pothole"
    assert defect["first_seen_sec"] == 0.2
    assert defect["last_seen_sec"] == 1.4
    assert defect["sightings_count"] == 7
    assert defect["keyframe_url"] is not None


def test_04_annotated_video_streaming_endpoint():
    """Tests GET /api/video-detection/annotated-video/{job_id} video streaming and range serving."""
    job_id = "JOB-VID-STREAM-03"
    
    # Write an actual MP4 video file to outputs
    out_video_file = settings.OUTPUTS_DIR / f"annotated_{job_id}.mp4"
    generate_test_video(str(out_video_file), frames=10, fps=10.0)

    create_video_job_record(
        job_id=job_id,
        user_id="CIT-2026-9041",
        original_filename="survey_dashcam.mp4",
        video_duration=1.0,
        total_frames=10,
        video_storage_path=str(out_video_file),
    )
    complete_video_job(
        job_id=job_id,
        detection_response_dict={"defects": [], "stats": {}, "videoStats": {}},
        annotated_video_ref=f"/api/video-detection/annotated-video/{job_id}",
        annotated_image_ref=f"/outputs/annotated_{job_id}.jpg"
    )

    # 1. Non-existent job
    resp_404 = client.get("/api/video-detection/annotated-video/DOES_NOT_EXIST")
    assert resp_404.status_code == 404

    # 2. Stream video file
    resp_stream = client.get(f"/api/video-detection/annotated-video/{job_id}")
    assert resp_stream.status_code == 200
    assert "video/mp4" in resp_stream.headers.get("content-type", "")
    assert len(resp_stream.content) > 0


def test_05_user_video_history_endpoint():
    """Tests GET /api/video-detection/history retrieval of authenticated user's records."""
    user_a = "CIT-ALICE-100"
    user_b = "CIT-BOB-200"

    # Create job for user_a
    job_a = "JOB-VID-HIST-A1"
    create_video_job_record(
        job_id=job_a,
        user_id=user_a,
        original_filename="alice_road.mp4",
        video_duration=4.0,
        total_frames=40,
        video_storage_path="/tmp/alice.mp4",
    )

    # Create job for user_b
    job_b = "JOB-VID-HIST-B1"
    create_video_job_record(
        job_id=job_b,
        user_id=user_b,
        original_filename="bob_highway.mp4",
        video_duration=8.0,
        total_frames=80,
        video_storage_path="/tmp/bob.mp4",
    )

    # 1. Unauthenticated request
    resp_unauth = client.get("/api/video-detection/history")
    assert resp_unauth.status_code == 401

    # 2. User A retrieves history (should only see job_a, not job_b)
    resp_a = client.get(
        "/api/video-detection/history",
        headers={"Authorization": f"Bearer {user_a}"}
    )
    assert resp_a.status_code == 200
    data_a = resp_a.json()
    assert "analyses" in data_a
    job_ids_a = [item["job_id"] for item in data_a["analyses"]]
    assert job_a in job_ids_a
    assert job_b not in job_ids_a

    # 3. User B retrieves history (should only see job_b, not job_a)
    resp_b = client.get(
        "/api/video-detection/history",
        headers={"Authorization": f"Bearer {user_b}"}
    )
    assert resp_b.status_code == 200
    data_b = resp_b.json()
    job_ids_b = [item["job_id"] for item in data_b["analyses"]]
    assert job_b in job_ids_b
    assert job_a not in job_ids_b
