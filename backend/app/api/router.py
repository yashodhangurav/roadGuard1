from fastapi import APIRouter
from app.api.routes import detection, ai, reports, maintainers, video_detection

api_router = APIRouter()
api_router.include_router(detection.router, tags=["Road Damage Detection"])
api_router.include_router(video_detection.router, prefix="/video-detection", tags=["Video Pothole Detection"])
api_router.include_router(reports.router, tags=["Inspection Reports & Statistics"])
api_router.include_router(maintainers.router, tags=["Maintainer Management"])
api_router.include_router(ai.router, tags=["Ollama AI Assistant"])
