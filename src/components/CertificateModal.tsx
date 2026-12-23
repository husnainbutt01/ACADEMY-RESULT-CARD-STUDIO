import {
  Award,
  Download,
  FileCheck2,
  Printer,
  RotateCcw,
  ScrollText,
  X,
} from 'lucide-react';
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
    <div className="fixed inset-0 z-50 bg-slate-900/75 flex flex-col overflow-hidden print:static print:bg-white print:overflow-visible">
      {/* Top Action Bar */}
      <div className="no-print bg-white border-b border-slate-200 px-4 sm:px-6 py-3 shadow-sm shrink-0">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <ScrollText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                SLC &amp; Character Certificate Generator
              </h2>
              <p className="text-[11px] text-slate-500 truncate">
                {s.name} · Roll #{s.rollNo} · Class {classLabel} — Auto-filled from saved record
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
            >
              <Printer className="w-4 h-4" />
              Print Now
            </button>
            <button
              type="button"
              onClick={() => handleDownloadPdf(false)}
              disabled={exportingPdf}
              className="grad-method1 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white rounded-xl shadow-sm hover:opacity-95 transition-opacity disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              {exportingPdf ? 'Generating PDF...' : 'Download PDF'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 border border-slate-200 rounded-xl"
            >
              <X className="w-4 h-4" />
              Close
            </button>
          </div>
        </div>
      </div>

      {printNotice && (
        <div className="no-print bg-amber-50 border-b border-amber-200 px-4 py-2.5 text-xs text-amber-900 flex items-center justify-between gap-3 shrink-0">
          <span>
            Certificate A4 PDF downloaded! (Preview window blocks direct print popups — open the downloaded PDF to print directly.)
          </span>
          <button
            type="button"
            onClick={() => setPrintNotice(false)}
            className="font-bold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Split Workspace: Controls (Left) + Live A4 Preview (Right) */}
      <div className="flex-1 overflow-y-auto print:overflow-visible">
        <div className="max-w-7xl mx-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 print:block print:p-0">
          {/* Left Editor Panel */}
          <aside className="no-print lg:col-span-4 space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 shadow-sm">
              {/* Certificate Type Switcher */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Certificate Type
                </label>
                <div className="grid grid-cols-1 gap-1.5">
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
                        className={`text-left px-3 py-2.5 rounded-xl border transition-all flex items-start gap-2.5 ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 mt-0.5 shrink-0 ${
                            active ? 'text-emerald-300' : 'text-slate-500'
                          }`}
                        />
                        <span>
                          <span className="block text-xs font-bold leading-snug">{opt.label}</span>
                          <span
                            className={`block text-[10px] leading-snug ${
                              active ? 'text-slate-300' : 'text-slate-500'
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
              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Design Theme
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {CARD_THEME_LIST.map((t) => {
                    const active = form.theme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => updateField('theme', t.id as CardTheme)}
                        className={`px-2 py-2 rounded-lg border text-[11px] font-bold flex flex-col items-center gap-1 transition-all ${
                          active
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className="w-6 h-2 rounded-full border border-black/10"
                          style={{ backgroundColor: t.swatchPrimary }}
                        />
                        <span className="truncate max-w-full">
                          {t.label.replace(' Border', '').replace('Formal ', '')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Editable Certificate Particulars */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Certificate Details
                  </span>
                  <button
                    type="button"
                    onClick={handleResetDefaults}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Certificate No.
                    </label>
                    <input
                      type="text"
                      value={form.certificateNo}
                      onChange={(e) => updateField('certificateNo', e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#3d5af1] font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Issue Date
                    </label>
                    <input
                      type="date"
                      value={form.issueDate}
                      onChange={(e) => updateField('issueDate', e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#3d5af1]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Relation Prefix
                    </label>
                    <select
                      value={form.relationPrefix}
                      onChange={(e) =>
                        updateField('relationPrefix', e.target.value as RelationPrefix)
                      }
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#3d5af1]"
                    >
                      <option value="S/O">S/O (Son of · He)</option>
                      <option value="D/O">D/O (Daughter of · She)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Admission No.
                    </label>
                    <input
                      type="text"
                      value={form.admissionNo}
                      onChange={(e) => updateField('admissionNo', e.target.value)}
                      placeholder="ADM-101"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#3d5af1] font-mono-num"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Date of Birth
                    </label>
                    <input
                      type="date"
                      value={form.dateOfBirth}
                      onChange={(e) => updateField('dateOfBirth', e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#3d5af1]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Admission Date
                    </label>
                    <input
                      type="date"
                      value={form.admissionDate}
                      onChange={(e) => updateField('admissionDate', e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#3d5af1]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Date of Leaving
                    </label>
                    <input
                      type="date"
                      value={form.leavingDate}
                      onChange={(e) => updateField('leavingDate', e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#3d5af1]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Character / Conduct
                    </label>
                    <select
                      value={form.conduct}
                      onChange={(e) => updateField('conduct', e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#3d5af1]"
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
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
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
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#3d5af1]"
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
                      className="mt-1.5 w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#3d5af1]"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Remarks / Best Wishes
                  </label>
                  <textarea
                    rows={2}
                    value={form.remarks}
                    onChange={(e) => updateField('remarks', e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#3d5af1]"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={form.includeAcademicSummary}
                    onChange={(e) => updateField('includeAcademicSummary', e.target.checked)}
                    className="rounded border-slate-300 text-[#3d5af1] focus:ring-[#3d5af1]"
                  />
                  Include Marks, %, Grade &amp; Result Status
                </label>

                <p className="text-[10px] text-slate-400 leading-relaxed pt-1 border-t border-slate-100">
                  Generated directly from saved student data — zero extra Firebase storage used.
                </p>
              </div>
            </div>
          </aside>

          {/* Right Live A4 Certificate Preview */}
          <div className="lg:col-span-8 print:col-span-12">
            <div className="paper-surface a4-card-sheet bg-white border border-slate-200 mx-auto w-full max-w-[210mm] p-4 sm:p-6 text-slate-900 shadow-lg print:shadow-none">
              <div className={`relative border-[4px] ${theme.outerBorder} p-1.5 overflow-hidden`}>
                <div className={`relative border ${theme.innerBorder} overflow-hidden min-h-[260mm] flex flex-col justify-between`}>
                  {/* Corner accents */}
                  <span
                    aria-hidden="true"
                    className={`absolute top-0 left-0 w-3.5 h-3.5 ${theme.topAccentBar}`}
                  />
                  <span
                    aria-hidden="true"
                    className={`absolute top-0 right-0 w-3.5 h-3.5 ${theme.topAccentBar}`}
                  />
                  <span
                    aria-hidden="true"
                    className={`absolute bottom-0 left-0 w-3.5 h-3.5 ${theme.topAccentBar}`}
                  />
                  <span
                    aria-hidden="true"
                    className={`absolute bottom-0 right-0 w-3.5 h-3.5 ${theme.topAccentBar}`}
                  />

                  {/* Subtle diagonal watermark */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none select-none absolute inset-0 flex items-center justify-center overflow-hidden z-0"
                  >
                    <span className="-rotate-[28deg] text-4xl sm:text-5xl font-black uppercase tracking-[0.22em] text-slate-900 opacity-[0.04] text-center whitespace-nowrap px-4">
                      {schoolConfig.schoolName}
                    </span>
                  </div>

                  {/* Top Content */}
                  <div className="relative z-10 p-5 sm:p-8 space-y-5">
                    {/* School Header */}
                    <div className={`flex items-center gap-4 border-b-2 ${theme.outerBorder} pb-4`}>
                      <img
                        src={logoSrc}
                        alt="School Logo"
                        width={80}
                        height={80}
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className={`w-16 h-16 sm:w-20 sm:h-20 object-contain shrink-0 border ${theme.tableBorder} rounded bg-white p-1`}
                      />
                      <div className="flex-1 text-center">
                        <h1
                          className={`text-xl sm:text-2xl font-black uppercase tracking-tight leading-tight ${theme.headingText}`}
                        >
                          {schoolConfig.schoolName}
                        </h1>
                        {form.affiliationLine.trim() && (
                          <p className="text-xs sm:text-sm italic text-slate-600 mt-0.5">
                            {form.affiliationLine.trim()}
                          </p>
                        )}
                        {(schoolConfig.address || schoolConfig.contact) && (
                          <p className="text-[11px] text-slate-500 mt-1">
                            {schoolConfig.address}
                            {schoolConfig.address && schoolConfig.contact ? ' · ' : ''}
                            {schoolConfig.contact ? `Phone: ${schoolConfig.contact}` : ''}
                          </p>
                        )}
                      </div>
                      <div className="hidden sm:block w-16 shrink-0" />
                    </div>

                    {/* Certificate Title Banner */}
                    <div className={`${theme.bannerBg} ${theme.bannerText} py-2.5 px-4 text-center rounded-[2px]`}>
                      <p className="text-sm sm:text-base font-extrabold uppercase tracking-[0.12em]">
                        {getCertificateTitle(form.certificateType)}
                      </p>
                    </div>

                    {/* Serial & Issue Date Strip */}
                    <div className={`flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm pb-3 border-b ${theme.tableBorder}`}>
                      <span>
                        <strong className={theme.headingText}>Certificate No:</strong>{' '}
                        <span className="font-mono-num font-semibold text-slate-800">
                          {form.certificateNo || '—'}
                        </span>
                      </span>
                      <span>
                        <strong className={theme.headingText}>Date of Issue:</strong>{' '}
                        <span className="font-semibold text-slate-800">
                          {formatDisplayDate(form.issueDate)}
                        </span>
                      </span>
                    </div>

                    {/* Certification Paragraph (Character / Combined) */}
                    {(form.certificateType === 'character' ||
                      form.certificateType === 'combined') && (
                      <div
                        className={`text-slate-900 leading-relaxed space-y-3.5 ${
                          form.certificateType === 'character'
                            ? 'text-sm sm:text-[15px] py-2'
                            : 'text-xs sm:text-sm'
                        }`}
                      >
                        <p>
                          This is to certify that{' '}
                          <strong className={`underline decoration-slate-400 underline-offset-4 ${theme.headingText}`}>
                            {s.name}
                          </strong>{' '}
                          {form.relationPrefix}{' '}
                          <strong className="underline decoration-slate-400 underline-offset-4">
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
                              <strong className="uppercase">{form.conduct || 'EXCELLENT'}</strong>.{' '}
                              {pr.subjectCap} took keen interest in academic as well as
                              co-curricular activities and obeyed all school rules and regulations.
                            </p>
                          </>
                        ) : (
                          <p>
                            To the best of our knowledge, {pr.subjectLow} bears a{' '}
                            <strong className="uppercase">{form.conduct || 'EXCELLENT'}</strong> moral
                            character and maintained respectful conduct throughout {pr.possessiveLow}{' '}
                            stay in this institution.
                          </p>
                        )}
                      </div>
                    )}

                    {/* Official Record Table (SLC / Combined) */}
                    {(form.certificateType === 'slc' || form.certificateType === 'combined') && (
                      <div className="space-y-1.5">
                        <p className={`text-[11px] font-extrabold uppercase tracking-wider ${theme.headingText}`}>
                          Official Student Record Particulars
                        </p>
                        <table className={`w-full border-collapse border ${theme.tableBorder} text-xs`}>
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
                                className={idx % 2 === 1 ? theme.zebraRow : 'bg-white'}
                              >
                                <td
                                  className={`py-2 px-3 border ${theme.tableBorder} font-bold w-[40%] ${theme.headingText}`}
                                >
                                  {label}
                                </td>
                                <td
                                  className={`py-2 px-3 border ${theme.tableBorder} text-slate-900 ${
                                    bold ? 'font-bold' : 'font-medium'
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

                    {/* Character-only Summary KPI Strip */}
                    {form.certificateType === 'character' && form.includeAcademicSummary && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center pt-1">
                        <div className={`border ${theme.kpiCardBorder} ${theme.kpiCardBg} p-3 rounded-[2px]`}>
                          <span className={`block text-[10px] font-bold uppercase tracking-wide ${theme.kpiLabelText}`}>
                            Marks Obtained
                          </span>
                          <span className={`font-mono-num text-sm font-extrabold ${theme.kpiValueText}`}>
                            {result.totalObtained} / {result.totalMax}
                          </span>
                        </div>
                        <div className={`border ${theme.kpiCardBorder} ${theme.kpiCardBg} p-3 rounded-[2px]`}>
                          <span className={`block text-[10px] font-bold uppercase tracking-wide ${theme.kpiLabelText}`}>
                            Percentage
                          </span>
                          <span className={`font-mono-num text-sm font-extrabold ${theme.kpiValueText}`}>
                            {result.percentage}%
                          </span>
                        </div>
                        <div className={`border ${theme.kpiCardBorder} ${theme.kpiCardBg} p-3 rounded-[2px]`}>
                          <span className={`block text-[10px] font-bold uppercase tracking-wide ${theme.kpiLabelText}`}>
                            Grade / Status
                          </span>
                          <span className={`font-mono-num text-sm font-extrabold ${theme.kpiValueText}`}>
                            {result.grade} · {displayStatus}
                          </span>
                        </div>
                        <div className={`border ${theme.kpiCardBorder} ${theme.kpiCardBg} p-3 rounded-[2px]`}>
                          <span className={`block text-[10px] font-bold uppercase tracking-wide ${theme.kpiLabelText}`}>
                            Conduct
                          </span>
                          <span className={`text-sm font-extrabold ${theme.kpiValueText}`}>
                            {form.conduct || 'Excellent'}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Remarks Box */}
                    {form.remarks.trim() && (
                      <div className={`border ${theme.tableBorder} ${theme.kpiCardBg} p-3 rounded-[2px]`}>
                        <span className={`block text-[10px] font-bold uppercase tracking-wide mb-0.5 ${theme.kpiLabelText}`}>
                          Remarks &amp; Best Wishes
                        </span>
                        <p className="text-xs sm:text-sm text-slate-900">{form.remarks}</p>
                      </div>
                    )}
                  </div>

                  {/* Bottom Declaration & Digital Signatures */}
                  <div className="relative z-10 px-5 sm:px-8 pb-6 pt-4 space-y-5">
                    <p className="text-[11px] italic text-slate-500 text-center">
                      This certificate is issued on the basis of official school records. Any
                      alteration renders it invalid.
                    </p>

                    <div className="grid grid-cols-3 gap-4 sm:gap-6 text-center text-xs font-semibold items-end">
                      <div className="flex flex-col items-center">
                        <div className="h-12 w-full flex items-end justify-center pb-1">
                          {schoolConfig.teacherSignatureDataUrl && (
                            <img
                              src={schoolConfig.teacherSignatureDataUrl}
                              alt="Class Teacher Signature"
                              width={130}
                              height={44}
                              decoding="async"
                              className="max-h-11 max-w-[130px] object-contain mix-blend-multiply"
                            />
                          )}
                        </div>
                        <div className={`w-full border-t ${theme.sigBorder} pt-1.5 text-[11px] sm:text-xs ${theme.headingText}`}>
                          {schoolConfig.teacherSignatureLabel || 'Class Teacher'}
                        </div>
                      </div>

                      <div className="flex flex-col items-center">
                        <div className="h-14 w-full flex items-end justify-center pb-1">
                          {schoolConfig.schoolStampDataUrl && (
                            <img
                              src={schoolConfig.schoolStampDataUrl}
                              alt="Official School Stamp"
                              width={96}
                              height={56}
                              decoding="async"
                              className="max-h-14 max-w-[96px] object-contain mix-blend-multiply opacity-90"
                            />
                          )}
                        </div>
                        <div className={`w-full border-t ${theme.sigBorder} pt-1.5 text-[11px] sm:text-xs ${theme.headingText}`}>
                          Official School Stamp
                        </div>
                      </div>

                      <div className="flex flex-col items-center">
                        <div className="h-12 w-full flex items-end justify-center pb-1">
                          {schoolConfig.principalSignatureDataUrl && (
                            <img
                              src={schoolConfig.principalSignatureDataUrl}
                              alt="Principal Signature"
                              width={130}
                              height={44}
                              decoding="async"
                              className="max-h-11 max-w-[130px] object-contain mix-blend-multiply"
                            />
                          )}
                        </div>
                        <div className={`w-full border-t ${theme.sigBorder} pt-1.5 text-[11px] sm:text-xs ${theme.headingText}`}>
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
