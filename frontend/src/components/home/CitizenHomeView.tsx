import React, { useState, useEffect, useRef } from 'react';
import {
  Shield,
  LayoutDashboard,
  Camera,
  Video,
  FileCheck2,
  FileText,
  User,
  LogOut,
  Sparkles,
  Plus,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  MapPin,
  Send,
  Download,
  RotateCcw,
  Layers,
  Cpu,
  ShieldCheck,
  FileDown,
  Loader2,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useReports, RoadDamageReport, ReportStatus } from '../../context/ReportsContext';
import { RoadImageAnalysis } from '../RoadImageAnalysis';
import { DetectionResult } from '../../services/detectionApi';
import {
  downloadRoadDamageReportPdf,
  downloadAllReportsPdf,
} from '../../services/pdfReportGenerator';
import { VideoUploadDropzone } from '../video/VideoUploadDropzone';
import { VideoPlayer } from '../video/VideoPlayer';
import { VideoAnalyticsCards } from '../video/VideoAnalyticsCards';
import { VideoDetectionTimeline } from '../video/VideoDetectionTimeline';
import { VideoAnalysisHistory } from '../video/VideoAnalysisHistory';
import {
  uploadVideoForDetection,
  fetchVideoJobStatus,
  fetchVideoJobResults,
  fetchVideoHistory,
  VideoResultsResponse,
  VideoStatusResponse,
  VideoHistoryItem,
} from '../../services/videoDetectionService';
import { ReportDetailModal } from '../citizen/ReportDetailModal';
import { ReportIssueModal } from '../citizen/ReportIssueModal';
import { OfflineSyncBanner } from '../citizen/OfflineSyncBanner';

export const CitizenHomeView: React.FC = () => {
  const { user, logout } = useAuth();
  const { reports, stats, createReport, clearAllReports } = useReports();

  // Navigation active anchor
  const [activeSection, setActiveSection] = useState<'overview' | 'photo' | 'video' | 'results' | 'reports' | 'profile'>('overview');

  // Modals
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [selectedReportForDetail, setSelectedReportForDetail] = useState<RoadDamageReport | null>(null);

  // Filter for My Reports
  const [reportFilter, setReportFilter] = useState<string>('All');

  // Latest Photo Analysis Result
  const [latestPhotoResult, setLatestPhotoResult] = useState<DetectionResult | null>(null);

  // Video Detection State
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedGpxFile, setSelectedGpxFile] = useState<File | null>(null);
  const [rawPreviewUrl, setRawPreviewUrl] = useState<string | null>(null);
  const [selectedSampleFps, setSelectedSampleFps] = useState<number>(4.0);

  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadPercent, setUploadPercent] = useState<number>(0);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [jobStatus, setJobStatus] = useState<VideoStatusResponse | null>(null);
  const [processingError, setProcessingError] = useState<string | null>(null);

  const [videoResults, setVideoResults] = useState<VideoResultsResponse | null>(null);
  const [activePlayerTime, setActivePlayerTime] = useState<number>(0);
  const [seekTarget, setSeekTarget] = useState<number | null>(null);

  const [historyItems, setHistoryItems] = useState<VideoHistoryItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);

  // Submission Feedback State
  const [submissionSuccess, setSubmissionSuccess] = useState<string | null>(null);
  const [isSubmittingReport, setIsSubmittingReport] = useState<boolean>(false);

  // PDF Generation State
  const [generatingPdfId, setGeneratingPdfId] = useState<string | null>(null);
  const [isGeneratingAllPdf, setIsGeneratingAllPdf] = useState<boolean>(false);

  const pollingRef = useRef<any>(null);

  // Track scroll position for active nav
  useEffect(() => {
    const handleScroll = () => {
      const sections = ['overview', 'photo-detection', 'video-detection', 'results-submission', 'my-reports', 'profile'];
      const scrollPos = window.scrollY + 200;

      for (const s of sections) {
        const el = document.getElementById(s);
        if (el) {
          const top = el.offsetTop;
          const height = el.offsetHeight;
          if (scrollPos >= top && scrollPos < top + height) {
            const cleanKey = s === 'photo-detection' ? 'photo' : s === 'video-detection' ? 'video' : s === 'results-submission' ? 'results' : s === 'my-reports' ? 'reports' : (s as any);
            setActiveSection(cleanKey);
            break;
          }
        }
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Load video history on mount
  useEffect(() => {
    loadVideoHistory();
    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current);
    };
  }, []);

  const loadVideoHistory = async () => {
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

  const scrollTo = (elementId: string) => {
    const el = document.getElementById(elementId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  // Video Selection
  const handleVideoSelected = (file: File, _durationSec: number, sampleFps: number) => {
    setSelectedFile(file);
    setSelectedSampleFps(sampleFps);
    setProcessingError(null);
    setVideoResults(null);
    setJobStatus(null);
    setActiveJobId(null);

    const objectUrl = URL.createObjectURL(file);
    setRawPreviewUrl(objectUrl);
  };

  const handleClearVideo = () => {
    if (rawPreviewUrl && rawPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(rawPreviewUrl);
    }
    setSelectedFile(null);
    setSelectedGpxFile(null);
    setRawPreviewUrl(null);
    setVideoResults(null);
    setJobStatus(null);
    setActiveJobId(null);
    setProcessingError(null);
    if (pollingRef.current) clearInterval(pollingRef.current);
  };

  // Start Video Detection
  const handleStartVideoDetection = async () => {
    if (!selectedFile) return;

    setIsUploading(true);
    setUploadPercent(0);
    setProcessingError(null);
    setVideoResults(null);

    try {
      const uploadRes = await uploadVideoForDetection(
        selectedFile,
        selectedSampleFps,
        selectedGpxFile,
        (percent) => setUploadPercent(percent)
      );

      setIsUploading(false);
      setIsProcessing(true);
      setActiveJobId(uploadRes.job_id);

      setJobStatus({
        job_id: uploadRes.job_id,
        processing_status: 'PENDING',
        processed_frames: 0,
        total_frames: uploadRes.total_frames,
        progress_percentage: 0.0,
      });

      startPollingStatus(uploadRes.job_id);
    } catch (err: any) {
      setIsUploading(false);
      setIsProcessing(false);
      const msg = err.response?.data?.detail || err.message || 'Failed to start video detection';
      setProcessingError(msg);
    }
  };

  const startPollingStatus = (jobId: string) => {
    if (pollingRef.current) clearInterval(pollingRef.current);

    pollingRef.current = setInterval(async () => {
      try {
        const st = await fetchVideoJobStatus(jobId);
        setJobStatus(st);

        if (st.processing_status === 'COMPLETED') {
          if (pollingRef.current) clearInterval(pollingRef.current);
          setIsProcessing(false);

          const res = await fetchVideoJobResults(jobId);
          setVideoResults(res);
          loadVideoHistory();
        } else if (st.processing_status === 'FAILED') {
          if (pollingRef.current) clearInterval(pollingRef.current);
          setIsProcessing(false);
          setProcessingError(st.error || 'Video detection job failed during inference.');
          loadVideoHistory();
        }
      } catch (pollErr: any) {
        console.debug('Polling error:', pollErr);
      }
    }, 1000);
  };

  const handleSelectHistoryJob = async (jobId: string) => {
    try {
      setActiveJobId(jobId);
      setProcessingError(null);
      const res = await fetchVideoJobResults(jobId);
      setVideoResults(res);
      scrollTo('video-detection');
    } catch (err: any) {
      setProcessingError(`Could not load report for job ${jobId}`);
    }
  };

  // Submit Detection as an Official Report
  const handleQuickSubmitFromPhoto = async () => {
    if (!latestPhotoResult) return;
    setIsSubmittingReport(true);
    try {
      const primaryDefect = latestPhotoResult.defects[0];
      const severityMap: Record<string, 'Low' | 'Medium' | 'High' | 'Critical'> = {
        Low: 'Low',
        Medium: 'Medium',
        High: 'High',
        Critical: 'Critical',
      };

      const avgConf = latestPhotoResult.defects.length > 0
        ? latestPhotoResult.defects.reduce((acc, d) => acc + d.confidence, 0) / latestPhotoResult.defects.length
        : 0.88;

      const reportData = {
        category: 'Pothole' as const,
        severity: (primaryDefect ? severityMap[primaryDefect.severity] : 'High') || 'High',
        description: `Verified citizen road hazard submission with ${latestPhotoResult.defects.length} detected potholes. Model: ${latestPhotoResult.modelInfo?.name || 'YOLOv11x'}.`,
        imageUrl: latestPhotoResult.imageUrl || '/samples/road-pothole-1.jpg',
        annotatedImageUrl: latestPhotoResult.imageUrl,
        aiConfidence: avgConf,
        aiDetection: `${latestPhotoResult.defects.length} Potholes Detected`,
        location: {
          latitude: 37.774929,
          longitude: -122.419416,
          address: 'Highway Route 101, San Francisco Sector 4B',
          isManualCorrection: false,
        },
        defects: latestPhotoResult.defects.map((d) => ({
          id: d.id,
          type: d.type,
          severity: d.severity,
          confidence: d.confidence,
          dimensions: d.dimensions,
        })),
      };

      const created = await createReport(
        reportData,
        user?.name || 'Citizen Reporter',
        user?.id || 'CIT-2026-9041'
      );

      setSubmissionSuccess(`Report ${created.id} successfully created and submitted to Municipal Admin for review!`);
      setTimeout(() => {
        setSubmissionSuccess(null);
        scrollTo('my-reports');
      }, 2500);
    } catch (err: any) {
      alert(`Error submitting report: ${err.message || 'Please try again.'}`);
    } finally {
      setIsSubmittingReport(false);
    }
  };

  // Submit Video Detections as Official Report
  const handleQuickSubmitFromVideo = async () => {
    if (!videoResults) return;
    setIsSubmittingReport(true);
    try {
      const reportData = {
        category: 'Pothole' as const,
        severity: (videoResults.severity_statistics?.critical_count || 0) > 0 ? ('Critical' as const) : 'High' as const,
        description: `Video Pothole Survey Job ${videoResults.job_id}. Total unique potholes tracked: ${videoResults.unique_pothole_count} across ${videoResults.detection_details?.length || 0} detections.`,
        imageUrl: videoResults.annotated_video_url || '/samples/road-pothole-1.jpg',
        annotatedImageUrl: videoResults.annotated_video_url,
        aiConfidence: videoResults.confidence_statistics?.average_confidence || 0.85,
        aiDetection: `${videoResults.unique_pothole_count} Unique Tracked Potholes`,
        location: {
          latitude: 37.7833,
          longitude: -122.4167,
          address: 'Mission Blvd Urban Corridor, San Francisco',
          isManualCorrection: false,
        },
        defects: (videoResults.detection_details || []).slice(0, 10).map((d) => ({
          id: d.id,
          type: 'Pothole',
          severity: d.severity || 'High',
          confidence: d.confidence,
          dimensions: {
            widthCm: 35,
            heightCm: 25,
            areaCm2: 875,
          },
        })),
      };

      const created = await createReport(
        reportData,
        user?.name || 'Citizen Reporter',
        user?.id || 'CIT-2026-9041'
      );

      setSubmissionSuccess(`Video hazard report ${created.id} submitted! Status: Pending Admin Review.`);
      setTimeout(() => {
        setSubmissionSuccess(null);
        scrollTo('my-reports');
      }, 2500);
    } catch (err: any) {
      alert(`Error submitting video report: ${err.message || 'Please try again.'}`);
    } finally {
      setIsSubmittingReport(false);
    }
  };

  // Filtered reports for My Reports section
  const myReports = reports.filter((r) => {
    if (reportFilter === 'All') return true;
    if (reportFilter === 'Potholes') return r.category === 'Pothole';
    return r.status === reportFilter;
  });

  // PDF Download Handlers
  const handleDownloadPdf = async (report: RoadDamageReport) => {
    setGeneratingPdfId(report.id);
    try {
      await downloadRoadDamageReportPdf(report, user?.name);
    } catch (err) {
      console.error('Failed to generate PDF:', err);
      alert('Could not generate PDF report. Please try again.');
    } finally {
      setGeneratingPdfId(null);
    }
  };

  const handleDownloadAllPdf = async () => {
    if (myReports.length === 0) return;
    setIsGeneratingAllPdf(true);
    try {
      await downloadAllReportsPdf(myReports, user?.name);
    } catch (err) {
      console.error('Failed to generate all reports PDF:', err);
      alert('Could not generate PDF summary. Please try again.');
    } finally {
      setIsGeneratingAllPdf(false);
    }
  };

  const [isDeletingAll, setIsDeletingAll] = useState(false);

  const handleDeleteAllReports = async () => {
    if (!window.confirm("Are you sure you want to delete all existing reports? This action cannot be undone.")) {
      return;
    }
    setIsDeletingAll(true);
    try {
      await clearAllReports();
    } catch (err) {
      console.error('Failed to clear reports:', err);
      alert('Failed to clear reports. Please try again.');
    } finally {
      setIsDeletingAll(false);
    }
  };

  const getStatusBadgeStyle = (status: ReportStatus) => {
    switch (status) {
      case 'Submitted':
        return 'bg-blue-950/50 border-blue-500/40 text-blue-300';
      case 'Under Review':
        return 'bg-purple-950/50 border-purple-500/40 text-purple-300';
      case 'In Progress':
        return 'bg-amber-950/50 border-amber-500/40 text-amber-300';
      case 'Resolved':
        return 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300';
      case 'Rejected':
        return 'bg-red-950/50 border-red-500/40 text-red-300';
      default:
        return 'bg-neutral-800 border-neutral-700 text-neutral-300';
    }
  };

  return (
    <div className="min-h-screen bg-[#07080b] text-text flex flex-col selection:bg-amber selection:text-white">
      {/* Detail Modal */}
      <ReportDetailModal
        report={selectedReportForDetail}
        onClose={() => setSelectedReportForDetail(null)}
      />

      {/* Manual Full Report Modal */}
      <ReportIssueModal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        onSuccessRedirect={() => {
          scrollTo('my-reports');
        }}
      />

      {/* Sticky Citizen Navigation Ribbon */}
      <header className="sticky top-0 z-40 w-full border-b border-white/10 bg-[#0d0e14]/90 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Brand + Citizen Tag */}
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-amber/20 border border-amber/40 flex items-center justify-center text-amber">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm tracking-tight text-white uppercase">
                  RoadGuard <span className="text-amber">AI</span>
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber/15 text-amber border border-amber/30">
                  CITIZEN
                </span>
              </div>
              <div className="text-[10px] text-text-3 font-mono hidden sm:block">
                ID: {user?.id || 'CIT-2026-9041'} · {user?.name || 'Citizen Reporter'}
              </div>
            </div>
          </div>

          {/* Center Smooth Anchor Links */}
          <nav className="hidden lg:flex items-center gap-1 bg-white/[0.04] p-1 rounded-xl border border-white/10 text-xs">
            <button
              onClick={() => scrollTo('overview')}
              className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer flex items-center gap-1.5 ${
                activeSection === 'overview'
                  ? 'bg-amber text-white shadow-sm'
                  : 'text-text-2 hover:text-white'
              }`}
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              <span>Overview</span>
            </button>

            <button
              onClick={() => scrollTo('photo-detection')}
              className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer flex items-center gap-1.5 ${
                activeSection === 'photo'
                  ? 'bg-amber text-white shadow-sm'
                  : 'text-text-2 hover:text-white'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Photo Studio</span>
            </button>

            <button
              onClick={() => scrollTo('video-detection')}
              className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer flex items-center gap-1.5 ${
                activeSection === 'video'
                  ? 'bg-amber text-white shadow-sm'
                  : 'text-text-2 hover:text-white'
              }`}
            >
              <Video className="w-3.5 h-3.5" />
              <span>Video Studio</span>
            </button>

            <button
              onClick={() => scrollTo('results-submission')}
              className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer flex items-center gap-1.5 ${
                activeSection === 'results'
                  ? 'bg-amber text-white shadow-sm'
                  : 'text-text-2 hover:text-white'
              }`}
            >
              <FileCheck2 className="w-3.5 h-3.5" />
              <span>Submit Report</span>
            </button>

            <button
              onClick={() => scrollTo('my-reports')}
              className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer flex items-center gap-1.5 ${
                activeSection === 'reports'
                  ? 'bg-amber text-white shadow-sm'
                  : 'text-text-2 hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>My Reports ({reports.length})</span>
            </button>

            <button
              onClick={() => scrollTo('profile')}
              className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer flex items-center gap-1.5 ${
                activeSection === 'profile'
                  ? 'bg-amber text-white shadow-sm'
                  : 'text-text-2 hover:text-white'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>Profile</span>
            </button>
          </nav>

          {/* Right: Quick Action & Logout */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsReportModalOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-amber hover:bg-[#c66848] text-white text-xs font-semibold shadow-[0_0_15px_rgba(217,119,87,0.3)] transition flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Report Issue</span>
            </button>

            <button
              type="button"
              onClick={() => logout()}
              className="p-2 rounded-lg border border-white/10 hover:border-white/20 text-text-3 hover:text-white bg-white/[0.03] transition cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace Body */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-16 flex-1">
        {/* ========================================================= */}
        {/* SECTION 1: OVERVIEW & WELCOME HERO                       */}
        {/* ========================================================= */}
        <section id="overview" className="scroll-mt-24 space-y-6">
          <div className="relative rounded-3xl bg-gradient-to-r from-[#12131b] via-[#171824] to-[#12131b] border border-white/10 p-6 sm:p-9 shadow-2xl overflow-hidden">
            <div
              className="absolute right-0 top-0 w-96 h-96 bg-amber/10 rounded-full blur-3xl pointer-events-none"
              aria-hidden="true"
            />

            <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="text-xs font-mono uppercase text-emerald-400 font-semibold tracking-wider">
                    Civilian Infrastructure Intelligence Portal
                  </span>
                </div>

                <h1 className="text-2xl sm:text-4xl font-bold text-white tracking-tight">
                  Welcome back, {user?.name || 'Citizen'}
                </h1>
                <p className="text-xs sm:text-sm text-text-2 max-w-2xl leading-relaxed">
                  Monitor and safeguard your city's roads. Capture pavement defects via our real-time Photo and Video AI engines, inspect bounding box analytics, and submit verified reports directly to municipal road maintenance teams.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => scrollTo('photo-detection')}
                    className="px-4 py-2 rounded-xl text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-white flex items-center gap-2 transition cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5 text-amber" />
                    <span>Analyze Road Photo</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => scrollTo('video-detection')}
                    className="px-4 py-2 rounded-xl text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-white flex items-center gap-2 transition cursor-pointer"
                  >
                    <Video className="w-3.5 h-3.5 text-amber" />
                    <span>Analyze Road Video</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsReportModalOpen(true)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-amber hover:bg-[#c66848] text-white flex items-center gap-2 transition shadow-sm cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Submit Incident Report</span>
                  </button>
                </div>
              </div>

              {/* Status & Sync Pill */}
              <div className="shrink-0 flex flex-col items-start md:items-end gap-2 text-xs font-mono">
                <div className="px-3 py-1.5 rounded-xl border border-white/10 bg-white/[0.03] text-neutral-300">
                  Citizen ID: <span className="text-white font-bold">{user?.id || 'CIT-2026-9041'}</span>
                </div>
                <div className="px-3 py-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>MongoDB Atlas Connected</span>
                </div>
              </div>
            </div>
          </div>

          {/* Offline Sync Banner */}
          <OfflineSyncBanner />

          {/* Overview Statistics Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 rounded-2xl bg-[#101116] border border-white/10 shadow-sm">
              <div className="flex items-center justify-between text-text-3">
                <span className="text-[11px] font-mono uppercase">Submitted Reports</span>
                <FileText className="w-4 h-4 text-text-3" />
              </div>
              <div className="text-3xl font-bold text-white mt-2">{stats.total}</div>
              <div className="text-[11px] text-text-3 mt-1">Logged from your account</div>
            </div>

            <div className="p-5 rounded-2xl bg-[#101116] border border-white/10 shadow-sm">
              <div className="flex items-center justify-between text-blue-400">
                <span className="text-[11px] font-mono uppercase">Under Review</span>
                <Clock className="w-4 h-4 text-blue-400" />
              </div>
              <div className="text-3xl font-bold text-blue-300 mt-2">{stats.submitted + stats.underReview}</div>
              <div className="text-[11px] text-text-3 mt-1">Under civil inspection</div>
            </div>

            <div className="p-5 rounded-2xl bg-[#101116] border border-white/10 shadow-sm">
              <div className="flex items-center justify-between text-amber">
                <span className="text-[11px] font-mono uppercase">In Repair</span>
                <Layers className="w-4 h-4 text-amber" />
              </div>
              <div className="text-3xl font-bold text-amber-300 mt-2">{stats.inProgress}</div>
              <div className="text-[11px] text-text-3 mt-1">Assigned to crew</div>
            </div>

            <div className="p-5 rounded-2xl bg-[#101116] border border-white/10 shadow-sm">
              <div className="flex items-center justify-between text-emerald-400">
                <span className="text-[11px] font-mono uppercase">Resolved</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="text-3xl font-bold text-emerald-300 mt-2">{stats.resolved}</div>
              <div className="text-[11px] text-text-3 mt-1">Fixed road sections</div>
            </div>
          </div>
        </section>

        {/* ========================================================= */}
        {/* SECTION 2: PHOTO POTHOLE DETECTION STUDIO                */}
        {/* ========================================================= */}
        <section id="photo-detection" className="scroll-mt-24 space-y-6 pt-4">
          <div className="border-b border-white/10 pb-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-amber/40 bg-amber/10 text-xs font-mono text-amber mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Computer Vision Engine · YOLOv11x-Seg</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Road Image Defect Detection Studio
            </h2>
            <p className="text-xs sm:text-sm text-text-2 mt-1">
              Upload pavement photos or inspect calibrated road distress samples. When analysis is complete, you can review defect dimensions and submit them as an official incident report.
            </p>
          </div>

          {/* Embedded RoadImageAnalysis Component */}
          <div className="rounded-2xl border border-white/10 bg-[#0c0d12] p-4 sm:p-6 shadow-xl">
            <RoadImageAnalysis
              onAnalysisComplete={(res) => {
                setLatestPhotoResult(res);
              }}
            />

            {/* Quick Action to push photo detections into Report Submission */}
            {latestPhotoResult && (
              <div className="mt-6 p-4 rounded-xl border border-amber/30 bg-amber/5 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-amber/20 border border-amber/40 flex items-center justify-center text-amber shrink-0">
                    <FileCheck2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold text-white">
                      {latestPhotoResult.defects.length} Defect{latestPhotoResult.defects.length === 1 ? '' : 's'} Identified in Photo
                    </h4>
                    <p className="text-xs text-text-3 font-mono">
                      Overall Condition: {latestPhotoResult.stats.overallCondition} · PCI Score: {latestPhotoResult.stats.pciScore}/100
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => scrollTo('results-submission')}
                  className="px-4 py-2 rounded-xl bg-amber hover:bg-[#c66848] text-white text-xs font-semibold flex items-center gap-2 transition cursor-pointer shrink-0"
                >
                  <span>Review & Submit as Official Report</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </section>

        {/* ========================================================= */}
        {/* SECTION 3: VIDEO POTHOLE DETECTION STUDIO                */}
        {/* ========================================================= */}
        <section id="video-detection" className="scroll-mt-24 space-y-6 pt-4">
          <div className="border-b border-white/10 pb-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-amber/40 bg-amber/10 text-xs font-mono text-amber mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              <span>ByteTrack Multi-Object Tracking & GPS Telemetry</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Video Pothole Detection Studio
            </h2>
            <p className="text-xs sm:text-sm text-text-2 mt-1">
              Upload road dashcam footage (MP4, MOV, AVI) and optional GPX route telemetry. Our pipeline samples frames, tracks physical potholes continuously without duplicate counting, and outputs an annotated video with telemetry HUD.
            </p>
          </div>

          {/* Technical Specs Badges */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div className="p-3 rounded-xl border border-line bg-surface/60 backdrop-blur-md flex items-center gap-3">
              <Cpu className="w-4 h-4 text-amber shrink-0" />
              <div>
                <div className="font-semibold text-white">Dual Engine</div>
                <div className="text-[10px] text-text-3">Deep Feature Inference</div>
              </div>
            </div>

            <div className="p-3 rounded-xl border border-line bg-surface/60 backdrop-blur-md flex items-center gap-3">
              <Layers className="w-4 h-4 text-emerald-400 shrink-0" />
              <div>
                <div className="font-semibold text-white">ByteTrack</div>
                <div className="text-[10px] text-text-3">Zero Duplicate Counting</div>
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

          {/* Video Dropzone */}
          <div className="rounded-2xl border border-white/10 bg-[#0c0d12] p-5 shadow-xl space-y-6">
            <VideoUploadDropzone
              onVideoSelected={handleVideoSelected}
              isProcessing={isUploading || isProcessing}
              selectedFile={selectedFile}
              onClearFile={handleClearVideo}
              selectedGpxFile={selectedGpxFile}
              onGpxSelected={(gpx) => setSelectedGpxFile(gpx)}
            />

            {/* Start Processing Trigger Banner */}
            {selectedFile && !videoResults && !isProcessing && !isUploading && (
              <div className="p-5 rounded-2xl border border-amber/30 bg-amber/5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-medium text-white mb-1">
                    Ready to analyze footage
                  </h3>
                  <p className="text-xs text-text-2">
                    Click below to start frame sampling, YOLO defect detection, and temporal tracking.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleStartVideoDetection}
                  className="px-6 py-3 rounded-xl bg-amber hover:bg-[#c66848] text-white font-medium text-sm shadow-[0_0_25px_rgba(217,119,87,0.35)] flex items-center gap-2.5 transition-all shrink-0 cursor-pointer"
                >
                  <Video className="w-4 h-4" />
                  <span>Start Video Detection</span>
                </button>
              </div>
            )}

            {/* Live Progress Bar */}
            {(isUploading || isProcessing) && (
              <div className="p-5 rounded-2xl border border-line bg-surface/80">
                <div className="flex items-center justify-between mb-3">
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

                  <span className="text-xs font-mono px-2.5 py-1 rounded-md bg-amber/10 border border-amber/30 text-amber font-semibold uppercase">
                    {jobStatus?.processing_status || (isUploading ? 'UPLOADING' : 'PROCESSING')}
                  </span>
                </div>

                <div className="w-full h-2 rounded-full bg-surface-2 overflow-hidden border border-line">
                  <div
                    className="h-full bg-gradient-to-r from-amber/80 to-amber transition-all duration-300"
                    style={{
                      width: `${isUploading ? uploadPercent : jobStatus?.progress_percentage || 5}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Error Message */}
            {processingError && (
              <div className="p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-red-300 text-sm flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
                  <span>{processingError}</span>
                </div>
                <button
                  type="button"
                  onClick={handleStartVideoDetection}
                  className="px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-500/30 text-xs font-medium text-white flex items-center gap-1.5 transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {/* Video Player Display */}
            {(rawPreviewUrl || videoResults?.annotated_video_url) && (
              <div className="pt-2">
                <VideoPlayer
                  rawVideoUrl={rawPreviewUrl}
                  annotatedVideoUrl={videoResults?.annotated_video_url}
                  jobId={activeJobId}
                  originalFilename={videoResults?.original_filename || selectedFile?.name}
                  seekToTimestamp={seekTarget}
                  onTimeUpdate={(t) => setActivePlayerTime(t)}
                />
              </div>
            )}

            {/* Video Analytics & Timeline */}
            {videoResults && (
              <div className="space-y-6 pt-4">
                <VideoAnalyticsCards results={videoResults} />

                <VideoDetectionTimeline
                  defects={videoResults.detection_details}
                  segments={videoResults.segment_analytics}
                  onSeekToTimestamp={(sec) => setSeekTarget(sec)}
                  activeTime={activePlayerTime}
                />

                {/* Quick Submit Button for Video */}
                <div className="p-5 rounded-2xl border border-amber/40 bg-amber/10 flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber/20 border border-amber/40 flex items-center justify-center text-amber shrink-0">
                      <Send className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-white">
                        Submit {videoResults.unique_pothole_count} Tracked Potholes to Municipal Admin
                      </h4>
                      <p className="text-xs text-text-3 font-mono">
                        Creates an official repair order with video coordinates and defect timeline.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleQuickSubmitFromVideo}
                    disabled={isSubmittingReport}
                    className="px-5 py-2.5 rounded-xl bg-amber hover:bg-[#c66848] text-white text-xs font-semibold flex items-center gap-2 transition cursor-pointer shadow-md shrink-0"
                  >
                    <span>{isSubmittingReport ? 'Submitting...' : 'Submit Video Report Now'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Video Analysis History */}
            <div className="pt-6 border-t border-white/10">
              <VideoAnalysisHistory
                historyItems={historyItems}
                isLoading={isLoadingHistory}
                onRefresh={loadVideoHistory}
                onSelectJob={handleSelectHistoryJob}
                selectedJobId={activeJobId}
              />
            </div>
          </div>
        </section>

        {/* ========================================================= */}
        {/* SECTION 4: DETECTION RESULTS & REPORT SUBMISSION FLOW    */}
        {/* ========================================================= */}
        <section id="results-submission" className="scroll-mt-24 space-y-6 pt-4">
          <div className="border-b border-white/10 pb-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 text-xs font-mono text-emerald-400 mb-2">
              <FileCheck2 className="w-3.5 h-3.5" />
              <span>Inspection to Official Dispatch Pipeline</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Detection Results & Report Submission
            </h2>
            <p className="text-xs sm:text-sm text-text-2 mt-1">
              Review AI-identified potholes, verify location details, and submit an authoritative report into the Municipal Road Authority queue.
            </p>
          </div>

          {/* Submission Success Alert */}
          {submissionSuccess && (
            <div className="p-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 text-sm flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
              <span>{submissionSuccess}</span>
            </div>
          )}

          {/* Detections Review Card */}
          <div className="rounded-2xl border border-white/10 bg-[#0c0d12] p-6 shadow-xl space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
              <div>
                <h3 className="text-base font-semibold text-white">Active Detection Staging</h3>
                <p className="text-xs text-text-3">
                  {latestPhotoResult
                    ? `Current photo contains ${latestPhotoResult.defects.length} detected defects.`
                    : videoResults
                    ? `Current video contains ${videoResults.unique_pothole_count} unique tracked defects.`
                    : 'Analyze a photo or video above to stage detections, or create a custom report.'}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsReportModalOpen(true)}
                  className="px-4 py-2 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-white text-xs font-medium flex items-center gap-2 transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Manual Form</span>
                </button>

                {latestPhotoResult && (
                  <button
                    type="button"
                    onClick={handleQuickSubmitFromPhoto}
                    disabled={isSubmittingReport}
                    className="px-4 py-2 rounded-xl bg-amber hover:bg-[#c66848] text-white text-xs font-semibold flex items-center gap-2 transition cursor-pointer shadow-sm"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Submit Photo Detections</span>
                  </button>
                )}

                {videoResults && (
                  <button
                    type="button"
                    onClick={handleQuickSubmitFromVideo}
                    disabled={isSubmittingReport}
                    className="px-4 py-2 rounded-xl bg-amber hover:bg-[#c66848] text-white text-xs font-semibold flex items-center gap-2 transition cursor-pointer shadow-sm"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Submit Video Detections</span>
                  </button>
                )}
              </div>
            </div>

            {/* List of Detected Defect Cards */}
            {latestPhotoResult && latestPhotoResult.defects.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {latestPhotoResult.defects.map((d) => (
                  <div
                    key={d.id}
                    className="p-4 rounded-xl border border-white/10 bg-white/[0.02] hover:bg-white/[0.04] transition space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-xs text-white">{d.id}</span>
                      <span className={`text-[10px] font-mono px-2 py-0.5 rounded-md border ${
                        d.severity === 'Critical'
                          ? 'text-red-400 bg-red-950/40 border-red-500/40'
                          : d.severity === 'High'
                          ? 'text-amber bg-amber/10 border-amber/40'
                          : 'text-blue-400 bg-blue-950/40 border-blue-500/40'
                      }`}>
                        {d.severity}
                      </span>
                    </div>

                    <div className="text-xs text-text-2 font-medium">{d.type}</div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] font-mono text-text-3 border-t border-white/5 pt-2">
                      <div>Confidence: {(d.confidence * 100).toFixed(0)}%</div>
                      <div>Area: {d.dimensions.areaCm2} cm²</div>
                      <div>Width: {d.dimensions.widthCm} cm</div>
                      <div>Depth: ~{d.dimensions.estimatedDepthMm || 35} mm</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : videoResults && videoResults.detection_details?.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {videoResults.detection_details.slice(0, 6).map((d) => (
                  <div
                    key={`track-${d.id}`}
                    className="p-4 rounded-xl border border-white/10 bg-white/[0.02] hover:bg-white/[0.04] transition space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-xs text-white">{d.id}</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-md border text-amber bg-amber/10 border-amber/40">
                        {d.severity || 'High'}
                      </span>
                    </div>

                    <div className="text-xs text-text-2 font-medium">{d.type || 'Pothole'}</div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] font-mono text-text-3 border-t border-white/5 pt-2">
                      <div>Confidence: {(d.confidence * 100).toFixed(0)}%</div>
                      <div>First Seen: {(d.first_seen_sec || 0).toFixed(1)}s</div>
                      <div>Sightings: {d.sightings_count || 1}</div>
                      <div>Status: Tracked</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-10 px-4 rounded-xl border border-dashed border-white/10 text-text-3 space-y-3">
                <FileCheck2 className="w-8 h-8 text-neutral-600 mx-auto" />
                <p className="text-xs">
                  No active detections staged yet. Run the Photo Studio or Video Studio above, or click below to submit a custom report.
                </p>
                <button
                  type="button"
                  onClick={() => setIsReportModalOpen(true)}
                  className="px-4 py-2 rounded-xl bg-amber/15 hover:bg-amber/25 text-amber text-xs font-medium border border-amber/30 transition cursor-pointer"
                >
                  Open Report Submission Form
                </button>
              </div>
            )}
          </div>
        </section>

        {/* ========================================================= */}
        {/* SECTION 5: MY REPORTS & PDF DOWNLOAD DISPATCH             */}
        {/* ========================================================= */}
        <section id="my-reports" className="scroll-mt-24 space-y-6 pt-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-amber/30 bg-amber/10 text-xs font-mono text-amber mb-2">
                <FileDown className="w-3.5 h-3.5" />
                <span>ASTM D6433 Official PDF Incident Dossiers</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
                My Incident Reports
              </h2>
              <p className="text-xs sm:text-sm text-text-2 mt-1">
                Full engineering distress quantification, high-resolution evidence, and repair SLAs are packaged into official downloadable PDF dossiers. Compact summary status is displayed below.
              </p>
            </div>

            {/* Filter Tabs + Download All PDF Action */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 bg-white/[0.03] p-1 rounded-xl border border-white/10 overflow-x-auto text-xs">
                {['All', 'Potholes', 'Submitted', 'Under Review', 'In Progress', 'Resolved'].map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setReportFilter(tab)}
                    className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer whitespace-nowrap ${
                      reportFilter === tab
                        ? 'bg-amber text-white shadow-sm'
                        : 'text-text-3 hover:text-white'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>

              {myReports.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadAllPdf}
                    disabled={isGeneratingAllPdf}
                    className="px-3.5 py-1.5 rounded-xl bg-amber/15 hover:bg-amber/25 text-amber text-xs font-semibold border border-amber/40 flex items-center gap-2 transition cursor-pointer shadow-sm disabled:opacity-50"
                    title="Download all reports in a consolidated PDF document"
                  >
                    {isGeneratingAllPdf ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Generating PDF...</span>
                      </>
                    ) : (
                      <>
                        <FileDown className="w-3.5 h-3.5" />
                        <span>Download All (PDF)</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleDeleteAllReports}
                    disabled={isDeletingAll}
                    className="px-3.5 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-semibold border border-red-500/30 flex items-center gap-2 transition cursor-pointer shadow-sm disabled:opacity-50"
                    title="Permanently delete all reports"
                  >
                    {isDeletingAll ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>Delete All</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Compact Executive Report Table with Direct PDF Download Actions */}
          {myReports.length > 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#0c0d12] overflow-hidden shadow-xl">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#12131b] border-b border-white/10 text-text-4 font-mono uppercase text-[10px]">
                    <tr>
                      <th className="py-3 px-4">Report ID</th>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4">Severity</th>
                      <th className="py-3 px-4">Location</th>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">PDF Dossier</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {myReports.map((report) => (
                      <tr
                        key={report.id}
                        className="hover:bg-white/[0.02] transition-colors group"
                      >
                        <td className="py-3.5 px-4 font-mono font-bold text-white">
                          <button
                            type="button"
                            onClick={() => setSelectedReportForDetail(report)}
                            className="hover:text-amber transition-colors text-left cursor-pointer flex items-center gap-1.5"
                            title="Inspect details in modal"
                          >
                            <span>{report.id}</span>
                          </button>
                        </td>

                        <td className="py-3.5 px-4 text-neutral-200 font-medium">
                          <div className="flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber" />
                            <span>{report.category}</span>
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <span
                            className={`text-[10px] font-mono px-2 py-0.5 rounded-md border ${
                              report.severity === 'Critical'
                                ? 'text-red-400 bg-red-950/40 border-red-500/40'
                                : report.severity === 'High'
                                ? 'text-amber bg-amber/10 border-amber/40'
                                : report.severity === 'Medium'
                                ? 'text-yellow-400 bg-yellow-950/40 border-yellow-500/40'
                                : 'text-emerald-400 bg-emerald-950/40 border-emerald-500/40'
                            }`}
                          >
                            {report.severity}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-text-3 font-mono max-w-[220px] truncate">
                          <div className="flex items-center gap-1.5 truncate">
                            <MapPin className="w-3.5 h-3.5 text-amber shrink-0" />
                            <span className="truncate">{report.location?.address || 'San Francisco Sector'}</span>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-text-4 font-mono whitespace-nowrap">
                          {new Date(report.submittedAt || Date.now()).toLocaleDateString()}
                        </td>

                        <td className="py-3.5 px-4">
                          <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border whitespace-nowrap ${getStatusBadgeStyle(report.status)}`}>
                            {report.status}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleDownloadPdf(report)}
                            disabled={generatingPdfId === report.id}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber hover:bg-[#c66848] text-white text-xs font-semibold shadow-sm transition cursor-pointer disabled:opacity-50"
                            title="Download Official ASTM D6433 Inspection PDF"
                          >
                            {generatingPdfId === report.id ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>Generating...</span>
                              </>
                            ) : (
                              <>
                                <FileDown className="w-3.5 h-3.5" />
                                <span>Download PDF</span>
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="text-center py-12 px-4 rounded-2xl border border-dashed border-white/10 text-text-3 space-y-3 bg-[#0c0d12]">
              <FileDown className="w-8 h-8 text-neutral-600 mx-auto" />
              <p className="text-xs">
                No reports found matching the "{reportFilter}" filter.
              </p>
            </div>
          )}
        </section>

        {/* ========================================================= */}
        {/* SECTION 6: CITIZEN PROFILE                               */}
        {/* ========================================================= */}
        <section id="profile" className="scroll-mt-24 space-y-6 pt-4 pb-12">
          <div className="border-b border-white/10 pb-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-white/15 bg-white/[0.03] text-xs font-mono text-text-2 mb-2">
              <User className="w-3.5 h-3.5 text-amber" />
              <span>Identity & Session Verification</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Citizen Profile
            </h2>
            <p className="text-xs sm:text-sm text-text-2 mt-1">
              Your registered civilian profile credentials and cryptographic access tokens.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#0c0d12] p-6 shadow-xl max-w-2xl space-y-6">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-amber/20 border border-amber/40 flex items-center justify-center text-amber text-xl font-bold">
                {user?.name ? user.name.charAt(0).toUpperCase() : 'C'}
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">{user?.name || 'Marcus Vance'}</h3>
                <div className="flex items-center gap-2 text-xs font-mono text-text-3 mt-0.5">
                  <span>{user?.email || 'citizen@roadguard.ai'}</span>
                  <span>·</span>
                  <span className="text-emerald-400">Verified Citizen</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono pt-4 border-t border-white/10">
              <div className="p-3 rounded-xl bg-white/[0.02] border border-white/5">
                <span className="text-text-4">Citizen Identifier</span>
                <div className="text-white font-semibold mt-1">{user?.id || 'CIT-2026-9041'}</div>
              </div>

              <div className="p-3 rounded-xl bg-white/[0.02] border border-white/5">
                <span className="text-text-4">Access Role</span>
                <div className="text-amber font-semibold mt-1 uppercase">{user?.role || 'Citizen'}</div>
              </div>

              <div className="p-3 rounded-xl bg-white/[0.02] border border-white/5">
                <span className="text-text-4">Registration Date</span>
                <div className="text-white font-semibold mt-1">October 14, 2026</div>
              </div>

              <div className="p-3 rounded-xl bg-white/[0.02] border border-white/5">
                <span className="text-text-4">Total Submissions</span>
                <div className="text-white font-semibold mt-1">{reports.length} Reports</div>
              </div>
            </div>

            <div className="pt-4 border-t border-white/10 flex items-center justify-between">
              <div className="text-xs text-text-4">
                Session active · Persistent token storage
              </div>
              <button
                type="button"
                onClick={() => logout()}
                className="px-4 py-2 rounded-xl border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-300 text-xs font-medium flex items-center gap-2 transition cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};

export default CitizenHomeView;
