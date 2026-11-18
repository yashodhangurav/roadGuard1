from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field

class BoundingBox(BaseModel):
    """Normalized bounding box coordinates as percentages (0 - 100)"""
    x: float = Field(..., description="Top-left X coordinate percentage (0 - 100)")
    y: float = Field(..., description="Top-left Y coordinate percentage (0 - 100)")
    width: float = Field(..., description="Box width percentage (0 - 100)")
    height: float = Field(..., description="Box height percentage (0 - 100)")
    xyxy: Optional[List[float]] = Field(None, description="Absolute pixel coordinates [x1, y1, x2, y2]")

class DefectDimensions(BaseModel):
    widthCm: float = Field(..., description="Estimated physical defect width in cm")
    heightCm: float = Field(..., description="Estimated physical defect height in cm")
    estimatedDepthMm: Optional[float] = Field(None, description="Image-derived shadow/contrast depth proxy in mm (not true 3D LIDAR depth)")
    areaCm2: float = Field(..., description="Estimated physical surface defect area in cm^2")

class GPSCoordinate(BaseModel):
    latitude: float = Field(..., description="WGS84 decimal latitude")
    longitude: float = Field(..., description="WGS84 decimal longitude")
    elevation: Optional[float] = Field(None, description="Elevation in meters")
    verified: bool = Field(True, description="Whether location is verified by telemetry/EXIF/GPX")
    source: str = Field(..., description="GPX_TRACK | EMBEDDED_METADATA | IN_APP_GEOTAG")

class DetectedDefect(BaseModel):
    id: str
    type: str = Field(..., description="Damage type name (e.g. Pothole, Longitudinal Crack, Alligator Crack)")
    raw_class: str = Field("D40", description="Dataset class code (D00, D10, D20, D40)")
    severity: str = Field(..., description="Calculated severity (Low, Medium, High, Critical)")
    severity_score: float = Field(..., description="Composite deterministic severity score (0 - 100)")
    severity_type: str = Field("ESTIMATED_VISUAL_PROXY", description="ESTIMATED_VISUAL_PROXY | VERIFIED_INSPECTION")
    is_verified: bool = Field(False, description="Whether severity is verified by engineering inspection")
    severity_basis: str = Field(
        "Deterministic Visual Proxy: Area Fraction + Shadow Contrast + Roughness Gradient",
        description="Methodological basis for severity determination"
    )
    confidence: float = Field(..., description="Model detection confidence percentage (0 - 100)")
    box: BoundingBox
    dimensions: DefectDimensions
    urgency: str = Field(..., description="Maintenance urgency (Immediate, Priority (48h), Routine, Monitor)")
    repairMethod: str = Field(..., description="Recommended engineering repair method")
    # Video tracking timeline enhancements
    firstSeenSec: Optional[float] = Field(None, description="Video timestamp in seconds when defect first appeared")
    lastSeenSec: Optional[float] = Field(None, description="Video timestamp in seconds when defect was last visible")
    firstSeenFrame: Optional[int] = Field(None, description="Frame number when defect first appeared")
    lastSeenFrame: Optional[int] = Field(None, description="Frame number when defect was last visible")
    sightingsCount: Optional[int] = Field(None, description="Number of video frames where defect was detected")
    keyframeUrl: Optional[str] = Field(None, description="URL of the annotated keyframe image for this defect")
    coordinates: Optional[GPSCoordinate] = Field(None, description="Verified GPS coordinate if GPX/telemetry is available")

class RoadDamageStats(BaseModel):
    totalDefects: int
    potholesCount: int
    cracksCount: int
    deteriorationCount: int
    criticalCount: int
    overallCondition: str = Field(..., description="Critical, Poor, Fair, Good")
    hazardIndex: float = Field(..., description="Composite hazard index (0 - 100)")
    pciScore: float = Field(..., description="Estimated Pavement Condition Index (0 - 100 ASTM D6433 proxy)")
    estimatedPatchTons: float = Field(..., description="Estimated asphalt patch material requirement in metric tons")
    scanDurationMs: float

class ModelInfo(BaseModel):
    name: str = "YOLOv8s-RoadDamage-Edge"
    version: str = "v1.0.0-verified"
    architecture: str = "YOLOv8s (Ultralytics PyTorch)"
    inferenceTimeMs: float
    supportedClasses: List[str] = [
        "D00 — Longitudinal Crack",
        "D10 — Transverse Crack",
        "D20 — Alligator Crack",
        "D40 — Pothole"
    ]
    unsupportedClasses: List[str] = [
        "CHUNK_HOLE (Untrained in checkpoint)",
        "WATER_FILLED_HOLE (Untrained in checkpoint)"
    ]

class VideoProcessingStats(BaseModel):
    totalFrames: int = Field(..., description="Total frames in the video")
    processedFrames: int = Field(..., description="Number of sampled frames analyzed by YOLO")
    fps: float = Field(..., description="Video frames per second")
    durationSeconds: float = Field(..., description="Total duration of the video in seconds")
    resolution: str = Field(..., description="Video resolution e.g. 1280x720")
    uniquePotholesCount: int = Field(..., description="Number of distinct physical potholes detected")
    uniqueCracksCount: int = Field(0, description="Number of distinct physical cracks detected")
    uniqueDefectsCount: int = Field(..., description="Total unique defects detected")
    averageConfidence: float = Field(..., description="Average confidence score across unique defects")
    processingDurationMs: float = Field(..., description="Time taken to process and annotate the video in ms")
    sampleFps: float = Field(..., description="Configured sampling rate in frames per second")
    annotatedVideoUrl: Optional[str] = Field(None, description="URL of the generated annotated MP4 video")
    # Advanced CV & Analytics enhancements
    trackingAlgorithm: str = Field("ByteTrack Dual-Stage Association", description="Object tracking and duplicate suppression engine")
    severityMethodology: str = Field("Visual Feature Morphology Proxy", description="Distinguishes visual proxy from verified physical civil inspection")
    performanceStats: Optional[Dict[str, Any]] = Field(None, description="Wall time, inference throughput, FPS throughput")
    frequencyStats: Optional[Dict[str, Any]] = Field(None, description="Defects per minute, defects per 100 frames")
    segmentStats: Optional[List[Dict[str, Any]]] = Field(None, description="Segment-by-segment defect density")
    hasGps: bool = Field(False, description="Whether telemetry or GPX track was available")

class DetectionResponse(BaseModel):
    imageId: str
    fileName: str
    imageUrl: str
    annotatedImageUrl: str
    analyzedAt: str
    defects: List[DetectedDefect]
    stats: RoadDamageStats
    backend: str = "Live YOLOv8 API"
    backendEndpoint: str = "/api/detect/image"
    modelInfo: ModelInfo
    # Video-specific fields (optional, None for single images)
    videoUrl: Optional[str] = None
    annotatedVideoUrl: Optional[str] = None
    videoStats: Optional[VideoProcessingStats] = None
