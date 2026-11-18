import React from 'react';
import {
  ShieldAlert,
  Activity,
  Wrench,
  Percent,
  Cpu,
  MapPin,
  TrendingUp,
  Info,
  Layers,
} from 'lucide-react';
import { VideoResultsResponse } from '../../services/videoDetectionService';

interface VideoAnalyticsCardsProps {
  results: VideoResultsResponse;
}

export const VideoAnalyticsCards: React.FC<VideoAnalyticsCardsProps> = ({ results }) => {
  const {
    unique_pothole_count,
    total_unique_defects,
    confidence_statistics,
    severity_statistics,
    tracking_algorithm,
    detection_frequency,
    performance,
    gps_telemetry,
  } = results;

  const conditionColors: Record<string, { bg: string; text: string; border: string }> = {
    Critical: { bg: 'bg-red-500/10', text: 'text-red-400', border: 'border-red-500/30' },
    Poor: { bg: 'bg-orange-500/10', text: 'text-orange-400', border: 'border-orange-500/30' },
    Fair: { bg: 'bg-amber/10', text: 'text-amber', border: 'border-amber/30' },
    Good: { bg: 'bg-emerald-500/10', text: 'text-emerald-400', border: 'border-emerald-500/30' },
  };

  const condStyle = conditionColors[severity_statistics.overall_condition] || conditionColors.Fair;

  return (
    <div className="space-y-6">
      {/* Tracking Architecture & Severity Disclaimer Banner */}
      <div className="p-4 rounded-2xl border border-line-2 bg-surface/80 backdrop-blur-md flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-amber/10 border border-amber/30 flex items-center justify-center text-amber shrink-0">
            <Layers className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-white">Tracking Engine:</span>
              <span className="px-2 py-0.5 rounded bg-amber/20 text-amber font-mono font-medium">
                {tracking_algorithm || 'ByteTrack Dual-Stage Association'}
              </span>
            </div>
            <p className="text-text-3 text-[11px] mt-0.5">
              Dual-confidence thresholding suppresses repeated counts while salvaging motion-blurred detections.
            </p>
          </div>
        </div>

        {/* Severity Distinction Badge */}
        <div className="flex items-center gap-2 self-start md:self-auto bg-surface-2 px-3 py-1.5 rounded-xl border border-line">
          <Info className="w-3.5 h-3.5 text-text-3 shrink-0" />
          <span className="text-text-2 font-mono text-[11px]">
            Severity: <strong className="text-amber">Estimated (Visual Proxy)</strong>
          </span>
        </div>
      </div>

      {/* 4 Primary Top Metrics Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Unique Potholes Detected */}
        <div className="p-5 rounded-2xl border border-line bg-surface/70 backdrop-blur-md relative overflow-hidden group hover:border-line-2 transition-all">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-mono text-text-3 uppercase tracking-wider">Unique Potholes</span>
            <div className="w-8 h-8 rounded-lg bg-amber/10 border border-amber/30 flex items-center justify-center text-amber">
              <ShieldAlert className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-semibold text-white tracking-tight">
            {unique_pothole_count}
          </div>
          <div className="mt-2 text-xs font-mono text-text-3 flex items-center gap-2">
            <span className="text-amber font-medium">ByteTrack Filtered</span>
            <span>·</span>
            <span>{total_unique_defects} Total Distress</span>
          </div>
        </div>

        {/* Average Model Confidence */}
        <div className="p-5 rounded-2xl border border-line bg-surface/70 backdrop-blur-md relative overflow-hidden group hover:border-line-2 transition-all">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-mono text-text-3 uppercase tracking-wider">Avg Confidence</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Percent className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-semibold text-white tracking-tight">
            {confidence_statistics.average_confidence.toFixed(1)}%
          </div>
          <div className="mt-2 text-xs font-mono text-text-3">
            <span>Median: {(confidence_statistics.median_confidence || confidence_statistics.average_confidence).toFixed(1)}%</span>
            <span className="mx-1.5">·</span>
            <span>Peak: {confidence_statistics.max_confidence.toFixed(1)}%</span>
          </div>
        </div>

        {/* Pavement Condition Index (PCI) */}
        <div className="p-5 rounded-2xl border border-line bg-surface/70 backdrop-blur-md relative overflow-hidden group hover:border-line-2 transition-all">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-mono text-text-3 uppercase tracking-wider">PCI Rating</span>
            <div className={`px-2 py-0.5 rounded text-[11px] font-mono border font-semibold ${condStyle.bg} ${condStyle.text} ${condStyle.border}`}>
              {severity_statistics.overall_condition}
            </div>
          </div>
          <div className="text-3xl font-semibold text-white tracking-tight">
            {severity_statistics.pci_score.toFixed(0)}
            <span className="text-sm font-normal text-text-3 ml-1">/ 100</span>
          </div>
          <div className="mt-2 text-xs font-mono text-text-3">
            ASTM D6433 Standard Proxy
          </div>
        </div>

        {/* Asphalt Patch Requirement */}
        <div className="p-5 rounded-2xl border border-line bg-surface/70 backdrop-blur-md relative overflow-hidden group hover:border-line-2 transition-all">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-mono text-text-3 uppercase tracking-wider">Patch Material</span>
            <div className="w-8 h-8 rounded-lg bg-blue-500/10 border border-blue-500/30 flex items-center justify-center text-blue-400">
              <Wrench className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-semibold text-white tracking-tight">
            {severity_statistics.estimated_patch_tons.toFixed(2)}
            <span className="text-sm font-normal text-text-3 ml-1">Tons</span>
          </div>
          <div className="mt-2 text-xs font-mono text-text-3">
            Estimated Hot-Mix Volume
          </div>
        </div>
      </div>

      {/* Advanced Performance & Telemetry Secondary Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Detection Frequency */}
        <div className="p-4 rounded-2xl border border-line bg-surface/70 backdrop-blur-md flex flex-col justify-between">
          <div className="flex items-center gap-2 mb-2 text-xs font-mono text-text-3">
            <TrendingUp className="w-4 h-4 text-amber" />
            <span className="uppercase tracking-wider">Distress Frequency</span>
          </div>
          <div className="space-y-1">
            <div className="flex justify-between items-center text-sm">
              <span className="text-text-2">Defects / Minute:</span>
              <span className="font-mono text-white font-semibold">
                {detection_frequency?.defects_per_minute ?? 'N/A'}
              </span>
            </div>
            <div className="flex justify-between items-center text-sm">
              <span className="text-text-2">Defects / 100 Frames:</span>
              <span className="font-mono text-white font-semibold">
                {detection_frequency?.defects_per_100_frames ?? 'N/A'}
              </span>
            </div>
          </div>
        </div>

        {/* Processing Performance */}
        <div className="p-4 rounded-2xl border border-line bg-surface/70 backdrop-blur-md flex flex-col justify-between">
          <div className="flex items-center gap-2 mb-2 text-xs font-mono text-text-3">
            <Cpu className="w-4 h-4 text-emerald-400" />
            <span className="uppercase tracking-wider">Hardware Performance</span>
          </div>
          <div className="space-y-1">
            <div className="flex justify-between items-center text-sm">
              <span className="text-text-2">Processing Speed:</span>
              <span className="font-mono text-white font-semibold">
                {performance?.fps_throughput ? `${performance.fps_throughput} FPS` : 'Live Real-time'}
              </span>
            </div>
            <div className="flex justify-between items-center text-sm">
              <span className="text-text-2">Inference Latency:</span>
              <span className="font-mono text-white font-semibold">
                {performance?.average_inference_ms_per_frame ? `${performance.average_inference_ms_per_frame} ms/f` : 'N/A'}
              </span>
            </div>
          </div>
        </div>

        {/* GPS Telemetry Route Status */}
        <div className="p-4 rounded-2xl border border-line bg-surface/70 backdrop-blur-md flex flex-col justify-between">
          <div className="flex items-center gap-2 mb-2 text-xs font-mono text-text-3">
            <MapPin className="w-4 h-4 text-blue-400" />
            <span className="uppercase tracking-wider">GPS Route Telemetry</span>
          </div>
          <div className="space-y-1">
            <div className="flex justify-between items-center text-sm">
              <span className="text-text-2">Telemetry Status:</span>
              <span className={`font-mono font-semibold ${gps_telemetry?.has_gps ? 'text-emerald-400' : 'text-text-3'}`}>
                {gps_telemetry?.has_gps ? `Verified (${gps_telemetry.gps_source})` : 'No Telemetry'}
              </span>
            </div>
            <div className="flex justify-between items-center text-sm">
              <span className="text-text-2">Mapped Defects:</span>
              <span className="font-mono text-white font-semibold">
                {gps_telemetry?.geotagged_defects_count ?? 0}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Severity Breakdown Bar */}
      <div className="p-5 rounded-2xl border border-line bg-surface/70 backdrop-blur-md">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-amber" />
            <h4 className="text-sm font-medium text-white">Distress Severity Breakdown (Morphology Proxy)</h4>
          </div>
          <span className="text-xs font-mono text-text-3">
            {total_unique_defects} verified road anomalies
          </span>
        </div>

        {/* Severity Progress Segments */}
        <div className="w-full h-2.5 rounded-full bg-surface-2 overflow-hidden flex gap-1 p-0.5 border border-line">
          {severity_statistics.critical_count > 0 && (
            <div
              style={{ width: `${(severity_statistics.critical_count / Math.max(1, total_unique_defects)) * 100}%` }}
              className="h-full rounded-sm bg-red-500 transition-all"
              title={`Critical: ${severity_statistics.critical_count}`}
            />
          )}
          {severity_statistics.high_count > 0 && (
            <div
              style={{ width: `${(severity_statistics.high_count / Math.max(1, total_unique_defects)) * 100}%` }}
              className="h-full rounded-sm bg-orange-500 transition-all"
              title={`High: ${severity_statistics.high_count}`}
            />
          )}
          {severity_statistics.medium_count > 0 && (
            <div
              style={{ width: `${(severity_statistics.medium_count / Math.max(1, total_unique_defects)) * 100}%` }}
              className="h-full rounded-sm bg-amber transition-all"
              title={`Medium: ${severity_statistics.medium_count}`}
            />
          )}
          {severity_statistics.low_count > 0 && (
            <div
              style={{ width: `${(severity_statistics.low_count / Math.max(1, total_unique_defects)) * 100}%` }}
              className="h-full rounded-sm bg-emerald-500 transition-all"
              title={`Low: ${severity_statistics.low_count}`}
            />
          )}
        </div>

        {/* Legend Badges */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 text-xs font-mono">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 shrink-0" />
            <span className="text-text-2">Critical:</span>
            <span className="text-white font-semibold">{severity_statistics.critical_count}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-orange-500 shrink-0" />
            <span className="text-text-2">High:</span>
            <span className="text-white font-semibold">{severity_statistics.high_count}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-amber shrink-0" />
            <span className="text-text-2">Medium:</span>
            <span className="text-white font-semibold">{severity_statistics.medium_count}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
            <span className="text-text-2">Low:</span>
            <span className="text-white font-semibold">{severity_statistics.low_count}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
