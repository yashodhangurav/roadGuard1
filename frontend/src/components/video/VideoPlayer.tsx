import React, { useRef, useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize2,
  Download,
  Film,
  Sparkles,
} from 'lucide-react';
import { buttonMotion } from '../../styles/motion';
import { resolveMediaUrl } from '../../services/videoDetectionService';

interface VideoPlayerProps {
  rawVideoUrl?: string | null;
  annotatedVideoUrl?: string | null;
  jobId?: string | null;
  originalFilename?: string;
  seekToTimestamp?: number | null;
  onTimeUpdate?: (currentTime: number) => void;
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  rawVideoUrl,
  annotatedVideoUrl,
  originalFilename = 'road_video.mp4',
  seekToTimestamp,
  onTimeUpdate,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(true);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [viewMode, setViewMode] = useState<'annotated' | 'raw'>(
    annotatedVideoUrl ? 'annotated' : 'raw'
  );

  // Update view mode if annotated video becomes ready
  useEffect(() => {
    if (annotatedVideoUrl) {
      setViewMode('annotated');
    }
  }, [annotatedVideoUrl]);

  // Sync seek requests from timeline clicks
  useEffect(() => {
    if (seekToTimestamp !== undefined && seekToTimestamp !== null && videoRef.current) {
      videoRef.current.currentTime = seekToTimestamp;
      if (videoRef.current.paused) {
        videoRef.current.play().catch(() => {});
      }
    }
  }, [seekToTimestamp]);

  const activeSrc = viewMode === 'annotated' && annotatedVideoUrl
    ? resolveMediaUrl(annotatedVideoUrl)
    : rawVideoUrl || '';

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    const ms = Math.floor((secs % 1) * 10);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${ms}`;
  };

  const handlePlayPause = () => {
    if (!videoRef.current) return;
    if (videoRef.current.paused) {
      videoRef.current.play();
    } else {
      videoRef.current.pause();
    }
  };

  const handleTimeUpdate = () => {
    if (!videoRef.current) return;
    const cur = videoRef.current.currentTime;
    setCurrentTime(cur);
    if (onTimeUpdate) onTimeUpdate(cur);
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!videoRef.current) return;
    const target = parseFloat(e.target.value);
    videoRef.current.currentTime = target;
    setCurrentTime(target);
  };

  const toggleMute = () => {
    if (!videoRef.current) return;
    videoRef.current.muted = !isMuted;
    setIsMuted(!isMuted);
  };

  const handleSpeedChange = (speed: number) => {
    if (!videoRef.current) return;
    videoRef.current.playbackRate = speed;
    setPlaybackSpeed(speed);
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  const handleDownload = () => {
    if (!annotatedVideoUrl) return;
    const downloadUrl = `${resolveMediaUrl(annotatedVideoUrl)}?download=true`;
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = `annotated_${originalFilename}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  if (!activeSrc) {
    return (
      <div className="w-full aspect-video rounded-2xl border border-line bg-surface flex flex-col items-center justify-center text-text-3 p-8">
        <Film className="w-10 h-10 mb-3 opacity-40" />
        <p className="text-sm">No video source loaded</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="relative w-full rounded-2xl overflow-hidden border border-line bg-black shadow-2xl group select-none"
    >
      {/* HTML5 Video Element */}
      <video
        ref={videoRef}
        src={activeSrc}
        playsInline
        muted={isMuted}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={() => {
          if (videoRef.current) {
            setDuration(videoRef.current.duration);
            setIsMuted(videoRef.current.muted);
          }
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onClick={handlePlayPause}
        className="w-full h-auto aspect-video object-contain cursor-pointer"
      />

      {/* Top Banner View Switcher & Badges */}
      <div className="absolute top-4 inset-x-4 flex items-center justify-between pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          {annotatedVideoUrl && (
            <div className="bg-surface/85 backdrop-blur-md border border-line rounded-xl p-1 flex items-center gap-1 shadow-lg">
              <button
                type="button"
                onClick={() => setViewMode('annotated')}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
                  viewMode === 'annotated'
                    ? 'bg-amber text-white shadow-sm'
                    : 'text-text-2 hover:text-white'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                <span>AI Annotated</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('raw')}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
                  viewMode === 'raw'
                    ? 'bg-surface-2 text-white border border-line-2'
                    : 'text-text-2 hover:text-white'
                }`}
              >
                <Film className="w-3 h-3" />
                <span>Original Raw</span>
              </button>
            </div>
          )}
        </div>

        {/* Download Annotated Video Button */}
        {annotatedVideoUrl && (
          <motion.button
            type="button"
            {...buttonMotion}
            onClick={handleDownload}
            className="pointer-events-auto px-3.5 py-1.5 rounded-xl bg-surface/85 backdrop-blur-md border border-line hover:border-line-3 text-xs font-medium text-white shadow-lg flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-amber" />
            <span className="hidden sm:inline">Download Annotated MP4</span>
          </motion.button>
        )}
      </div>

      {/* Big Center Play Button Overlay when Paused */}
      {!isPlaying && (
        <div
          onClick={handlePlayPause}
          className="absolute inset-0 flex items-center justify-center bg-black/35 backdrop-blur-[1px] cursor-pointer transition-opacity"
        >
          <motion.div
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="w-16 h-16 rounded-full bg-amber/90 hover:bg-amber text-white flex items-center justify-center shadow-[0_0_30px_rgba(217,119,87,0.5)] transition-all"
          >
            <Play className="w-7 h-7 ml-1" />
          </motion.div>
        </div>
      )}

      {/* Custom Bottom Controls Bar */}
      <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent pt-8 pb-3 px-4 transition-opacity duration-200">
        {/* Scrubber / Progress Slider */}
        <div className="relative mb-3 flex items-center">
          <input
            type="range"
            min={0}
            max={duration || 100}
            step={0.05}
            value={currentTime}
            onChange={handleSeek}
            className="w-full h-1.5 bg-line-2 rounded-lg appearance-none cursor-pointer accent-amber transition-all"
          />
        </div>

        {/* Action Controls Line */}
        <div className="flex items-center justify-between text-xs font-mono text-text">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handlePlayPause}
              className="p-1.5 rounded-lg hover:bg-surface-2 text-white transition-colors"
              title={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={toggleMute}
              className="p-1.5 rounded-lg hover:bg-surface-2 text-text-2 hover:text-white transition-colors"
              title={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <div className="text-text-2 tracking-tight">
              <span className="text-white font-medium">{formatTime(currentTime)}</span>
              <span className="mx-1 text-text-4">/</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Playback Speed Toggles */}
            <div className="hidden sm:flex items-center gap-1 bg-surface-2/80 rounded-lg p-0.5 border border-line">
              {[0.5, 1, 1.5, 2].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => handleSpeedChange(s)}
                  className={`px-1.5 py-0.5 rounded text-[10px] transition-colors ${
                    playbackSpeed === s ? 'bg-amber text-white font-bold' : 'text-text-3 hover:text-white'
                  }`}
                >
                  {s}x
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={toggleFullscreen}
              className="p-1.5 rounded-lg hover:bg-surface-2 text-text-2 hover:text-white transition-colors"
              title="Fullscreen"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
