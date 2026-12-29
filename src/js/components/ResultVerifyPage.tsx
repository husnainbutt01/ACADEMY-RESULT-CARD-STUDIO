import { onAuthStateChanged } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarCheck,
  CheckCircle2,
  CloudUpload,
  Database,
  Loader2,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
  XCircle,
} from './Icons';
import { useEffect, useState } from 'react';
import { auth } from '../firebase';
import {
  fetchVerifiedResultWithDiagnostics,
  forcePublishFromLocalStore,
  formatVerificationCodeDisplay,
  normalizeVerificationCode,
  type VerificationDiagnostics,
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
  const [diagnostics, setDiagnostics] = useState<VerificationDiagnostics | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [signedInUser, setSignedInUser] = useState(() => auth.currentUser);
  const [publishingNow, setPublishingNow] = useState(false);
  const [publishNotice, setPublishNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setSignedInUser(u);
    });
    return unsub;
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    setRecord(null);
    setDiagnostics(null);
    setPublishNotice(null);

    if (!code || !code.trim()) {
      setLoading(false);
      setErrorMsg('Verification code missing hai. Report card ka QR code dobara scan karein.');
      return;
    }

    fetchVerifiedResultWithDiagnostics(code)
      .then(({ record: res, diagnostics: diag }) => {
        if (cancelled) return;
        setDiagnostics(diag);
        if (!res) {
          if (!diag.isOnline) {
            setErrorMsg(
              'You are currently offline. Connect to the internet to verify this official QR code.'
            );
          } else {
            setErrorMsg(
              'Result Record Not Found or Not Published Yet. Mumkin hai school ne abhi is result ka QR record cloud par sync na kiya ho, ya report card purana/tampered ho.'
            );
          }
        } else {
          setRecord(res);
        }
      })
      .catch((err) => {
        console.error('Result verification lookup failed:', err);
        if (cancelled) return;
        setErrorMsg(
          err instanceof Error
            ? `Verification error: ${err.message}`
            : 'Internet connection check karein ya thori dair baad QR code dobara scan karein.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [code, retryTick]);

  const handlePublishNow = async () => {
    if (publishingNow || !code) return;
    setPublishingNow(true);
    setPublishNotice(null);
    try {
      const outcome = await forcePublishFromLocalStore(code);
      if (outcome.ok) {
        setPublishNotice({
          ok: true,
          text: `Synced ${outcome.code} to ${(outcome.syncedDatabases || []).join(', ')}. Refreshing...`,
        });
        setRetryTick((t) => t + 1);
      } else {
        setPublishNotice({
          ok: false,
          text: outcome.error || 'Publish failed.',
        });
      }
    } catch (err) {
      setPublishNotice({
        ok: false,
        text: err instanceof Error ? err.message : 'Unexpected publish error.',
      });
    } finally {
      setPublishingNow(false);
    }
  };

  const normalized = normalizeVerificationCode(code);

  const statusTone =
    record?.statusLabel === 'PASS'
      ? {
          bg: 'rs-bg-emerald-50 rs-border-emerald-200',
          text: 'rs-text-emerald-800',
          badge: 'rs-bg-emerald-600 rs-text-white',
        }
      : record?.statusLabel === 'ABSENT'
        ? {
            bg: 'rs-bg-amber-50 rs-border-amber-200',
            text: 'rs-text-amber-800',
            badge: 'rs-bg-amber-500 rs-text-white',
          }
        : {
            bg: 'rs-bg-red-50 rs-border-red-200',
            text: 'rs-text-red-800',
            badge: 'rs-bg-red-600 rs-text-white',
          };

  const uniqueErrorSummary = diagnostics
    ? Array.from(
        new Map(
          diagnostics.getDocErrors.map((e) => [`${e.databaseId}:${e.code}:${e.docId}`, e])
        ).values()
      )
    : [];

  return (
    <div className="verify-page__box">
      <div className="verify-page__box--2">
        <div className="verify-page__box--3 no-print">
          <button
            type="button"
            onClick={onGoHome}
            className="verify-page__btn"
          >
            <ArrowLeft className="verify-page__icon" />
            Result Studio Home
          </button>
          {record && (
            <button
              type="button"
              onClick={() => window.print()}
              className="verify-page__btn--2"
            >
              <Printer className="verify-page__icon" />
              Print Proof
            </button>
          )}
        </div>

        {/* Loading State */}
        {loading && (
          <div className="verify-page__box--4">
            <img
              src="/assets/aistudio/resultstudio_2718dd6f.png"
              alt="Result Studio"
              width={48}
              height={48}
              fetchPriority="high"
              decoding="sync"
              className="verify-page__img"
            />
            <Loader2 className="verify-page__icon--2" />
            <h1 className="verify-page__title">
              Verifying Official Result...
            </h1>
            <p className="verify-page__text">
              Result Studio database se asli marks check kiye ja rahe hain.
            </p>
          </div>
        )}

        {/* Invalid / Fake / Not Found State */}
        {!loading && !record && (
          <div className="verify-page__box--5">
            <div className="verify-page__box--6">
              <div className="verify-page__box--7">
                {diagnostics && !diagnostics.isOnline ? (
                  <WifiOff className="verify-page__icon--3" />
                ) : (
                  <ShieldAlert className="verify-page__icon--3" />
                )}
              </div>
              <h1 className="verify-page__title--2">
                {diagnostics && !diagnostics.isOnline ? 'Offline — Cannot Verify' : 'Result Not Verified'}
              </h1>
              <p className="verify-page__text--2">
                {diagnostics && !diagnostics.isOnline
                  ? 'Internet connection band hai — online ho kar dobara check karein'
                  : 'Yeh QR code official Result Studio record se match nahi hua'}
              </p>
            </div>
            <div className="verify-page__box--8">
              <p className="verify-page__text--3">{errorMsg}</p>
              {code && (
                <div className="verify-page__box--9">
                  Code: {formatVerificationCodeDisplay(code)}
                </div>
              )}

              {/* Diagnostic Box exposing exact Firestore DBs, doc IDs, getDoc errors, localStorage status, setDoc errors */}
              {diagnostics && (
                <div className="verify-page__box--10">
                  <div className="verify-page__box--11">
                    <span className="verify-page__label">
                      <Database className="verify-page__icon--4" />
                      Firestore &amp; Sync Diagnostics
                    </span>
                    <span
                      className={`rs-px-1_5 rs-py-0_5 rs-rounded rs-text-10px rs-font-bold ${
                        diagnostics.isOnline ? 'rs-bg-emerald-900-70 rs-text-emerald-300' : 'rs-bg-red-900-70 rs-text-red-300'
                      }`}
                    >
                      {diagnostics.isOnline ? 'ONLINE' : 'OFFLINE'}
                    </span>
                  </div>

                  <div className="verify-page__box--12">
                    <p>
                      <span className="verify-page__label--2">Raw Code:</span> {diagnostics.rawCode || '—'}
                    </p>
                    <p>
                      <span className="verify-page__label--2">Canonical ID:</span>{' '}
                      {normalized.canonicalId || '—'} |{' '}
                      <span className="verify-page__label--2">Legacy ID:</span>{' '}
                      {normalized.legacyId || '—'}
                    </p>
                    <p>
                      <span className="verify-page__label--2">Databases Queried:</span>{' '}
                      {diagnostics.databasesQueried.join(', ') || 'none'}
                    </p>
                    <p>
                      <span className="verify-page__label--2">Doc IDs Checked:</span>{' '}
                      {diagnostics.docIdsChecked.join(', ') || 'none'}
                    </p>
                    <p>
                      <span className="verify-page__label--2">Local Storage Match (ar_offline_*):</span>{' '}
                      {diagnostics.localStudentMatched
                        ? `YES — ${diagnostics.localStudentLabel}`
                        : 'NO (empty or no matching student on this device)'}
                    </p>
                    {diagnostics.localPublishError && (
                      <p className="verify-page__text--4">
                        <span className="verify-page__label--3">setDoc Error:</span>{' '}
                        {diagnostics.localPublishError}
                      </p>
                    )}
                    <p>
                      <span className="verify-page__label--2">Session Auth:</span>{' '}
                      {signedInUser
                        ? `${signedInUser.email || signedInUser.uid} (verified: ${String(signedInUser.emailVerified)})`
                        : 'Logged out (public parent scan)'}
                    </p>
                  </div>

                  {uniqueErrorSummary.length > 0 && (
                    <div className="verify-page__box--13">
                      <p className="verify-page__text--5">Firestore getDoc Responses:</p>
                      <ul className="verify-page__list">
                        {uniqueErrorSummary.map((entry, idx) => (
                          <li
                            key={`${entry.databaseId}_${entry.docId}_${idx}`}
                            className="verify-page__item"
                          >
                            • [{entry.databaseId}] verifiedResults/{entry.docId} →{' '}
                            <span
                              className={
                                entry.code === 'not-found' ? 'rs-text-amber-300' : 'rs-text-rose-300 rs-font-bold'
                              }
                            >
                              {entry.code}
                            </span>
                            {entry.code !== 'not-found' ? ` (${entry.message})` : ''}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {publishNotice && (
                <div
                  className={`rs-rounded-xl rs-px-3_5 rs-py-2_5 rs-text-xs rs-font-semibold rs-text-left rs-border ${
                    publishNotice.ok
                      ? 'rs-bg-emerald-50 rs-border-emerald-200 rs-text-emerald-800'
                      : 'rs-bg-red-50 rs-border-red-200 rs-text-red-800'
                  }`}
                >
                  {publishNotice.text}
                </div>
              )}

              <div className="verify-page__box--14">
                <p className="verify-page__text--6">
                  <AlertTriangle className="verify-page__icon--5" />
                  Important Note for Parents:
                </p>
                <p>
                  Barah-e-karam school office se raabta karein aur report card ko app se sync
                  karwane ke baad dobara scan karein.
                </p>
              </div>

              <div className="verify-page__box--15">
                <button
                  type="button"
                  onClick={() => setRetryTick((t) => t + 1)}
                  className="verify-page__btn--3"
                >
                  <RefreshCw className="verify-page__icon--6" />
                  Check Again
                </button>
                {signedInUser && diagnostics?.localStudentMatched && (
                  <button
                    type="button"
                    disabled={publishingNow}
                    onClick={() => void handlePublishNow()}
                    className="verify-page__btn--4"
                  >
                    {publishingNow ? (
                      <Loader2 className="verify-page__icon--7" />
                    ) : (
                      <CloudUpload className="verify-page__icon--6" />
                    )}
                    {publishingNow ? 'Publishing...' : 'Publish This Student Now'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Warning Strip if loaded only from local cache and cloud publish failed */}
        {!loading &&
          record &&
          diagnostics?.matchedSource === 'local-store' &&
          !diagnostics.localPublishOk && (
            <div className="verify-page__box--16 no-print">
              <div className="verify-page__box--17">
                <p className="verify-page__text--7">
                  <AlertTriangle className="verify-page__icon--8" />
                  Local Preview Only — Not Synced to Firestore Cloud Yet
                </p>
                {signedInUser && (
                  <button
                    type="button"
                    disabled={publishingNow}
                    onClick={() => void handlePublishNow()}
                    className="verify-page__btn--5"
                  >
                    {publishingNow ? (
                      <Loader2 className="verify-page__icon--9" />
                    ) : (
                      <CloudUpload className="verify-page__icon--10" />
                    )}
                    {publishingNow ? 'Syncing...' : 'Publish This Student Now'}
                  </button>
                )}
              </div>
              <p className="verify-page__text--8">
                Yeh result abhi sirf is device ke local storage se dikhaya ja raha hai; parents ke
                mobile par verify hone ke liye cloud sync zaroori hai.
                {diagnostics.localPublishError ? ` Error: ${diagnostics.localPublishError}` : ''}
              </p>
              {publishNotice && (
                <p
                  className={`rs-font-bold rs-text-11px ${
                    publishNotice.ok ? 'rs-text-emerald-700' : 'rs-text-red-700'
                  }`}
                >
                  {publishNotice.text}
                </p>
              )}
            </div>
          )}

        {/* Authentic Verified Result Sheet */}
        {!loading && record && (
          <div className="verify-page__box--18">
            {/* Green Official Verification Banner */}
            <div className="verify-page__box--19">
              <div className="verify-page__box--20">
                <div className="verify-page__box--21">
                  <ShieldCheck className="verify-page__icon--11" strokeWidth={2.2} />
                </div>
                <div className="verify-page__box--22">
                  <div className="verify-page__box--23">
                    <CheckCircle2 className="verify-page__icon--6" />
                    Official Verified Record
                  </div>
                  <h1 className="verify-page__title--3">
                    Yeh result Result Studio ke zariye verified hai
                  </h1>
                  <p className="verify-page__text--9">
                    Anti-Tampering Verification · Code:{' '}
                    <span className="verify-page__label--4">
                      {formatVerificationCodeDisplay(record.verificationCode)}
                    </span>
                  </p>
                </div>
              </div>
            </div>

            <div className="verify-page__box--24">
              <h2 className="verify-page__heading">
                {record.schoolName}
              </h2>
              {record.subtitle && (
                <p className="verify-page__text--10">{record.subtitle}</p>
              )}
              <p className="verify-page__text--11">
                {record.reportTitle}
                {record.examSession ? ` · ${record.examSession}` : ''}
              </p>
            </div>

            {/* Student Details */}
            <div className="verify-page__box--25">
              {/* Prominent Urdu Voice / Audio Result Summary for Parents */}
              <UrduVoiceButton
                input={buildUrduVoiceInputFromVerified(record)}
                variant="banner"
              />

              <div className="verify-page__box--26">
                <div className="verify-page__box--27">
                  <p className="verify-page__text--12">Student Name</p>
                  <p className="verify-page__text--13">
                    {record.studentName}
                  </p>
                </div>
                <div className="verify-page__box--27">
                  <p className="verify-page__text--12">Father Name</p>
                  <p className="verify-page__text--14">
                    {record.fatherName || '—'}
                  </p>
                </div>
                <div>
                  <p className="verify-page__text--12">Class</p>
                  <p className="verify-page__text--15">{record.className}</p>
                </div>
                <div>
                  <p className="verify-page__text--12">Roll No</p>
                  <p className="verify-page__text--16">{record.rollNo}</p>
                </div>
                <div>
                  <p className="verify-page__text--12">Position</p>
                  <p className="verify-page__text--16">
                    {record.positionLabel || '—'}
                  </p>
                </div>
                <div>
                  <p className="verify-page__text--12">Status</p>
                  <span
                    className={`rs-inline-block rs-mt-0_5 rs-px-2 rs-py-0_5 rs-rounded-md rs-text-11px rs-font-extrabold ${statusTone.badge}`}
                  >
                    {record.displayStatusLabel || record.statusLabel}
                  </span>
                </div>
              </div>

              <div className={`rs-grid rs-grid-cols-3 rs-divide-x rs-divide-slate-200 rs-rounded-xl rs-border ${statusTone.bg} rs-text-center`}>
                <div className="verify-page__box--28">
                  <p className="verify-page__text--12">Total Marks</p>
                  <p className="verify-page__text--17">
                    {record.totalObtained} / {record.totalMax}
                  </p>
                </div>
                <div className="verify-page__box--28">
                  <p className="verify-page__text--12">Percentage</p>
                  <p className={`rs-font-mono rs-text-base rs-sm-text-lg rs-font-extrabold rs-mt-0_5 ${statusTone.text}`}>
                    {record.percentage.toFixed(1)}%
                  </p>
                </div>
                <div className="verify-page__box--28">
                  <p className="verify-page__text--12">Grade</p>
                  <p className="verify-page__text--18">
                    {record.grade || '—'}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="verify-page__subheading">
                  Official Subject-Wise Marks
                </h3>
                <div className="verify-page__box--29">
                  <table className="verify-page__table">
                    <thead>
                      <tr className="verify-page__row">
                        <th className="verify-page__th">Subject</th>
                        <th className="verify-page__th--2">Max</th>
                        <th className="verify-page__th--2">Obtained</th>
                        <th className="verify-page__th--2">Grade</th>
                        <th className="verify-page__th--2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="verify-page__tbody">
                      {record.subjects.map((sub, idx) => (
                        <tr key={`${sub.name}_${idx}`} className={sub.passed ? '' : 'rs-bg-red-50-50'}>
                          <td className="verify-page__td">{sub.name}</td>
                          <td className="verify-page__td--2">
                            {sub.maxMarks}
                          </td>
                          <td
                            className={`rs-py-2_5 rs-px-3 rs-text-center rs-font-mono rs-font-extrabold ${
                              sub.passed ? 'rs-text-slate-900' : 'rs-text-red-700'
                            }`}
                          >
                            {sub.isAbsent ? 'ABS' : sub.obtainedMarks}
                          </td>
                          <td className="verify-page__td--3">
                            {sub.grade || '—'}
                          </td>
                          <td className="verify-page__th--2">
                            {sub.passed ? (
                              <span className="verify-page__label--5">
                                <CheckCircle2 className="verify-page__icon--6" />
                                Pass
                              </span>
                            ) : (
                              <span className="verify-page__label--6">
                                <XCircle className="verify-page__icon--6" />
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
              <div className="verify-page__box--30">
                {record.totalDays > 0 && (
                  <div className="verify-page__box--31">
                    <CalendarCheck className="verify-page__icon--12" />
                    <div className="verify-page__box--32">
                      <p className="verify-page__text--12">Attendance</p>
                      <p className="verify-page__text--19">
                        {record.presentDays} / {record.totalDays} days ({record.attendancePercentage}%)
                      </p>
                    </div>
                  </div>
                )}
                {record.remarks && (
                  <div
                    className={`rs-rounded-xl rs-bg-slate-50 rs-border rs-border-slate-200 rs-p-3_5 rs-text-xs ${
                      record.totalDays > 0 ? '' : 'rs-sm-col-span-2'
                    }`}
                  >
                    <p className="verify-page__text--20">
                      Teacher Remarks
                    </p>
                    <p className="verify-page__text--21">{record.remarks}</p>
                  </div>
                )}
              </div>

              {/* Anti-Tampering Notice */}
              <div className="verify-page__box--33">
                <p className="verify-page__text--22">
                  <ShieldCheck className="verify-page__icon--8" />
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
            <div className="verify-page__box--34">
              <span>Verified Record Updated: {formatVerifiedTimestamp(record.verifiedAt)}</span>
              <span className="verify-page__label--7">
                Powered by Result Studio (resultstudio.web.app)
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
