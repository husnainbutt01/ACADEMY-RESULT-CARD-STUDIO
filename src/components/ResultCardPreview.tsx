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
} from 'lucide-react';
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
      <th className="border-r border-black py-0.5 px-0.5 text-center font-medium bg-white">
        Max. NO
      </th>
      <th className="border-r-[1.5px] border-black py-0.5 px-0.5 text-center font-medium bg-[#c9cdd2]">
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
      <td className="border-r border-black px-1 py-0.5 text-center font-mono-num bg-white">
        {maxText}
      </td>
      <td
        className={`border-r-[1.5px] border-black px-1 py-0.5 text-center font-mono-num bg-white ${
          isAbsent ? 'font-bold text-red-700' : ''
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
      <td className="border-r border-black px-1 py-0.5 text-center font-mono-num font-bold bg-[#c9cdd2]">
        {formatReportNumber(totalMax)}
      </td>
      <td className="border-r-[1.5px] border-black px-1 py-0.5 text-center font-mono-num font-bold bg-[#c9cdd2]">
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
        className={`paper-surface a4-landscape-sheet bg-white mx-auto w-full max-w-[297mm] p-3 sm:p-5 text-black shadow-sm overflow-x-auto print:overflow-visible ${
          pageBreak ? 'a4-page-break mb-8 print:mb-0' : ''
        }`}
      >
        <div className="min-w-[780px] print:min-w-0 border-[2px] border-black bg-white text-black font-sans">
          {/* 1. Centered School Header */}
          <div className="border-b border-black px-4 pt-2.5 pb-1.5 text-center leading-tight">
            <h2 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-black">
              {schoolConfig.schoolName}
            </h2>
            {schoolConfig.subtitle && (
              <p className="text-[11px] sm:text-[12px] text-black mt-0.5 font-medium">
                {schoolConfig.subtitle}
              </p>
            )}
            {addressLine && (
              <p className="text-[10px] sm:text-[11px] text-black mt-0.5">{addressLine}</p>
            )}
          </div>

          {/* 2. Monthly Student Personal Report Title Band */}
          <div className="border-b border-black px-4 py-1 text-center">
            <p className="text-[18px] sm:text-[22px] font-medium tracking-normal text-black leading-tight">
              {reportHeading}
            </p>
          </div>

          {/* 3. Remarks Strip */}
          <div className="border-b border-black px-2 py-0.5 text-[11px] sm:text-[12px] text-black min-h-[22px] flex items-center gap-2">
            <span className="font-bold shrink-0">Remarks:</span>
            <span className="font-medium truncate">{report.topRemarks}</span>
          </div>

          {/* 4. Student Bio Block */}
          <div className="border-b-[2px] border-black px-2 py-1 text-[12px] sm:text-[13px] text-black leading-snug">
            <div className="flex flex-wrap items-baseline gap-x-24 gap-y-0.5">
              <div>
                <span className="font-bold">Name:</span>
                <span className="font-bold ml-4">{s.name}</span>
              </div>
              <div>
                <span className="font-bold">Father Name :</span>
                <span className="font-bold ml-2">{s.fatherName || ''}</span>
              </div>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-16 gap-y-0.5 mt-0.5">
              <div>
                <span className="font-bold">Class:</span>
                <span className="font-bold ml-4">{classDisplay}</span>
              </div>
              {s.rollNo && (
                <div>
                  <span className="font-bold">Roll No:</span>
                  <span className="font-bold ml-2 font-mono-num">{s.rollNo}</span>
                </div>
              )}
              <div>
                <span className="font-bold">Class Position:</span>
                <span className="font-bold ml-2 font-mono-num">
                  {result.position !== null ? `${result.positionLabel} Position` : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* 5. Round Attendance & Remarks Dotted Bar */}
          <div className="border-b border-black px-3 py-1 text-[10.5px] sm:text-[11px] text-black flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <span>
              <strong className="font-semibold">{att.roundLabel}: Total Days:</strong>{' '}
              <span className="inline-block min-w-[44px] border-b border-dotted border-black text-center font-semibold">
                {att.totalDays || '\u00A0'}
              </span>
            </span>
            <span>
              <strong className="font-semibold">Total Presents:</strong>{' '}
              <span className="inline-block min-w-[44px] border-b border-dotted border-black text-center font-semibold">
                {att.totalPresents || '\u00A0'}
              </span>
            </span>
            <span>
              <strong className="font-semibold">Late coming:</strong>{' '}
              <span className="inline-block min-w-[44px] border-b border-dotted border-black text-center font-semibold">
                {att.lateComing || '\u00A0'}
              </span>
            </span>
            <span className="flex-1 min-w-[160px] flex items-baseline gap-1">
              <strong className="font-semibold shrink-0">Remarks:</strong>
              <span className="flex-1 border-b border-dotted border-black text-black px-1 truncate">
                {att.remarks || '\u00A0'}
              </span>
            </span>
          </div>

          {/* 6. Spacer Strip matching template */}
          <div className="h-[10px] border-b-[2px] border-black bg-white" />

          {/* 7. Main Multi-Month Subject Register Table */}
          <table className="w-full border-collapse table-fixed text-black text-[10.5px] sm:text-[11px]">
            <thead>
              {/* Row A: Subject Names & Grand Total */}
              <tr className="border-b border-black">
                <th className="w-[74px] border-r-[1.5px] border-black py-1 px-1 text-center font-semibold" />
                {report.subjectColumns.map((col) => (
                  <th
                    key={col.id}
                    colSpan={2}
                    className="border-r-[1.5px] border-black py-1 px-0.5 text-center font-semibold text-black leading-tight break-words"
                  >
                    {col.name}
                  </th>
                ))}
                <th
                  colSpan={2}
                  className="w-[96px] py-1 px-0.5 text-center font-bold text-black bg-[#b8bdc4]"
                >
                  Grand Total
                </th>
              </tr>

              {/* Row B: Month | Max. NO | Obt NO */}
              <tr className="border-b-[1.5px] border-black text-[9.5px] sm:text-[10px]">
                <th className="border-r-[1.5px] border-black py-0.5 px-1 text-center font-medium">
                  Month
                </th>
                {report.subjectColumns.map((col) => (
                  <FragmentSubHeaders key={`${col.id}_hdr`} />
                ))}
                <th className="w-[48px] border-r border-black py-0.5 px-0.5 text-center font-medium bg-[#c9cdd2]">
                  Max. NO
                </th>
                <th className="w-[48px] py-0.5 px-0.5 text-center font-medium bg-[#b8bdc4]">
                  Obt NO
                </th>
              </tr>
            </thead>

            <tbody>
              {report.rows.map((row, rowIdx) => (
                <tr key={`${row.monthLabel || 'blank'}_${rowIdx}`} className="border-b border-black h-[22px]">
                  <td className="border-r-[1.5px] border-black px-1.5 py-0.5 text-left font-medium whitespace-nowrap">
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
                  <td className="border-r border-black px-1 py-0.5 text-center font-mono-num bg-[#c9cdd2]">
                    {formatReportNumber(row.grandMax)}
                  </td>
                  <td className="px-1 py-0.5 text-center font-mono-num bg-[#b8bdc4]">
                    {formatReportNumber(row.grandObt)}
                  </td>
                </tr>
              ))}

              {/* Bottom Total Row */}
              <tr className="border-t-[2px] border-black h-[24px] font-bold bg-[#c9cdd2]">
                <td className="border-r-[1.5px] border-black px-1.5 py-0.5 text-left font-bold text-black">
                  Total
                </td>
                {report.subjectColumns.map((col) => (
                  <FragmentTotalCells
                    key={`${col.id}_tot`}
                    totalMax={col.totalMax}
                    totalObt={col.totalObt}
                  />
                ))}
                <td className="border-r border-white/25 px-1 py-0.5 text-center font-mono-num font-bold bg-black text-white">
                  {formatReportNumber(report.grandTotalMax)}
                </td>
                <td className="px-1 py-0.5 text-center font-mono-num font-bold bg-black text-white">
                  {formatReportNumber(report.grandTotalObt)}
                </td>
              </tr>
            </tbody>
          </table>

          {/* 7b. Auto-Calculated Summary & Class Position Strip */}
          <div className="border-t-[1.5px] border-black grid grid-cols-5 divide-x divide-black bg-slate-50 text-center text-black">
            <div className="py-1.5 px-2">
              <p className="text-[9px] font-bold uppercase tracking-wide text-slate-600">
                Total Marks
              </p>
              <p className="font-mono-num text-[12px] font-extrabold">
                {formatReportNumber(report.grandTotalObt)} / {formatReportNumber(report.grandTotalMax)}
              </p>
            </div>
            <div className="py-1.5 px-2">
              <p className="text-[9px] font-bold uppercase tracking-wide text-slate-600">
                Percentage
              </p>
              <p className="font-mono-num text-[12px] font-extrabold">
                {report.grandTotalMax > 0 ? `${result.percentage}%` : '—'}
              </p>
            </div>
            <div className="py-1.5 px-2">
              <p className="text-[9px] font-bold uppercase tracking-wide text-slate-600">
                Grade
              </p>
              <p className="text-[12px] font-extrabold">{result.grade || '—'}</p>
            </div>
            <div className="py-1.5 px-2">
              <p className="text-[9px] font-bold uppercase tracking-wide text-slate-600">
                Class Position
              </p>
              <p className="font-mono-num text-[12px] font-extrabold">
                {result.position !== null ? result.positionLabel : '—'}
              </p>
            </div>
            <div className="py-1.5 px-2">
              <p className="text-[9px] font-bold uppercase tracking-wide text-slate-600">
                Result Status
              </p>
              <p
                className={`text-[12px] font-extrabold ${
                  result.statusLabel === 'PASS' ? 'text-emerald-800' : 'text-red-800'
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
                className={`border-t border-black px-8 pt-3.5 pb-2.5 bg-white text-black text-xs grid gap-6 items-end text-center ${gridClass}`}
              >
                {showStamp && (
                  <div className="flex flex-col items-center justify-end">
                    <div className="h-14 flex items-center justify-center mb-1">
                      {schoolConfig.schoolStampDataUrl && (
                        <img
                          src={schoolConfig.schoolStampDataUrl}
                          alt="Official School Stamp"
                          width={72}
                          height={56}
                          decoding="async"
                          className="max-h-14 max-w-[72px] object-contain mix-blend-multiply"
                        />
                      )}
                    </div>
                    <div className="w-44 max-w-full border-t border-black pt-1 font-bold">
                      Official School Stamp
                    </div>
                  </div>
                )}

                {showQr && (
                  <div className="flex flex-col items-center justify-end">
                    <a
                      href={verifyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`Scan QR to verify authentic result (${verifyDisplay})`}
                      className="inline-flex flex-col items-center gap-0.5 text-center group"
                    >
                      <div className="p-1 border border-slate-400 rounded bg-white">
                        {qrDataUrl ? (
                          <img
                            src={qrDataUrl}
                            alt={`QR Verification Code ${verifyDisplay}`}
                            width={60}
                            height={60}
                            className="w-[60px] h-[60px] block"
                          />
                        ) : (
                          <div className="w-[60px] h-[60px] bg-slate-100 flex items-center justify-center text-[8px] font-bold text-slate-500">
                            QR
                          </div>
                        )}
                      </div>
                      <span className="text-[8.5px] font-extrabold uppercase tracking-wider text-black mt-0.5">
                        Scan to Verify
                      </span>
                      <span className="text-[7.5px] font-mono text-slate-700 leading-none">
                        {verifyDisplay}
                      </span>
                    </a>
                  </div>
                )}

                {showPrincipal && (
                  <div className="flex flex-col items-center justify-end">
                    <div className="h-14 flex items-end justify-center mb-1">
                      {schoolConfig.principalSignatureDataUrl && (
                        <img
                          src={schoolConfig.principalSignatureDataUrl}
                          alt="Principal Signature"
                          width={130}
                          height={48}
                          decoding="async"
                          className="max-h-12 max-w-[130px] object-contain mix-blend-multiply"
                        />
                      )}
                    </div>
                    <div className="w-48 max-w-full border-t border-black pt-1 font-bold">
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
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
        <h3 className="text-base font-semibold text-slate-900 mb-1">No Student Result Cards</h3>
        <p className="text-sm text-slate-500">
          Add students and marks in the Class Marksheet first to preview and print A4 result cards.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {printNotice && (
        <div className="no-print bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-900 flex items-center justify-between gap-3">
          <span>
            Printable A4 PDF downloaded! (Preview window blocks direct printer popups—open the downloaded PDF or open this website in a full browser tab to print directly.)
          </span>
          <button
            type="button"
            onClick={() => setPrintNotice(false)}
            className="font-semibold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Print, Theme/Style Switcher & PDF Export Controls */}
      <div className="no-print bg-white border border-slate-200/80 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setViewMode('single')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg transition-all whitespace-nowrap shrink-0 ${
                  viewMode === 'single'
                    ? 'grad-method1 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <User className="w-3.5 h-3.5" />
                Single Student
              </button>
              <button
                type="button"
                onClick={() => setViewMode('all')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg transition-all whitespace-nowrap shrink-0 ${
                  viewMode === 'all'
                    ? 'grad-method1 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileStack className="w-3.5 h-3.5" />
                Poori Class ({results.length} Cards)
              </button>
            </div>

            {rounds.length > 1 && (
              <select
                value={roundFilter}
                onChange={(e) => setRoundFilter(e.target.value)}
                className="px-3 py-2 text-xs font-bold border border-slate-200 rounded-xl bg-slate-50 focus:outline-none focus:border-[#3d5af1]"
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
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={currentIdx <= 0}
                  onClick={() => onSelectStudentId(results[currentIdx - 1].student.id)}
                  className="p-2 border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-40"
                  title="Previous Student"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <select
                  value={currentResult.student.id}
                  onChange={(e) => onSelectStudentId(e.target.value)}
                  className="px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl bg-white focus:outline-none focus:border-[#3d5af1]"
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
                  className="p-2 border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-40"
                  title="Next Student"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {viewMode === 'single' && currentResult && (
              <>
                <UrduVoiceButton
                  input={buildUrduVoiceInputFromComputed(effectiveConfig, schoolClass, currentResult)}
                  variant="compact"
                />
                <button
                  type="button"
                  onClick={() => setShowWhatsAppModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-[#25D366] to-[#128C7E] hover:opacity-95 rounded-xl shadow-sm transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                  title="Send student result summary on WhatsApp"
                >
                  <MessageCircle className="w-4 h-4" />
                  Send on WhatsApp
                </button>
              </>
            )}
            {viewMode === 'single' && currentResult && onOpenCertificate && (
              <button
                type="button"
                onClick={() => onOpenCertificate(currentResult.student.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0"
                title="Generate Student Leaving / Character Certificate"
              >
                <ScrollText className="w-4 h-4" />
                Leaving / Character Certificate
              </button>
            )}
            <button
              type="button"
              onClick={handlePrintClick}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-900 bg-slate-100 rounded-xl hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4" />
              {viewMode === 'all' ? 'Print All Class (A4)' : 'Print A4 Card'}
            </button>
            <button
              type="button"
              onClick={() => handleDownloadPdf(false)}
              disabled={exportingPdf}
              className="grad-method1 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white rounded-xl shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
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
            className={`pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs ${
              qrSyncState.status === 'error' ? 'text-red-900' : 'text-slate-700'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {qrSyncing || qrSyncState.status === 'syncing' ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-slate-700 font-semibold">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#3d5af1]" />
                  Syncing QR...
                </span>
              ) : qrSyncState.status === 'synced' ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  QR Synced ✓
                </span>
              ) : qrSyncState.status === 'error' ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-red-50 border border-red-200 text-red-800 font-bold">
                  <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                  QR Sync Error — saved locally
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-900 font-bold">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  Saved locally — click &ldquo;Save &amp; Sync QR&rdquo; to publish
                </span>
              )}

              {activeVerifyCode && (
                <span className="font-mono text-[11px] font-semibold text-slate-600 bg-slate-50 border border-slate-200 px-2 py-0.5 rounded">
                  {formatVerificationCodeDisplay(activeVerifyCode)}
                </span>
              )}

              {qrSyncState.databaseId && qrSyncState.status === 'synced' && (
                <span className="text-[11px] text-slate-500 font-mono truncate max-w-[260px]">
                  DB: {qrSyncState.databaseId}
                </span>
              )}

              {qrSyncState.status === 'error' && qrSyncState.error && (
                <span className="text-[11px] font-medium text-red-700 break-all">
                  {qrSyncState.error}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {activeVerifyUrl && (
                <a
                  href={activeVerifyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Verify Page
                </a>
              )}
              <button
                type="button"
                onClick={handleManualQrSync}
                disabled={qrSyncing || qrSyncState.status === 'synced'}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-bold transition-colors disabled:cursor-not-allowed ${
                  qrSyncing || qrSyncState.status === 'syncing'
                    ? 'bg-slate-700 text-white opacity-75'
                    : qrSyncState.status === 'synced'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 opacity-90'
                      : qrSyncState.status === 'error'
                        ? 'bg-red-600 hover:bg-red-700 text-white cursor-pointer shadow-sm'
                        : 'bg-[#3d5af1] hover:bg-[#324ad1] text-white cursor-pointer shadow-sm'
                }`}
              >
                {qrSyncing || qrSyncState.status === 'syncing' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : qrSyncState.status === 'synced' ? (
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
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
