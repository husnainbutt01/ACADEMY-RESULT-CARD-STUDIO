import {
  AlertTriangle,
  ArrowLeft,
  CalendarCheck,
  CheckCircle2,
  Loader2,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  fetchVerifiedResultByCode,
  formatVerificationCodeDisplay,
  type VerifiedResultRecord,
} from '../utils/resultVerification';
import { buildUrduVoiceInputFromVerified } from '../utils/urduVoiceSummary';
import { UrduVoiceButton } from './UrduVoiceButton';

interface ResultVerifyPageProps {
  code: string;
  onGoHome: () => void;
}

function formatVerifiedTimestamp(val: VerifiedResultRecord['verifiedAt']): string {
  if (!val) return 'Official School Record';
  try {
    if (typeof val === 'string') {
      const d = new Date(val);
      return Number.isNaN(d.getTime()) ? val : d.toLocaleString();
    }
    if (typeof val === 'object' && 'toDate' in val && typeof val.toDate === 'function') {
      return val.toDate().toLocaleString();
    }
  } catch {
    // Ignore formatting failure
  }
  return 'Official School Record';
}

export function ResultVerifyPage({ code, onGoHome }: ResultVerifyPageProps) {
  const [loading, setLoading] = useState(true);
  const [record, setRecord] = useState<VerifiedResultRecord | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    setRecord(null);

    if (!code || !code.trim()) {
      setLoading(false);
      setErrorMsg('Verification code missing hai. Report card ka QR code dobara scan karein.');
      return;
    }

    fetchVerifiedResultByCode(code)
      .then((res) => {
        if (cancelled) return;
        if (!res) {
          setErrorMsg(
            'Yeh verification code Result Studio ke official records mein nahi mila. Mumkin hai school ne abhi is result ka QR record sync na kiya ho, ya report card purana/tampered ho.'
          );
        } else {
          setRecord(res);
        }
      })
      .catch((err) => {
        console.error('Result verification lookup failed:', err);
        if (cancelled) return;
        setErrorMsg(
          'Internet connection check karein ya thori dair baad QR code dobara scan karein.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [code, retryTick]);

  const statusTone =
    record?.statusLabel === 'PASS'
      ? {
          bg: 'bg-emerald-50 border-emerald-200',
          text: 'text-emerald-800',
          badge: 'bg-emerald-600 text-white',
        }
      : record?.statusLabel === 'ABSENT'
        ? {
            bg: 'bg-amber-50 border-amber-200',
            text: 'text-amber-800',
            badge: 'bg-amber-500 text-white',
          }
        : {
            bg: 'bg-red-50 border-red-200',
            text: 'text-red-800',
            badge: 'bg-red-600 text-white',
          };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 py-6 px-4 sm:py-10">
      <div className="max-w-2xl mx-auto space-y-4">
        {/* Top Action Bar */}
        <div className="no-print flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onGoHome}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl shadow-xs transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Result Studio Home
          </button>
          {record && (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl shadow-xs transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Print Proof
            </button>
          )}
        </div>

        {/* Loading State */}
        {loading && (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center shadow-sm space-y-3">
            <Loader2 className="w-8 h-8 text-emerald-600 animate-spin mx-auto" />
            <h1 className="text-base font-extrabold text-slate-900">
              Verifying Official Result...
            </h1>
            <p className="text-xs text-slate-500">
              Result Studio database se asli marks check kiye ja rahe hain.
            </p>
          </div>
        )}

        {/* Invalid / Fake / Not Found State */}
        {!loading && !record && (
          <div className="bg-white border-2 border-red-200 rounded-2xl overflow-hidden shadow-lg">
            <div className="bg-gradient-to-r from-red-600 to-rose-600 px-6 py-5 text-white text-center space-y-2">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-white/20 flex items-center justify-center">
                <ShieldAlert className="w-8 h-8" />
              </div>
              <h1 className="text-xl font-extrabold tracking-tight">
                Result Not Verified
              </h1>
              <p className="text-xs text-red-100">
                Yeh QR code official Result Studio record se match nahi hua
              </p>
            </div>
            <div className="p-6 text-center space-y-4">
              <p className="text-sm text-slate-700 leading-relaxed">{errorMsg}</p>
              {code && (
                <div className="inline-block px-3.5 py-1.5 rounded-lg bg-slate-100 border border-slate-200 font-mono text-xs font-bold text-slate-700">
                  Code: {formatVerificationCodeDisplay(code)}
                </div>
              )}
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-left text-xs text-amber-900">
                <p className="font-bold flex items-center gap-1.5 mb-1">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Important Note for Parents:
                </p>
                <p>
                  Barah-e-karam school office se raabta karein aur dobara verified printed report
                  card talab karein.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRetryTick((t) => t + 1)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Check Again
              </button>
            </div>
          </div>
        )}

        {/* Authentic Verified Result Sheet */}
        {!loading && record && (
          <div className="bg-white border-2 border-emerald-500 rounded-2xl overflow-hidden shadow-lg">
            {/* Green Official Verification Banner */}
            <div className="bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 px-6 py-5 text-white">
              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-8 h-8 text-white" strokeWidth={2.2} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-white/20 text-[10px] font-extrabold uppercase tracking-wider mb-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Official Verified Record
                  </div>
                  <h1 className="text-lg sm:text-xl font-extrabold leading-tight">
                    Yeh result Result Studio ke zariye verified hai
                  </h1>
                  <p className="text-xs text-emerald-50 mt-0.5">
                    Anti-Tampering Verification · Code:{' '}
                    <span className="font-mono font-bold">
                      {formatVerificationCodeDisplay(record.verificationCode)}
                    </span>
                  </p>
                </div>
              </div>
            </div>

            {/* School Header */}
            <div className="px-6 py-4 border-b border-slate-200 text-center bg-slate-50/70">
              <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
                {record.schoolName}
              </h2>
              {record.subtitle && (
                <p className="text-xs font-medium text-slate-600 mt-0.5">{record.subtitle}</p>
              )}
              <p className="text-xs font-bold text-emerald-800 mt-1.5">
                {record.reportTitle}
                {record.examSession ? ` · ${record.examSession}` : ''}
              </p>
            </div>

            {/* Student Details */}
            <div className="p-5 sm:p-6 space-y-5">
              {/* Prominent Urdu Voice / Audio Result Summary for Parents */}
              <UrduVoiceButton
                input={buildUrduVoiceInputFromVerified(record)}
                variant="banner"
              />

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs">
                <div className="col-span-2">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Student Name</p>
                  <p className="text-sm font-extrabold text-slate-900 mt-0.5">
                    {record.studentName}
                  </p>
                </div>
                <div className="col-span-2">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Father Name</p>
                  <p className="text-sm font-bold text-slate-800 mt-0.5">
                    {record.fatherName || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-500">Class</p>
                  <p className="font-extrabold text-slate-900 mt-0.5">{record.className}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-500">Roll No</p>
                  <p className="font-mono font-extrabold text-slate-900 mt-0.5">{record.rollNo}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-500">Position</p>
                  <p className="font-mono font-extrabold text-slate-900 mt-0.5">
                    {record.positionLabel || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-500">Status</p>
                  <span
                    className={`inline-block mt-0.5 px-2 py-0.5 rounded-md text-[11px] font-extrabold ${statusTone.badge}`}
                  >
                    {record.displayStatusLabel || record.statusLabel}
                  </span>
                </div>
              </div>

              {/* Authentic Marks KPI Strip */}
              <div className={`grid grid-cols-3 divide-x divide-slate-200 rounded-xl border ${statusTone.bg} text-center`}>
                <div className="py-3 px-2">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Total Marks</p>
                  <p className="font-mono text-base sm:text-lg font-extrabold text-slate-900 mt-0.5">
                    {record.totalObtained} / {record.totalMax}
                  </p>
                </div>
                <div className="py-3 px-2">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Percentage</p>
                  <p className={`font-mono text-base sm:text-lg font-extrabold mt-0.5 ${statusTone.text}`}>
                    {record.percentage.toFixed(1)}%
                  </p>
                </div>
                <div className="py-3 px-2">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Grade</p>
                  <p className="text-base sm:text-lg font-extrabold text-slate-900 mt-0.5">
                    {record.grade || '—'}
                  </p>
                </div>
              </div>

              {/* Subject-Wise Official Marks Table */}
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 mb-2">
                  Official Subject-Wise Marks
                </h3>
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-200 text-slate-600 font-bold">
                        <th className="py-2.5 px-3">Subject</th>
                        <th className="py-2.5 px-3 text-center">Max</th>
                        <th className="py-2.5 px-3 text-center">Obtained</th>
                        <th className="py-2.5 px-3 text-center">Grade</th>
                        <th className="py-2.5 px-3 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {record.subjects.map((sub, idx) => (
                        <tr key={`${sub.name}_${idx}`} className={sub.passed ? '' : 'bg-red-50/50'}>
                          <td className="py-2.5 px-3 font-bold text-slate-900">{sub.name}</td>
                          <td className="py-2.5 px-3 text-center font-mono text-slate-600">
                            {sub.maxMarks}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-center font-mono font-extrabold ${
                              sub.passed ? 'text-slate-900' : 'text-red-700'
                            }`}
                          >
                            {sub.isAbsent ? 'ABS' : sub.obtainedMarks}
                          </td>
                          <td className="py-2.5 px-3 text-center font-bold text-slate-700">
                            {sub.grade || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {sub.passed ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Pass
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-red-700">
                                <XCircle className="w-3.5 h-3.5" />
                                {sub.isAbsent ? 'Absent' : 'Fail'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Attendance & Remarks */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {record.totalDays > 0 && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex items-center gap-3">
                    <CalendarCheck className="w-5 h-5 text-emerald-600 shrink-0" />
                    <div className="text-xs">
                      <p className="font-bold text-slate-500 text-[10px] uppercase">Attendance</p>
                      <p className="font-extrabold text-slate-900">
                        {record.presentDays} / {record.totalDays} days ({record.attendancePercentage}%)
                      </p>
                    </div>
                  </div>
                )}
                {record.remarks && (
                  <div
                    className={`rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs ${
                      record.totalDays > 0 ? '' : 'sm:col-span-2'
                    }`}
                  >
                    <p className="font-bold text-slate-500 text-[10px] uppercase mb-0.5">
                      Teacher Remarks
                    </p>
                    <p className="font-semibold text-slate-800">{record.remarks}</p>
                  </div>
                )}
              </div>

              {/* Anti-Tampering Notice */}
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 leading-relaxed">
                <p className="font-bold flex items-center gap-1.5 mb-0.5">
                  <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0" />
                  Anti-Fake Verification Guarantee:
                </p>
                <p>
                  Agar printed paper ya PDF par marks yahan dikhaye gaye asli marks se mukhtalif
                  hain, to us paper mein tabdeeli (tampering) ki gayi hai. Hamesha is online
                  record ko asli tasleem karein.
                </p>
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>Verified Record Updated: {formatVerifiedTimestamp(record.verifiedAt)}</span>
              <span className="font-bold text-slate-700">
                Powered by Result Studio (resultstudio.web.app)
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
