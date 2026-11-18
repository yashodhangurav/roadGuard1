import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  Sparkles,
  Cpu,
  Layers,
  ShieldCheck,
  Download,
  Play,
  RotateCcw,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { EASE_SWIFT, buttonMotion } from '../styles/motion';
import { VideoUploadDropzone } from '../components/video/VideoUploadDropzone';
import { VideoPlayer } from '../components/video/VideoPlayer';
import { VideoAnalyticsCards } from '../components/video/VideoAnalyticsCards';
import { VideoDetectionTimeline } from '../components/video/VideoDetectionTimeline';
import { VideoAnalysisHistory } from '../components/video/VideoAnalysisHistory';
import {
  uploadVideoForDetection,
  fetchVideoJobStatus,
  fetchVideoJobResults,
  fetchVideoHistory,
  VideoResultsResponse,
  VideoStatusResponse,
  VideoHistoryItem,
} from '../services/videoDetectionService';

export const VideoDetection: React.FC = () => {
  // Upload and file state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedGpxFile, setSelectedGpxFile] = useState<File | null>(null);
  const [rawPreviewUrl, setRawPreviewUrl] = useState<string | null>(null);
  const [selectedSampleFps, setSelectedSampleFps] = useState<number>(4.0);

  // Active Job and Processing state
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadPercent, setUploadPercent] = useState<number>(0);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [jobStatus, setJobStatus] = useState<VideoStatusResponse | null>(null);
  const [processingError, setProcessingError] = useState<string | null>(null);

  // Final Results state
  const [results, setResults] = useState<VideoResultsResponse | null>(null);
  const [activePlayerTime, setActivePlayerTime] = useState<number>(0);
  const [seekTarget, setSeekTarget] = useState<number | null>(null);

  // History state
  const [historyItems, setHistoryItems] = useState<VideoHistoryItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);

  const pollingRef = useRef<any>(null);

  // Load history on mount
  useEffect(() => {
    loadHistory();
    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current);
    };
  }, []);

  const loadHistory = async () => {
    setIsLoadingHistory(true);
    try {
      const data = await fetchVideoHistory(20);
      setHistoryItems(data.analyses || []);
    } catch (err) {
      console.debug('Failed to load video history:', err);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const handleVideoSelected = (file: File, _durationSec: number, sampleFps: number) => {
    setSelectedFile(file);
    setSelectedSampleFps(sampleFps);
    setProcessingError(null);
    setResults(null);
    setJobStatus(null);
    setActiveJobId(null);

    // Create local object URL for instant preview before upload
    const objectUrl = URL.createObjectURL(file);
    setRawPreviewUrl(objectUrl);
  };

  const handleClearFile = () => {
    if (rawPreviewUrl && rawPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(rawPreviewUrl);
    }
    setSelectedFile(null);
    setSelectedGpxFile(null);
    setRawPreviewUrl(null);
    setResults(null);
    setJobStatus(null);
    setActiveJobId(null);
    setProcessingError(null);
    if (pollingRef.current) clearInterval(pollingRef.current);
  };

  // Start Video Detection Workflow
  const handleStartDetection = async () => {
    if (!selectedFile) return;

    setIsUploading(true);
    setUploadPercent(0);
    setProcessingError(null);
    setResults(null);

    try {
      // 1. Upload video and optional GPX route to backend endpoint
      const uploadRes = await uploadVideoForDetection(
        selectedFile,
        selectedSampleFps,
        selectedGpxFile,
        (percent) => setUploadPercent(percent)
      );

      setIsUploading(false);
      setIsProcessing(true);
      setActiveJobId(uploadRes.job_id);

      // Initial status state
      setJobStatus({
        job_id: uploadRes.job_id,
        processing_status: 'PENDING',
        processed_frames: 0,
        total_frames: uploadRes.total_frames,
        progress_percentage: 0.0,
      });

      // 2. Begin status polling interval
      startPollingStatus(uploadRes.job_id);
    } catch (err: any) {
      setIsUploading(false);
      setIsProcessing(false);
      const msg = err.response?.data?.detail || err.message || 'Failed to start video detection';
      setProcessingError(msg);
    }
  };

  // Polling loop for job progress
  const startPollingStatus = (jobId: string) => {
    if (pollingRef.current) clearInterval(pollingRef.current);

    pollingRef.current = setInterval(async () => {
      try {
        const st = await fetchVideoJobStatus(jobId);
        setJobStatus(st);

        // Check if finished or failed
        if (st.processing_status === 'COMPLETED') {
          if (pollingRef.current) clearInterval(pollingRef.current);
          setIsProcessing(false);

          // Fetch full results
          const res = await fetchVideoJobResults(jobId);
          setResults(res);
          loadHistory(); // refresh history list
        } else if (st.processing_status === 'FAILED') {
          if (pollingRef.current) clearInterval(pollingRef.current);
          setIsProcessing(false);
          setProcessingError(st.error || 'Video detection job failed during inference.');
          loadHistory();
        }
      } catch (pollErr: any) {
        console.debug('Polling error:', pollErr);
      }
    }, 1000);
  };

  // Load a job from history
  const handleSelectHistoryJob = async (jobId: string) => {
    try {
      setActiveJobId(jobId);
      setProcessingError(null);
      const res = await fetchVideoJobResults(jobId);
      setResults(res);

      // Scroll to video analysis section
      window.scrollTo({ top: 380, behavior: 'smooth' });
    } catch (err: any) {
      setProcessingError(`Could not load report for job ${jobId}`);
    }
  };

  return (
    <div className="py-12 md:py-16">
      <div className="wrap">
        {/* Page Header */}
        <div className="max-w-3xl mb-10">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: EASE_SWIFT }}
            className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-amber/40 bg-amber/10 text-xs font-mono text-amber mb-4 shadow-sm"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI Video Processing Engine · Multi-Object Tracking</span>
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease: EASE_SWIFT }}
            className="text-3xl sm:text-5xl font-normal tracking-tight text-white mb-4"
          >
            Video Pothole Detection Studio
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.1, ease: EASE_SWIFT }}
            className="text-base sm:text-lg text-text-2 leading-relaxed"
          >
            Upload dashcam or mobile road survey footage. Our neural tracking pipeline samples frames, performs temporal duplicate suppression to maintain persistent defect IDs, and generates an annotated video with telemetry HUD overlays.
          </motion.p>
        </div>

        {/* Technical Badges Banner */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-10 text-xs font-mono">
          <div className="p-3 rounded-xl border border-line bg-surface/60 backdrop-blur-md flex items-center gap-3">
            <Cpu className="w-4 h-4 text-amber shrink-0" />
            <div>
              <div className="font-semibold text-white">YOLO Dual-Engine</div>
              <div className="text-[10px] text-text-3">Deep Feature Inference</div>
            </div>
          </div>

          <div className="p-3 rounded-xl border border-line bg-surface/60 backdrop-blur-md flex items-center gap-3">
            <Layers className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <div className="font-semibold text-white">Temporal Tracker</div>
              <div className="text-[10px] text-text-3">No Duplicate Counting</div>
            </div>
          </div>

          <div className="p-3 rounded-xl border border-line bg-surface/60 backdrop-blur-md flex items-center gap-3">
            <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" />
            <div>
              <div className="font-semibold text-white">ASTM D6433</div>
              <div className="text-[10px] text-text-3">Pavement Quality Index</div>
            </div>
          </div>

          <div className="p-3 rounded-xl border border-line bg-surface/60 backdrop-blur-md flex items-center gap-3">
            <Download className="w-4 h-4 text-amber shrink-0" />
            <div>
              <div className="font-semibold text-white">Annotated MP4</div>
              <div className="text-[10px] text-text-3">H.264 Video Export</div>
            </div>
          </div>
        </div>

        {/* Video Upload & Dropzone Section */}
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.15, ease: EASE_SWIFT }}
          className="mb-8"
        >
          <VideoUploadDropzone
            onVideoSelected={handleVideoSelected}
            isProcessing={isUploading || isProcessing}
            selectedFile={selectedFile}
            onClearFile={handleClearFile}
            selectedGpxFile={selectedGpxFile}
            onGpxSelected={(gpx) => setSelectedGpxFile(gpx)}
          />
        </motion.div>

        {/* Action Trigger Banner */}
        {selectedFile && !results && !isProcessing && !isUploading && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-8 p-6 rounded-2xl border border-amber/30 bg-amber/5 backdrop-blur-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
          >
            <div>
              <h3 className="text-base font-medium text-white mb-1">
                Ready to analyze footage
              </h3>
              <p className="text-xs text-text-2">
                Click below to start frame sampling, YOLO defect detection, and temporal tracking.
              </p>
            </div>

            <motion.button
              type="button"
              {...buttonMotion}
              onClick={handleStartDetection}
              className="px-6 py-3 rounded-xl bg-amber hover:bg-amber/90 text-white font-medium text-sm shadow-[0_0_25px_rgba(217,119,87,0.35)] flex items-center gap-2.5 transition-all shrink-0"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Start Video Detection</span>
            </motion.button>
          </motion.div>
        )}

        {/* Live Processing Progress Bar */}
        {(isUploading || isProcessing) && (
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            className="mb-8 p-6 rounded-2xl border border-line bg-surface/80 backdrop-blur-md"
          >
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                <Loader2 className="w-5 h-5 text-amber animate-spin shrink-0" />
                <div>
                  <h4 className="text-sm font-medium text-white">
                    {isUploading ? 'Uploading Video Stream...' : 'Analyzing Video Frames with YOLO...'}
                  </h4>
                  <p className="text-xs text-text-3 font-mono mt-0.5">
                    {isUploading
                      ? `${uploadPercent}% transmitted to backend server`
                      : jobStatus
                      ? `Processed ${jobStatus.processed_frames} of ${jobStatus.total_frames} frames (${jobStatus.progress_percentage.toFixed(0)}%)`
                      : 'Sampling frames and matching spatial defect trajectories...'}
                  </p>
                </div>
              </div>

              <div className="text-right">
                <span className="text-xs font-mono px-2.5 py-1 rounded-md bg-amber/10 border border-amber/30 text-amber font-semibold uppercase">
                  {jobStatus?.processing_status || (isUploading ? 'UPLOADING' : 'PROCESSING')}
                </span>
              </div>
            </div>

            {/* Progress Track */}
            <div className="w-full h-2 rounded-full bg-surface-2 overflow-hidden border border-line">
              <motion.div
                className="h-full bg-gradient-to-r from-amber/80 to-amber"
                style={{
                  width: `${
                    isUploading
                      ? uploadPercent
                      : jobStatus?.progress_percentage || 5
                  }%`,
                }}
                transition={{ duration: 0.3 }}
              />
            </div>
          </motion.div>
        )}

        {/* Error Alert Display */}
        {processingError && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-8 p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-red-300 text-sm flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3">
              <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
              <span>{processingError}</span>
            </div>
            <button
              type="button"
              onClick={handleStartDetection}
              className="px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-500/30 text-xs font-medium text-white flex items-center gap-1.5 transition-colors shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </motion.div>
        )}

        {/* Video Player Display (Preview or Completed Annotated Stream) */}
        {(rawPreviewUrl || results?.annotated_video_url) && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: EASE_SWIFT }}
            className="mb-10"
          >
            <VideoPlayer
              rawVideoUrl={rawPreviewUrl}
              annotatedVideoUrl={results?.annotated_video_url}
              jobId={activeJobId}
              originalFilename={results?.original_filename || selectedFile?.name}
              seekToTimestamp={seekTarget}
              onTimeUpdate={(t) => setActivePlayerTime(t)}
            />
          </motion.div>
        )}

        {/* Detailed Analytics & Timeline Section (When Results Available) */}
        {results && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease: EASE_SWIFT }}
            className="space-y-10 mb-12"
          >
            {/* Analytics Dashboard Grid */}
            <VideoAnalyticsCards results={results} />

            {/* Interactive Detection Timeline */}
            <VideoDetectionTimeline
              defects={results.detection_details}
              segments={results.segment_analytics}
              onSeekToTimestamp={(sec) => setSeekTarget(sec)}
              activeTime={activePlayerTime}
            />
          </motion.div>
        )}

        {/* Previous Video History Section */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, delay: 0.25, ease: EASE_SWIFT }}
        >
          <VideoAnalysisHistory
            historyItems={historyItems}
            isLoading={isLoadingHistory}
            onRefresh={loadHistory}
            onSelectJob={handleSelectHistoryJob}
            selectedJobId={activeJobId}
          />
        </motion.div>
      </div>
    </div>
  );
};

export default VideoDetection;
