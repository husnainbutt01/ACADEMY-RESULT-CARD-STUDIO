import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileStack,
  Loader2,
  MessageCircle,
  Printer,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  User,
} from './Icons';
import QRCode from 'qrcode';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  CardTheme,
  ComputedStudentResult,
  ResultStyle,
  SchoolClass,
  SchoolConfig,
  StudentRecord,
} from '../types/school';
import {
  computeClassResults,
  getClassRounds,
} from '../utils/calculations';
import { downloadClassBulkPdf, downloadSingleStudentPdf } from '../utils/pdfExport';
import { buildPersonalReportData, formatReportNumber } from '../utils/personalReportRows';
import {
  formatVerificationCodeDisplay,
  getVerificationCode,
  getVerificationUrl,
  isStudentResultQrSynced,
  publishVerifiedResultWithStatus,
  publishVerifiedResultsBatch,
  resolveVerificationPrincipalId,
} from '../utils/resultVerification';
import { buildUrduVoiceInputFromComputed } from '../utils/urduVoiceSummary';
import { UrduVoiceButton } from './UrduVoiceButton';
import { WhatsAppShareModal } from './WhatsAppShareModal';

interface ResultCardPreviewProps {
  schoolConfig: SchoolConfig;
  schoolClass: SchoolClass;
  students: StudentRecord[];
  selectedStudentId: string | null;
  onSelectStudentId: (id: string) => void;
  isPrincipal?: boolean;
  onSaveSchoolConfig?: (cfg: Omit<SchoolConfig, 'updatedAt'>) => Promise<void>;
  onOpenCertificate?: (studentId: string) => void;
  onNotify?: (msg: string) => void;
}

function FragmentSubHeaders() {
  return (
    <>
      <th className="result-card__th">
        Max. NO
      </th>
      <th className="result-card__th--2">
        Obt NO
      </th>
    </>
  );
}

function FragmentSubCells({
  maxText,
  obtText,
  isAbsent,
}: {
  maxText: string;
  obtText: string;
  isAbsent: boolean;
}) {
  return (
    <>
      <td className="result-card__td font-mono-num">
        {maxText}
      </td>
      <td
        className={`rs-border-r-1-5px rs-border-black rs-px-1 rs-py-0_5 rs-text-center font-mono-num rs-bg-white ${
          isAbsent ? 'rs-font-bold rs-text-red-700' : ''
        }`}
      >
        {obtText}
      </td>
    </>
  );
}

function FragmentTotalCells({
  totalMax,
  totalObt,
}: {
  totalMax: number;
  totalObt: number;
}) {
  return (
    <>
      <td className="result-card__td--2 font-mono-num">
        {formatReportNumber(totalMax)}
      </td>
      <td className="result-card__td--3 font-mono-num">
        {formatReportNumber(totalObt)}
      </td>
    </>
  );
}

export function SingleResultCardSheet({
  schoolConfig,
  schoolClass,
  result,
  pageBreak,
  skipAutoPublish,
}: {
  schoolConfig: SchoolConfig;
  schoolClass: SchoolClass;
  result: ComputedStudentResult;
  pageBreak?: boolean;
  skipAutoPublish?: boolean;
  overrideTheme?: CardTheme;
  overrideStyle?: ResultStyle;
}) {
  void skipAutoPublish;
  const s = result.student;
  const report = buildPersonalReportData(schoolClass, result);
  const contactDisplay = schoolConfig.contact ? `Contact No:${schoolConfig.contact}` : '';
  const addressLine = [schoolConfig.address?.trim(), contactDisplay].filter(Boolean).join('. ');
  const reportHeading = schoolConfig.reportTitle?.trim() || 'Monthly Student Personal Report';
  const classDisplay = `${schoolClass.name}${schoolClass.section ? ` (${schoolClass.section})` : ''}`;
  const att = report.attendanceLine;
  const showQr = schoolConfig.showQrCode !== false;
  const verifyCode = getVerificationCode(
    resolveVerificationPrincipalId(s.principalId, schoolClass.principalId, schoolConfig.principalId),
    schoolClass.id,
    s.id
  );
  const verifyUrl = getVerificationUrl(verifyCode);
  const verifyDisplay = formatVerificationCodeDisplay(verifyCode);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  useEffect(() => {
    if (!showQr) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(verifyUrl, {
      width: 180,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [showQr, verifyUrl]);

    return (
      <div
        className={`paper-surface a4-landscape-sheet rs-bg-white rs-mx-auto rs-w-full rs-max-w-297mm rs-p-3 rs-sm-p-5 rs-text-black rs-shadow-sm rs-overflow-x-auto rs-pr-overflow-visible ${
          pageBreak ? 'a4-page-break rs-mb-8 rs-pr-mb-0' : ''
        }`}
      >
        <div className="result-card__box">
          <div className="result-card__box--2">
            <h2 className="result-card__heading">
              {schoolConfig.schoolName}
            </h2>
            {schoolConfig.subtitle && (
              <p className="result-card__text">
                {schoolConfig.subtitle}
              </p>
            )}
            {addressLine && (
              <p className="result-card__text--2">{addressLine}</p>
            )}
          </div>

          <div className="result-card__box--3">
            <p className="result-card__text--3">
              {reportHeading}
            </p>
          </div>

          <div className="result-card__box--4">
            <span className="result-card__label">Remarks:</span>
            <span className="result-card__label--2">{report.topRemarks}</span>
          </div>

          <div className="result-card__box--5">
            <div className="result-card__box--6">
              <div>
                <span className="result-card__label--3">Name:</span>
                <span className="result-card__label--4">{s.name}</span>
              </div>
              <div>
                <span className="result-card__label--3">Father Name :</span>
                <span className="result-card__label--5">{s.fatherName || ''}</span>
              </div>
            </div>
            <div className="result-card__box--7">
              <div>
                <span className="result-card__label--3">Class:</span>
                <span className="result-card__label--4">{classDisplay}</span>
              </div>
              {s.rollNo && (
                <div>
                  <span className="result-card__label--3">Roll No:</span>
                  <span className="result-card__label--5 font-mono-num">{s.rollNo}</span>
                </div>
              )}
              <div>
                <span className="result-card__label--3">Class Position:</span>
                <span className="result-card__label--5 font-mono-num">
                  {result.position !== null ? `${result.positionLabel} Position` : '—'}
                </span>
              </div>
            </div>
          </div>

          <div className="result-card__box--8">
            <span>
              <strong className="result-card__strong">{att.roundLabel}: Total Days:</strong>{' '}
              <span className="result-card__label--6">
                {att.totalDays || '\u00A0'}
              </span>
            </span>
            <span>
              <strong className="result-card__strong">Total Presents:</strong>{' '}
              <span className="result-card__label--6">
                {att.totalPresents || '\u00A0'}
              </span>
            </span>
            <span>
              <strong className="result-card__strong">Late coming:</strong>{' '}
              <span className="result-card__label--6">
                {att.lateComing || '\u00A0'}
              </span>
            </span>
            <span className="result-card__label--7">
              <strong className="result-card__strong--2">Remarks:</strong>
              <span className="result-card__label--8">
                {att.remarks || '\u00A0'}
              </span>
            </span>
          </div>

          <div className="result-card__box--9" />

          <table className="result-card__table">
            <thead>
              {/* Row A: Subject Names & Grand Total */}
              <tr className="result-card__row">
                <th className="result-card__th--3" />
                {report.subjectColumns.map((col) => (
                  <th
                    key={col.id}
                    colSpan={2}
                    className="result-card__th--4"
                  >
                    {col.name}
                  </th>
                ))}
                <th
                  colSpan={2}
                  className="result-card__th--5"
                >
                  Grand Total
                </th>
              </tr>

              {/* Row B: Month | Max. NO | Obt NO */}
              <tr className="result-card__row--2">
                <th className="result-card__th--6">
                  Month
                </th>
                {report.subjectColumns.map((col) => (
                  <FragmentSubHeaders key={`${col.id}_hdr`} />
                ))}
                <th className="result-card__th--7">
                  Max. NO
                </th>
                <th className="result-card__th--8">
                  Obt NO
                </th>
              </tr>
            </thead>

            <tbody>
              {report.rows.map((row, rowIdx) => (
                <tr key={`${row.monthLabel || 'blank'}_${rowIdx}`} className="result-card__row--3">
                  <td className="result-card__td--4">
                    {row.monthLabel}
                  </td>
                  {row.cells.map((cell, cIdx) => (
                    <FragmentSubCells
                      key={`${rowIdx}_${report.subjectColumns[cIdx].id}`}
                      maxText={cell.maxText}
                      obtText={cell.obtText}
                      isAbsent={cell.isAbsent}
                    />
                  ))}
                  <td className="result-card__td--5 font-mono-num">
                    {formatReportNumber(row.grandMax)}
                  </td>
                  <td className="result-card__td--6 font-mono-num">
                    {formatReportNumber(row.grandObt)}
                  </td>
                </tr>
              ))}

              <tr className="result-card__row--4">
                <td className="result-card__td--7">
                  Total
                </td>
                {report.subjectColumns.map((col) => (
                  <FragmentTotalCells
                    key={`${col.id}_tot`}
                    totalMax={col.totalMax}
                    totalObt={col.totalObt}
                  />
                ))}
                <td className="result-card__td--8 font-mono-num">
                  {formatReportNumber(report.grandTotalMax)}
                </td>
                <td className="result-card__td--9 font-mono-num">
                  {formatReportNumber(report.grandTotalObt)}
                </td>
              </tr>
            </tbody>
          </table>

          {/* 7b. Auto-Calculated Summary & Class Position Strip */}
          <div className="result-card__box--10">
            <div className="result-card__box--11">
              <p className="result-card__text--4">
                Total Marks
              </p>
              <p className="result-card__text--5 font-mono-num">
                {formatReportNumber(report.grandTotalObt)} / {formatReportNumber(report.grandTotalMax)}
              </p>
            </div>
            <div className="result-card__box--11">
              <p className="result-card__text--4">
                Percentage
              </p>
              <p className="result-card__text--5 font-mono-num">
                {report.grandTotalMax > 0 ? `${result.percentage}%` : '—'}
              </p>
            </div>
            <div className="result-card__box--11">
              <p className="result-card__text--4">
                Grade
              </p>
              <p className="result-card__text--5">{result.grade || '—'}</p>
            </div>
            <div className="result-card__box--11">
              <p className="result-card__text--4">
                Class Position
              </p>
              <p className="result-card__text--5 font-mono-num">
                {result.position !== null ? result.positionLabel : '—'}
              </p>
            </div>
            <div className="result-card__box--11">
              <p className="result-card__text--4">
                Result Status
              </p>
              <p
                className={`rs-text-12px rs-font-extrabold ${
                  result.statusLabel === 'PASS' ? 'rs-text-emerald-800' : 'rs-text-red-800'
                }`}
              >
                {result.displayStatusLabel || result.statusLabel}
              </p>
            </div>
          </div>

          {/* 8. Official School Stamp, Anti-Fake QR Verification & Principal Signature Footer */}
          {(() => {
            const showStamp = schoolConfig.showSchoolStamp !== false;
            const showPrincipal = schoolConfig.showPrincipalSignature !== false;
            const colCount = [showStamp, showQr, showPrincipal].filter(Boolean).length;
            if (colCount === 0) return null;
            const gridClass =
              colCount === 3
                ? 'grid-cols-3'
                : colCount === 2
                  ? 'grid-cols-2'
                  : 'grid-cols-1 max-w-xs mx-auto';
            return (
              <div
                className={`rs-border-t rs-border-black rs-px-8 rs-pt-3_5 rs-pb-2_5 rs-bg-white rs-text-black rs-text-xs rs-grid rs-gap-6 rs-items-end rs-text-center ${gridClass}`}
              >
                {showStamp && (
                  <div className="result-card__box--12">
                    <div className="result-card__box--13">
                      {schoolConfig.schoolStampDataUrl && (
                        <img
                          src={schoolConfig.schoolStampDataUrl}
                          alt="Official School Stamp"
                          width={72}
                          height={56}
                          decoding="async"
                          className="result-card__img"
                        />
                      )}
                    </div>
                    <div className="result-card__box--14">
                      Official School Stamp
                    </div>
                  </div>
                )}

                {showQr && (
                  <div className="result-card__box--12">
                    <a
                      href={verifyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`Scan QR to verify authentic result (${verifyDisplay})`}
                      className="result-card__link rs-group"
                    >
                      <div className="result-card__box--15">
                        {qrDataUrl ? (
                          <img
                            src={qrDataUrl}
                            alt={`QR Verification Code ${verifyDisplay}`}
                            width={60}
                            height={60}
                            decoding="async"
                            className="result-card__img--2"
                          />
                        ) : (
                          <div className="result-card__box--16">
                            QR
                          </div>
                        )}
                      </div>
                      <span className="result-card__label--9">
                        Scan to Verify
                      </span>
                      <span className="result-card__label--10">
                        {verifyDisplay}
                      </span>
                    </a>
                  </div>
                )}

                {showPrincipal && (
                  <div className="result-card__box--12">
                    <div className="result-card__box--17">
                      {schoolConfig.principalSignatureDataUrl && (
                        <img
                          src={schoolConfig.principalSignatureDataUrl}
                          alt="Principal Signature"
                          width={130}
                          height={48}
                          decoding="async"
                          className="result-card__img--3"
                        />
                      )}
                    </div>
                    <div className="result-card__box--18">
                      {schoolConfig.principalSignatureLabel || 'Principal Signature'}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>
    );
}

export function ResultCardPreview({
  schoolConfig,
  schoolClass,
  students,
  selectedStudentId,
  onSelectStudentId,
  onOpenCertificate,
  onNotify,
}: ResultCardPreviewProps) {
  const [viewMode, setViewMode] = useState<'single' | 'all'>('single');
  const [roundFilter, setRoundFilter] = useState<string>('all');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [printNotice, setPrintNotice] = useState(false);
  const [qrSyncing, setQrSyncing] = useState(false);
  const [qrSyncState, setQrSyncState] = useState<{
    status: 'idle' | 'syncing' | 'synced' | 'error';
    code: string;
    databaseId?: string;
    error?: string;
  }>({ status: 'idle', code: '' });
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const effectiveConfig = schoolConfig;

  const rounds = useMemo(() => getClassRounds(schoolClass), [schoolClass]);

  const results = useMemo(
    () =>
      computeClassResults(
        schoolClass,
        students,
        schoolConfig.passingPercentage,
        roundFilter === 'all' ? undefined : roundFilter,
        {
          failStatusLabel: schoolConfig.failStatusLabel,
          failGradeLabel: schoolConfig.failGradeLabel,
          gradingScale: schoolConfig.gradingScale,
        }
      ),
    [
      schoolClass,
      students,
      schoolConfig.passingPercentage,
      schoolConfig.failStatusLabel,
      schoolConfig.failGradeLabel,
      schoolConfig.gradingScale,
      roundFilter,
    ]
  );

  const currentIdx = Math.max(
    0,
    results.findIndex((r) => r.student.id === selectedStudentId)
  );
  const currentResult = results[currentIdx] || results[0] || null;

  useEffect(() => {
    if (!selectedStudentId && results[0]) {
      onSelectStudentId(results[0].student.id);
    }
  }, [selectedStudentId, results, onSelectStudentId]);

  useEffect(() => {
    if (roundFilter !== 'all' && !rounds.some((r) => r.id === roundFilter)) {
      setRoundFilter('all');
    }
  }, [rounds, roundFilter]);


  const activePrincipalId = useMemo(
    () =>
      currentResult
        ? resolveVerificationPrincipalId(
            currentResult.student.principalId,
            schoolClass.principalId,
            effectiveConfig.principalId
          )
        : resolveVerificationPrincipalId(schoolClass.principalId, effectiveConfig.principalId),
    [currentResult, schoolClass.principalId, effectiveConfig.principalId]
  );

  const activeVerifyCode = useMemo(
    () =>
      currentResult
        ? getVerificationCode(activePrincipalId, schoolClass.id, currentResult.student.id)
        : '',
    [activePrincipalId, schoolClass.id, currentResult]
  );
  const activeVerifyUrl = activeVerifyCode ? getVerificationUrl(activeVerifyCode) : '';

  // Purely local digest check (zero network requests): re-enables "Save & Sync QR" whenever edited
  useEffect(() => {
    if (effectiveConfig.showQrCode === false || !currentResult || !activeVerifyCode) {
      return;
    }
    const isSynced =
      viewMode === 'all'
        ? results.length > 0 &&
          results.every((r) => isStudentResultQrSynced(effectiveConfig, schoolClass, r))
        : isStudentResultQrSynced(effectiveConfig, schoolClass, currentResult);

    setQrSyncState({
      status: isSynced ? 'synced' : 'idle',
      code: activeVerifyCode,
    });
  }, [effectiveConfig, schoolClass, currentResult, activeVerifyCode, viewMode, results]);

  const handleManualQrSync = async () => {
    if (qrSyncing || results.length === 0) return;
    setQrSyncing(true);
    setQrSyncState({
      status: 'syncing',
      code: activeVerifyCode,
    });
    try {
      if (viewMode === 'all') {
        const summary = await publishVerifiedResultsBatch(
          effectiveConfig,
          schoolClass,
          results,
          { force: true, queueIfOffline: false }
        );
        if (!mountedRef.current) return;
        if (summary.failed === 0) {
          setQrSyncState({
            status: 'synced',
            code: activeVerifyCode,
          });
          onNotify?.(`QR Synced ✓ (${summary.synced + summary.skipped} class cards)`);
        } else {
          const errMsg = summary.lastError || `${summary.failed} QR records failed to sync.`;
          setQrSyncState({
            status: 'error',
            code: activeVerifyCode,
            error: errMsg,
          });
          onNotify?.(`QR Sync Error: ${errMsg}`);
        }
      } else if (currentResult) {
        const outcome = await publishVerifiedResultWithStatus(
          effectiveConfig,
          schoolClass,
          currentResult,
          { force: true, queueIfOffline: false }
        );
        if (!mountedRef.current) return;
        if (outcome.ok) {
          setQrSyncState({
            status: 'synced',
            code: outcome.code,
            databaseId: outcome.syncedDatabases?.[0],
          });
          onNotify?.(`QR Synced ✓ (${formatVerificationCodeDisplay(outcome.code)})`);
        } else {
          const errMsg = outcome.error || 'QR sync failed.';
          setQrSyncState({
            status: 'error',
            code: outcome.code,
            error: errMsg,
          });
          onNotify?.(`QR Sync Error: ${errMsg}`);
        }
      }
    } catch (err) {
      if (!mountedRef.current) return;
      const errMsg =
        err instanceof Error ? err.message : 'QR cloud sync failed. Check connection and retry.';
      setQrSyncState({
        status: 'error',
        code: activeVerifyCode,
        error: errMsg,
      });
      onNotify?.(`QR Sync Error: ${errMsg}`);
    } finally {
      if (mountedRef.current) setQrSyncing(false);
    }
  };

  const handleDownloadPdf = async (autoPrint = false) => {
    if (results.length === 0) return;
    setExportingPdf(true);
    try {
      if (viewMode === 'all') {
        await downloadClassBulkPdf(effectiveConfig, schoolClass, results, autoPrint);
      } else if (currentResult) {
        await downloadSingleStudentPdf(effectiveConfig, schoolClass, currentResult, autoPrint);
      }
    } finally {
      setExportingPdf(false);
    }
  };

  const handlePrintClick = async () => {
    try {
      window.print();
    } catch {
      // Ignore iframe print block
    }
    if (window.self !== window.top) {
      setPrintNotice(true);
      await handleDownloadPdf(true);
    }
  };

  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);

  if (results.length === 0) {
    return (
      <div className="result-card__box--19">
        <h3 className="result-card__subheading">No Student Result Cards</h3>
        <p className="result-card__text--6">
          Add students and marks in the Class Marksheet first to preview and print A4 result cards.
        </p>
      </div>
    );
  }

  return (
    <div className="result-card__box--20">
      {printNotice && (
        <div className="result-card__box--21 no-print">
          <span>
            Printable A4 PDF downloaded! (Preview window blocks direct printer popups—open the downloaded PDF or open this website in a full browser tab to print directly.)
          </span>
          <button
            type="button"
            onClick={() => setPrintNotice(false)}
            className="result-card__btn"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Print, Theme/Style Switcher & PDF Export Controls */}
      <div className="result-card__box--22 no-print">
        <div className="result-card__box--23">
          <div className="result-card__box--24">
            <div className="result-card__box--25">
              <button
                type="button"
                onClick={() => setViewMode('single')}
                className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-3_5 rs-py-2 rs-text-xs rs-font-bold rs-rounded-lg rs-transition-all rs-whitespace-nowrap rs-shrink-0 ${
                  viewMode === 'single'
                    ? 'grad-method1 rs-text-white rs-shadow-sm'
                    : 'rs-text-slate-600 rs-h-text-slate-900'
                }`}
              >
                <User className="result-card__icon" />
                Single Student
              </button>
              <button
                type="button"
                onClick={() => setViewMode('all')}
                className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-3_5 rs-py-2 rs-text-xs rs-font-bold rs-rounded-lg rs-transition-all rs-whitespace-nowrap rs-shrink-0 ${
                  viewMode === 'all'
                    ? 'grad-method1 rs-text-white rs-shadow-sm'
                    : 'rs-text-slate-600 rs-h-text-slate-900'
                }`}
              >
                <FileStack className="result-card__icon" />
                Poori Class ({results.length} Cards)
              </button>
            </div>

            {rounds.length > 1 && (
              <select
                value={roundFilter}
                onChange={(e) => setRoundFilter(e.target.value)}
                className="result-card__select"
              >
                <option value="all">All Rounds Combined ({rounds.length})</option>
                {rounds.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label} ({r.month}) Only
                  </option>
                ))}
              </select>
            )}

            {viewMode === 'single' && currentResult && (
              <div className="result-card__box--26">
                <button
                  type="button"
                  disabled={currentIdx <= 0}
                  onClick={() => onSelectStudentId(results[currentIdx - 1].student.id)}
                  className="result-card__btn--2"
                  title="Previous Student"
                >
                  <ChevronLeft className="result-card__icon--2" />
                </button>
                <select
                  value={currentResult.student.id}
                  onChange={(e) => onSelectStudentId(e.target.value)}
                  className="result-card__select--2"
                >
                  {results.map((r) => (
                    <option key={r.student.id} value={r.student.id}>
                      Roll #{r.student.rollNo} · {r.student.name} ({r.displayStatusLabel || r.statusLabel})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={currentIdx >= results.length - 1}
                  onClick={() => onSelectStudentId(results[currentIdx + 1].student.id)}
                  className="result-card__btn--2"
                  title="Next Student"
                >
                  <ChevronRight className="result-card__icon--2" />
                </button>
              </div>
            )}
          </div>

          <div className="result-card__box--27">
            {viewMode === 'single' && currentResult && (
              <>
                <UrduVoiceButton
                  input={buildUrduVoiceInputFromComputed(effectiveConfig, schoolClass, currentResult)}
                  variant="compact"
                />
                <button
                  type="button"
                  onClick={() => setShowWhatsAppModal(true)}
                  className="result-card__btn--3"
                  title="Send student result summary on WhatsApp"
                >
                  <MessageCircle className="result-card__icon--2" />
                  Send on WhatsApp
                </button>
              </>
            )}
            {viewMode === 'single' && currentResult && onOpenCertificate && (
              <button
                type="button"
                onClick={() => onOpenCertificate(currentResult.student.id)}
                className="result-card__btn--4"
                title="Generate Student Leaving / Character Certificate"
              >
                <ScrollText className="result-card__icon--2" />
                Leaving / Character Certificate
              </button>
            )}
            <button
              type="button"
              onClick={handlePrintClick}
              className="result-card__btn--5"
            >
              <Printer className="result-card__icon--2" />
              {viewMode === 'all' ? 'Print All Class (A4)' : 'Print A4 Card'}
            </button>
            <button
              type="button"
              onClick={() => handleDownloadPdf(false)}
              disabled={exportingPdf}
              className="result-card__btn--6 grad-method1"
            >
              <Download className="result-card__icon--2" />
              {exportingPdf
                ? 'Generating PDF...'
                : viewMode === 'all'
                  ? 'Download Class PDF'
                  : 'Download PDF'}
            </button>
          </div>
        </div>

        {effectiveConfig.showQrCode !== false && currentResult && (
          <div
            className={`rs-pt-3 rs-border-t rs-border-slate-100 rs-flex rs-flex-wrap rs-items-center rs-justify-between rs-gap-2 rs-text-xs ${
              qrSyncState.status === 'error' ? 'rs-text-red-900' : 'rs-text-slate-700'
            }`}
          >
            <div className="result-card__box--28">
              {qrSyncing || qrSyncState.status === 'syncing' ? (
                <span className="result-card__label--11">
                  <Loader2 className="result-card__icon--3" />
                  Syncing QR...
                </span>
              ) : qrSyncState.status === 'synced' ? (
                <span className="result-card__label--12">
                  <ShieldCheck className="result-card__icon--4" />
                  QR Synced ✓
                </span>
              ) : qrSyncState.status === 'error' ? (
                <span className="result-card__label--13">
                  <AlertTriangle className="result-card__icon--5" />
                  QR Sync Error — saved locally
                </span>
              ) : (
                <span className="result-card__label--14">
                  <AlertTriangle className="result-card__icon--6" />
                  Saved locally — click &ldquo;Save &amp; Sync QR&rdquo; to publish
                </span>
              )}

              {activeVerifyCode && (
                <span className="result-card__label--15">
                  {formatVerificationCodeDisplay(activeVerifyCode)}
                </span>
              )}

              {qrSyncState.databaseId && qrSyncState.status === 'synced' && (
                <span className="result-card__label--16">
                  DB: {qrSyncState.databaseId}
                </span>
              )}

              {qrSyncState.status === 'error' && qrSyncState.error && (
                <span className="result-card__label--17">
                  {qrSyncState.error}
                </span>
              )}
            </div>

            <div className="result-card__box--29">
              {activeVerifyUrl && (
                <a
                  href={activeVerifyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="result-card__link--2"
                >
                  <ExternalLink className="result-card__icon" />
                  Open Verify Page
                </a>
              )}
              <button
                type="button"
                onClick={handleManualQrSync}
                disabled={qrSyncing || qrSyncState.status === 'synced'}
                className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-3_5 rs-py-1_5 rs-rounded-lg rs-font-bold rs-transition-colors rs-dis-cursor-not-allowed ${
                  qrSyncing || qrSyncState.status === 'syncing'
                    ? 'rs-bg-slate-700 rs-text-white rs-opacity-75'
                    : qrSyncState.status === 'synced'
                      ? 'rs-bg-emerald-50 rs-text-emerald-800 rs-border rs-border-emerald-200 rs-opacity-90'
                      : qrSyncState.status === 'error'
                        ? 'rs-bg-red-600 rs-h-bg-red-700 rs-text-white rs-cursor-pointer rs-shadow-sm'
                        : 'rs-bg-3d5af1 rs-h-bg-324ad1 rs-text-white rs-cursor-pointer rs-shadow-sm'
                }`}
              >
                {qrSyncing || qrSyncState.status === 'syncing' ? (
                  <Loader2 className="result-card__icon--7" />
                ) : qrSyncState.status === 'synced' ? (
                  <ShieldCheck className="result-card__icon--8" />
                ) : (
                  <RefreshCw className="result-card__icon" />
                )}
                {qrSyncing || qrSyncState.status === 'syncing'
                  ? 'Syncing QR...'
                  : qrSyncState.status === 'synced'
                    ? 'QR Synced ✓'
                    : qrSyncState.status === 'error'
                      ? 'Retry Sync'
                      : 'Save & Sync QR'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Rendered A4 Monthly Personal Report Card(s) */}
      {viewMode === 'single' && currentResult ? (
        <SingleResultCardSheet
          schoolConfig={effectiveConfig}
          schoolClass={schoolClass}
          result={currentResult}
          skipAutoPublish
        />
      ) : (
        <div>
          {results.map((r) => (
            <SingleResultCardSheet
              key={r.student.id}
              schoolConfig={effectiveConfig}
              schoolClass={schoolClass}
              result={r}
              pageBreak
              skipAutoPublish
            />
          ))}
        </div>
      )}

      {showWhatsAppModal && currentResult && (
        <WhatsAppShareModal
          schoolConfig={effectiveConfig}
          schoolClass={schoolClass}
          result={currentResult}
          onClose={() => setShowWhatsAppModal(false)}
        />
      )}
    </div>
  );
}
