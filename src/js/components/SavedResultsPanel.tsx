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
} from './Icons';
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
    <div className="saved-results__box">
      {/* Vibrant Amber-Orange Header Banner matching Dashboard Card 3 */}
      <div className="saved-results__box--2 grad-saved">
        <div
          aria-hidden="true"
          className="saved-results__box--3"
        />
        <div className="saved-results__box--4">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="saved-results__btn"
          >
            <ArrowLeft className="saved-results__icon" />
            Dashboard
          </button>
          <div>
            <h2 className="saved-results__heading">Saved Results</h2>
            <p className="saved-results__text">
              Tamam classes aur students — Pass/Fail chart, Edit, Preview, Print ya PDF save karein.
            </p>
          </div>
        </div>
        <div className="saved-results__box--5">
          {onOpenChartsHub && (
            <button
              type="button"
              onClick={() => onOpenChartsHub(classFilter, 'bar')}
              className="saved-results__btn--2"
            >
              <BarChart3 className="saved-results__icon--2" aria-hidden="true" />
              Open Charts
            </button>
          )}
          {schoolConfig.showQrCode !== false && totalStudents > 0 && (
            <button
              type="button"
              onClick={handleSyncAllQrCodes}
              disabled={syncingQrAll}
              className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-3_5 rs-py-2 rs-text-xs rs-font-bold rs-rounded-xl rs-shadow-sm rs-transition-all rs-cursor-pointer rs-dis-opacity-60 rs-border ${
                pendingQrStats.pending > 0
                  ? 'rs-bg-emerald-600 rs-h-bg-emerald-500 rs-text-white rs-border-emerald-400-50'
                  : 'rs-bg-white rs-text-slate-900 rs-h-bg-emerald-50 rs-border-white-40'
              }`}
              title="Publish or re-sync all student QR verification records to Firestore"
            >
              {syncingQrAll ? (
                <Loader2 className="saved-results__icon--3" aria-hidden="true" />
              ) : pendingQrStats.pending > 0 ? (
                <CloudUpload className="saved-results__icon" aria-hidden="true" />
              ) : (
                <ShieldCheck className="saved-results__icon--4" aria-hidden="true" />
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
            className="saved-results__btn--3"
          >
            <PhoneCall className="saved-results__icon" aria-hidden="true" />
            PTM Call List ({totalFailAbsentStudents})
          </button>
          {canMoveResults && (
            <button
              type="button"
              onClick={() => openMoveModal()}
              className="saved-results__btn--4"
            >
              <ArrowRightLeft className="saved-results__icon" aria-hidden="true" />
              Move on Result
            </button>
          )}
          {canDeleteAll && (
            <button
              type="button"
              onClick={openDeleteAllModal}
              className="saved-results__btn--5"
            >
              <Trash2 className="saved-results__icon" aria-hidden="true" />
              Delete All Results
            </button>
          )}
          <div className="saved-results__box--6">
            <span className="saved-results__label font-mono-num">
              {totalStudents}
            </span>
            <span className="saved-results__label--2">
              Total Result Cards
            </span>
          </div>
        </div>
      </div>

      {qrSyncBanner && (
        <div
          className={`rs-rounded-xl rs-border rs-p-3_5 rs-text-xs rs-flex rs-items-start rs-justify-between rs-gap-3 ${
            qrSyncBanner.ok
              ? 'rs-bg-emerald-50 rs-border-emerald-200 rs-text-emerald-900'
              : 'rs-bg-red-50 rs-border-red-200 rs-text-red-900'
          }`}
        >
          <div className="saved-results__box--7">
            {qrSyncBanner.ok ? (
              <CheckCircle2 className="saved-results__icon--5" />
            ) : (
              <AlertTriangle className="saved-results__icon--6" />
            )}
            <div>
              <p className="saved-results__text--2">{qrSyncBanner.message}</p>
              {qrSyncBanner.detail && (
                <p className="saved-results__text--3">{qrSyncBanner.detail}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setQrSyncBanner(null)}
            className="saved-results__btn--6"
            aria-label="Dismiss QR sync status"
          >
            <X className="saved-results__icon" />
          </button>
        </div>
      )}

      {/* Per-Class Quick Summary Cards */}
      <div className="saved-results__box--8">
        {classSummaries.map(({ schoolClass, total, passCount, failCount, absentCount }) => {
          const isLocked = schoolConfig.globalResultsLocked || schoolClass.resultsLocked;
          const isSelected = classFilter === schoolClass.id;
          return (
            <div
              key={schoolClass.id}
              className={`rs-bg-white rs-border rs-rounded-2xl rs-p-5 rs-flex rs-flex-col rs-justify-between rs-gap-4 rs-transition-colors ${
                isSelected
                  ? 'rs-border-3d5af1 rs-ring-2 rs-ring-3d5af1-15'
                  : 'rs-border-slate-200 rs-h-border-slate-300'
              }`}
            >
              <div>
                <div className="saved-results__box--9">
                  <div>
                    <h3 className="saved-results__subheading">
                      Class {schoolClass.name}{' '}
                      {schoolClass.section ? `· ${schoolClass.section}` : ''}
                    </h3>
                    <p className="saved-results__text--4">
                      {schoolClass.subjects.length} subjects ·{' '}
                      {(schoolClass.rounds?.length || 1)} round
                      {(schoolClass.rounds?.length || 1) > 1 ? 's' : ''}
                    </p>
                  </div>
                  <span
                    className={`rs-inline-flex rs-items-center rs-gap-1 rs-px-2 rs-py-0_5 rs-rounded-md rs-text-11px rs-font-semibold ${
                      isLocked
                        ? 'rs-bg-red-50 rs-text-red-700 rs-border rs-border-red-100'
                        : 'rs-bg-emerald-50 rs-text-emerald-700 rs-border rs-border-emerald-100'
                    }`}
                  >
                    {isLocked ? <Lock className="saved-results__icon--7" /> : <Unlock className="saved-results__icon--7" />}
                    {isLocked ? 'Locked' : 'Open'}
                  </span>
                </div>

                <div className="saved-results__box--10">
                  <div>
                    <p className="saved-results__subheading font-mono-num">{total}</p>
                    <p className="saved-results__text--5">Total</p>
                  </div>
                  <div>
                    <p className="saved-results__text--6 font-mono-num">
                      {passCount}
                    </p>
                    <p className="saved-results__text--5">Pass</p>
                  </div>
                  <div>
                    <p className="saved-results__text--7 font-mono-num">{failCount}</p>
                    <p className="saved-results__text--5">{failTitleLabel}</p>
                  </div>
                  <div>
                    <p className="saved-results__text--8 font-mono-num">
                      {absentCount}
                    </p>
                    <p className="saved-results__text--5">Absent</p>
                  </div>
                </div>
              </div>

              <div className="saved-results__box--11">
                <button
                  type="button"
                  onClick={() => onEditClass(schoolClass.id)}
                  className="saved-results__btn--7"
                >
                  <Edit3 className="saved-results__icon--8" />
                  Edit Marks
                </button>
                <button
                  type="button"
                  onClick={() => onViewAnalytics(schoolClass.id)}
                  disabled={total === 0}
                  className="saved-results__btn--8"
                >
                  <Trophy className="saved-results__icon--8" />
                  Top 3
                </button>
                <button
                  type="button"
                  onClick={() => onPrintClass(schoolClass.id)}
                  disabled={total === 0}
                  className="saved-results__btn--9"
                >
                  <Printer className="saved-results__icon--8" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectClass(isSelected ? 'all' : schoolClass.id)}
                  className={`rs-inline-flex rs-items-center rs-gap-1 rs-px-2_5 rs-py-1_5 rs-text-xs rs-font-semibold rs-rounded-lg rs-transition-colors ${
                    isSelected
                      ? 'rs-bg-emerald-600 rs-text-white rs-h-bg-emerald-700'
                      : 'rs-text-emerald-800 rs-bg-emerald-50 rs-h-bg-emerald-100'
                  }`}
                >
                  <Users className="saved-results__icon--8" />
                  {isSelected ? 'Showing' : 'Students'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadPdf(schoolClass.id)}
                  disabled={total === 0 || downloadingClassId === schoolClass.id}
                  aria-busy={downloadingClassId === schoolClass.id}
                  aria-label={`Download Class ${schoolClass.name} PDF`}
                  className="saved-results__btn--9"
                >
                  {downloadingClassId === schoolClass.id ? (
                    <Loader2 className="saved-results__icon--9" />
                  ) : (
                    <Download className="saved-results__icon--8" />
                  )}
                  {downloadingClassId === schoolClass.id ? 'PDF...' : 'PDF'}
                </button>
                {canMoveResults && classes.length >= 2 && total > 0 && (
                  <button
                    type="button"
                    onClick={() => openMoveModal(schoolClass.id)}
                    aria-label={`Move students from Class ${schoolClass.name}`}
                    className="saved-results__btn--10"
                  >
                    <ArrowRightLeft className="saved-results__icon--8" />
                    Move
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {effectiveClasses.length === 0 && (
          <div className="saved-results__box--12">
            Abhi koi class ya result saved nahi hai.
          </div>
        )}
      </div>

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
      <div className="saved-results__box--13">
        <div className="saved-results__box--14">
          <div className="saved-results__box--15">
            <Search className="saved-results__icon--10" aria-hidden="true" />
            <input
              type="text"
              aria-label="Search students by name, roll number, or class"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student name, roll no, class..."
              className="saved-results__input"
            />
          </div>
          <div className="saved-results__box--16">
            <select
              aria-label="Filter student table by class"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="saved-results__select"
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
              className="saved-results__select"
            >
              <option value="all">All Status</option>
              <option value="PASS">PASS</option>
              <option value="FAIL">{failStatusText}</option>
              <option value="ABSENT">ABSENT</option>
            </select>
          </div>
        </div>

        <div className="saved-results__box--17">
          <table className="saved-results__table">
            <thead>
              <tr className="saved-results__row">
                <th className="saved-results__th">Roll #</th>
                <th className="saved-results__th">Student Name</th>
                <th className="saved-results__th">Class</th>
                <th className="saved-results__th--2">Marks</th>
                <th className="saved-results__th--2">%</th>
                <th className="saved-results__th--3">Grade</th>
                <th className="saved-results__th--3">Pos</th>
                <th className="saved-results__th--3">Status</th>
                <th className="saved-results__th--2">Actions</th>
              </tr>
            </thead>
            <tbody className="saved-results__tbody">
              {paginatedRows.map(({ schoolClass, computed }) => (
                <tr key={`${schoolClass.id}_${computed.student.id}`} className="saved-results__row--2">
                  <td className="saved-results__td font-mono-num">
                    {computed.student.rollNo}
                  </td>
                  <td className="saved-results__th">
                    <p className="saved-results__text--9">{computed.student.name}</p>
                    {computed.student.fatherName && (
                      <p className="saved-results__text--10">
                        S/O {computed.student.fatherName}
                      </p>
                    )}
                  </td>
                  <td className="saved-results__td--2">
                    Class {schoolClass.name}
                    {schoolClass.section ? ` (${schoolClass.section})` : ''}
                  </td>
                  <td className="saved-results__td--3 font-mono-num">
                    {computed.totalObtained} / {computed.totalMax}
                  </td>
                  <td className="saved-results__td--4 font-mono-num">
                    {computed.percentage.toFixed(1)}%
                  </td>
                  <td className="saved-results__td--5">
                    {computed.grade}
                  </td>
                  <td className="saved-results__td--6 font-mono-num">
                    {computed.positionLabel || '—'}
                  </td>
                  <td className="saved-results__th--3">
                    <span
                      className={`rs-inline-block rs-px-2 rs-py-0_5 rs-rounded-md rs-font-semibold rs-text-11px ${
                        computed.statusLabel === 'PASS'
                          ? 'rs-bg-emerald-50 rs-text-emerald-700'
                          : computed.statusLabel === 'FAIL'
                            ? 'rs-bg-red-50 rs-text-red-700'
                            : 'rs-bg-amber-50 rs-text-amber-700'
                      }`}
                    >
                      {computed.displayStatusLabel || computed.statusLabel}
                    </span>
                  </td>
                  <td className="saved-results__th--2">
                    <div className="saved-results__box--18">
                      <button
                        type="button"
                        onClick={() => onViewStudentCard(schoolClass.id, computed.student.id)}
                        aria-label={`View result card for ${computed.student.name}`}
                        className="saved-results__btn--11"
                        title="View Card"
                      >
                        <Eye className="saved-results__icon--8" />
                        Card
                      </button>
                      <button
                        type="button"
                        onClick={() => onPrintStudent(schoolClass.id, computed.student.id)}
                        aria-label={`Print result card for ${computed.student.name}`}
                        className="saved-results__btn--12"
                        title="Print A4 Result Card"
                      >
                        <Printer className="saved-results__icon--8" />
                        Print
                      </button>
                      {onOpenCertificate && (
                        <button
                          type="button"
                          onClick={() => onOpenCertificate(schoolClass.id, computed.student.id)}
                          aria-label={`Generate certificate for ${computed.student.name}`}
                          className="saved-results__btn--13"
                          title="Generate Leaving / Character Certificate (SLC)"
                        >
                          <ScrollText className="saved-results__icon--8" />
                          Certificate
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setWhatsappTarget({ schoolClass, result: computed })}
                        aria-label={`Send result of ${computed.student.name} on WhatsApp`}
                        className="saved-results__btn--14"
                        title="Send Result on WhatsApp"
                      >
                        <MessageCircle className="saved-results__icon--8" />
                        WhatsApp
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {flatRows.length === 0 && (
                <tr>
                  <td colSpan={9} className="saved-results__td--7">
                    Koi saved student result nahi mila. Filter ya search change karke dekhein.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {flatRows.length > 0 && (
          <div className="saved-results__box--19">
            <div className="saved-results__box--20">
              <span className="saved-results__label--3">
                Showing{' '}
                <strong className="saved-results__strong font-mono-num">
                  {startIndex + 1}–{Math.min(startIndex + pageSize, flatRows.length)}
                </strong>{' '}
                of <strong className="saved-results__strong font-mono-num">{flatRows.length}</strong> students
              </span>
              <select
                aria-label="Rows per page"
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="saved-results__select--2"
              >
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
                <option value={100}>100 / page</option>
              </select>
            </div>

            <div className="saved-results__box--20">
              <button
                type="button"
                aria-label="Previous page"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="saved-results__btn--15"
              >
                <ChevronLeft className="saved-results__icon--8" />
                Prev
              </button>
              <span className="saved-results__label--4 font-mono-num">
                Page {safePage} / {totalPages}
              </span>
              <button
                type="button"
                aria-label="Next page"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="saved-results__btn--15"
              >
                Next
                <ChevronRight className="saved-results__icon--8" />
              </button>
            </div>
          </div>
        )}
      </div>
      </ErrorBoundary>

      {/* Safe Confirmation Modal for Delete All Results */}
      {showDeleteAllModal && (
        <div
          className="saved-results__box--21"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-all-results-title"
          onClick={closeDeleteAllModal}
        >
          <div
            className="saved-results__box--22"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="saved-results__box--23">
              <div className="saved-results__box--24">
                <div className="saved-results__box--25">
                  <AlertTriangle className="saved-results__icon--11" aria-hidden="true" />
                </div>
                <div>
                  <h3 id="delete-all-results-title" className="saved-results__subheading--2">
                    Delete All Results
                  </h3>
                  <p className="saved-results__text--11">
                    Is account ka tamam saved result data
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeDeleteAllModal}
                disabled={deletingAll}
                aria-label="Close confirmation dialog"
                className="saved-results__btn--16"
              >
                <X className="saved-results__icon" />
              </button>
            </div>

            <div className="saved-results__box--26">
              <div className="saved-results__box--27">
                <p className="saved-results__text--2">
                  Aap is account ki tamam classes aur student result cards delete karne ja rahe hain:
                </p>
                <div className="saved-results__box--28 font-mono-num">
                  <span>{classes.length} Classes</span>
                  <span>•</span>
                  <span>{totalStudents} Result Cards</span>
                </div>
              </div>

              <p className="saved-results__text--12">
                Online hone ki soorat mein delete hone wala data <strong>15 din</strong> ke liye{' '}
                <strong>Recovery Vault (Trash)</strong> mein mehfooz archive kar diya jayega taake zaroorat
                par restore ho sake.
              </p>

              <label className="saved-results__field-label">
                <input
                  type="checkbox"
                  checked={deleteAllConfirmed}
                  disabled={deletingAll}
                  onChange={(e) => setDeleteAllConfirmed(e.target.checked)}
                  className="saved-results__input--2"
                />
                <span className="saved-results__label--5">
                  Haan, main is account ke tamam saved results ({classes.length} classes, {totalStudentLabel(totalStudents)}) delete karna chahta/chahti hoon.
                </span>
              </label>

              {deleteAllError && (
                <div className="saved-results__box--29">
                  {deleteAllError}
                </div>
              )}

              <div className="saved-results__box--30">
                <button
                  type="button"
                  onClick={closeDeleteAllModal}
                  disabled={deletingAll}
                  className="saved-results__btn--17"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteAll}
                  disabled={!deleteAllConfirmed || deletingAll}
                  className="saved-results__btn--18"
                >
                  {deletingAll ? (
                    <>
                      <Loader2 className="saved-results__icon--9" aria-hidden="true" />
                      Deleting...
                    </>
                  ) : (
                    <>
                      <Trash2 className="saved-results__icon--8" aria-hidden="true" />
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
          className="saved-results__box--21"
          role="dialog"
          aria-modal="true"
          aria-labelledby="move-on-result-title"
          onClick={closeMoveModal}
        >
          <div
            className="saved-results__box--31"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="saved-results__box--32">
              <div className="saved-results__box--24">
                <div className="saved-results__box--25">
                  <ArrowRightLeft className="saved-results__icon--11" aria-hidden="true" />
                </div>
                <div>
                  <h3 id="move-on-result-title" className="saved-results__subheading--2">
                    Move on Result
                  </h3>
                  <p className="saved-results__text--13">
                    Ek class ke students ko dusri class mein move ya copy karein
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeMoveModal}
                disabled={movingStudents}
                aria-label="Close move dialog"
                className="saved-results__btn--16"
              >
                <X className="saved-results__icon" />
              </button>
            </div>

            <div className="saved-results__box--33">
              {classes.length < 2 ? (
                <div className="saved-results__box--34">
                  <p className="saved-results__text--2">Move karne ke liye kam az kam 2 classes honi chahiye.</p>
                  <p className="saved-results__text--14">
                    Pehle Dashboard se ek nayi target class banayein, phir wapas aakar students ko us
                    class mein move karein.
                  </p>
                </div>
              ) : (
                <>
                  {/* From & To Class Selectors */}
                  <div className="saved-results__box--35">
                    <div>
                      <label
                        htmlFor="move-source-class"
                        className="saved-results__field-label--2"
                      >
                        From Class (Source)
                      </label>
                      <select
                        id="move-source-class"
                        value={moveSourceClassId}
                        disabled={movingStudents}
                        onChange={(e) => handleChangeMoveSource(e.target.value)}
                        className="saved-results__select--3"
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
                        className="saved-results__field-label--2"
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
                        className="saved-results__select--4"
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
                  <div className="saved-results__box--36">
                    <button
                      type="button"
                      disabled={movingStudents}
                      onClick={() => setMoveMode('move')}
                      className={`rs-p-2_5 rs-rounded-xl rs-border rs-text-left rs-transition-all rs-cursor-pointer ${
                        moveMode === 'move'
                          ? 'rs-border-indigo-500 rs-bg-indigo-50 rs-ring-1 rs-ring-indigo-500-30'
                          : 'rs-border-slate-200 rs-bg-white rs-h-bg-slate-50'
                      }`}
                    >
                      <p className="saved-results__text--15">Move (Shift)</p>
                      <p className="saved-results__text--16">
                        Purani class se hata kar nayi mein shift
                      </p>
                    </button>
                    <button
                      type="button"
                      disabled={movingStudents}
                      onClick={() => setMoveMode('copy')}
                      className={`rs-p-2_5 rs-rounded-xl rs-border rs-text-left rs-transition-all rs-cursor-pointer ${
                        moveMode === 'copy'
                          ? 'rs-border-emerald-500 rs-bg-emerald-50 rs-ring-1 rs-ring-emerald-500-30'
                          : 'rs-border-slate-200 rs-bg-white rs-h-bg-slate-50'
                      }`}
                    >
                      <p className="saved-results__text--15">Copy</p>
                      <p className="saved-results__text--16">
                        Purani class mein bhi rakhein aur nayi mein add
                      </p>
                    </button>
                  </div>

                  {/* Marks Option: Keep vs Fresh */}
                  <div className="saved-results__box--36">
                    <button
                      type="button"
                      disabled={movingStudents}
                      onClick={() => setMoveResetMarks(false)}
                      className={`rs-p-2_5 rs-rounded-xl rs-border rs-text-left rs-transition-all rs-cursor-pointer ${
                        !moveResetMarks
                          ? 'rs-border-indigo-500 rs-bg-indigo-50 rs-ring-1 rs-ring-indigo-500-30'
                          : 'rs-border-slate-200 rs-bg-white rs-h-bg-slate-50'
                      }`}
                    >
                      <p className="saved-results__text--15">Keep Marks</p>
                      <p className="saved-results__text--16">
                        Matching subjects ke marks sath jayenge
                      </p>
                    </button>
                    <button
                      type="button"
                      disabled={movingStudents}
                      onClick={() => setMoveResetMarks(true)}
                      className={`rs-p-2_5 rs-rounded-xl rs-border rs-text-left rs-transition-all rs-cursor-pointer ${
                        moveResetMarks
                          ? 'rs-border-amber-500 rs-bg-amber-50 rs-ring-1 rs-ring-amber-500-30'
                          : 'rs-border-slate-200 rs-bg-white rs-h-bg-slate-50'
                      }`}
                    >
                      <p className="saved-results__text--15">Fresh Session</p>
                      <p className="saved-results__text--16">
                        Sirf students shift hon, marks reset hon
                      </p>
                    </button>
                  </div>

                  {/* Student Checklist */}
                  <div className="saved-results__box--37">
                    <div className="saved-results__box--38">
                      <label className="saved-results__field-label--3">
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
                          className="saved-results__box--39"
                        />
                        Select All Students
                      </label>
                      <span className="saved-results__label--6 font-mono-num">
                        {moveSelectedIds.length} / {moveSourceStudents.length}
                      </span>
                    </div>

                    <div className="saved-results__box--40">
                      {moveSourceStudents.length === 0 ? (
                        <p className="saved-results__text--17">
                          Is class mein abhi koi student nahi hai.
                        </p>
                      ) : (
                        moveSourceStudents.map((stu) => {
                          const checked = moveSelectedIds.includes(stu.id);
                          return (
                            <label
                              key={stu.id}
                              className={`rs-flex rs-items-center rs-gap-2_5 rs-px-3 rs-py-2 rs-text-xs rs-cursor-pointer rs-transition-colors ${
                                checked ? 'rs-bg-indigo-50-40' : 'rs-h-bg-slate-50'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={movingStudents}
                                onChange={() => toggleMoveStudent(stu.id)}
                                className="saved-results__input--3"
                              />
                              <span className="saved-results__label--7 font-mono-num">
                                #{stu.rollNo}
                              </span>
                              <span className="saved-results__label--8">
                                {stu.name}
                              </span>
                              {stu.fatherName && (
                                <span className="saved-results__label--9">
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
                    <div className="saved-results__box--29">
                      {moveError}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="saved-results__box--41">
              <button
                type="button"
                onClick={closeMoveModal}
                disabled={movingStudents}
                className="saved-results__btn--19"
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
                  className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-4 rs-py-2 rs-text-xs rs-font-bold rs-text-white rs-rounded-xl rs-shadow-sm rs-transition-all rs-dis-opacity-45 rs-dis-cursor-not-allowed rs-cursor-pointer ${
                    moveMode === 'move'
                      ? 'rs-bg-gradient-to-r rs-from-indigo-600 rs-to-violet-600 rs-h-from-indigo-500 rs-h-to-violet-500'
                      : 'rs-bg-gradient-to-r rs-from-emerald-600 rs-to-teal-600 rs-h-from-emerald-500 rs-h-to-teal-500'
                  }`}
                >
                  {movingStudents ? (
                    <>
                      <Loader2 className="saved-results__icon--9" aria-hidden="true" />
                      {moveMode === 'move' ? 'Moving...' : 'Copying...'}
                    </>
                  ) : (
                    <>
                      <ArrowRightLeft className="saved-results__icon--8" aria-hidden="true" />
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
