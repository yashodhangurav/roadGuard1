import React, { useState, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  Upload,
  FileVideo,
  X,
  AlertCircle,
  Clock,
  HardDrive,
  Film,
  Sliders,
  MapPin,
  CheckCircle2,
} from 'lucide-react';
import { buttonMotion } from '../../styles/motion';

interface VideoUploadDropzoneProps {
  onVideoSelected: (file: File, durationSec: number, sampleFps: number) => void;
  isProcessing: boolean;
  selectedFile: File | null;
  onClearFile: () => void;
  selectedGpxFile?: File | null;
  onGpxSelected?: (file: File | null) => void;
}

export const VideoUploadDropzone: React.FC<VideoUploadDropzoneProps> = ({
  onVideoSelected,
  isProcessing,
  selectedFile,
  onClearFile,
  selectedGpxFile,
  onGpxSelected,
}) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [resolution, setResolution] = useState<{ width: number; height: number } | null>(null);
  const [sampleFps, setSampleFps] = useState<number>(4.0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const gpxInputRef = useRef<HTMLInputElement>(null);

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const formatDuration = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const handleFile = (file: File) => {
    setErrorMsg(null);

    // Validate type
    const validExtensions = ['.mp4', '.avi', '.mov', '.mkv', '.webm'];
    const lowerName = file.name.toLowerCase();
    const isSupported = validExtensions.some((ext) => lowerName.endsWith(ext));
    if (!isSupported) {
      setErrorMsg('Unsupported format. Please upload MP4, AVI, MOV, MKV, or WEBM.');
      return;
    }

    // Validate size (100MB max)
    const maxBytes = 100 * 1024 * 1024;
    if (file.size > maxBytes) {
      setErrorMsg(`File exceeds maximum size limit of 100MB (${(file.size / (1024 * 1024)).toFixed(1)}MB).`);
      return;
    }

    // Read duration and resolution using temporary video element
    const tempVideo = document.createElement('video');
    tempVideo.preload = 'metadata';
    const objectUrl = URL.createObjectURL(file);
    tempVideo.src = objectUrl;

    tempVideo.onloadedmetadata = () => {
      URL.revokeObjectURL(objectUrl);
      const vidDuration = tempVideo.duration;
      const vidWidth = tempVideo.videoWidth;
      const vidHeight = tempVideo.videoHeight;

      if (vidDuration > 600) {
        setErrorMsg('Video exceeds the maximum duration limit of 10 minutes.');
        return;
      }

      setDuration(vidDuration);
      setResolution({ width: vidWidth, height: vidHeight });
      onVideoSelected(file, vidDuration, sampleFps);
    };

    tempVideo.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setErrorMsg('Could not read video metadata. The file may be corrupted.');
    };
  };

  const handleGpxFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const gpx = e.target.files[0];
      const lower = gpx.name.toLowerCase();
      if (!lower.endsWith('.gpx') && !lower.endsWith('.xml')) {
        setErrorMsg('Invalid telemetry format. Please upload a .gpx or .xml route file.');
        return;
      }
      if (onGpxSelected) onGpxSelected(gpx);
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (isProcessing) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFile(e.target.files[0]);
    }
  };

  const handleRemove = () => {
    setDuration(null);
    setResolution(null);
    setErrorMsg(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (gpxInputRef.current) gpxInputRef.current.value = '';
    if (onGpxSelected) onGpxSelected(null);
    onClearFile();
  };

  return (
    <div className="w-full">
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/avi,video/quicktime,video/x-matroska,video/webm"
        className="hidden"
        onChange={onFileChange}
        disabled={isProcessing}
      />

      <input
        ref={gpxInputRef}
        type="file"
        accept=".gpx,.xml"
        className="hidden"
        onChange={handleGpxFileChange}
        disabled={isProcessing}
      />

      {/* Dropzone Card */}
      {!selectedFile ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!isProcessing) setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={onDrop}
          onClick={() => !isProcessing && fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-2xl p-8 md:p-12 text-center transition-all cursor-pointer select-none relative overflow-hidden group ${
            isDragOver
              ? 'border-amber bg-amber/10 shadow-[0_0_30px_rgba(217,119,87,0.2)]'
              : 'border-line hover:border-line-3 bg-surface/40 hover:bg-surface/60 backdrop-blur-md'
          } ${isProcessing ? 'opacity-60 cursor-not-allowed' : ''}`}
        >
          {/* Subtle Accent Glow */}
          <div className="absolute top-0 right-0 w-64 h-64 bg-amber/5 rounded-full blur-3xl pointer-events-none group-hover:bg-amber/10 transition-colors" />

          <div className="relative z-10 flex flex-col items-center">
            <div className="w-16 h-16 rounded-2xl bg-surface-2 border border-line-2 flex items-center justify-center text-amber mb-5 shadow-inner group-hover:scale-105 transition-transform duration-300">
              <Upload className="w-7 h-7" />
            </div>

            <h3 className="text-xl font-medium text-white mb-2">
              Drop dashcam or survey video here
            </h3>
            <p className="text-sm text-text-2 max-w-md mb-6">
              Drag and drop road footage, or click to browse files from your local workstation.
            </p>

            <motion.button
              type="button"
              {...buttonMotion}
              className="px-5 py-2.5 rounded-xl bg-surface-2 hover:bg-surface border border-line-2 hover:border-line-3 text-sm font-medium text-white shadow-sm flex items-center gap-2 transition-colors"
            >
              <FileVideo className="w-4 h-4 text-amber" />
              <span>Browse Video Files</span>
            </motion.button>

            {/* Constraints and Format Badges */}
            <div className="mt-8 pt-6 border-t border-line/60 flex flex-wrap justify-center items-center gap-4 text-xs font-mono text-text-3">
              <span className="flex items-center gap-1.5">
                <Film className="w-3.5 h-3.5 text-text-4" />
                MP4, AVI, MOV, MKV, WEBM
              </span>
              <span className="w-1 h-1 rounded-full bg-text-4" />
              <span className="flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-text-4" />
                Max 100 MB
              </span>
              <span className="w-1 h-1 rounded-full bg-text-4" />
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-text-4" />
                Up to 10 Minutes
              </span>
            </div>
          </div>
        </div>
      ) : (
        /* Selected File Card */
        <div className="rounded-2xl border border-line-2 bg-surface/70 backdrop-blur-md p-6 space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-5 border-b border-line">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-xl bg-amber/10 border border-amber/30 flex items-center justify-center text-amber shrink-0">
                <FileVideo className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <div className="text-base font-medium text-white truncate max-w-sm sm:max-w-md">
                  {selectedFile.name}
                </div>
                <div className="flex items-center gap-3 text-xs font-mono text-text-3 mt-1">
                  <span>{formatFileSize(selectedFile.size)}</span>
                  {duration !== null && (
                    <>
                      <span>·</span>
                      <span className="text-text-2">{formatDuration(duration)} duration</span>
                    </>
                  )}
                  {resolution && (
                    <>
                      <span>·</span>
                      <span>{resolution.width}×{resolution.height}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {!isProcessing && (
              <button
                type="button"
                onClick={handleRemove}
                className="px-3 py-1.5 rounded-lg border border-line hover:border-line-3 text-xs text-text-3 hover:text-white transition-colors flex items-center gap-1.5 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Replace Video</span>
              </button>
            )}
          </div>

          {/* Optional GPX Telemetry Route Card */}
          <div className="pt-2 pb-3 border-b border-line/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
              <div>
                <span className="text-white font-medium">GPS Telemetry (Optional):</span>
                <span className="text-text-3 ml-1.5">
                  Attach a GPX track to map verified defect coordinates.
                </span>
              </div>
            </div>

            {selectedGpxFile ? (
              <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/20 px-3 py-1.5 rounded-lg text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span className="font-mono truncate max-w-[180px]">{selectedGpxFile.name}</span>
                {!isProcessing && (
                  <button
                    type="button"
                    onClick={() => onGpxSelected && onGpxSelected(null)}
                    className="hover:text-white ml-1 text-emerald-400"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => gpxInputRef.current?.click()}
                className="px-3 py-1.5 rounded-lg bg-surface-2 hover:bg-surface border border-line hover:border-line-3 text-text-2 hover:text-white transition-colors flex items-center gap-1.5 font-mono"
              >
                <span>+ Attach GPX Track</span>
              </button>
            )}
          </div>

          {/* Sampling Rate Selector */}
          <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-xs text-text-2">
              <Sliders className="w-3.5 h-3.5 text-amber" />
              <span>ByteTrack Sampling Cadence:</span>
            </div>

            <div className="flex items-center gap-2">
              {[
                { label: 'Standard (4 FPS)', value: 4.0 },
                { label: 'High Density (8 FPS)', value: 8.0 },
                { label: 'Full Stream (Max)', value: 15.0 },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isProcessing}
                  onClick={() => {
                    setSampleFps(opt.value);
                    if (duration !== null) onVideoSelected(selectedFile, duration, opt.value);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-all ${
                    sampleFps === opt.value
                      ? 'bg-amber text-white font-semibold shadow-sm'
                      : 'bg-surface-2 text-text-3 hover:text-text border border-line'
                  } ${isProcessing ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Error Message Alert */}
      {errorMsg && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-3 p-3.5 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-300 flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{errorMsg}</span>
        </motion.div>
      )}
    </div>
  );
};
