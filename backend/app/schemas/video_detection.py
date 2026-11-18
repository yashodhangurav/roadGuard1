from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field

class GPSCoordinate(BaseModel):
    latitude: float = Field(..., description="WGS84 decimal latitude")
    longitude: float = Field(..., description="WGS84 decimal longitude")
    elevation: Optional[float] = Field(None, description="Elevation in meters")
    verified: bool = Field(True, description="Whether location is verified by telemetry/EXIF/GPX")
    source: str = Field(..., description="GPX_TRACK | EMBEDDED_METADATA | IN_APP_GEOTAG")

class VideoUploadResponse(BaseModel):
    job_id: str = Field(..., description="Unique processing job identifier")
    processing_status: str = Field("PENDING", description="Initial job status (PENDING, PROCESSING)")
    original_filename: str = Field(..., description="Original video file name")
    video_duration: float = Field(..., description="Video duration in seconds")
    total_frames: int = Field(..., description="Total frames in uploaded video")
    has_gpx: bool = Field(False, description="Whether an optional GPX route was received")
    message: str = Field(..., description="Status message")

class VideoStatusResponse(BaseModel):
    job_id: str = Field(..., description="Unique processing job identifier")
    processing_status: str = Field(..., description="Current status: PENDING | PROCESSING | COMPLETED | FAILED")
    processed_frames: int = Field(..., description="Number of frames processed so far")
    total_frames: int = Field(..., description="Total frames in video")
    progress_percentage: float = Field(..., description="Processing progress from 0.0 to 100.0%")
    error: Optional[str] = Field(None, description="Error message if processing failed")
    created_at: Optional[str] = Field(None, description="ISO timestamp of job submission")
    completed_at: Optional[str] = Field(None, description="ISO timestamp of job completion")

class ConfidenceStatistics(BaseModel):
    average_confidence: float = Field(..., description="Average detection confidence score percentage")
    median_confidence: float = Field(0.0, description="Median detection confidence percentage")
    max_confidence: float = Field(..., description="Peak confidence score observed")
    min_confidence: float = Field(..., description="Lowest confidence score among verified defects")
    std_dev_confidence: float = Field(0.0, description="Standard deviation of confidence scores")
    distribution_bins: Dict[str, int] = Field(
        default_factory=dict,
        description="Confidence histogram bins: e.g. {'0-20%': 0, '20-40%': 0, '40-60%': 2, ...}"
    )

class SeverityStatistics(BaseModel):
    critical_count: int = Field(0, description="Count of critical road hazards")
    high_count: int = Field(0, description="Count of high-severity road hazards")
    medium_count: int = Field(0, description="Count of medium-severity road hazards")
    low_count: int = Field(0, description="Count of low-severity road hazards")
    overall_condition: str = Field("Good", description="Pavement condition: Critical | Poor | Fair | Good")
    pci_score: float = Field(100.0, description="Pavement Condition Index (ASTM D6433 proxy)")
    hazardIndex: Optional[float] = Field(0.0, description="Hazard index score")
    estimated_patch_tons: float = Field(0.0, description="Estimated asphalt repair volume in metric tons")
    severity_type: str = Field(
        "ESTIMATED_VISUAL_PROXY",
        description="Explicitly distinguishes ESTIMATED_VISUAL_PROXY from certified VERIFIED_INSPECTION"
    )
    is_verified: bool = Field(
        False,
        description="False: indicates AI visual proxy estimation pending physical civil inspection"
    )
    severity_basis: str = Field(
        "Deterministic Visual Proxy: Area Fraction + Optical Cavity Shadow Contrast + Surface Roughness Gradient",
        description="Methodological basis for severity determination"
    )

class VideoDetectionItem(BaseModel):
    id: str = Field(..., description="Unique persistent pothole identifier (e.g. POT-01)")
    type: str = Field(..., description="Damage type name (e.g. Pothole, Alligator Crack)")
    raw_class: str = Field("D40", description="Dataset class code")
    severity: str = Field(..., description="Severity category (Critical, High, Medium, Low)")
    severity_score: float = Field(..., description="Composite severity score (0 - 100)")
    severity_type: str = Field("ESTIMATED_VISUAL_PROXY", description="ESTIMATED_VISUAL_PROXY | VERIFIED_INSPECTION")
    is_verified: bool = Field(False, description="Whether severity is certified by engineering inspection")
    severity_basis: str = Field("Visual Feature Morphology Proxy", description="Estimation methodology")
    confidence: float = Field(..., description="Peak detection confidence percentage")
    first_seen_sec: Optional[float] = Field(None, description="Timestamp in seconds when defect first appeared")
    last_seen_sec: Optional[float] = Field(None, description="Timestamp in seconds when defect was last visible")
    first_seen_frame: Optional[int] = Field(None, description="Frame index where defect first appeared")
    last_seen_frame: Optional[int] = Field(None, description="Frame index where defect was last seen")
    sightings_count: Optional[int] = Field(None, description="Total video frames where defect was detected")
    keyframe_url: Optional[str] = Field(None, description="URL of the defect keyframe snapshot")
    box: Optional[Dict[str, Any]] = Field(None, description="Bounding box details")
    dimensions: Optional[Dict[str, Any]] = Field(None, description="Physical dimensions estimation in cm/mm")
    repair_method: Optional[str] = Field(None, description="Recommended engineering repair method")
    coordinates: Optional[GPSCoordinate] = Field(None, description="Verified GPS coordinate if GPX/telemetry is available")

class VideoSegmentAnalytics(BaseModel):
    segment_index: int = Field(..., description="Sequential segment index (1, 2, ...)")
    start_sec: float = Field(..., description="Segment start time in seconds")
    end_sec: float = Field(..., description="Segment end time in seconds")
    unique_potholes: int = Field(0, description="Unique potholes first detected in this interval")
    unique_cracks: int = Field(0, description="Unique cracks first detected in this interval")
    total_defects: int = Field(0, description="Total defects first detected in this interval")
    peak_severity: str = Field("None", description="Highest severity observed in segment")
    defect_ids: List[str] = Field(default_factory=list, description="IDs of defects appearing in this segment")

class DetectionFrequency(BaseModel):
    defects_per_minute: float = Field(..., description="Rate of defect occurrences per minute of video")
    defects_per_100_frames: float = Field(..., description="Rate of defect occurrences per 100 video frames")
    potholes_per_minute: float = Field(..., description="Rate of pothole occurrences per minute of video")

class ProcessingPerformance(BaseModel):
    total_wall_time_ms: float = Field(..., description="Total processing wall-clock time in ms")
    fps_throughput: float = Field(..., description="Effective processing throughput in frames per second")
    total_inference_time_ms: float = Field(..., description="Time spent on YOLO inference in ms")
    average_inference_ms_per_frame: float = Field(..., description="Average inference latency per frame in ms")
    video_io_time_ms: float = Field(..., description="Time spent reading/writing video frames in ms")
    sample_fps: float = Field(..., description="Effective sampling rate in FPS")
    hardware_device: str = Field("CPU / PyTorch / ONNX", description="Hardware acceleration backend used")

class GPSTelemetrySummary(BaseModel):
    has_gps: bool = Field(False, description="Whether verified GPS route or metadata is present")
    gps_source: str = Field("NONE", description="GPX_TRACK | EMBEDDED_METADATA | NONE")
    geotagged_defects_count: int = Field(0, description="Number of defects successfully mapped to GPS coordinates")
    route_points_count: int = Field(0, description="Total GPS route track points")
    route_coordinates: List[List[float]] = Field(
        default_factory=list,
        description="Array of [lat, lon] coordinates along the survey route"
    )

class VideoResultsResponse(BaseModel):
    job_id: str
    user_id: str
    processing_status: str
    original_filename: str
    video_duration: float
    unique_pothole_count: int
    unique_cracks_count: int
    total_unique_defects: int
    confidence_statistics: ConfidenceStatistics
    severity_statistics: SeverityStatistics
    detection_details: List[VideoDetectionItem]
    annotated_video_url: Optional[str] = None
    annotated_image_url: Optional[str] = None
    # Advanced CV enhancements
    tracking_algorithm: str = Field("ByteTrack Dual-Stage Association", description="Object tracker employed")
    detection_frequency: Optional[DetectionFrequency] = None
    segment_analytics: Optional[List[VideoSegmentAnalytics]] = None
    performance: Optional[ProcessingPerformance] = None
    gps_telemetry: Optional[GPSTelemetrySummary] = None
    created_at: Optional[str] = None
    completed_at: Optional[str] = None
    error: Optional[str] = None

class VideoHistoryItem(BaseModel):
    job_id: str
    original_filename: str
    video_duration: float
    processing_status: str
    total_frames: int
    processed_frames: int
    unique_potholes: int
    total_defects: int
    overall_condition: Optional[str] = None
    pci_score: Optional[float] = None
    has_gps: bool = False
    annotated_video_url: Optional[str] = None
    annotated_image_url: Optional[str] = None
    created_at: Optional[str] = None
    completed_at: Optional[str] = None

class VideoHistoryResponse(BaseModel):
    total: int
    analyses: List[VideoHistoryItem]
