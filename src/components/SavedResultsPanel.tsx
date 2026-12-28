import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Download,
  Edit3,
  Eye,
  Loader2,
  Lock,
  MessageCircle,
  PhoneCall,
  Printer,
  ScrollText,
  Search,
  ShieldCheck,
  Trash2,
  Trophy,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_ACADEMY_SUBJECTS } from '../firebase';
import type { ComputedStudentResult, SchoolClass, SchoolConfig, StudentRecord } from '../types/school';
import { computeClassResults, getFailStatusLabel } from '../utils/calculations';
import { loadCachedClasses } from '../utils/offlineStore';
import {
  countPendingVerificationEntries,
  publishVerifiedResultsAllClasses,
} from '../utils/resultVerification';
import { ErrorBoundary } from './ErrorBoundary';
import { PtmCallListPanel } from './PtmCallListPanel';
import { WhatsAppShareModal } from './WhatsAppShareModal';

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
  onOpenChartsHub?: (classId: string, chartType?: 'bar' | 'pie' | 'line') => void;
  isPrincipal?: boolean;
  onDeleteAllResults?: () => Promise<void>;
  onMoveStudents?: (payload: {
    sourceClassId: string;
    targetClassId: string;
    studentIds: string[];
    mode: 'move' | 'copy';
    resetMarks: boolean;
  }) => Promise<void>;
  onNotify?: (msg: string) => void;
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
  onOpenChartsHub,
  isPrincipal = false,
  onDeleteAllResults,
  onMoveStudents,
  onNotify,
}: SavedResultsPanelProps) {
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'PASS' | 'FAIL' | 'ABSENT'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [downloadingClassId, setDownloadingClassId] = useState<string | null>(null);
  const [showDeleteAllModal, setShowDeleteAllModal] = useState(false);
  const [deleteAllConfirmed, setDeleteAllConfirmed] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [deleteAllError, setDeleteAllError] = useState<string | null>(null);
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [moveSourceClassId, setMoveSourceClassId] = useState('');
  const [moveTargetClassId, setMoveTargetClassId] = useState('');
  const [moveMode, setMoveMode] = useState<'move' | 'copy'>('move');
  const [moveResetMarks, setMoveResetMarks] = useState(false);
  const [moveSelectedIds, setMoveSelectedIds] = useState<string[]>([]);
  const [movingStudents, setMovingStudents] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [whatsappTarget, setWhatsappTarget] = useState<{
    schoolClass: SchoolClass;
    result: ComputedStudentResult;
  } | null>(null);
  const [showPtmModal, setShowPtmModal] = useState(false);
  const [syncingQrAll, setSyncingQrAll] = useState(false);
  const [qrSyncProgress, setQrSyncProgress] = useState<{ done: number; total: number } | null>(null);
  const [qrSyncBanner, setQrSyncBanner] = useState<{
    ok: boolean;
    message: string;
    detail?: string;
  } | null>(null);
  const [qrSyncRevision, setQrSyncRevision] = useState(0);
  const pdfTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pdfTimerRef.current) window.clearTimeout(pdfTimerRef.current);
    };
  }, []);

  const failStatusText = getFailStatusLabel(schoolConfig.failStatusLabel);
  const failTitleLabel = `${failStatusText.charAt(0)}${failStatusText.slice(1).toLowerCase()}`;

  const effectiveClasses = useMemo(() => {
    const byId = new Map<string, SchoolClass>();
    for (const cls of classes) {
      byId.set(cls.id, cls);
    }
    const cachedById = new Map(loadCachedClasses().map((c) => [c.id, c]));
    for (const [cid, list] of Object.entries(studentsByClass)) {
      if (!Array.isArray(list) || list.length === 0 || byId.has(cid)) continue;
      const cachedMatch = cachedById.get(cid);
      if (cachedMatch) {
        byId.set(cid, cachedMatch);
      } else {
        const sampleStu = list[0];
        byId.set(cid, {
          id: cid,
          principalId: sampleStu?.principalId || schoolConfig.principalId,
          classKey: cid,
          name: 'Saved Class',
          section: '',
          examTitle: 'Result',
          passingPercentage: schoolConfig.passingPercentage || 33,
          resultsLocked: false,
          subjects: DEFAULT_ACADEMY_SUBJECTS.map((s) => ({ ...s })),
        });
      }
    }
    return Array.from(byId.values());
  }, [classes, studentsByClass, schoolConfig.principalId, schoolConfig.passingPercentage]);

  const classSummaries = useMemo(() => {
    return effectiveClasses.map((cls) => {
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
    effectiveClasses,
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
  const totalFailAbsentStudents = classSummaries.reduce(
    (sum, s) => sum + s.failCount + s.absentCount,
    0
  );
  const allPtmRows = useMemo(
    () =>
      classSummaries.flatMap((s) =>
        s.computed.map((result) => ({ schoolClass: s.schoolClass, result }))
      ),
    [classSummaries]
  );

  const pendingQrStats = useMemo(() => {
    void qrSyncRevision;
    return countPendingVerificationEntries(schoolConfig, allPtmRows);
  }, [schoolConfig, allPtmRows, qrSyncRevision]);

  const handleSyncAllQrCodes = async () => {
    if (syncingQrAll || allPtmRows.length === 0) return;
    const totalCount = allPtmRows.length;
    setSyncingQrAll(true);
    setQrSyncProgress({ done: 0, total: totalCount });
    setQrSyncBanner(null);

    let safetyTimer: ReturnType<typeof setTimeout> | null = null;
    try {
      const safetyTimeoutMs = Math.max(25000, Math.min(180000, Math.ceil(totalCount / 4) * 12000 + 5000));
      const safetyTimeoutPromise = new Promise<never>((_, reject) => {
        safetyTimer = setTimeout(() => {
          reject(
            new Error(
              `QR sync timed out after ${Math.round(safetyTimeoutMs / 1000)} seconds. Check your internet connection or Firestore rules and try again.`
            )
          );
        }, safetyTimeoutMs);
      });

      const summary = await Promise.race([
        publishVerifiedResultsAllClasses(schoolConfig, allPtmRows, {
          force: true,
          queueIfOffline: true,
          onProgress: (done, total) => setQrSyncProgress({ done, total }),
        }),
        safetyTimeoutPromise,
      ]);

      setQrSyncRevision((r) => r + 1);
      if (summary.failed === 0) {
        const totalOk = summary.synced + summary.skipped;
        const msg = `Synced ${totalOk}/${totalCount} QR record${totalOk === 1 ? '' : 's'} successfully`;
        setQrSyncBanner({ ok: true, message: msg });
        onNotify?.(msg);
      } else {
        const firstBad = summary.failedStudents?.[0];
        const msg = summary.queuedOffline
          ? `Offline: ${summary.queuedOffline} QR records queued for auto-sync.`
          : firstBad
            ? `Failed on ${firstBad.studentName}: ${firstBad.error}`
            : `Synced ${summary.synced}/${totalCount}, failed ${summary.failed} QR records.`;
        setQrSyncBanner({
          ok: false,
          message: msg,
          detail: summary.lastError && summary.lastError !== firstBad?.error ? summary.lastError : undefined,
        });
        onNotify?.(msg);
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Failed to sync QR verification records.';
      setQrSyncBanner({
        ok: false,
        message: 'QR Sync Failed',
        detail: errMsg,
      });
      onNotify?.(`QR Sync Error: ${errMsg}`);
    } finally {
      if (safetyTimer !== null) clearTimeout(safetyTimer);
      setSyncingQrAll(false);
      setQrSyncProgress(null);
    }
  };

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

  const canDeleteAll = Boolean(
    isPrincipal && onDeleteAllResults && (effectiveClasses.length > 0 || totalStudents > 0)
  );

  const openDeleteAllModal = () => {
    setDeleteAllConfirmed(false);
    setDeleteAllError(null);
    setShowDeleteAllModal(true);
  };

  const closeDeleteAllModal = () => {
    if (deletingAll) return;
    setShowDeleteAllModal(false);
    setDeleteAllConfirmed(false);
    setDeleteAllError(null);
  };

  const handleConfirmDeleteAll = async () => {
    if (!onDeleteAllResults || !deleteAllConfirmed || deletingAll) return;
    setDeletingAll(true);
    setDeleteAllError(null);
    try {
      await onDeleteAllResults();
      setClassFilter('all');
      setStatusFilter('all');
      setSearch('');
      setPage(1);
      setShowDeleteAllModal(false);
      setDeleteAllConfirmed(false);
    } catch (err) {
      setDeleteAllError(
        err instanceof Error
          ? err.message
          : 'Tamam results delete karte waqt error aya. Dobara koshish karein.'
      );
    } finally {
      setDeletingAll(false);
    }
  };

  const canMoveResults = Boolean(isPrincipal && onMoveStudents && effectiveClasses.length > 0);
  const moveSourceStudents = useMemo(
    () => (moveSourceClassId ? studentsByClass[moveSourceClassId] || [] : []),
    [moveSourceClassId, studentsByClass]
  );
  const moveTargetOptions = useMemo(
    () => effectiveClasses.filter((c) => c.id !== moveSourceClassId),
    [effectiveClasses, moveSourceClassId]
  );

  const openMoveModal = (preferredSourceId?: string) => {
    const initialSource =
      preferredSourceId ||
      (classFilter !== 'all' ? classFilter : '') ||
      effectiveClasses.find((c) => (studentsByClass[c.id]?.length || 0) > 0)?.id ||
      effectiveClasses[0]?.id ||
      '';
    const initialTarget = effectiveClasses.find((c) => c.id !== initialSource)?.id || '';
    const initialStudents = initialSource ? studentsByClass[initialSource] || [] : [];

    setMoveSourceClassId(initialSource);
    setMoveTargetClassId(initialTarget);
    setMoveMode('move');
    setMoveResetMarks(false);
    setMoveSelectedIds(initialStudents.map((s) => s.id));
    setMoveError(null);
    setShowMoveModal(true);
  };

  const closeMoveModal = () => {
    if (movingStudents) return;
    setShowMoveModal(false);
    setMoveError(null);
  };

  const handleChangeMoveSource = (nextSourceId: string) => {
    setMoveSourceClassId(nextSourceId);
    const nextStudents = nextSourceId ? studentsByClass[nextSourceId] || [] : [];
    setMoveSelectedIds(nextStudents.map((s) => s.id));
    if (moveTargetClassId === nextSourceId) {
      setMoveTargetClassId(effectiveClasses.find((c) => c.id !== nextSourceId)?.id || '');
    }
    setMoveError(null);
  };

  const toggleMoveStudent = (studentId: string) => {
    setMoveSelectedIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  };

  const handleConfirmMoveStudents = async () => {
    if (!onMoveStudents || movingStudents) return;
    if (!moveSourceClassId || !moveTargetClassId || moveSourceClassId === moveTargetClassId) {
      setMoveError('Source aur Target class alag select karein.');
      return;
    }
    if (moveSelectedIds.length === 0) {
      setMoveError('Move karne ke liye kam az kam ek student select karein.');
      return;
    }

    setMovingStudents(true);
    setMoveError(null);
    try {
      await onMoveStudents({
        sourceClassId: moveSourceClassId,
        targetClassId: moveTargetClassId,
        studentIds: moveSelectedIds,
        mode: moveMode,
        resetMarks: moveResetMarks,
      });
      setShowMoveModal(false);
      setClassFilter(moveTargetClassId);
      setStatusFilter('all');
      setPage(1);
    } catch (err) {
      setMoveError(
        err instanceof Error
          ? err.message
          : 'Students move karte waqt error aya. Dobara koshish karein.'
      );
    } finally {
      setMovingStudents(false);
    }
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
        <div className="relative z-10 flex flex-wrap items-center gap-3 sm:gap-4">
          {onOpenChartsHub && (
            <button
              type="button"
              onClick={() => onOpenChartsHub(classFilter, 'bar')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-900 bg-white hover:bg-amber-50 rounded-xl shadow-xs transition-colors cursor-pointer"
            >
              <BarChart3 className="w-4 h-4 text-[#3d5af1]" aria-hidden="true" />
              Open Charts
            </button>
          )}
          {schoolConfig.showQrCode !== false && totalStudents > 0 && (
            <button
              type="button"
              onClick={handleSyncAllQrCodes}
              disabled={syncingQrAll}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl shadow-sm transition-all cursor-pointer disabled:opacity-60 border ${
                pendingQrStats.pending > 0
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400/50'
                  : 'bg-white text-slate-900 hover:bg-emerald-50 border-white/40'
              }`}
              title="Publish or re-sync all student QR verification records to Firestore"
            >
              {syncingQrAll ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : pendingQrStats.pending > 0 ? (
                <CloudUpload className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-emerald-600" aria-hidden="true" />
              )}
              {syncingQrAll && qrSyncProgress
                ? `Syncing ${Math.min(Math.max(1, qrSyncProgress.done || 1), qrSyncProgress.total)}/${qrSyncProgress.total}...`
                : pendingQrStats.pending > 0
                  ? `Sync All QR Codes (${pendingQrStats.pending} Pending)`
                  : 'Re-Sync All QR Codes'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowPtmModal(true)}
            disabled={totalStudents === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 border border-white/25 rounded-xl shadow-sm transition-all disabled:opacity-45 cursor-pointer"
          >
            <PhoneCall className="w-4 h-4" aria-hidden="true" />
            PTM Call List ({totalFailAbsentStudents})
          </button>
          {canMoveResults && (
            <button
              type="button"
              onClick={() => openMoveModal()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 border border-white/25 rounded-xl shadow-sm transition-all cursor-pointer"
            >
              <ArrowRightLeft className="w-4 h-4" aria-hidden="true" />
              Move on Result
            </button>
          )}
          {canDeleteAll && (
            <button
              type="button"
              onClick={openDeleteAllModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 border border-white/25 rounded-xl shadow-sm transition-all cursor-pointer"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              Delete All Results
            </button>
          )}
          <div className="text-right">
            <span className="font-mono-num text-4xl sm:text-5xl font-extrabold leading-none">
              {totalStudents}
            </span>
            <span className="block text-[11px] font-semibold text-white/90 mt-0.5">
              Total Result Cards
            </span>
          </div>
        </div>
      </div>

      {qrSyncBanner && (
        <div
          className={`rounded-xl border p-3.5 text-xs flex items-start justify-between gap-3 ${
            qrSyncBanner.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {qrSyncBanner.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            )}
            <div>
              <p className="font-bold">{qrSyncBanner.message}</p>
              {qrSyncBanner.detail && (
                <p className="font-mono text-[11px] mt-0.5 break-all">{qrSyncBanner.detail}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setQrSyncBanner(null)}
            className="text-slate-500 hover:text-slate-800 shrink-0"
            aria-label="Dismiss QR sync status"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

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
                {canMoveResults && classes.length >= 2 && total > 0 && (
                  <button
                    type="button"
                    onClick={() => openMoveModal(schoolClass.id)}
                    aria-label={`Move students from Class ${schoolClass.name}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors cursor-pointer"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    Move
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {effectiveClasses.length === 0 && (
          <div className="md:col-span-2 lg:col-span-3 bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
            Abhi koi class ya result saved nahi hai.
          </div>
        )}
      </div>

      {/* Searchable All-Students Saved Results Table */}
      <ErrorBoundary
        variant="section"
        sectionTitle="Saved Results Table"
        resetKeys={[classFilter, statusFilter, page]}
        onReset={() => {
          setSearch('');
          setClassFilter('all');
          setStatusFilter('all');
          setPage(1);
        }}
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
              {effectiveClasses.map((cls) => (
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
                      <button
                        type="button"
                        onClick={() => setWhatsappTarget({ schoolClass, result: computed })}
                        aria-label={`Send result of ${computed.student.name} on WhatsApp`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-white bg-gradient-to-r from-[#25D366] to-[#128C7E] hover:opacity-95 rounded-md cursor-pointer"
                        title="Send Result on WhatsApp"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WhatsApp
                      </button>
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

      {/* Safe Confirmation Modal for Delete All Results */}
      {showDeleteAllModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-all-results-title"
          onClick={closeDeleteAllModal}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl border border-red-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-red-600 to-rose-600 px-5 py-4 flex items-center justify-between text-white">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 id="delete-all-results-title" className="text-base font-extrabold leading-tight">
                    Delete All Results
                  </h3>
                  <p className="text-[11px] text-red-100">
                    Is account ka tamam saved result data
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeDeleteAllModal}
                disabled={deletingAll}
                aria-label="Close confirmation dialog"
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 transition-colors disabled:opacity-40 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-900 space-y-1.5">
                <p className="font-bold">
                  Aap is account ki tamam classes aur student result cards delete karne ja rahe hain:
                </p>
                <div className="flex items-center gap-4 pt-1 font-mono-num text-sm font-extrabold text-red-700">
                  <span>{classes.length} Classes</span>
                  <span>•</span>
                  <span>{totalStudents} Result Cards</span>
                </div>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                Online hone ki soorat mein delete hone wala data <strong>15 din</strong> ke liye{' '}
                <strong>Recovery Vault (Trash)</strong> mein mehfooz archive kar diya jayega taake zaroorat
                par restore ho sake.
              </p>

              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={deleteAllConfirmed}
                  disabled={deletingAll}
                  onChange={(e) => setDeleteAllConfirmed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-red-600 rounded"
                />
                <span className="text-xs font-semibold text-slate-800">
                  Haan, main is account ke tamam saved results ({classes.length} classes, {totalStudentLabel(totalStudents)}) delete karna chahta/chahti hoon.
                </span>
              </label>

              {deleteAllError && (
                <div className="rounded-xl bg-red-50 border border-red-300 px-3 py-2 text-xs font-semibold text-red-700">
                  {deleteAllError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={closeDeleteAllModal}
                  disabled={deletingAll}
                  className="px-4 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors disabled:opacity-40 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteAll}
                  disabled={!deleteAllConfirmed || deletingAll}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 rounded-xl shadow-sm transition-all disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  {deletingAll ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      Deleting...
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Yes, Delete All
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Move on Result Modal (Move or Copy Students Between Classes) */}
      {showMoveModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="move-on-result-title"
          onClick={closeMoveModal}
        >
          <div
            className="w-full max-w-lg max-h-[90vh] flex flex-col bg-white rounded-2xl border border-indigo-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-4 flex items-center justify-between text-white shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
                  <ArrowRightLeft className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 id="move-on-result-title" className="text-base font-extrabold leading-tight">
                    Move on Result
                  </h3>
                  <p className="text-[11px] text-indigo-100">
                    Ek class ke students ko dusri class mein move ya copy karein
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeMoveModal}
                disabled={movingStudents}
                aria-label="Close move dialog"
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 transition-colors disabled:opacity-40 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              {classes.length < 2 ? (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900 space-y-2">
                  <p className="font-bold">Move karne ke liye kam az kam 2 classes honi chahiye.</p>
                  <p className="text-amber-800">
                    Pehle Dashboard se ek nayi target class banayein, phir wapas aakar students ko us
                    class mein move karein.
                  </p>
                </div>
              ) : (
                <>
                  {/* From & To Class Selectors */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="move-source-class"
                        className="block text-[11px] font-bold text-slate-700 mb-1"
                      >
                        From Class (Source)
                      </label>
                      <select
                        id="move-source-class"
                        value={moveSourceClassId}
                        disabled={movingStudents}
                        onChange={(e) => handleChangeMoveSource(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-indigo-500"
                      >
                        {classes.map((cls) => (
                          <option key={cls.id} value={cls.id}>
                            Class {cls.name}
                            {cls.section ? ` (${cls.section})` : ''} —{' '}
                            {studentsByClass[cls.id]?.length || 0} students
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="move-target-class"
                        className="block text-[11px] font-bold text-slate-700 mb-1"
                      >
                        To Class (Target)
                      </label>
                      <select
                        id="move-target-class"
                        value={moveTargetClassId}
                        disabled={movingStudents}
                        onChange={(e) => {
                          setMoveTargetClassId(e.target.value);
                          setMoveError(null);
                        }}
                        className="w-full px-3 py-2 text-xs font-semibold text-slate-900 bg-indigo-50/50 border border-indigo-300 rounded-xl focus:outline-none focus:border-indigo-600"
                      >
                        {moveTargetOptions.map((cls) => (
                          <option key={cls.id} value={cls.id}>
                            Class {cls.name}
                            {cls.section ? ` (${cls.section})` : ''} —{' '}
                            {studentsByClass[cls.id]?.length || 0} students
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Mode Toggle: Move vs Copy */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={movingStudents}
                      onClick={() => setMoveMode('move')}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        moveMode === 'move'
                          ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500/30'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <p className="text-xs font-extrabold text-slate-900">Move (Shift)</p>
                      <p className="text-[10px] text-slate-600 mt-0.5">
                        Purani class se hata kar nayi mein shift
                      </p>
                    </button>
                    <button
                      type="button"
                      disabled={movingStudents}
                      onClick={() => setMoveMode('copy')}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        moveMode === 'copy'
                          ? 'border-emerald-500 bg-emerald-50 ring-1 ring-emerald-500/30'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <p className="text-xs font-extrabold text-slate-900">Copy</p>
                      <p className="text-[10px] text-slate-600 mt-0.5">
                        Purani class mein bhi rakhein aur nayi mein add
                      </p>
                    </button>
                  </div>

                  {/* Marks Option: Keep vs Fresh */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={movingStudents}
                      onClick={() => setMoveResetMarks(false)}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        !moveResetMarks
                          ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500/30'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <p className="text-xs font-extrabold text-slate-900">Keep Marks</p>
                      <p className="text-[10px] text-slate-600 mt-0.5">
                        Matching subjects ke marks sath jayenge
                      </p>
                    </button>
                    <button
                      type="button"
                      disabled={movingStudents}
                      onClick={() => setMoveResetMarks(true)}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        moveResetMarks
                          ? 'border-amber-500 bg-amber-50 ring-1 ring-amber-500/30'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <p className="text-xs font-extrabold text-slate-900">Fresh Session</p>
                      <p className="text-[10px] text-slate-600 mt-0.5">
                        Sirf students shift hon, marks reset hon
                      </p>
                    </button>
                  </div>

                  {/* Student Checklist */}
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          disabled={movingStudents || moveSourceStudents.length === 0}
                          checked={
                            moveSourceStudents.length > 0 &&
                            moveSelectedIds.length === moveSourceStudents.length
                          }
                          onChange={(e) =>
                            setMoveSelectedIds(
                              e.target.checked ? moveSourceStudents.map((s) => s.id) : []
                            )
                          }
                          className="w-4 h-4 accent-indigo-600 rounded"
                        />
                        Select All Students
                      </label>
                      <span className="font-mono-num text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md">
                        {moveSelectedIds.length} / {moveSourceStudents.length}
                      </span>
                    </div>

                    <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
                      {moveSourceStudents.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-500">
                          Is class mein abhi koi student nahi hai.
                        </p>
                      ) : (
                        moveSourceStudents.map((stu) => {
                          const checked = moveSelectedIds.includes(stu.id);
                          return (
                            <label
                              key={stu.id}
                              className={`flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer transition-colors ${
                                checked ? 'bg-indigo-50/40' : 'hover:bg-slate-50'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={movingStudents}
                                onChange={() => toggleMoveStudent(stu.id)}
                                className="w-4 h-4 accent-indigo-600 rounded shrink-0"
                              />
                              <span className="font-mono-num font-bold text-slate-600 w-12 shrink-0">
                                #{stu.rollNo}
                              </span>
                              <span className="font-semibold text-slate-900 truncate flex-1">
                                {stu.name}
                              </span>
                              {stu.fatherName && (
                                <span className="text-[11px] text-slate-500 truncate max-w-[120px]">
                                  {stu.fatherName}
                                </span>
                              )}
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {moveError && (
                    <div className="rounded-xl bg-red-50 border border-red-300 px-3 py-2 text-xs font-semibold text-red-700">
                      {moveError}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={closeMoveModal}
                disabled={movingStudents}
                className="px-4 py-2 text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl transition-colors disabled:opacity-40 cursor-pointer"
              >
                {classes.length < 2 ? 'Close' : 'Cancel'}
              </button>
              {classes.length >= 2 && (
                <button
                  type="button"
                  onClick={handleConfirmMoveStudents}
                  disabled={
                    movingStudents ||
                    moveSelectedIds.length === 0 ||
                    !moveTargetClassId ||
                    moveSourceClassId === moveTargetClassId
                  }
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white rounded-xl shadow-sm transition-all disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${
                    moveMode === 'move'
                      ? 'bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500'
                      : 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500'
                  }`}
                >
                  {movingStudents ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      {moveMode === 'move' ? 'Moving...' : 'Copying...'}
                    </>
                  ) : (
                    <>
                      <ArrowRightLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      {moveMode === 'move' ? 'Move' : 'Copy'} {moveSelectedIds.length} Student
                      {moveSelectedIds.length === 1 ? '' : 's'}
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {whatsappTarget && (
        <WhatsAppShareModal
          schoolConfig={schoolConfig}
          schoolClass={whatsappTarget.schoolClass}
          result={whatsappTarget.result}
          onClose={() => setWhatsappTarget(null)}
        />
      )}

      {showPtmModal && (
        <PtmCallListPanel
          schoolConfig={schoolConfig}
          rows={allPtmRows}
          classes={classes}
          onViewStudentCard={(cid, sid) => {
            setShowPtmModal(false);
            onViewStudentCard(cid, sid);
          }}
          title="PTM Call List — All Fail & Kamzor Bachay"
          showClassFilter
          isModal
          onClose={() => setShowPtmModal(false)}
        />
      )}
    </div>
  );
}

function totalStudentLabel(count: number): string {
  return `${count} result card${count === 1 ? '' : 's'}`;
}
