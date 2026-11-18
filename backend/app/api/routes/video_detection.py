import os
import uuid
import logging
from typing import List, Optional, Dict, Any
from datetime import datetime
from pathlib import Path
import cv2
from fastapi import (
    APIRouter,
    UploadFile,
    File,
    Form,
    Query,
    Depends,
    BackgroundTasks,
    HTTPException,
    status,
)
from fastapi.responses import FileResponse

from app.core.config import settings
from app.core.auth import AuthenticatedUser, get_current_user, get_optional_user
from app.services.video_service import video_service
from app.database.mongodb import (
    create_video_job_record,
    update_video_job_progress,
    complete_video_job,
    fail_video_job,
    get_video_job,
    list_video_jobs_by_user,
)
from app.schemas.video_detection import (
    GPSCoordinate,
    VideoUploadResponse,
    VideoStatusResponse,
    ConfidenceStatistics,
    SeverityStatistics,
    VideoDetectionItem,
    VideoSegmentAnalytics,
    DetectionFrequency,
    ProcessingPerformance,
    GPSTelemetrySummary,
    VideoResultsResponse,
    VideoHistoryItem,
    VideoHistoryResponse,
)

logger = logging.getLogger("roadguard.video_detection")

router = APIRouter(tags=["Video Pothole Detection"])

ALLOWED_VIDEO_EXTENSIONS = {".mp4", ".avi", ".mov", ".mkv", ".webm"}
ALLOWED_GPX_EXTENSIONS = {".gpx", ".xml"}
MAX_VIDEO_DURATION_SECONDS = 600.0  # 10 minutes maximum duration
STREAM_CHUNK_SIZE = 1024 * 1024  # 1MB per chunk for memory-efficient streaming uploads


def _run_video_detection_worker(
    job_id: str,
    temp_video_path: str,
    clean_filename: str,
    sample_fps: Optional[float],
    temp_gpx_path: Optional[str] = None,
):
    """
    Background worker that executes ByteTrack multi-object tracking,
    YOLO inference, GPS alignment, and video annotation.
    Updates live progress in MongoDB Atlas and cleans up temporary input files.
    """
    logger.info(f"Starting background video detection worker for job {job_id}...")
    try:
        def progress_callback(processed: int, total: int, pct: float):
            update_video_job_progress(job_id, processed, total, pct, status="PROCESSING")

        # Execute end-to-end video detection & tracking
        detection_res = video_service.process_video(
            video_path=temp_video_path,
            original_filename=clean_filename,
            sample_fps=sample_fps,
            job_id=job_id,
            progress_callback=progress_callback,
            gpx_path=temp_gpx_path,
        )

        annotated_video_ref = f"/api/video-detection/annotated-video/{job_id}"
        annotated_image_ref = detection_res.annotatedImageUrl

        # Mark COMPLETED in MongoDB Atlas
        res_payload = detection_res.model_dump() if hasattr(detection_res, "model_dump") else detection_res.dict()
        complete_video_job(
            job_id=job_id,
            detection_response_dict=res_payload,
            annotated_video_ref=annotated_video_ref,
            annotated_image_ref=annotated_image_ref,
        )
        logger.info(f"Background video detection job {job_id} finished successfully.")

    except Exception as e:
        logger.error(f"Error executing video detection job {job_id}: {e}", exc_info=True)
        fail_video_job(job_id, str(e))

        # Clean up any partial output video on failure
        partial_out = settings.OUTPUTS_DIR / f"annotated_{job_id}.mp4"
        if partial_out.exists():
            partial_out.unlink(missing_ok=True)

    finally:
        # Retention policy: remove temporary raw upload file to free disk space
        try:
            if temp_video_path and os.path.exists(temp_video_path):
                os.remove(temp_video_path)
            if temp_gpx_path and os.path.exists(temp_gpx_path):
                os.remove(temp_gpx_path)
        except Exception as cleanup_err:
            logger.debug(f"Temporary file cleanup note: {cleanup_err}")


@router.post(
    "/upload",
    response_model=VideoUploadResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Upload road survey video for asynchronous pothole detection",
    description="Validates video and optional GPX route files, streams chunks directly to disk, and launches background ByteTrack YOLO inference.",
)
async def upload_road_video(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(..., description="Uploaded video file (.mp4, .avi, .mov, .mkv, .webm)"),
    gpx_file: Optional[UploadFile] = File(None, description="Optional GPX route file (.gpx, .xml) with timestamped GPS coordinates"),
    sample_fps: Optional[float] = Form(None, description="Optional sampling frame rate (default: 4.0 fps)"),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    # 1. Validate file extension
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED_VIDEO_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Unsupported video format '{ext}'. Supported formats: MP4, AVI, MOV, MKV, WEBM."
        )

    # Validate optional GPX file extension
    temp_gpx_path = None
    if gpx_file and gpx_file.filename:
        gpx_ext = os.path.splitext(gpx_file.filename)[1].lower()
        if gpx_ext not in ALLOWED_GPX_EXTENSIONS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unsupported GPX format '{gpx_ext}'. Supported formats: .gpx, .xml."
            )

    job_id = f"JOB-VID-{uuid.uuid4().hex[:10].upper()}"
    clean_filename = os.path.basename(file.filename or "road_video.mp4")
    temp_video_path = settings.UPLOADS_DIR / f"{job_id}_{clean_filename}"

    # 2. Stream video directly to disk in chunks to handle large files without memory exhaustion
    total_bytes = 0
    try:
        with open(temp_video_path, "wb") as buffer:
            while chunk := await file.read(STREAM_CHUNK_SIZE):
                total_bytes += len(chunk)
                if total_bytes > settings.MAX_VIDEO_FILE_SIZE_BYTES:
                    buffer.close()
                    temp_video_path.unlink(missing_ok=True)
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail=f"Video file size exceeds maximum allowed limit of {settings.MAX_VIDEO_FILE_SIZE_MB}MB."
                    )
                buffer.write(chunk)
    except HTTPException:
        raise
    except Exception as e:
        if temp_video_path.exists():
            temp_video_path.unlink(missing_ok=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to stream and store uploaded video: {str(e)}"
        )

    if total_bytes == 0:
        temp_video_path.unlink(missing_ok=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The uploaded video file is empty (0 bytes)."
        )

    # 3. Handle optional GPX route upload
    if gpx_file and gpx_file.filename:
        try:
            gpx_content = await gpx_file.read()
            if len(gpx_content) > 0:
                clean_gpx_name = os.path.basename(gpx_file.filename)
                temp_gpx_path = str(settings.UPLOADS_DIR / f"{job_id}_{clean_gpx_name}")
                with open(temp_gpx_path, "wb") as f_gpx:
                    f_gpx.write(gpx_content)
        except Exception as gpx_err:
            logger.warning(f"Could not read uploaded GPX route: {gpx_err}")

    # 4. Validate video stream readability, FPS, and duration using OpenCV VideoCapture
    cap = cv2.VideoCapture(str(temp_video_path))
    if not cap.isOpened():
        temp_video_path.unlink(missing_ok=True)
        if temp_gpx_path and os.path.exists(temp_gpx_path):
            os.remove(temp_gpx_path)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Could not open video file. File format is corrupted, incomplete, or unsupported by decoder."
        )

    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    video_duration = round(total_frames / fps, 2) if fps > 0 and total_frames > 0 else 0.0
    cap.release()

    if video_duration > MAX_VIDEO_DURATION_SECONDS:
        temp_video_path.unlink(missing_ok=True)
        if temp_gpx_path and os.path.exists(temp_gpx_path):
            os.remove(temp_gpx_path)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Video duration ({video_duration}s) exceeds maximum allowed limit of {int(MAX_VIDEO_DURATION_SECONDS)}s."
        )

    # 5. Create processing record in MongoDB Atlas
    create_video_job_record(
        job_id=job_id,
        user_id=current_user.user_id,
        original_filename=clean_filename,
        video_duration=video_duration,
        total_frames=total_frames,
        video_storage_path=str(temp_video_path),
    )

    # 6. Start asynchronous video processing in background
    background_tasks.add_task(
        _run_video_detection_worker,
        job_id=job_id,
        temp_video_path=str(temp_video_path),
        clean_filename=clean_filename,
        sample_fps=sample_fps,
        temp_gpx_path=temp_gpx_path,
    )

    return VideoUploadResponse(
        job_id=job_id,
        processing_status="PENDING",
        original_filename=clean_filename,
        video_duration=video_duration,
        total_frames=total_frames,
        has_gpx=bool(temp_gpx_path is not None),
        message="Video uploaded successfully. ByteTrack YOLO pothole detection started in background.",
    )


@router.get(
    "/status/{job_id}",
    response_model=VideoStatusResponse,
    summary="Get live processing status and progress percentage for a video detection job",
)
def get_video_detection_status(
    job_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    job = get_video_job(job_id)
    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Video detection job '{job_id}' not found."
        )

    # Authorization: check ownership
    if current_user.role != "admin" and job.get("user_id") != current_user.user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden. You do not have permission to inspect this video job."
        )

    created_at = str(job.get("created_at")) if job.get("created_at") else None
    completed_at = str(job.get("completed_at")) if job.get("completed_at") else None

    return VideoStatusResponse(
        job_id=job["job_id"],
        processing_status=job.get("processing_status", "PENDING"),
        processed_frames=job.get("processed_frames", 0),
        total_frames=job.get("total_frames", 0),
        progress_percentage=job.get("progress_percentage", 0.0),
        error=job.get("error"),
        created_at=created_at,
        completed_at=completed_at,
    )


@router.get(
    "/results/{job_id}",
    response_model=VideoResultsResponse,
    summary="Get complete pothole detection results, timestamps, and severity analytics for a completed job",
)
def get_video_detection_results(
    job_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    job = get_video_job(job_id)
    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Video detection job '{job_id}' not found."
        )

    # Authorization
    if current_user.role != "admin" and job.get("user_id") != current_user.user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden. You do not have permission to view results for this video job."
        )

    proc_status = job.get("processing_status", "PENDING")

    # If pending or currently processing
    if proc_status in ["PENDING", "PROCESSING"]:
        return VideoResultsResponse(
            job_id=job["job_id"],
            user_id=job.get("user_id", ""),
            processing_status=proc_status,
            original_filename=job.get("original_filename", ""),
            video_duration=job.get("video_duration", 0.0),
            unique_pothole_count=0,
            unique_cracks_count=0,
            total_unique_defects=0,
            confidence_statistics=ConfidenceStatistics(average_confidence=0.0, max_confidence=0.0, min_confidence=0.0),
            severity_statistics=SeverityStatistics(overall_condition="Good", pci_score=100.0),
            detection_details=[],
            created_at=str(job.get("created_at")) if job.get("created_at") else None,
            completed_at=None,
            error=None,
        )

    # If failed
    if proc_status == "FAILED":
        return VideoResultsResponse(
            job_id=job["job_id"],
            user_id=job.get("user_id", ""),
            processing_status="FAILED",
            original_filename=job.get("original_filename", ""),
            video_duration=job.get("video_duration", 0.0),
            unique_pothole_count=0,
            unique_cracks_count=0,
            total_unique_defects=0,
            confidence_statistics=ConfidenceStatistics(average_confidence=0.0, max_confidence=0.0, min_confidence=0.0),
            severity_statistics=SeverityStatistics(overall_condition="Good", pci_score=100.0),
            detection_details=[],
            created_at=str(job.get("created_at")) if job.get("created_at") else None,
            completed_at=str(job.get("completed_at")) if job.get("completed_at") else None,
            error=job.get("error", "Video processing failed."),
        )

    # Completed job - parse details
    conf_stats = job.get("confidence_statistics", {})
    sev_stats = job.get("severity_statistics", {})
    raw_defects = job.get("detection_results", [])

    detection_items = []
    for d in raw_defects:
        coords_raw = d.get("coordinates")
        coords_obj = None
        if coords_raw:
            coords_obj = GPSCoordinate(
                latitude=coords_raw["latitude"],
                longitude=coords_raw["longitude"],
                elevation=coords_raw.get("elevation"),
                verified=coords_raw.get("verified", True),
                source=coords_raw.get("source", "GPX_TRACK"),
            )

        detection_items.append(
            VideoDetectionItem(
                id=d.get("id"),
                type=d.get("type", "Pothole"),
                raw_class=d.get("raw_class", "D40"),
                severity=d.get("severity", "Medium"),
                severity_score=d.get("severity_score", 50.0),
                severity_type=d.get("severity_type", "ESTIMATED_VISUAL_PROXY"),
                is_verified=d.get("is_verified", False),
                severity_basis=d.get("severity_basis", "Visual Feature Morphology Proxy"),
                confidence=d.get("confidence", 0.0),
                first_seen_sec=d.get("firstSeenSec"),
                last_seen_sec=d.get("lastSeenSec"),
                first_seen_frame=d.get("firstSeenFrame"),
                last_seen_frame=d.get("lastSeenFrame"),
                sightings_count=d.get("sightingsCount"),
                keyframe_url=d.get("keyframeUrl"),
                box=d.get("box"),
                dimensions=d.get("dimensions"),
                repair_method=d.get("repairMethod"),
                coordinates=coords_obj,
            )
        )

    # Parse Frequency Stats
    freq_raw = job.get("detection_frequency")
    freq_obj = None
    if freq_raw:
        freq_obj = DetectionFrequency(
            defects_per_minute=freq_raw.get("defects_per_minute", 0.0),
            defects_per_100_frames=freq_raw.get("defects_per_100_frames", 0.0),
            potholes_per_minute=freq_raw.get("potholes_per_minute", 0.0),
        )

    # Parse Segment Analytics
    segments_raw = job.get("segment_analytics", [])
    segment_objs = []
    if segments_raw:
        for s in segments_raw:
            segment_objs.append(
                VideoSegmentAnalytics(
                    segment_index=s.get("segment_index", 1),
                    start_sec=s.get("start_sec", 0.0),
                    end_sec=s.get("end_sec", 5.0),
                    unique_potholes=s.get("unique_potholes", 0),
                    unique_cracks=s.get("unique_cracks", 0),
                    total_defects=s.get("total_defects", 0),
                    peak_severity=s.get("peak_severity", "None"),
                    defect_ids=s.get("defect_ids", []),
                )
            )

    # Parse Performance Stats
    perf_raw = job.get("performance")
    perf_obj = None
    if perf_raw:
        perf_obj = ProcessingPerformance(
            total_wall_time_ms=perf_raw.get("total_wall_time_ms", 0.0),
            fps_throughput=perf_raw.get("fps_throughput", 0.0),
            total_inference_time_ms=perf_raw.get("total_inference_time_ms", 0.0),
            average_inference_ms_per_frame=perf_raw.get("average_inference_ms_per_frame", 0.0),
            video_io_time_ms=perf_raw.get("video_io_time_ms", 0.0),
            sample_fps=perf_raw.get("sample_fps", 4.0),
            hardware_device=perf_raw.get("hardware_device", "CPU / ONNX"),
        )

    # Parse GPS Telemetry Summary
    gps_raw = job.get("gps_telemetry")
    gps_obj = None
    if gps_raw:
        gps_obj = GPSTelemetrySummary(
            has_gps=gps_raw.get("has_gps", False),
            gps_source=gps_raw.get("gps_source", "NONE"),
            geotagged_defects_count=gps_raw.get("geotagged_defects_count", 0),
            route_points_count=gps_raw.get("route_points_count", 0),
            route_coordinates=gps_raw.get("route_coordinates", []),
        )

    return VideoResultsResponse(
        job_id=job["job_id"],
        user_id=job.get("user_id", ""),
        processing_status="COMPLETED",
        original_filename=job.get("original_filename", ""),
        video_duration=job.get("video_duration", 0.0),
        unique_pothole_count=job.get("unique_potholes", 0),
        unique_cracks_count=job.get("unique_cracks", 0),
        total_unique_defects=job.get("total_defects", len(detection_items)),
        confidence_statistics=ConfidenceStatistics(
            average_confidence=conf_stats.get("average_confidence", 0.0),
            median_confidence=conf_stats.get("median_confidence", 0.0),
            max_confidence=conf_stats.get("max_confidence", 0.0),
            min_confidence=conf_stats.get("min_confidence", 0.0),
            std_dev_confidence=conf_stats.get("std_dev_confidence", 0.0),
            distribution_bins=conf_stats.get("distribution_bins", {}),
        ),
        severity_statistics=SeverityStatistics(
            critical_count=sev_stats.get("critical_count", 0),
            high_count=sev_stats.get("high_count", 0),
            medium_count=sev_stats.get("medium_count", 0),
            low_count=sev_stats.get("low_count", 0),
            overall_condition=sev_stats.get("overall_condition", "Good"),
            pci_score=sev_stats.get("pci_score", 100.0),
            hazardIndex=sev_stats.get("hazard_index", 0.0),
            estimated_patch_tons=sev_stats.get("estimated_patch_tons", 0.0),
            severity_type=sev_stats.get("severity_type", "ESTIMATED_VISUAL_PROXY"),
            is_verified=sev_stats.get("is_verified", False),
            severity_basis=sev_stats.get("severity_basis", "Deterministic Visual Proxy"),
        ),
        detection_details=detection_items,
        annotated_video_url=f"/api/video-detection/annotated-video/{job_id}",
        annotated_image_url=job.get("annotated_image_reference"),
        tracking_algorithm=job.get("tracking_algorithm", "ByteTrack Dual-Stage Association"),
        detection_frequency=freq_obj,
        segment_analytics=segment_objs if segment_objs else None,
        performance=perf_obj,
        gps_telemetry=gps_obj,
        created_at=str(job.get("created_at")) if job.get("created_at") else None,
        completed_at=str(job.get("completed_at")) if job.get("completed_at") else None,
        error=None,
    )


@router.get(
    "/annotated-video/{job_id}",
    summary="Stream or download the generated annotated video",
    description="Streams the annotated MP4 video with HTTP 206 Partial Content range support for browser video playback.",
)
def get_annotated_video(
    job_id: str,
    download: bool = Query(False, description="Set True to force download as file attachment"),
    current_user: Optional[AuthenticatedUser] = Depends(get_optional_user),
):
    job = get_video_job(job_id)
    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Video detection job '{job_id}' not found."
        )

    if job.get("processing_status") != "COMPLETED":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Video processing has not completed yet (current status: {job.get('processing_status')})."
        )

    annotated_filename = f"annotated_{job_id}.mp4"
    annotated_path = settings.OUTPUTS_DIR / annotated_filename

    if not annotated_path.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Annotated video file not found on disk."
        )

    if download:
        return FileResponse(
            path=str(annotated_path),
            media_type="video/mp4",
            filename=annotated_filename,
            content_disposition_type="attachment",
        )
    return FileResponse(
        path=str(annotated_path),
        media_type="video/mp4",
    )


@router.get(
    "/history",
    response_model=VideoHistoryResponse,
    summary="Get authenticated user's previous video detection analyses",
)
def get_video_detection_history(
    limit: int = Query(50, ge=1, le=100, description="Max history records to return"),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    raw_history = list_video_jobs_by_user(current_user.user_id, limit=limit)
    items = []
    for doc in raw_history:
        has_gps_flag = False
        if doc.get("gps_telemetry"):
            has_gps_flag = doc["gps_telemetry"].get("has_gps", False)

        items.append(
            VideoHistoryItem(
                job_id=doc["job_id"],
                original_filename=doc.get("original_filename", "video.mp4"),
                video_duration=doc.get("video_duration", 0.0),
                processing_status=doc.get("processing_status", "UNKNOWN"),
                total_frames=doc.get("total_frames", 0),
                processed_frames=doc.get("processed_frames", 0),
                unique_potholes=doc.get("unique_potholes", 0),
                total_defects=doc.get("total_defects", 0),
                overall_condition=doc.get("severity_statistics", {}).get("overall_condition"),
                pci_score=doc.get("severity_statistics", {}).get("pci_score"),
                has_gps=has_gps_flag,
                annotated_video_url=doc.get("annotated_video_reference"),
                annotated_image_url=doc.get("annotated_image_reference"),
                created_at=str(doc.get("created_at")) if doc.get("created_at") else None,
                completed_at=str(doc.get("completed_at")) if doc.get("completed_at") else None,
            )
        )

    return VideoHistoryResponse(
        total=len(items),
        analyses=items,
    )
