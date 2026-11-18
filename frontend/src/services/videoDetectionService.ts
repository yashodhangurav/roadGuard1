/**
 * RoadGuard AI - Video Pothole Detection Service
 * Connects the React frontend to the backend Video Pothole Detection Engine.
 */

import axios, { AxiosProgressEvent } from 'axios';

const API_BASE = (import.meta as any).env?.VITE_API_URL?.replace(/\/api\/detect\/?$/, '') || 'http://localhost:8000';

export interface GPSCoordinate {
  latitude: number;
  longitude: number;
  elevation?: number | null;
  verified: boolean;
  source: string;
}

export interface VideoUploadResponse {
  job_id: string;
  processing_status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  original_filename: string;
  video_duration: number;
  total_frames: number;
  has_gpx?: boolean;
  message: string;
}

export interface VideoStatusResponse {
  job_id: string;
  processing_status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  processed_frames: number;
  total_frames: number;
  progress_percentage: number;
  error?: string | null;
  created_at?: string | null;
  completed_at?: string | null;
}

export interface ConfidenceStatistics {
  average_confidence: number;
  median_confidence?: number;
  max_confidence: number;
  min_confidence: number;
  std_dev_confidence?: number;
  distribution_bins?: Record<string, number>;
}

export interface SeverityStatistics {
  critical_count: number;
  high_count: number;
  medium_count: number;
  low_count: number;
  overall_condition: 'Critical' | 'Poor' | 'Fair' | 'Good';
  pci_score: number;
  hazardIndex?: number;
  estimated_patch_tons: number;
  severity_type?: string;
  is_verified?: boolean;
  severity_basis?: string;
}

export interface VideoDetectionItem {
  id: string;
  type: string;
  raw_class: string;
  severity: 'Critical' | 'High' | 'Medium' | 'Low';
  severity_score: number;
  severity_type?: string;
  is_verified?: boolean;
  severity_basis?: string;
  confidence: number;
  first_seen_sec?: number;
  last_seen_sec?: number;
  first_seen_frame?: number;
  last_seen_frame?: number;
  sightings_count?: number;
  keyframe_url?: string;
  box?: {
    x: number;
    y: number;
    width: number;
    height: number;
    xyxy?: number[];
  };
  dimensions?: {
    widthCm: number;
    heightCm: number;
    estimatedDepthMm?: number;
    areaCm2: number;
  };
  repair_method?: string;
  coordinates?: GPSCoordinate | null;
}

export interface VideoSegmentAnalytics {
  segment_index: number;
  start_sec: number;
  end_sec: number;
  unique_potholes: number;
  unique_cracks: number;
  total_defects: number;
  peak_severity: string;
  defect_ids: string[];
}

export interface DetectionFrequency {
  defects_per_minute: number;
  defects_per_100_frames: number;
  potholes_per_minute: number;
}

export interface ProcessingPerformance {
  total_wall_time_ms: number;
  fps_throughput: number;
  total_inference_time_ms: number;
  average_inference_ms_per_frame: number;
  video_io_time_ms: number;
  sample_fps: number;
  hardware_device: string;
}

export interface GPSTelemetrySummary {
  has_gps: boolean;
  gps_source: string;
  geotagged_defects_count: number;
  route_points_count: number;
  route_coordinates?: number[][];
}

export interface VideoResultsResponse {
  job_id: string;
  user_id: string;
  processing_status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  original_filename: string;
  video_duration: number;
  unique_pothole_count: number;
  unique_cracks_count: number;
  total_unique_defects: number;
  confidence_statistics: ConfidenceStatistics;
  severity_statistics: SeverityStatistics;
  detection_details: VideoDetectionItem[];
  annotated_video_url?: string;
  annotated_image_url?: string;
  tracking_algorithm?: string;
  detection_frequency?: DetectionFrequency | null;
  segment_analytics?: VideoSegmentAnalytics[] | null;
  performance?: ProcessingPerformance | null;
  gps_telemetry?: GPSTelemetrySummary | null;
  created_at?: string;
  completed_at?: string;
  error?: string | null;
}

export interface VideoHistoryItem {
  job_id: string;
  original_filename: string;
  video_duration: number;
  processing_status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  total_frames: number;
  processed_frames: number;
  unique_potholes: number;
  total_defects: number;
  overall_condition?: string;
  pci_score?: number;
  has_gps?: boolean;
  annotated_video_url?: string;
  annotated_image_url?: string;
  created_at?: string;
  completed_at?: string;
}

export interface VideoHistoryResponse {
  total: number;
  analyses: VideoHistoryItem[];
}

export function getAuthToken(): string {
  try {
    const mntToken = localStorage.getItem('roadguard_maintainer_token');
    if (mntToken) return mntToken;

    const citizenRaw = localStorage.getItem('roadguard_citizen_auth');
    if (citizenRaw) {
      const citizen = JSON.parse(citizenRaw);
      if (citizen?.id) return `token_citizen_${citizen.id}`;
    }

    const adminRaw = localStorage.getItem('roadguard_admin_auth');
    if (adminRaw) {
      const admin = JSON.parse(adminRaw);
      if (admin?.id) return `token_admin_${admin.id}`;
    }
  } catch (err) {
    console.debug('Error reading auth token:', err);
  }

  return 'token_citizen_CIT-2026-9041';
}

export function getAuthHeaders(): Record<string, string> {
  const token = getAuthToken();
  return {
    Authorization: `Bearer ${token}`,
  };
}

export function resolveMediaUrl(pathOrUrl?: string): string {
  if (!pathOrUrl) return '';
  if (pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')) {
    return pathOrUrl;
  }
  const cleanPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${API_BASE}${cleanPath}`;
}

export async function uploadVideoForDetection(
  file: File,
  sampleFps: number = 4.0,
  gpxFile?: File | null,
  onProgress?: (percent: number) => void
): Promise<VideoUploadResponse> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('sample_fps', sampleFps.toString());
  if (gpxFile) {
    formData.append('gpx_file', gpxFile);
  }

  const response = await axios.post<VideoUploadResponse>(
    `${API_BASE}/api/video-detection/upload`,
    formData,
    {
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'multipart/form-data',
      },
      onUploadProgress: (progressEvent: AxiosProgressEvent) => {
        if (progressEvent.total && onProgress) {
          const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onProgress(percentCompleted);
        }
      },
    }
  );

  return response.data;
}

export async function fetchVideoJobStatus(jobId: string): Promise<VideoStatusResponse> {
  const response = await axios.get<VideoStatusResponse>(
    `${API_BASE}/api/video-detection/status/${jobId}`,
    {
      headers: getAuthHeaders(),
    }
  );
  return response.data;
}

export async function fetchVideoJobResults(jobId: string): Promise<VideoResultsResponse> {
  const response = await axios.get<VideoResultsResponse>(
    `${API_BASE}/api/video-detection/results/${jobId}`,
    {
      headers: getAuthHeaders(),
    }
  );
  return response.data;
}

export function getAnnotatedVideoUrl(jobId: string, download: boolean = false): string {
  return `${API_BASE}/api/video-detection/annotated-video/${jobId}${download ? '?download=true' : ''}`;
}

export async function fetchVideoHistory(limit: number = 20): Promise<VideoHistoryResponse> {
  const response = await axios.get<VideoHistoryResponse>(
    `${API_BASE}/api/video-detection/history?limit=${limit}`,
    {
      headers: getAuthHeaders(),
    }
  );
  return response.data;
}
