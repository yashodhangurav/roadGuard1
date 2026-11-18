import React from 'react';
import {
  History,
  FileVideo,
  ExternalLink,
  RotateCcw,
} from 'lucide-react';
import { VideoHistoryItem } from '../../services/videoDetectionService';

interface VideoAnalysisHistoryProps {
  historyItems: VideoHistoryItem[];
  isLoading: boolean;
  onRefresh: () => void;
  onSelectJob: (jobId: string) => void;
  selectedJobId?: string | null;
}

export const VideoAnalysisHistory: React.FC<VideoAnalysisHistoryProps> = ({
  historyItems,
  isLoading,
  onRefresh,
  onSelectJob,
  selectedJobId,
}) => {
  const formatDuration = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const formatDate = (isoString?: string): string => {
    if (!isoString) return 'Just now';
    try {
      const d = new Date(isoString);
      return d.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return isoString;
    }
  };

  return (
    <div className="rounded-2xl border border-line bg-surface/70 backdrop-blur-md p-6">
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-amber" />
          <h3 className="text-base font-medium text-white">Previous Video Analysis Reports</h3>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={isLoading}
          className="p-1.5 rounded-lg border border-line hover:border-line-3 text-text-3 hover:text-white transition-colors"
          title="Refresh History"
        >
          <RotateCcw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-amber' : ''}`} />
        </button>
      </div>

      {isLoading && historyItems.length === 0 ? (
        <div className="py-8 text-center text-xs font-mono text-text-3">
          Loading previous video inspection jobs...
        </div>
      ) : historyItems.length === 0 ? (
        <div className="py-8 text-center text-xs font-mono text-text-3">
          No previous video inspection jobs recorded for this account. Upload a video above to initiate your first survey.
        </div>
      ) : (
        <div className="divide-y divide-line/60">
          {historyItems.map((item) => {
            const isSelected = item.job_id === selectedJobId;
            return (
              <div
                key={item.job_id}
                className={`py-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 transition-colors ${
                  isSelected ? 'bg-amber/5 -mx-4 px-4 rounded-xl' : 'hover:bg-surface-2/40 -mx-4 px-4 rounded-xl'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-surface-2 border border-line flex items-center justify-center text-amber shrink-0">
                    <FileVideo className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-white truncate max-w-xs sm:max-w-sm">
                      {item.original_filename}
                    </div>
                    <div className="flex items-center gap-2 text-xs font-mono text-text-3 mt-0.5">
                      <span>{formatDate(item.created_at)}</span>
                      <span>·</span>
                      <span>{formatDuration(item.video_duration)}</span>
                      <span>·</span>
                      <span className="text-white font-medium">{item.unique_potholes} potholes</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono border uppercase tracking-wider ${
                      item.processing_status === 'COMPLETED'
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                        : item.processing_status === 'FAILED'
                        ? 'bg-red-500/10 text-red-400 border-red-500/30'
                        : 'bg-amber/10 text-amber border-amber/30 animate-pulse'
                    }`}
                  >
                    {item.processing_status}
                  </span>

                  <button
                    type="button"
                    onClick={() => onSelectJob(item.job_id)}
                    className="px-3 py-1.5 rounded-lg bg-surface-2 hover:bg-surface border border-line hover:border-line-3 text-xs font-medium text-white flex items-center gap-1.5 transition-colors"
                  >
                    <span>View Results</span>
                    <ExternalLink className="w-3 h-3 text-amber" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
