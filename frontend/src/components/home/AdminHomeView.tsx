import React, { useState, useEffect } from 'react';
import {
  ShieldAlert,
  LayoutDashboard,
  FileText,
  Clock,
  CheckCircle2,
  BarChart3,
  LogOut,
  Download,
  Eye,
  Check,
  MapPin,
  Shield,
  Layers,
  Trash2,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useReports } from '../../context/ReportsContext';
import { ReportsTable } from '../admin/ReportsTable';
import { ReportDetailsModal } from '../admin/ReportDetailsModal';
import {
  MonthlyTrendChart,
  CategoryPieChart,
  SeverityBarChart,
  DistrictDensityChart,
} from '../admin/AdminCharts';

export const AdminHomeView: React.FC = () => {
  const { user, logout } = useAuth();
  const { reports, updateReportStatus, clearAllReports } = useReports();
  const [isDeletingAll, setIsDeletingAll] = useState(false);

  const handleDeleteAllReports = async () => {
    if (!window.confirm("Are you sure you want to delete all existing reports from the central database? This cannot be undone.")) {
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

  // Navigation active anchor
  const [activeSection, setActiveSection] = useState<'overview' | 'all' | 'pending' | 'verified' | 'resolved' | 'analytics'>('overview');

  // Selected Report for Inspection
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);

  // Track scroll position for active nav
  useEffect(() => {
    const handleScroll = () => {
      const sections = ['overview', 'all-reports', 'pending-reports', 'verified-reports', 'resolved-reports', 'analytics'];
      const scrollPos = window.scrollY + 200;

      for (const s of sections) {
        const el = document.getElementById(s);
        if (el) {
          const top = el.offsetTop;
          const height = el.offsetHeight;
          if (scrollPos >= top && scrollPos < top + height) {
            const cleanKey = s === 'all-reports' ? 'all' : s === 'pending-reports' ? 'pending' : s === 'verified-reports' ? 'verified' : s === 'resolved-reports' ? 'resolved' : (s as any);
            setActiveSection(cleanKey);
            break;
          }
        }
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const scrollTo = (elementId: string) => {
    const el = document.getElementById(elementId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  // CSV Export Utility
  const handleExportCsv = () => {
    const headers = ['Report ID', 'Category', 'Severity', 'Status', 'Address', 'Latitude', 'Longitude', 'Submitted At', 'Defect Count', 'Citizen'];
    const rows = reports.map((r) => [
      r.id,
      r.category,
      r.severity,
      r.status,
      `"${(r.location.address || '').replace(/"/g, '""')}"`,
      r.location.latitude,
      r.location.longitude,
      r.submittedAt,
      r.defects?.length || 1,
      `"${(r.citizenName || 'Citizen').replace(/"/g, '""')}"`,
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `roadguard_reports_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Quick action status helpers
  const handleQuickVerify = (reportId: string) => {
    updateReportStatus(reportId, 'Under Review', 'Verified by Municipal Road Inspector via Admin Portal Quick Action.');
  };

  const handleQuickReject = (reportId: string) => {
    setSelectedReportId(reportId);
  };

  const criticalReports = reports.filter((r) => r.severity === 'Critical');
  const pendingReports = reports.filter((r) => r.status === 'Submitted' || r.status === 'Under Review');
  const verifiedReports = reports.filter((r) => r.status === 'In Progress');
  const resolvedReports = reports.filter((r) => r.status === 'Resolved');

  return (
    <div className="min-h-screen bg-[#07080b] text-text flex flex-col selection:bg-purple-500 selection:text-white">
      {/* Report Inspection Modal */}
      {selectedReportId && (
        <ReportDetailsModal
          reportId={selectedReportId}
          onClose={() => setSelectedReportId(null)}
        />
      )}

      {/* Sticky Admin Header */}
      <header className="sticky top-0 z-40 w-full border-b border-purple-500/20 bg-[#0d0e14]/90 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Brand + Admin Tag */}
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-purple-500/20 border border-purple-500/40 flex items-center justify-center text-purple-300">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm tracking-tight text-white uppercase">
                  RoadGuard <span className="text-purple-400">ADMIN</span>
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-300 border border-purple-500/30">
                  MUNICIPAL COMMAND
                </span>
              </div>
              <div className="text-[10px] text-text-3 font-mono hidden sm:block">
                Chief Engineer: {user?.name || 'Sarah Lin'} · ID: {user?.id || 'ADM-2026-001'}
              </div>
            </div>
          </div>

          {/* Smooth Anchor Navigation Links */}
          <nav className="hidden lg:flex items-center gap-1 bg-white/[0.04] p-1 rounded-xl border border-white/10 text-xs">
            <button
              onClick={() => scrollTo('overview')}
              className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer flex items-center gap-1.5 ${
                activeSection === 'overview'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-text-2 hover:text-white'
              }`}
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              <span>Overview</span>
            </button>

            <button
              onClick={() => scrollTo('all-reports')}
              className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer flex items-center gap-1.5 ${
                activeSection === 'all'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-text-2 hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>All Reports ({reports.length})</span>
            </button>

            <button
              onClick={() => scrollTo('pending-reports')}
              className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer flex items-center gap-1.5 ${
                activeSection === 'pending'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-text-2 hover:text-white'
              }`}
            >
              <Clock className="w-3.5 h-3.5 text-amber-300" />
              <span>Pending Review ({pendingReports.length})</span>
            </button>

            <button
              onClick={() => scrollTo('verified-reports')}
              className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer flex items-center gap-1.5 ${
                activeSection === 'verified'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-text-2 hover:text-white'
              }`}
            >
              <Shield className="w-3.5 h-3.5 text-blue-400" />
              <span>In Repair ({verifiedReports.length})</span>
            </button>

            <button
              onClick={() => scrollTo('resolved-reports')}
              className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer flex items-center gap-1.5 ${
                activeSection === 'resolved'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-text-2 hover:text-white'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Resolved ({resolvedReports.length})</span>
            </button>

            <button
              onClick={() => scrollTo('analytics')}
              className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer flex items-center gap-1.5 ${
                activeSection === 'analytics'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-text-2 hover:text-white'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Analytics</span>
            </button>
          </nav>

          {/* Right: Export CSV & Logout */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-white text-xs font-medium transition flex items-center gap-1.5 cursor-pointer"
              title="Download CSV export of all reports"
            >
              <Download className="w-3.5 h-3.5 text-purple-300" />
              <span className="hidden sm:inline">Export CSV</span>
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

      {/* Main Admin Workspace */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-16 flex-1">
        {/* ========================================================= */}
        {/* SECTION 1: OVERVIEW METRICS                               */}
        {/* ========================================================= */}
        <section id="overview" className="scroll-mt-24 space-y-6">
          <div className="relative rounded-3xl bg-gradient-to-r from-[#14121f] via-[#1a162b] to-[#14121f] border border-purple-500/20 p-6 sm:p-9 shadow-2xl overflow-hidden">
            <div
              className="absolute right-0 top-0 w-96 h-96 bg-purple-500/10 rounded-full blur-3xl pointer-events-none"
              aria-hidden="true"
            />

            <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-purple-400 animate-pulse" />
                  <span className="text-xs font-mono uppercase text-purple-300 font-semibold tracking-wider">
                    Municipal Road Hazard Verification & Dispatch Authority
                  </span>
                </div>

                <h1 className="text-2xl sm:text-4xl font-bold text-white tracking-tight">
                  Municipal Command Center
                </h1>
                <p className="text-xs sm:text-sm text-text-2 max-w-2xl leading-relaxed">
                  Oversee real-time citizen-submitted road incidents, run AI verification audits, dispatch field maintenance crews, and manage citywide pavement repairs.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => scrollTo('pending-reports')}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-purple-600 hover:bg-purple-500 text-white flex items-center gap-2 transition shadow-sm cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>Review Pending ({pendingReports.length})</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="px-4 py-2 rounded-xl text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-white flex items-center gap-2 transition cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-purple-300" />
                    <span>Download CSV Dataset</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => scrollTo('analytics')}
                    className="px-4 py-2 rounded-xl text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-white flex items-center gap-2 transition cursor-pointer"
                  >
                    <BarChart3 className="w-3.5 h-3.5 text-purple-300" />
                    <span>Telemetry Analytics</span>
                  </button>
                </div>
              </div>

              {/* Authority Status & Admin ID */}
              <div className="shrink-0 flex flex-col items-start md:items-end gap-2 text-xs font-mono">
                <div className="px-3 py-1.5 rounded-xl border border-purple-500/30 bg-purple-500/10 text-purple-200">
                  Officer ID: <span className="text-white font-bold">{user?.id || 'ADM-2026-001'}</span>
                </div>
                <div className="px-3 py-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Authority Node Active</span>
                </div>
              </div>
            </div>
          </div>

          {/* Metric Cards Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
            <div className="p-4 rounded-2xl bg-[#101116] border border-white/10 shadow-sm">
              <span className="text-[10px] font-mono text-text-4 uppercase">Total Reports</span>
              <div className="text-2xl font-bold text-white mt-1">{reports.length}</div>
              <span className="text-[10px] text-text-4">All municipal sectors</span>
            </div>

            <div className="p-4 rounded-2xl bg-[#101116] border border-white/10 shadow-sm">
              <span className="text-[10px] font-mono text-amber-400 uppercase">Pending Review</span>
              <div className="text-2xl font-bold text-amber-300 mt-1">{pendingReports.length}</div>
              <span className="text-[10px] text-text-4">Requires civil signoff</span>
            </div>

            <div className="p-4 rounded-2xl bg-[#101116] border border-white/10 shadow-sm">
              <span className="text-[10px] font-mono text-blue-400 uppercase">In Repair</span>
              <div className="text-2xl font-bold text-blue-300 mt-1">{verifiedReports.length}</div>
              <span className="text-[10px] text-text-4">Crews dispatched</span>
            </div>

            <div className="p-4 rounded-2xl bg-[#101116] border border-white/10 shadow-sm">
              <span className="text-[10px] font-mono text-emerald-400 uppercase">Resolved</span>
              <div className="text-2xl font-bold text-emerald-300 mt-1">{resolvedReports.length}</div>
              <span className="text-[10px] text-text-4">ASTM D6433 restored</span>
            </div>

            <div className="p-4 rounded-2xl bg-[#101116] border border-white/10 shadow-sm">
              <span className="text-[10px] font-mono text-red-400 uppercase">Critical Severity</span>
              <div className="text-2xl font-bold text-red-400 mt-1">{criticalReports.length}</div>
              <span className="text-[10px] text-text-4">Immediate hazard</span>
            </div>

            <div className="p-4 rounded-2xl bg-[#101116] border border-white/10 shadow-sm">
              <span className="text-[10px] font-mono text-purple-400 uppercase">Citizens</span>
              <div className="text-2xl font-bold text-purple-300 mt-1">1,248</div>
              <span className="text-[10px] text-text-4">Active contributors</span>
            </div>
          </div>
        </section>

        {/* ========================================================= */}
        {/* SECTION 2: ALL REPORTS TABLE                              */}
        {/* ========================================================= */}
        <section id="all-reports" className="scroll-mt-24 space-y-6 pt-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-purple-500/30 bg-purple-500/10 text-xs font-mono text-purple-300 mb-2">
                <FileText className="w-3.5 h-3.5" />
                <span>Central Incident Ledger</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
                All Road Incident Reports
              </h2>
              <p className="text-xs sm:text-sm text-text-2 mt-1">
                Filter by defect class, severity level, or progress status. Click any report to inspect AI detection bounding boxes, view telemetry maps, and advance repair stages.
              </p>
            </div>

            {reports.length > 0 && (
              <button
                type="button"
                onClick={handleDeleteAllReports}
                disabled={isDeletingAll}
                className="px-3.5 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-semibold border border-red-500/30 flex items-center gap-2 transition cursor-pointer shadow-sm disabled:opacity-50 shrink-0 self-start sm:self-auto"
                title="Permanently wipe all inspection records"
              >
                {isDeletingAll ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>Delete All Reports</span>
              </button>
            )}
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#0c0d12] p-4 sm:p-6 shadow-xl">
            <ReportsTable
              onSelectReport={(id) => setSelectedReportId(id)}
              onQuickVerify={handleQuickVerify}
              onQuickReject={handleQuickReject}
            />
          </div>
        </section>

        {/* ========================================================= */}
        {/* SECTION 3: PENDING REVIEW QUEUE                           */}
        {/* ========================================================= */}
        <section id="pending-reports" className="scroll-mt-24 space-y-6 pt-4">
          <div className="border-b border-white/10 pb-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-amber-500/30 bg-amber-500/10 text-xs font-mono text-amber-300 mb-2">
              <Clock className="w-3.5 h-3.5" />
              <span>Inspection Queue</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Reports Awaiting Verification ({pendingReports.length})
            </h2>
            <p className="text-xs sm:text-sm text-text-2 mt-1">
              Civilian incident submissions that require engineering confirmation before repair crews can be dispatched.
            </p>
          </div>

          {pendingReports.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {pendingReports.map((report) => (
                <div
                  key={report.id}
                  className="p-5 rounded-2xl border border-amber-500/20 bg-[#0e0f17] hover:border-amber-500/40 transition flex flex-col justify-between space-y-4 shadow-sm"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs font-bold text-amber-300">{report.id}</span>
                        <h4 className="text-sm font-semibold text-white mt-0.5">{report.category}</h4>
                      </div>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-300">
                        {report.status}
                      </span>
                    </div>

                    <p className="text-xs text-text-3 line-clamp-2">{report.description}</p>

                    <div className="flex items-center gap-2 text-xs text-text-2 font-mono">
                      <MapPin className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                      <span className="truncate">{report.location.address || 'San Francisco Sector'}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-white/5">
                    <span className="text-[11px] font-mono text-text-4">
                      Severity: <span className="text-white font-semibold">{report.severity}</span>
                    </span>

                    <button
                      type="button"
                      onClick={() => setSelectedReportId(report.id)}
                      className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-medium flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Inspect</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-12 px-4 rounded-2xl border border-dashed border-white/10 text-text-3 space-y-3 bg-[#0c0d12]">
              <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
              <p className="text-xs">All citizen submissions have been reviewed and verified!</p>
            </div>
          )}
        </section>

        {/* ========================================================= */}
        {/* SECTION 4: VERIFIED HAZARDS IN REPAIR                     */}
        {/* ========================================================= */}
        <section id="verified-reports" className="scroll-mt-24 space-y-6 pt-4">
          <div className="border-b border-white/10 pb-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-blue-500/30 bg-blue-500/10 text-xs font-mono text-blue-300 mb-2">
              <Shield className="w-3.5 h-3.5" />
              <span>Active Field Work</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Verified Hazards Under Repair ({verifiedReports.length})
            </h2>
            <p className="text-xs sm:text-sm text-text-2 mt-1">
              Potholes and fissures assigned to municipal maintenance crews for milling, hot-mix asphalt compaction, and QA verification.
            </p>
          </div>

          {verifiedReports.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {verifiedReports.map((report) => (
                <div
                  key={report.id}
                  className="p-5 rounded-2xl border border-blue-500/20 bg-[#0e0f17] hover:border-blue-500/40 transition flex flex-col justify-between space-y-4 shadow-sm"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs font-bold text-blue-300">{report.id}</span>
                        <h4 className="text-sm font-semibold text-white mt-0.5">{report.category}</h4>
                      </div>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full border border-blue-500/30 bg-blue-500/10 text-blue-300">
                        In Progress
                      </span>
                    </div>

                    <p className="text-xs text-text-3 line-clamp-2">{report.description}</p>

                    <div className="flex items-center gap-2 text-xs text-text-2 font-mono">
                      <MapPin className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      <span className="truncate">{report.location.address || 'San Francisco Sector'}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-white/5">
                    <span className="text-[11px] font-mono text-text-4">
                      Dept: <span className="text-white font-semibold">{report.assignedDepartment || 'Street Ops'}</span>
                    </span>

                    <button
                      type="button"
                      onClick={() => setSelectedReportId(report.id)}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-white text-xs font-medium flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-blue-300" />
                      <span>Track Work</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-12 px-4 rounded-2xl border border-dashed border-white/10 text-text-3 space-y-3 bg-[#0c0d12]">
              <Layers className="w-8 h-8 text-neutral-600 mx-auto" />
              <p className="text-xs">No active repair orders currently assigned.</p>
            </div>
          )}
        </section>

        {/* ========================================================= */}
        {/* SECTION 5: RESOLVED POTHOLES                              */}
        {/* ========================================================= */}
        <section id="resolved-reports" className="scroll-mt-24 space-y-6 pt-4">
          <div className="border-b border-white/10 pb-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-xs font-mono text-emerald-300 mb-2">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Restored Road Pavement</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Resolved & Repaired Incidents ({resolvedReports.length})
            </h2>
            <p className="text-xs sm:text-sm text-text-2 mt-1">
              Road defects that have successfully completed hot-mix asphalt patching and ASTM D6433 pavement quality restoration.
            </p>
          </div>

          {resolvedReports.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {resolvedReports.map((report) => (
                <div
                  key={report.id}
                  className="p-5 rounded-2xl border border-emerald-500/20 bg-[#0e0f17] hover:border-emerald-500/40 transition flex flex-col justify-between space-y-4 shadow-sm"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs font-bold text-emerald-300">{report.id}</span>
                        <h4 className="text-sm font-semibold text-white mt-0.5">{report.category}</h4>
                      </div>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
                        Resolved
                      </span>
                    </div>

                    <p className="text-xs text-text-3 line-clamp-2">{report.description}</p>

                    <div className="flex items-center gap-2 text-xs text-text-2 font-mono">
                      <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="truncate">{report.location.address || 'San Francisco Sector'}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-white/5">
                    <span className="text-[11px] font-mono text-emerald-400 flex items-center gap-1">
                      <Check className="w-3 h-3" />
                      <span>Verified Restored</span>
                    </span>

                    <button
                      type="button"
                      onClick={() => setSelectedReportId(report.id)}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-white text-xs font-medium flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Inspection Log</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-12 px-4 rounded-2xl border border-dashed border-white/10 text-text-3 space-y-3 bg-[#0c0d12]">
              <CheckCircle2 className="w-8 h-8 text-neutral-600 mx-auto" />
              <p className="text-xs">No resolved reports recorded yet.</p>
            </div>
          )}
        </section>

        {/* ========================================================= */}
        {/* SECTION 6: ADMIN ANALYTICS & TELEMETRY CHARTS             */}
        {/* ========================================================= */}
        <section id="analytics" className="scroll-mt-24 space-y-6 pt-4 pb-12">
          <div className="border-b border-white/10 pb-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-purple-500/30 bg-purple-500/10 text-xs font-mono text-purple-300 mb-2">
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Municipal Infrastructure Intelligence</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Administrative Analytics & Distress Trends
            </h2>
            <p className="text-xs sm:text-sm text-text-2 mt-1">
              Monthly defect discovery rates, category proportions, severity ratios, and municipal district densities.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-6 rounded-2xl border border-white/10 bg-[#0c0d12] shadow-xl">
              <h3 className="text-sm font-semibold text-white mb-4">Monthly Report Intake & Resolution Velocity</h3>
              <MonthlyTrendChart height={260} />
            </div>

            <div className="p-6 rounded-2xl border border-white/10 bg-[#0c0d12] shadow-xl">
              <h3 className="text-sm font-semibold text-white mb-4">Distress Category Breakdown</h3>
              <CategoryPieChart height={260} />
            </div>

            <div className="p-6 rounded-2xl border border-white/10 bg-[#0c0d12] shadow-xl">
              <h3 className="text-sm font-semibold text-white mb-4">Severity Level Distribution</h3>
              <SeverityBarChart height={260} />
            </div>

            <div className="p-6 rounded-2xl border border-white/10 bg-[#0c0d12] shadow-xl">
              <h3 className="text-sm font-semibold text-white mb-4">District Defect Density</h3>
              <DistrictDensityChart height={260} />
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};

export default AdminHomeView;
