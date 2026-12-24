import {
  ArrowLeft,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  Loader2,
  Lock,
  Printer,
  ScrollText,
  Search,
  Trophy,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ComputedStudentResult, SchoolClass, SchoolConfig, StudentRecord } from '../types/school';
import { computeClassResults, getFailStatusLabel } from '../utils/calculations';
import { ErrorBoundary } from './ErrorBoundary';
import { PerformanceBarChart } from './PerformanceBarChart';

interface SavedResultsPanelProps {
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  onBackToDashboard: () => void;
  onEditClass: (classId: string) => void;
  onViewStudentCard: (classId: string, studentId: string) => void;
  onPrintStudent: (classId: string, studentId: string) => void;
  onPrintClass: (classId: string) => void;
  onDownloadClassPdf: (classId: string) => void;
  onViewAnalytics: (classId: string) => void;
  onOpenCertificate?: (classId: string, studentId: string) => void;
}

interface FlatResultRow {
  schoolClass: SchoolClass;
  computed: ComputedStudentResult;
}

export function SavedResultsPanel({
  schoolConfig,
  classes,
  studentsByClass,
  onBackToDashboard,
  onEditClass,
  onViewStudentCard,
  onPrintStudent,
  onPrintClass,
  onDownloadClassPdf,
  onViewAnalytics,
  onOpenCertificate,
}: SavedResultsPanelProps) {
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'PASS' | 'FAIL' | 'ABSENT'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [downloadingClassId, setDownloadingClassId] = useState<string | null>(null);
  const pdfTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pdfTimerRef.current) window.clearTimeout(pdfTimerRef.current);
    };
  }, []);

  const failStatusText = getFailStatusLabel(schoolConfig.failStatusLabel);
  const failTitleLabel = `${failStatusText.charAt(0)}${failStatusText.slice(1).toLowerCase()}`;

  const classSummaries = useMemo(() => {
    return classes.map((cls) => {
      const list = studentsByClass[cls.id] || [];
      const computed = computeClassResults(cls, list, schoolConfig.passingPercentage, undefined, {
        failStatusLabel: schoolConfig.failStatusLabel,
        failGradeLabel: schoolConfig.failGradeLabel,
        gradingScale: schoolConfig.gradingScale,
      });
      const passCount = computed.filter((r) => r.statusLabel === 'PASS').length;
      const failCount = computed.filter((r) => r.statusLabel === 'FAIL').length;
      const absentCount = computed.filter((r) => r.statusLabel === 'ABSENT').length;
      return {
        schoolClass: cls,
        computed,
        total: computed.length,
        passCount,
        failCount,
        absentCount,
      };
    });
  }, [
    classes,
    studentsByClass,
    schoolConfig.passingPercentage,
    schoolConfig.failStatusLabel,
    schoolConfig.failGradeLabel,
    schoolConfig.gradingScale,
  ]);

  const flatRows = useMemo<FlatResultRow[]>(() => {
    const q = search.trim().toLowerCase();
    const out: FlatResultRow[] = [];
    for (const s of classSummaries) {
      if (classFilter !== 'all' && s.schoolClass.id !== classFilter) continue;
      for (const r of s.computed) {
        if (statusFilter !== 'all' && r.statusLabel !== statusFilter) continue;
        if (
          q &&
          !String(r?.student?.name || '').toLowerCase().includes(q) &&
          !String(r?.student?.rollNo || '').toLowerCase().includes(q) &&
          !String(s?.schoolClass?.name || '').toLowerCase().includes(q)
        ) {
          continue;
        }
        out.push({ schoolClass: s.schoolClass, computed: r });
      }
    }
    return out;
  }, [classSummaries, classFilter, statusFilter, search]);

  const totalStudents = classSummaries.reduce((sum, s) => sum + s.total, 0);

  const selectedClassSummary = useMemo(
    () =>
      classFilter === 'all'
        ? null
        : classSummaries.find((s) => s.schoolClass.id === classFilter) || null,
    [classSummaries, classFilter]
  );

  const activeStats = useMemo(() => {
    const scope = selectedClassSummary ? [selectedClassSummary] : classSummaries;
    const total = scope.reduce((sum, s) => sum + s.total, 0);
    const passCount = scope.reduce((sum, s) => sum + s.passCount, 0);
    const failCount = scope.reduce((sum, s) => sum + s.failCount, 0);
    const absentCount = scope.reduce((sum, s) => sum + s.absentCount, 0);
    const passPct = total > 0 ? (passCount / total) * 100 : 0;
    const failPct = total > 0 ? (failCount / total) * 100 : 0;
    const absentPct = total > 0 ? (absentCount / total) * 100 : 0;

    // Donut geometry (r = 54 => circumference ~ 339.29)
    const radius = 54;
    const circumference = 2 * Math.PI * radius;
    const passLen = total > 0 ? (passCount / total) * circumference : 0;
    const failLen = total > 0 ? (failCount / total) * circumference : 0;
    const absentLen = total > 0 ? (absentCount / total) * circumference : 0;

    return {
      total,
      passCount,
      failCount,
      absentCount,
      passPct,
      failPct,
      absentPct,
      radius,
      circumference,
      passLen,
      failLen,
      absentLen,
    };
  }, [classSummaries, selectedClassSummary]);

  useEffect(() => {
    setPage(1);
  }, [search, classFilter, statusFilter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(flatRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedRows = useMemo(
    () => flatRows.slice(startIndex, startIndex + pageSize),
    [flatRows, startIndex, pageSize]
  );

  const handleSelectClass = (classId: string) => {
    setClassFilter(classId);
    setStatusFilter('all');
    setPage(1);
  };

  const handleDownloadPdf = (classId: string) => {
    if (downloadingClassId) return;
    setDownloadingClassId(classId);
    Promise.resolve(onDownloadClassPdf(classId))
      .catch(() => {
        // Parent handles PDF error reporting
      })
      .finally(() => {
        if (pdfTimerRef.current) window.clearTimeout(pdfTimerRef.current);
        pdfTimerRef.current = window.setTimeout(() => {
          setDownloadingClassId(null);
          pdfTimerRef.current = null;
        }, 500);
      });
  };

  return (
    <div className="space-y-6">
      {/* Vibrant Amber-Orange Header Banner matching Dashboard Card 3 */}
      <div className="grad-saved relative overflow-hidden rounded-2xl p-6 text-white shadow-[0_12px_30px_-12px_rgba(255,140,0,0.55)] flex flex-wrap items-center justify-between gap-4">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 w-52 h-52 rounded-full bg-white/15"
        />
        <div className="relative z-10 flex items-center gap-3.5">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-white/25 hover:bg-white/35 rounded-xl transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Dashboard
          </button>
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">Saved Results</h2>
            <p className="text-xs sm:text-sm text-white/90">
              Tamam classes aur students — Pass/Fail chart, Edit, Preview, Print ya PDF save karein.
            </p>
          </div>
        </div>
        <div className="relative z-10 text-right">
          <span className="font-mono-num text-4xl sm:text-5xl font-extrabold leading-none">
            {totalStudents}
          </span>
          <span className="block text-[11px] font-semibold text-white/90 mt-0.5">
            Total Result Cards
          </span>
        </div>
      </div>

      {/* Account / Selected-Class Pass Percentage Chart & Class Filter */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-black leading-tight">
                {selectedClassSummary
                  ? `Class ${selectedClassSummary.schoolClass.name}${
                      selectedClassSummary.schoolClass.section
                        ? ` (${selectedClassSummary.schoolClass.section})`
                        : ''
                    } — Pass Percentage`
                  : 'All Students — Pass Percentage Overview'}
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                {selectedClassSummary
                  ? 'Is selected class ke tamam saved students ka pass / fail record.'
                  : 'Aap ke account ke tamam classes aur saved students ka overall pass / fail chart.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="saved-results-class-select" className="sr-only">
              Select Class
            </label>
            <select
              id="saved-results-class-select"
              value={classFilter}
              onChange={(e) => handleSelectClass(e.target.value)}
              className="px-3.5 py-2 text-xs font-bold text-black bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#3d5af1]"
            >
              <option value="all">All Classes ({totalStudents} Students)</option>
              {classSummaries.map(({ schoolClass, total }) => (
                <option key={schoolClass.id} value={schoolClass.id}>
                  Class {schoolClass.name}
                  {schoolClass.section ? ` (${schoolClass.section})` : ''} — {total} Students
                </option>
              ))}
            </select>

            {classFilter !== 'all' && (
              <button
                type="button"
                onClick={() => handleSelectClass('all')}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                Show All
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Donut Chart + Legend */}
          <div className="lg:col-span-5 flex flex-col sm:flex-row items-center gap-5">
            <div className="relative w-36 h-36 shrink-0">
              <svg
                role="img"
                aria-label={`Pass rate chart: ${activeStats.passPct.toFixed(1)}% passed, ${activeStats.failCount} failed, ${activeStats.absentCount} absent out of ${activeStats.total} students`}
                viewBox="0 0 140 140"
                width="144"
                height="144"
                className="w-full h-full -rotate-90"
              >
                <circle
                  cx="70"
                  cy="70"
                  r={activeStats.radius}
                  fill="none"
                  stroke="#f1f5f9"
                  strokeWidth="16"
                />
                {activeStats.passLen > 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={activeStats.radius}
                    fill="none"
                    stroke="#16a34a"
                    strokeWidth="16"
                    strokeDasharray={`${activeStats.passLen} ${activeStats.circumference}`}
                    strokeDashoffset={0}
                  />
                )}
                {activeStats.failLen > 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={activeStats.radius}
                    fill="none"
                    stroke="#dc2626"
                    strokeWidth="16"
                    strokeDasharray={`${activeStats.failLen} ${activeStats.circumference}`}
                    strokeDashoffset={-activeStats.passLen}
                  />
                )}
                {activeStats.absentLen > 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={activeStats.radius}
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="16"
                    strokeDasharray={`${activeStats.absentLen} ${activeStats.circumference}`}
                    strokeDashoffset={-(activeStats.passLen + activeStats.failLen)}
                  />
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-mono-num text-2xl font-extrabold text-black leading-none">
                  {activeStats.passPct.toFixed(1)}%
                </span>
                <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wide mt-1">
                  Pass Rate
                </span>
              </div>
            </div>

            <div className="w-full grid grid-cols-2 gap-2.5 text-left">
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`rounded-xl border p-3 transition-colors text-left ${
                  statusFilter === 'all'
                    ? 'border-slate-900 bg-slate-50'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <p className="text-[11px] font-semibold text-slate-600">Total</p>
                <p className="font-mono-num text-xl font-extrabold text-black mt-0.5">
                  {activeStats.total}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter('PASS')}
                className={`rounded-xl border p-3 transition-colors text-left ${
                  statusFilter === 'PASS'
                    ? 'border-emerald-600 bg-emerald-50'
                    : 'border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50'
                }`}
              >
                <p className="text-[11px] font-semibold text-emerald-800">Passed</p>
                <p className="font-mono-num text-xl font-extrabold text-emerald-700 mt-0.5">
                  {activeStats.passCount}
                </p>
                <p className="font-mono-num text-[10px] font-bold text-emerald-800">
                  {activeStats.passPct.toFixed(1)}%
                </p>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter('FAIL')}
                className={`rounded-xl border p-3 transition-colors text-left ${
                  statusFilter === 'FAIL'
                    ? 'border-red-600 bg-red-50'
                    : 'border-red-200 bg-red-50/40 hover:bg-red-50'
                }`}
              >
                <p className="text-[11px] font-semibold text-red-800">{failTitleLabel}</p>
                <p className="font-mono-num text-xl font-extrabold text-red-600 mt-0.5">
                  {activeStats.failCount}
                </p>
                <p className="font-mono-num text-[10px] font-bold text-red-800">
                  {activeStats.failPct.toFixed(1)}%
                </p>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter('ABSENT')}
                className={`rounded-xl border p-3 transition-colors text-left ${
                  statusFilter === 'ABSENT'
                    ? 'border-amber-600 bg-amber-50'
                    : 'border-amber-200 bg-amber-50/40 hover:bg-amber-50'
                }`}
              >
                <p className="text-[11px] font-semibold text-amber-900">Absent</p>
                <p className="font-mono-num text-xl font-extrabold text-amber-700 mt-0.5">
                  {activeStats.absentCount}
                </p>
                <p className="font-mono-num text-[10px] font-bold text-amber-900">
                  {activeStats.absentPct.toFixed(1)}%
                </p>
              </button>
            </div>
          </div>

          {/* Class-wise Pass Percentage Horizontal Bar Chart */}
          <div className="lg:col-span-7 border-t lg:border-t-0 lg:border-l border-slate-100 pt-4 lg:pt-0 lg:pl-6 space-y-2.5">
            <div className="flex items-center justify-between gap-2 mb-1">
              <p className="text-xs font-bold text-black">
                Class-Wise Pass Percentage (Click a class to filter)
              </p>
              <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" />
                  Pass
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-red-600" />
                  {failTitleLabel}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />
                  Absent
                </span>
              </div>
            </div>

            {classSummaries.length > 0 ? (
              <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                {classSummaries.map(({ schoolClass, total, passCount, failCount, absentCount }) => {
                  const pPct = total > 0 ? (passCount / total) * 100 : 0;
                  const fPct = total > 0 ? (failCount / total) * 100 : 0;
                  const aPct = total > 0 ? (absentCount / total) * 100 : 0;
                  const isSelected = classFilter === schoolClass.id;
                  return (
                    <button
                      key={schoolClass.id}
                      type="button"
                      onClick={() => handleSelectClass(isSelected ? 'all' : schoolClass.id)}
                      className={`w-full text-left rounded-xl border px-3 py-2.5 transition-colors ${
                        isSelected
                          ? 'border-[#3d5af1] bg-indigo-50/60'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-1.5">
                        <span className="font-bold text-black">
                          Class {schoolClass.name}
                          {schoolClass.section ? ` (${schoolClass.section})` : ''}
                        </span>
                        <span className="font-mono-num text-[11px] font-semibold text-slate-700">
                          <span className="text-emerald-700 font-bold">{pPct.toFixed(0)}% Pass</span>
                          {' · '}
                          <span className="text-red-600 font-bold">{failCount} {failTitleLabel}</span>
                          {absentCount > 0 ? ` · ${absentCount} Abs` : ''}
                          {` · ${total} Total`}
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
                        {pPct > 0 && (
                          <div
                            className="h-full bg-emerald-600 transition-all duration-300"
                            style={{ width: `${pPct}%` }}
                          />
                        )}
                        {fPct > 0 && (
                          <div
                            className="h-full bg-red-600 transition-all duration-300"
                            style={{ width: `${fPct}%` }}
                          />
                        )}
                        {aPct > 0 && (
                          <div
                            className="h-full bg-amber-500 transition-all duration-300"
                            style={{ width: `${aPct}%` }}
                          />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-500 py-4">
                Abhi koi class saved nahi hai. Pehle results generate ya scan karein.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Per-Class Quick Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {classSummaries.map(({ schoolClass, total, passCount, failCount, absentCount }) => {
          const isLocked = schoolConfig.globalResultsLocked || schoolClass.resultsLocked;
          const isSelected = classFilter === schoolClass.id;
          return (
            <div
              key={schoolClass.id}
              className={`bg-white border rounded-2xl p-5 flex flex-col justify-between gap-4 transition-colors ${
                isSelected
                  ? 'border-[#3d5af1] ring-2 ring-[#3d5af1]/15'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Class {schoolClass.name}{' '}
                      {schoolClass.section ? `· ${schoolClass.section}` : ''}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {schoolClass.subjects.length} subjects ·{' '}
                      {(schoolClass.rounds?.length || 1)} round
                      {(schoolClass.rounds?.length || 1) > 1 ? 's' : ''}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                      isLocked
                        ? 'bg-red-50 text-red-700 border border-red-100'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-100'
                    }`}
                  >
                    {isLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    {isLocked ? 'Locked' : 'Open'}
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-2 pt-3 border-t border-slate-100 text-center">
                  <div>
                    <p className="font-mono-num text-base font-bold text-slate-900">{total}</p>
                    <p className="text-[10px] text-slate-500">Total</p>
                  </div>
                  <div>
                    <p className="font-mono-num text-base font-bold text-emerald-700">
                      {passCount}
                    </p>
                    <p className="text-[10px] text-slate-500">Pass</p>
                  </div>
                  <div>
                    <p className="font-mono-num text-base font-bold text-red-600">{failCount}</p>
                    <p className="text-[10px] text-slate-500">{failTitleLabel}</p>
                  </div>
                  <div>
                    <p className="font-mono-num text-base font-bold text-amber-600">
                      {absentCount}
                    </p>
                    <p className="text-[10px] text-slate-500">Absent</p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onEditClass(schoolClass.id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#3d5af1] hover:bg-[#324ad1] rounded-lg transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit Marks
                </button>
                <button
                  type="button"
                  onClick={() => onViewAnalytics(schoolClass.id)}
                  disabled={total === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-lg transition-colors disabled:opacity-40"
                >
                  <Trophy className="w-3.5 h-3.5" />
                  Top 3
                </button>
                <button
                  type="button"
                  onClick={() => onPrintClass(schoolClass.id)}
                  disabled={total === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors disabled:opacity-40"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectClass(isSelected ? 'all' : schoolClass.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                    isSelected
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'text-emerald-800 bg-emerald-50 hover:bg-emerald-100'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  {isSelected ? 'Showing' : 'Students'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadPdf(schoolClass.id)}
                  disabled={total === 0 || downloadingClassId === schoolClass.id}
                  aria-busy={downloadingClassId === schoolClass.id}
                  aria-label={`Download Class ${schoolClass.name} PDF`}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors disabled:opacity-40"
                >
                  {downloadingClassId === schoolClass.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  {downloadingClassId === schoolClass.id ? 'PDF...' : 'PDF'}
                </button>
              </div>
            </div>
          );
        })}

        {classes.length === 0 && (
          <div className="md:col-span-2 lg:col-span-3 bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
            Abhi koi class ya result saved nahi hai.
          </div>
        )}
      </div>

      {/* Interactive Bar Graph: Class Performance Overview */}
      <ErrorBoundary
        variant="section"
        sectionTitle="Class Performance Bar Graph"
        resetKeys={[classFilter, statusFilter, search]}
      >
        <PerformanceBarChart
          schoolConfig={schoolConfig}
          classes={classes}
          studentsByClass={studentsByClass}
          classFilter={classFilter}
          statusFilter={statusFilter}
          search={search}
        />
      </ErrorBoundary>

      {/* Searchable All-Students Saved Results Table */}
      <ErrorBoundary
        variant="section"
        sectionTitle="Saved Results Table"
        resetKeys={[classFilter, statusFilter, page]}
      >
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              aria-label="Search students by name, roll number, or class"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student name, roll no, class..."
              className="w-full pl-9 pr-3 py-2 text-xs text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-[#3d5af1]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter student table by class"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-3 py-2 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-[#3d5af1]"
            >
              <option value="all">All Classes</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  Class {cls.name} {cls.section ? `(${cls.section})` : ''}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter student table by result status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'PASS' | 'FAIL' | 'ABSENT')
              }
              className="px-3 py-2 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-[#3d5af1]"
            >
              <option value="all">All Status</option>
              <option value="PASS">PASS</option>
              <option value="FAIL">{failStatusText}</option>
              <option value="ABSENT">ABSENT</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-3 px-4">Roll #</th>
                <th className="py-3 px-4">Student Name</th>
                <th className="py-3 px-4">Class</th>
                <th className="py-3 px-4 text-right">Marks</th>
                <th className="py-3 px-4 text-right">%</th>
                <th className="py-3 px-4 text-center">Grade</th>
                <th className="py-3 px-4 text-center">Pos</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedRows.map(({ schoolClass, computed }) => (
                <tr key={`${schoolClass.id}_${computed.student.id}`} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-mono-num font-semibold text-slate-700">
                    {computed.student.rollNo}
                  </td>
                  <td className="py-3 px-4">
                    <p className="font-semibold text-slate-900">{computed.student.name}</p>
                    {computed.student.fatherName && (
                      <p className="text-[11px] text-slate-500">
                        S/O {computed.student.fatherName}
                      </p>
                    )}
                  </td>
                  <td className="py-3 px-4 text-slate-600">
                    Class {schoolClass.name}
                    {schoolClass.section ? ` (${schoolClass.section})` : ''}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num font-semibold text-slate-900">
                    {computed.totalObtained} / {computed.totalMax}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-slate-700">
                    {computed.percentage.toFixed(1)}%
                  </td>
                  <td className="py-3 px-4 text-center font-bold text-slate-900">
                    {computed.grade}
                  </td>
                  <td className="py-3 px-4 text-center font-mono-num text-slate-600">
                    {computed.positionLabel || '—'}
                  </td>
                  <td className="py-3 px-4 text-center">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-md font-semibold text-[11px] ${
                        computed.statusLabel === 'PASS'
                          ? 'bg-emerald-50 text-emerald-700'
                          : computed.statusLabel === 'FAIL'
                            ? 'bg-red-50 text-red-700'
                            : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {computed.displayStatusLabel || computed.statusLabel}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onViewStudentCard(schoolClass.id, computed.student.id)}
                        aria-label={`View result card for ${computed.student.name}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                        title="View Card"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Card
                      </button>
                      <button
                        type="button"
                        onClick={() => onPrintStudent(schoolClass.id, computed.student.id)}
                        aria-label={`Print result card for ${computed.student.name}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md"
                        title="Print A4 Result Card"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Print
                      </button>
                      {onOpenCertificate && (
                        <button
                          type="button"
                          onClick={() => onOpenCertificate(schoolClass.id, computed.student.id)}
                          aria-label={`Generate certificate for ${computed.student.name}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md"
                          title="Generate Leaving / Character Certificate (SLC)"
                        >
                          <ScrollText className="w-3.5 h-3.5" />
                          Certificate
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {flatRows.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    Koi saved student result nahi mila. Filter ya search change karke dekhein.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {flatRows.length > 0 && (
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700">
            <div className="flex items-center gap-2">
              <span className="font-medium">
                Showing{' '}
                <strong className="font-mono-num text-slate-900">
                  {startIndex + 1}–{Math.min(startIndex + pageSize, flatRows.length)}
                </strong>{' '}
                of <strong className="font-mono-num text-slate-900">{flatRows.length}</strong> students
              </span>
              <select
                aria-label="Rows per page"
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="ml-2 px-2 py-1 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#3d5af1]"
              >
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
                <option value={100}>100 / page</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous page"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <span className="font-mono-num font-semibold text-slate-800 px-1">
                Page {safePage} / {totalPages}
              </span>
              <button
                type="button"
                aria-label="Next page"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
      </ErrorBoundary>
    </div>
  );
}
