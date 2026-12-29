import {
  Award,
  Download,
  FileCheck2,
  Printer,
  RotateCcw,
  ScrollText,
  X,
} from './Icons';
import { useMemo, useState } from 'react';
import { DEFAULT_CREST_PATH } from '../firebase';
import type {
  CardTheme,
  ComputedStudentResult,
  SchoolClass,
  SchoolConfig,
} from '../types/school';
import {
  CONDUCT_PRESETS,
  REASON_PRESETS,
  buildDefaultCertificateData,
  downloadCertificatePdf,
  formatDisplayDate,
  getCertificateTitle,
  getPronouns,
  type CertificateFormData,
  type CertificateType,
  type RelationPrefix,
} from '../utils/certificatePdf';
import { getFailStatusLabel } from '../utils/calculations';
import { CARD_THEME_LIST, resolveCardTheme } from '../utils/cardThemes';

interface CertificateModalProps {
  schoolConfig: SchoolConfig;
  schoolClass: SchoolClass;
  result: ComputedStudentResult;
  onClose: () => void;
}

export function CertificateModal({
  schoolConfig,
  schoolClass,
  result,
  onClose,
}: CertificateModalProps) {
  const [form, setForm] = useState<CertificateFormData>(() =>
    buildDefaultCertificateData(schoolConfig, result, 'combined')
  );
  const [exportingPdf, setExportingPdf] = useState(false);
  const [printNotice, setPrintNotice] = useState(false);
  const [customReasonMode, setCustomReasonMode] = useState(false);

  const isInIframe = useMemo(() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  }, []);

  const theme = resolveCardTheme(form.theme);
  const logoSrc = schoolConfig.logoDataUrl || DEFAULT_CREST_PATH;
  const s = result.student;
  const pr = getPronouns(form.relationPrefix);
  const classLabel = `${schoolClass.name}${schoolClass.section ? ` (${schoolClass.section})` : ''}`;
  const sessionText = schoolConfig.examSession || String(new Date().getFullYear());
  const failStatusText = getFailStatusLabel(schoolConfig.failStatusLabel);
  const displayStatus =
    result.displayStatusLabel ||
    (result.statusLabel === 'FAIL' ? failStatusText : result.statusLabel);

  const updateField = <K extends keyof CertificateFormData>(
    key: K,
    value: CertificateFormData[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleTypeChange = (nextType: CertificateType) => {
    const year = new Date().getFullYear();
    const rollClean = (s.rollNo || '01').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const autoPrefix = nextType === 'character' ? 'CHR' : 'SLC';
    setForm((prev) => {
      const looksAuto = /^(SLC|CHR)-\d{4}-/.test(prev.certificateNo);
      return {
        ...prev,
        certificateType: nextType,
        certificateNo: looksAuto ? `${autoPrefix}-${year}-${rollClean}` : prev.certificateNo,
      };
    });
  };

  const handleResetDefaults = () => {
    setCustomReasonMode(false);
    setForm(buildDefaultCertificateData(schoolConfig, result, form.certificateType));
  };

  const handleDownloadPdf = async (autoPrint = false) => {
    setExportingPdf(true);
    try {
      await downloadCertificatePdf(schoolConfig, schoolClass, result, form, autoPrint);
    } finally {
      setExportingPdf(false);
    }
  };

  const handlePrint = async () => {
    try {
      window.print();
    } catch {
      // Preview iframe may block print dialog
    }
    if (isInIframe) {
      setPrintNotice(true);
      await handleDownloadPdf(true);
    }
  };

  return (
    <div className="cert-modal__box">
      <div className="cert-modal__box--2 no-print">
        <div className="cert-modal__box--3">
          <div className="cert-modal__box--4">
            <div className="cert-modal__box--5">
              <ScrollText className="cert-modal__icon" />
            </div>
            <div className="cert-modal__box--6">
              <h2 className="cert-modal__heading">
                SLC &amp; Character Certificate Generator
              </h2>
              <p className="cert-modal__text">
                {s.name} · Roll #{s.rollNo} · Class {classLabel} — Auto-filled from saved record
              </p>
            </div>
          </div>

          <div className="cert-modal__box--7">
            <button
              type="button"
              onClick={handlePrint}
              className="cert-modal__btn"
            >
              <Printer className="cert-modal__icon--2" />
              Print Now
            </button>
            <button
              type="button"
              onClick={() => handleDownloadPdf(false)}
              disabled={exportingPdf}
              className="cert-modal__btn--2 grad-method1"
            >
              <Download className="cert-modal__icon--2" />
              {exportingPdf ? 'Generating PDF...' : 'Download PDF'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="cert-modal__btn--3"
            >
              <X className="cert-modal__icon--2" />
              Close
            </button>
          </div>
        </div>
      </div>

      {printNotice && (
        <div className="cert-modal__box--8 no-print">
          <span>
            Certificate A4 PDF downloaded! (Preview window blocks direct print popups — open the downloaded PDF to print directly.)
          </span>
          <button
            type="button"
            onClick={() => setPrintNotice(false)}
            className="cert-modal__btn--4"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Split Workspace: Controls (Left) + Live A4 Preview (Right) */}
      <div className="cert-modal__box--9">
        <div className="cert-modal__box--10">
          <aside className="cert-modal__aside no-print">
            <div className="cert-modal__box--11">
              {/* Certificate Type Switcher */}
              <div className="cert-modal__box--12">
                <label className="cert-modal__field-label">
                  Certificate Type
                </label>
                <div className="cert-modal__box--13">
                  {[
                    {
                      id: 'combined' as CertificateType,
                      label: 'Combined SLC & Character',
                      hint: 'Both leaving record table & character note on 1 page',
                      icon: FileCheck2,
                    },
                    {
                      id: 'character' as CertificateType,
                      label: 'Character Certificate',
                      hint: 'Best for college admission / conduct proof',
                      icon: Award,
                    },
                    {
                      id: 'slc' as CertificateType,
                      label: 'School Leaving Certificate (SLC)',
                      hint: 'Formal transfer / withdrawal record table',
                      icon: ScrollText,
                    },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = form.certificateType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleTypeChange(opt.id)}
                        className={`rs-text-left rs-px-3 rs-py-2_5 rs-rounded-xl rs-border rs-transition-all rs-flex rs-items-start rs-gap-2_5 ${
                          active
                            ? 'rs-bg-slate-900 rs-text-white rs-border-slate-900'
                            : 'rs-bg-slate-50 rs-text-slate-800 rs-border-slate-200 rs-h-bg-slate-100'
                        }`}
                      >
                        <Icon
                          className={`rs-w-4 rs-h-4 rs-mt-0_5 rs-shrink-0 ${
                            active ? 'rs-text-emerald-300' : 'rs-text-slate-500'
                          }`}
                        />
                        <span>
                          <span className="cert-modal__label">{opt.label}</span>
                          <span
                            className={`rs-block rs-text-10px rs-leading-snug ${
                              active ? 'rs-text-slate-300' : 'rs-text-slate-500'
                            }`}
                          >
                            {opt.hint}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Theme Selector */}
              <div className="cert-modal__box--14">
                <label className="cert-modal__field-label">
                  Design Theme
                </label>
                <div className="cert-modal__box--15">
                  {CARD_THEME_LIST.map((t) => {
                    const active = form.theme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => updateField('theme', t.id as CardTheme)}
                        className={`rs-px-2 rs-py-2 rs-rounded-lg rs-border rs-text-11px rs-font-bold rs-flex rs-flex-col rs-items-center rs-gap-1 rs-transition-all ${
                          active
                            ? 'rs-border-slate-900 rs-bg-slate-900 rs-text-white'
                            : 'rs-border-slate-200 rs-bg-white rs-text-slate-700 rs-h-bg-slate-50'
                        }`}
                      >
                        <span
                          className="cert-modal__label--2"
                          style={{ backgroundColor: t.swatchPrimary }}
                        />
                        <span className="cert-modal__label--3">
                          {t.label.replace(' Border', '').replace('Formal ', '')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Editable Certificate Particulars */}
              <div className="cert-modal__box--16">
                <div className="cert-modal__box--17">
                  <span className="cert-modal__label--4">
                    Certificate Details
                  </span>
                  <button
                    type="button"
                    onClick={handleResetDefaults}
                    className="cert-modal__btn--5"
                  >
                    <RotateCcw className="cert-modal__icon--3" />
                    Reset
                  </button>
                </div>

                <div className="cert-modal__box--18">
                  <div>
                    <label className="cert-modal__field-label--2">
                      Certificate No.
                    </label>
                    <input
                      type="text"
                      value={form.certificateNo}
                      onChange={(e) => updateField('certificateNo', e.target.value)}
                      className="cert-modal__input font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="cert-modal__field-label--2">
                      Issue Date
                    </label>
                    <input
                      type="date"
                      value={form.issueDate}
                      onChange={(e) => updateField('issueDate', e.target.value)}
                      className="cert-modal__input"
                    />
                  </div>
                </div>

                <div className="cert-modal__box--18">
                  <div>
                    <label className="cert-modal__field-label--2">
                      Relation Prefix
                    </label>
                    <select
                      value={form.relationPrefix}
                      onChange={(e) =>
                        updateField('relationPrefix', e.target.value as RelationPrefix)
                      }
                      className="cert-modal__select"
                    >
                      <option value="S/O">S/O (Son of · He)</option>
                      <option value="D/O">D/O (Daughter of · She)</option>
                    </select>
                  </div>
                  <div>
                    <label className="cert-modal__field-label--2">
                      Admission No.
                    </label>
                    <input
                      type="text"
                      value={form.admissionNo}
                      onChange={(e) => updateField('admissionNo', e.target.value)}
                      placeholder="ADM-101"
                      className="cert-modal__input font-mono-num"
                    />
                  </div>
                </div>

                <div className="cert-modal__box--18">
                  <div>
                    <label className="cert-modal__field-label--2">
                      Date of Birth
                    </label>
                    <input
                      type="date"
                      value={form.dateOfBirth}
                      onChange={(e) => updateField('dateOfBirth', e.target.value)}
                      className="cert-modal__input"
                    />
                  </div>
                  <div>
                    <label className="cert-modal__field-label--2">
                      Admission Date
                    </label>
                    <input
                      type="date"
                      value={form.admissionDate}
                      onChange={(e) => updateField('admissionDate', e.target.value)}
                      className="cert-modal__input"
                    />
                  </div>
                </div>

                <div className="cert-modal__box--18">
                  <div>
                    <label className="cert-modal__field-label--2">
                      Date of Leaving
                    </label>
                    <input
                      type="date"
                      value={form.leavingDate}
                      onChange={(e) => updateField('leavingDate', e.target.value)}
                      className="cert-modal__input"
                    />
                  </div>
                  <div>
                    <label className="cert-modal__field-label--2">
                      Character / Conduct
                    </label>
                    <select
                      value={form.conduct}
                      onChange={(e) => updateField('conduct', e.target.value)}
                      className="cert-modal__select"
                    >
                      {CONDUCT_PRESETS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="cert-modal__field-label--2">
                    Reason for Leaving
                  </label>
                  <select
                    value={
                      customReasonMode || !REASON_PRESETS.includes(form.reasonForLeaving)
                        ? '__custom__'
                        : form.reasonForLeaving
                    }
                    onChange={(e) => {
                      if (e.target.value === '__custom__') {
                        setCustomReasonMode(true);
                      } else {
                        setCustomReasonMode(false);
                        updateField('reasonForLeaving', e.target.value);
                      }
                    }}
                    className="cert-modal__select"
                  >
                    {REASON_PRESETS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                    <option value="__custom__">Custom reason...</option>
                  </select>
                  {(customReasonMode || !REASON_PRESETS.includes(form.reasonForLeaving)) && (
                    <input
                      type="text"
                      value={form.reasonForLeaving}
                      onChange={(e) => updateField('reasonForLeaving', e.target.value)}
                      placeholder="Write reason for leaving..."
                      className="cert-modal__input--2"
                    />
                  )}
                </div>

                <div>
                  <label className="cert-modal__field-label--2">
                    Remarks / Best Wishes
                  </label>
                  <textarea
                    rows={2}
                    value={form.remarks}
                    onChange={(e) => updateField('remarks', e.target.value)}
                    className="cert-modal__input"
                  />
                </div>

                <label className="cert-modal__field-label--3">
                  <input
                    type="checkbox"
                    checked={form.includeAcademicSummary}
                    onChange={(e) => updateField('includeAcademicSummary', e.target.checked)}
                    className="cert-modal__input--3"
                  />
                  Include Marks, %, Grade &amp; Result Status
                </label>

                <p className="cert-modal__text--2">
                  Generated directly from saved student data — zero extra Firebase storage used.
                </p>
              </div>
            </div>
          </aside>

          {/* Right Live A4 Certificate Preview */}
          <div className="cert-modal__box--19">
            <div className="cert-modal__box--20 paper-surface a4-card-sheet">
              <div className={`rs-relative rs-border-4px ${theme.outerBorder} rs-p-1_5 rs-overflow-hidden`}>
                <div className={`rs-relative rs-border ${theme.innerBorder} rs-overflow-hidden rs-min-h-260mm rs-flex rs-flex-col rs-justify-between`}>
                  {/* Corner accents */}
                  <span
                    aria-hidden="true"
                    className={`rs-absolute rs-top-0 rs-left-0 rs-w-3_5 rs-h-3_5 ${theme.topAccentBar}`}
                  />
                  <span
                    aria-hidden="true"
                    className={`rs-absolute rs-top-0 rs-right-0 rs-w-3_5 rs-h-3_5 ${theme.topAccentBar}`}
                  />
                  <span
                    aria-hidden="true"
                    className={`rs-absolute rs-bottom-0 rs-left-0 rs-w-3_5 rs-h-3_5 ${theme.topAccentBar}`}
                  />
                  <span
                    aria-hidden="true"
                    className={`rs-absolute rs-bottom-0 rs-right-0 rs-w-3_5 rs-h-3_5 ${theme.topAccentBar}`}
                  />

                  {/* Subtle diagonal watermark */}
                  <div
                    aria-hidden="true"
                    className="cert-modal__box--21"
                  >
                    <span className="cert-modal__label--5">
                      {schoolConfig.schoolName}
                    </span>
                  </div>

                  {/* Top Content */}
                  <div className="cert-modal__box--22">
                    <div className={`rs-flex rs-items-center rs-gap-4 rs-border-b-2 ${theme.outerBorder} rs-pb-4`}>
                      <img
                        src={logoSrc}
                        alt="School Logo"
                        width={80}
                        height={80}
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className={`rs-w-16 rs-h-16 rs-sm-w-20 rs-sm-h-20 rs-object-contain rs-shrink-0 rs-border ${theme.tableBorder} rs-rounded rs-bg-white rs-p-1`}
                      />
                      <div className="cert-modal__box--23">
                        <h1
                          className={`rs-text-xl rs-sm-text-2xl rs-font-black rs-uppercase rs-tracking-tight rs-leading-tight ${theme.headingText}`}
                        >
                          {schoolConfig.schoolName}
                        </h1>
                        {form.affiliationLine.trim() && (
                          <p className="cert-modal__text--3">
                            {form.affiliationLine.trim()}
                          </p>
                        )}
                        {(schoolConfig.address || schoolConfig.contact) && (
                          <p className="cert-modal__text--4">
                            {schoolConfig.address}
                            {schoolConfig.address && schoolConfig.contact ? ' · ' : ''}
                            {schoolConfig.contact ? `Phone: ${schoolConfig.contact}` : ''}
                          </p>
                        )}
                      </div>
                      <div className="cert-modal__box--24" />
                    </div>

                    {/* Certificate Title Banner */}
                    <div className={`${theme.bannerBg} ${theme.bannerText} rs-py-2_5 rs-px-4 rs-text-center rs-rounded-2px`}>
                      <p className="cert-modal__text--5">
                        {getCertificateTitle(form.certificateType)}
                      </p>
                    </div>

                    <div className={`rs-flex rs-flex-wrap rs-items-center rs-justify-between rs-gap-2 rs-text-xs rs-sm-text-sm rs-pb-3 rs-border-b ${theme.tableBorder}`}>
                      <span>
                        <strong className={theme.headingText}>Certificate No:</strong>{' '}
                        <span className="cert-modal__label--6 font-mono-num">
                          {form.certificateNo || '—'}
                        </span>
                      </span>
                      <span>
                        <strong className={theme.headingText}>Date of Issue:</strong>{' '}
                        <span className="cert-modal__label--6">
                          {formatDisplayDate(form.issueDate)}
                        </span>
                      </span>
                    </div>

                    {/* Certification Paragraph (Character / Combined) */}
                    {(form.certificateType === 'character' ||
                      form.certificateType === 'combined') && (
                      <div
                        className={`rs-text-slate-900 rs-leading-relaxed rs-space-y-3_5 ${
                          form.certificateType === 'character'
                            ? 'rs-text-sm rs-sm-text-15px rs-py-2'
                            : 'rs-text-xs rs-sm-text-sm'
                        }`}
                      >
                        <p>
                          This is to certify that{' '}
                          <strong className={`rs-underline rs-decoration-slate-400 rs-underline-offset-4 ${theme.headingText}`}>
                            {s.name}
                          </strong>{' '}
                          {form.relationPrefix}{' '}
                          <strong className="cert-modal__strong">
                            {s.fatherName || '________________'}
                          </strong>
                          , bearing Roll No.{' '}
                          <strong className="font-mono-num">{s.rollNo}</strong>
                          {form.admissionNo ? ` (Admission No. ${form.admissionNo})` : ''}, has been a
                          bonafide student of <strong>{schoolConfig.schoolName}</strong> in{' '}
                          <strong>Class {classLabel}</strong> during the academic session{' '}
                          <strong>{sessionText}</strong>.
                        </p>

                        {form.certificateType === 'character' ? (
                          <>
                            {(form.dateOfBirth || form.includeAcademicSummary) && (
                              <p>
                                {form.dateOfBirth && (
                                  <>
                                    According to the school admission register, {pr.possessiveLow} date
                                    of birth is <strong>{formatDisplayDate(form.dateOfBirth)}</strong>.{' '}
                                  </>
                                )}
                                {form.includeAcademicSummary && (
                                  <>
                                    {pr.subjectCap} appeared in{' '}
                                    <strong>{schoolClass.examTitle}</strong> and secured{' '}
                                    <strong className="font-mono-num">
                                      {result.totalObtained} / {result.totalMax}
                                    </strong>{' '}
                                    marks (<strong className="font-mono-num">{result.percentage}%</strong>),
                                    obtaining Grade <strong>{result.grade}</strong> (
                                    <strong>{displayStatus}</strong>).
                                  </>
                                )}
                              </p>
                            )}
                            <p>
                              During {pr.possessiveLow} stay at this institution, {pr.possessiveLow}{' '}
                              moral character and conduct were found to be{' '}
                              <strong className="cert-modal__strong--2">{form.conduct || 'EXCELLENT'}</strong>.{' '}
                              {pr.subjectCap} took keen interest in academic as well as
                              co-curricular activities and obeyed all school rules and regulations.
                            </p>
                          </>
                        ) : (
                          <p>
                            To the best of our knowledge, {pr.subjectLow} bears a{' '}
                            <strong className="cert-modal__strong--2">{form.conduct || 'EXCELLENT'}</strong> moral
                            character and maintained respectful conduct throughout {pr.possessiveLow}{' '}
                            stay in this institution.
                          </p>
                        )}
                      </div>
                    )}

                    {/* Official Record Table (SLC / Combined) */}
                    {(form.certificateType === 'slc' || form.certificateType === 'combined') && (
                      <div className="cert-modal__box--12">
                        <p className={`rs-text-11px rs-font-extrabold rs-uppercase rs-tracking-wider ${theme.headingText}`}>
                          Official Student Record Particulars
                        </p>
                        <table className={`rs-w-full rs-border-collapse rs-border ${theme.tableBorder} rs-text-xs`}>
                          <tbody>
                            {(
                              [
                                ['Student Full Name', s.name, true],
                                ["Father's / Guardian's Name", s.fatherName || '—', false],
                                [
                                  'Admission No. / Roll No.',
                                  `${form.admissionNo || '—'}  /  Roll #${s.rollNo}`,
                                  false,
                                ],
                                ['Date of Birth', formatDisplayDate(form.dateOfBirth), false],
                                ['Class & Section Last Attended', `Class ${classLabel}`, false],
                                [
                                  'Academic Session / Exam',
                                  `${sessionText} · ${schoolClass.examTitle}`,
                                  false,
                                ],
                                ['Date of Admission', formatDisplayDate(form.admissionDate), false],
                                ['Date of Leaving', formatDisplayDate(form.leavingDate), false],
                                ['Reason for Leaving', form.reasonForLeaving || '—', false],
                                ['Character & Conduct', form.conduct || 'Good', true],
                                ...(form.includeAcademicSummary
                                  ? ([
                                      [
                                        'Academic Result Summary',
                                        `${result.totalObtained} / ${result.totalMax} Marks (${result.percentage}%) · Grade ${result.grade} · ${displayStatus}`,
                                        true,
                                      ],
                                      [
                                        'Attendance Record',
                                        `${result.combinedPresentDays} / ${result.combinedTotalDays} Days (${result.attendancePercentage}%)`,
                                        false,
                                      ],
                                    ] as Array<[string, string, boolean]>)
                                  : []),
                              ] as Array<[string, string, boolean]>
                            ).map(([label, val, bold], idx) => (
                              <tr
                                key={label}
                                className={idx % 2 === 1 ? theme.zebraRow : 'rs-bg-white'}
                              >
                                <td
                                  className={`rs-py-2 rs-px-3 rs-border ${theme.tableBorder} rs-font-bold rs-w-40 ${theme.headingText}`}
                                >
                                  {label}
                                </td>
                                <td
                                  className={`rs-py-2 rs-px-3 rs-border ${theme.tableBorder} rs-text-slate-900 ${
                                    bold ? 'rs-font-bold' : 'rs-font-medium'
                                  }`}
                                >
                                  {val}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {form.certificateType === 'character' && form.includeAcademicSummary && (
                      <div className="cert-modal__box--25">
                        <div className={`rs-border ${theme.kpiCardBorder} ${theme.kpiCardBg} rs-p-3 rs-rounded-2px`}>
                          <span className={`rs-block rs-text-10px rs-font-bold rs-uppercase rs-tracking-wide ${theme.kpiLabelText}`}>
                            Marks Obtained
                          </span>
                          <span className={`font-mono-num rs-text-sm rs-font-extrabold ${theme.kpiValueText}`}>
                            {result.totalObtained} / {result.totalMax}
                          </span>
                        </div>
                        <div className={`rs-border ${theme.kpiCardBorder} ${theme.kpiCardBg} rs-p-3 rs-rounded-2px`}>
                          <span className={`rs-block rs-text-10px rs-font-bold rs-uppercase rs-tracking-wide ${theme.kpiLabelText}`}>
                            Percentage
                          </span>
                          <span className={`font-mono-num rs-text-sm rs-font-extrabold ${theme.kpiValueText}`}>
                            {result.percentage}%
                          </span>
                        </div>
                        <div className={`rs-border ${theme.kpiCardBorder} ${theme.kpiCardBg} rs-p-3 rs-rounded-2px`}>
                          <span className={`rs-block rs-text-10px rs-font-bold rs-uppercase rs-tracking-wide ${theme.kpiLabelText}`}>
                            Grade / Status
                          </span>
                          <span className={`font-mono-num rs-text-sm rs-font-extrabold ${theme.kpiValueText}`}>
                            {result.grade} · {displayStatus}
                          </span>
                        </div>
                        <div className={`rs-border ${theme.kpiCardBorder} ${theme.kpiCardBg} rs-p-3 rs-rounded-2px`}>
                          <span className={`rs-block rs-text-10px rs-font-bold rs-uppercase rs-tracking-wide ${theme.kpiLabelText}`}>
                            Conduct
                          </span>
                          <span className={`rs-text-sm rs-font-extrabold ${theme.kpiValueText}`}>
                            {form.conduct || 'Excellent'}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Remarks Box */}
                    {form.remarks.trim() && (
                      <div className={`rs-border ${theme.tableBorder} ${theme.kpiCardBg} rs-p-3 rs-rounded-2px`}>
                        <span className={`rs-block rs-text-10px rs-font-bold rs-uppercase rs-tracking-wide rs-mb-0_5 ${theme.kpiLabelText}`}>
                          Remarks &amp; Best Wishes
                        </span>
                        <p className="cert-modal__text--6">{form.remarks}</p>
                      </div>
                    )}
                  </div>

                  {/* Bottom Declaration & Digital Signatures */}
                  <div className="cert-modal__box--26">
                    <p className="cert-modal__text--7">
                      This certificate is issued on the basis of official school records. Any
                      alteration renders it invalid.
                    </p>

                    <div className="cert-modal__box--27">
                      <div className="cert-modal__box--28">
                        <div className="cert-modal__box--29">
                          {schoolConfig.teacherSignatureDataUrl && (
                            <img
                              src={schoolConfig.teacherSignatureDataUrl}
                              alt="Class Teacher Signature"
                              width={130}
                              height={44}
                              decoding="async"
                              className="cert-modal__img"
                            />
                          )}
                        </div>
                        <div className={`rs-w-full rs-border-t ${theme.sigBorder} rs-pt-1_5 rs-text-11px rs-sm-text-xs ${theme.headingText}`}>
                          {schoolConfig.teacherSignatureLabel || 'Class Teacher'}
                        </div>
                      </div>

                      <div className="cert-modal__box--28">
                        <div className="cert-modal__box--30">
                          {schoolConfig.schoolStampDataUrl && (
                            <img
                              src={schoolConfig.schoolStampDataUrl}
                              alt="Official School Stamp"
                              width={96}
                              height={56}
                              decoding="async"
                              className="cert-modal__img--2"
                            />
                          )}
                        </div>
                        <div className={`rs-w-full rs-border-t ${theme.sigBorder} rs-pt-1_5 rs-text-11px rs-sm-text-xs ${theme.headingText}`}>
                          Official School Stamp
                        </div>
                      </div>

                      <div className="cert-modal__box--28">
                        <div className="cert-modal__box--29">
                          {schoolConfig.principalSignatureDataUrl && (
                            <img
                              src={schoolConfig.principalSignatureDataUrl}
                              alt="Principal Signature"
                              width={130}
                              height={44}
                              decoding="async"
                              className="cert-modal__img"
                            />
                          )}
                        </div>
                        <div className={`rs-w-full rs-border-t ${theme.sigBorder} rs-pt-1_5 rs-text-11px rs-sm-text-xs ${theme.headingText}`}>
                          {schoolConfig.principalSignatureLabel || 'Principal / Headmaster'}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
