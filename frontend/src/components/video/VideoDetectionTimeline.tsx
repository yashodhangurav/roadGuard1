import React from 'react';
import { motion } from 'framer-motion';
import {
  Clock,
  Play,
  Wrench,
  MapPin,
  Layers,
} from 'lucide-react';
import {
  VideoDetectionItem,
  VideoSegmentAnalytics,
  resolveMediaUrl,
} from '../../services/videoDetectionService';

interface VideoDetectionTimelineProps {
  defects: VideoDetectionItem[];
  segments?: VideoSegmentAnalytics[] | null;
  onSeekToTimestamp: (timestampSec: number) => void;
  activeTime?: number;
}

export const VideoDetectionTimeline: React.FC<VideoDetectionTimelineProps> = ({
  defects,
  segments,
  onSeekToTimestamp,
  activeTime = 0,
}) => {
  const formatSec = (secs?: number): string => {
    if (secs === undefined || secs === null) return '00:00.0';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    const ms = Math.floor((secs % 1) * 10);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${ms}s`;
  };

  const severityBadges: Record<string, string> = {
    Critical: 'bg-red-500/10 text-red-400 border-red-500/30',
    High: 'bg-orange-500/10 text-orange-400 border-orange-500/30',
    Medium: 'bg-amber/10 text-amber border-amber/30',
    Low: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
  };

  if (!defects || defects.length === 0) {
    return (
      <div className="p-8 rounded-2xl border border-line bg-surface/50 text-center text-text-3 font-mono text-sm">
        No road distresses detected in this survey footage. Road surface appears in pristine condition.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Video Segment Density Overview (if segments exist) */}
      {segments && segments.length > 0 && (
        <div className="p-4 rounded-2xl border border-line bg-surface/70 backdrop-blur-md">
          <div className="flex items-center gap-2 mb-3">
            <Layers className="w-4 h-4 text-amber" />
            <h5 className="text-xs font-mono uppercase tracking-wider text-text-2">
              Video Segment Hazard Density (5s Intervals)
            </h5>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
            {segments.map((seg) => {
              const isSegmentActive = activeTime >= seg.start_sec && activeTime < seg.end_sec;
              return (
                <button
                  key={seg.segment_index}
                  type="button"
                  onClick={() => onSeekToTimestamp(seg.start_sec)}
                  className={`p-2.5 rounded-xl border text-left transition-all ${
                    isSegmentActive
                      ? 'border-amber bg-amber/15 shadow-sm'
                      : seg.total_defects > 0
                      ? 'border-line-2 bg-surface hover:bg-surface-2'
                      : 'border-line bg-surface/40 hover:bg-surface/60 opacity-70'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-mono text-text-3">
                    <span>{seg.start_sec.toFixed(0)}s - {seg.end_sec.toFixed(0)}s</span>
                    {seg.total_defects > 0 && (
                      <span className="w-2 h-2 rounded-full bg-amber" />
                    )}
                  </div>
                  <div className="mt-1 font-mono text-xs font-semibold text-white">
                    {seg.total_defects} {seg.total_defects === 1 ? 'distress' : 'distresses'}
                  </div>
                  {seg.peak_severity !== 'None' && (
                    <div className="text-[10px] font-mono text-text-3 mt-0.5">
                      Peak: <span className="text-amber">{seg.peak_severity}</span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Detection Timeline Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-amber" />
          <h4 className="text-base font-medium text-white">Detection Timeline & ByteTrack Sightings</h4>
        </div>
        <span className="text-xs font-mono text-text-3">
          Click timestamp to jump to video position
        </span>
      </div>

      {/* Detected Defects List */}
      <div className="space-y-3">
        {defects.map((defect) => {
          const isCurrentlyVisible =
            defect.first_seen_sec !== undefined &&
            defect.last_seen_sec !== undefined &&
            activeTime >= defect.first_seen_sec &&
            activeTime <= defect.last_seen_sec;

          const badgeClass = severityBadges[defect.severity] || severityBadges.Medium;

          return (
            <motion.div
              key={defect.id}
              whileHover={{ scale: 1.005 }}
              onClick={() => {
                if (defect.first_seen_sec !== undefined) {
                  onSeekToTimestamp(defect.first_seen_sec);
                }
              }}
              className={`p-4 rounded-xl border transition-all cursor-pointer flex flex-col md:flex-row items-start md:items-center justify-between gap-4 group ${
                isCurrentlyVisible
                  ? 'border-amber bg-amber/10 shadow-[0_0_20px_rgba(217,119,87,0.15)]'
                  : 'border-line bg-surface/60 hover:bg-surface/80 hover:border-line-2'
              }`}
            >
              {/* Left Column: ID, Keyframe Thumbnail, and Defect Info */}
              <div className="flex items-center gap-4 min-w-0">
                {/* Keyframe Snapshot Thumbnail if available */}
                {defect.keyframe_url ? (
                  <div className="w-16 h-16 rounded-lg overflow-hidden border border-line-2 bg-black shrink-0 relative group/thumb">
                    <img
                      src={resolveMediaUrl(defect.keyframe_url)}
                      alt={`Snapshot ${defect.id}`}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/thumb:opacity-100 flex items-center justify-center transition-opacity">
                      <Play className="w-4 h-4 text-white" />
                    </div>
                  </div>
                ) : (
                  <div className="w-12 h-12 rounded-lg bg-surface-2 border border-line flex items-center justify-center text-amber font-mono font-bold text-xs shrink-0">
                    {defect.id}
                  </div>
                )}

                <div className="min-w-0">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="font-mono font-bold text-white text-sm">
                      [{defect.id}]
                    </span>
                    <span className="font-medium text-white text-sm">
                      {defect.type}
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[11px] font-mono border ${badgeClass}`}>
                      {defect.severity}
                    </span>
                    <span className="text-[10px] font-mono text-text-3 px-1.5 py-0.5 rounded bg-surface-2 border border-line">
                      Estimated Proxy
                    </span>
                    <span className="text-xs font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/30">
                      {defect.confidence.toFixed(1)}% conf
                    </span>
                  </div>

                  <div className="flex items-center gap-3 text-xs font-mono text-text-3 mt-1.5 flex-wrap">
                    {defect.dimensions && (
                      <span>
                        Size: {defect.dimensions.widthCm.toFixed(0)}×{defect.dimensions.heightCm.toFixed(0)}cm
                        {defect.dimensions.estimatedDepthMm ? ` · ${defect.dimensions.estimatedDepthMm.toFixed(0)}mm depth` : ''}
                      </span>
                    )}
                    {defect.sightings_count !== undefined && (
                      <>
                        <span>·</span>
                        <span>Tracked across {defect.sightings_count} frames</span>
                      </>
                    )}
                    {/* Verified GPS Tag */}
                    {defect.coordinates && (
                      <>
                        <span>·</span>
                        <span className="flex items-center gap-1 text-emerald-400">
                          <MapPin className="w-3 h-3" />
                          <span>
                            {defect.coordinates.latitude.toFixed(5)}, {defect.coordinates.longitude.toFixed(5)}
                          </span>
                        </span>
                      </>
                    )}
                  </div>

                  {defect.repair_method && (
                    <div className="text-xs text-text-2 mt-1 truncate max-w-md sm:max-w-lg flex items-center gap-1.5">
                      <Wrench className="w-3 h-3 text-amber shrink-0" />
                      <span className="truncate">{defect.repair_method}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Clickable Timestamp Action Pill */}
              <div className="flex items-center gap-3 shrink-0 self-end md:self-center">
                <button
                  type="button"
                  className="px-3.5 py-1.5 rounded-lg bg-surface-2 group-hover:bg-amber group-hover:text-white border border-line group-hover:border-amber text-xs font-mono text-text-2 flex items-center gap-2 transition-all shadow-sm"
                  title="Click to seek video to timestamp"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>{formatSec(defect.first_seen_sec)}</span>
                  {defect.last_seen_sec && (
                    <span className="opacity-75">→ {formatSec(defect.last_seen_sec)}</span>
                  )}
                </button>
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
};
