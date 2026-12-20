import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileStack,
  Palette,
  Printer,
  ScrollText,
  User,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_CREST_PATH } from '../firebase';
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
  formatGradeScaleDisplay,
  getClassRounds,
  getFailStatusLabel,
} from '../utils/calculations';
import {
  CARD_THEME_LIST,
  RESULT_STYLE_LIST,
  resolveCardTheme,
  resolveResultStyle,
} from '../utils/cardThemes';
import { downloadClassBulkPdf, downloadSingleStudentPdf } from '../utils/pdfExport';

interface ResultCardPreviewProps {
  schoolConfig: SchoolConfig;
  schoolClass: SchoolClass;
  students: StudentRecord[];
  selectedStudentId: string | null;
  onSelectStudentId: (id: string) => void;
  isPrincipal?: boolean;
  onSaveSchoolConfig?: (cfg: Omit<SchoolConfig, 'updatedAt'>) => Promise<void>;
  onOpenCertificate?: (studentId: string) => void;
}

export function SingleResultCardSheet({
  schoolConfig,
  schoolClass,
  result,
  pageBreak,
  overrideTheme,
  overrideStyle,
}: {
  schoolConfig: SchoolConfig;
  schoolClass: SchoolClass;
  result: ComputedStudentResult;
  pageBreak?: boolean;
  overrideTheme?: CardTheme;
  overrideStyle?: ResultStyle;
}) {
  const s = result.student;
  const logoSrc = schoolConfig.logoDataUrl || DEFAULT_CREST_PATH;
  const theme = resolveCardTheme(overrideTheme ?? schoolConfig.cardTheme);
  const style = resolveResultStyle(overrideStyle ?? schoolConfig.resultStyle);
  const isMultiRound = result.roundResults.length > 1;
  const latestRemarks =
    [...result.roundResults]
      .reverse()
      .find((rr) => rr.remarks.trim().length > 0)?.remarks || s.remarks;

  const passingPct = Number.isFinite(schoolClass.passingPercentage)
    ? schoolClass.passingPercentage
    : Number.isFinite(schoolConfig.passingPercentage)
      ? schoolConfig.passingPercentage
      : 33;
  const failStatusText = getFailStatusLabel(schoolConfig.failStatusLabel);
  const overallDisplayStatus =
    result.displayStatusLabel ||
    (result.statusLabel === 'FAIL' ? failStatusText : result.statusLabel);
  const compactSubFail = failStatusText.length > 7 ? failStatusText.slice(0, 6) : failStatusText;
  const dynamicGradingScale = formatGradeScaleDisplay(
    schoolConfig.gradingScale,
    passingPct,
    schoolConfig.failGradeLabel
  );

  const statusTextColor =
    result.statusLabel === 'PASS'
      ? 'text-emerald-700'
      : result.statusLabel === 'ABSENT'
        ? 'text-amber-700'
        : 'text-red-700';

  const statusBadgeClasses =
    result.statusLabel === 'PASS'
      ? 'bg-emerald-700 text-white border-emerald-800'
      : result.statusLabel === 'ABSENT'
        ? 'bg-amber-600 text-white border-amber-700'
        : 'bg-red-700 text-white border-red-800';

  return (
    <div
      className={`paper-surface a4-card-sheet bg-white border border-slate-200 mx-auto w-full max-w-[210mm] p-4 sm:p-6 text-slate-900 shadow-sm ${
        pageBreak ? 'a4-page-break mb-8 print:mb-0' : ''
      }`}
    >
      {/* Institutional Double Frame */}
      <div className={`relative border-[3px] ${theme.outerBorder} p-1 overflow-hidden`}>
        <div className={`relative border ${theme.innerBorder} overflow-hidden`}>
          {/* Top Accent Strip */}
          <div className={`h-2 w-full ${theme.topAccentBar}`} />

          {/* Subtle Diagonal School Watermark for Academic Transcript Style */}
          {style === 'transcript' && (
            <div
              aria-hidden="true"
              className="pointer-events-none select-none absolute inset-0 flex items-center justify-center overflow-hidden z-0"
            >
              <span className="-rotate-[28deg] text-4xl sm:text-5xl font-black uppercase tracking-[0.22em] text-slate-900 opacity-[0.045] text-center whitespace-nowrap px-4">
                {schoolConfig.schoolName}
              </span>
            </div>
          )}

          <div className="relative z-10 p-4 sm:p-5 space-y-3.5">
            {/* School Header — 100% School Branded */}
            <div className={`flex items-center gap-4 border-b ${theme.tableBorder} pb-3`}>
              <img
                src={logoSrc}
                alt="School Logo"
                referrerPolicy="no-referrer"
                className={`w-16 h-16 sm:w-20 sm:h-20 object-contain shrink-0 border ${theme.tableBorder} rounded bg-white p-1`}
              />
              <div className="flex-1 text-center">
                <h2
                  className={`text-xl sm:text-2xl font-extrabold tracking-tight uppercase leading-tight ${theme.headingText}`}
                >
                  {schoolConfig.schoolName}
                </h2>
                {schoolConfig.subtitle && (
                  <p className="text-xs sm:text-sm font-medium text-slate-600 mt-0.5">
                    {schoolConfig.subtitle}
                  </p>
                )}
                {(schoolConfig.address || schoolConfig.contact) && (
                  <p className="text-[11px] text-slate-600 mt-1">
                    {schoolConfig.address}
                    {schoolConfig.address && schoolConfig.contact ? ' · ' : ''}
                    {schoolConfig.contact ? `Phone: ${schoolConfig.contact}` : ''}
                  </p>
                )}
              </div>
              {style === 'transcript' ? (
                <div className="hidden sm:flex flex-col items-center justify-center shrink-0 w-20 text-center">
                  <span
                    className={`px-2.5 py-1 text-[10px] font-black tracking-widest uppercase border rounded ${statusBadgeClasses}`}
                  >
                    {overallDisplayStatus}
                  </span>
                  <span className="text-[9px] font-mono-num text-slate-500 mt-1">
                    {schoolConfig.examSession || 'OFFICIAL'}
                  </span>
                </div>
              ) : (
                <div className="hidden sm:block w-16 shrink-0" />
              )}
            </div>

            {/* Report Title Banner */}
            <div className={`${theme.bannerBg} ${theme.bannerText} py-1.5 px-4 text-center rounded-[2px]`}>
              <p className="text-xs sm:text-sm font-bold tracking-wide uppercase">
                {style === 'transcript'
                  ? `Official Academic Transcript · ${schoolClass.examTitle}`
                  : `${schoolConfig.reportTitle} · ${schoolClass.examTitle}`}
                {!isMultiRound && result.roundResults[0]
                  ? ` · ${result.roundResults[0].round.label} (${result.roundResults[0].round.month})`
                  : ` · ${result.roundResults.length} Rounds Combined`}
                {schoolConfig.examSession ? ` (${schoolConfig.examSession})` : ''}
              </p>
            </div>

            {/* Student Bio & Attendance Grid */}
            <div className={`border ${theme.tableBorder} grid grid-cols-2 sm:grid-cols-3 text-xs sm:text-sm bg-white/90`}>
              <div className={`p-2 border-b border-r ${theme.tableBorder}`}>
                <span className="text-slate-500 text-[10px] uppercase tracking-wide block">
                  Student Name
                </span>
                <span className={`font-bold ${theme.headingText}`}>{s.name}</span>
              </div>
              <div className={`p-2 border-b sm:border-r ${theme.tableBorder}`}>
                <span className="text-slate-500 text-[10px] uppercase tracking-wide block">
                  Father Name
                </span>
                <span className="font-semibold text-slate-900">{s.fatherName || '—'}</span>
              </div>
              <div className={`p-2 border-b border-r sm:border-r-0 ${theme.tableBorder}`}>
                <span className="text-slate-500 text-[10px] uppercase tracking-wide block">
                  Roll Number
                </span>
                <span className={`font-mono-num font-bold ${theme.headingText}`}>{s.rollNo}</span>
              </div>
              <div className={`p-2 border-b sm:border-b-0 border-r ${theme.tableBorder}`}>
                <span className="text-slate-500 text-[10px] uppercase tracking-wide block">
                  Class & Section
                </span>
                <span className="font-semibold text-slate-900">
                  {schoolClass.name} {schoolClass.section ? `(${schoolClass.section})` : ''}
                </span>
              </div>
              <div className={`p-2 border-r ${theme.tableBorder}`}>
                <span className="text-slate-500 text-[10px] uppercase tracking-wide block">
                  Attendance
                </span>
                <span className="font-mono-num font-semibold text-slate-900 text-xs">
                  {result.combinedPresentDays}/{result.combinedTotalDays} Days ({result.attendancePercentage}%) · Late:{' '}
                  {result.combinedLateDays}
                </span>
              </div>
              <div className="p-2">
                <span className="text-slate-500 text-[10px] uppercase tracking-wide block">
                  Class Position & Result
                </span>
                <span className="font-mono-num font-bold text-xs sm:text-sm">
                  {result.positionLabel} ·{' '}
                  <span className={statusTextColor}>{overallDisplayStatus}</span>
                </span>
              </div>
            </div>

            {/* Multi-Round Monthly Breakdown Matrix */}
            {isMultiRound && (
              <div className="space-y-1">
                <p className={`text-[11px] font-bold uppercase tracking-wide ${theme.headingText}`}>
                  Round-Wise Monthly Marks Breakdown
                </p>
                <div className="overflow-x-auto">
                  <table className={`w-full text-left border-collapse border ${theme.tableBorder} text-[11px]`}>
                    <thead>
                      <tr className={`${theme.tableHeaderBg} ${theme.tableHeaderText} border-b ${theme.tableBorder} font-bold`}>
                        <th className={`py-1.5 px-2 border-r ${theme.tableBorder}`}>Round / Month</th>
                        {result.subjectDetails.map((sub) => (
                          <th
                            key={sub.subjectId}
                            className={`py-1.5 px-1.5 border-r ${theme.tableBorder} text-center`}
                          >
                            {sub.subjectName}
                            <div className="text-[9px] font-normal opacity-80">Obt / Max</div>
                          </th>
                        ))}
                        <th className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center`}>Total</th>
                        <th className="py-1.5 px-2 text-center">%</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.roundResults.map((rr, rIdx) => (
                        <tr
                          key={rr.round.id}
                          className={`border-b ${theme.tableBorder} ${rIdx % 2 === 1 ? theme.zebraRow : 'bg-white/90'}`}
                        >
                          <td className={`py-1 px-2 border-r ${theme.tableBorder} font-semibold whitespace-nowrap`}>
                            {rr.round.label} ({rr.round.month})
                          </td>
                          {rr.subjectDetails.map((sd) => (
                            <td
                              key={sd.subjectId}
                              className={`py-1 px-1.5 border-r ${theme.tableBorder} text-center font-mono-num`}
                            >
                              {sd.isAbsent ? (
                                <span className="text-amber-700 font-semibold">ABS</span>
                              ) : (
                                <span>
                                  <strong>{sd.obtainedMarks}</strong>/{sd.maxMarks}
                                </span>
                              )}
                            </td>
                          ))}
                          <td className={`py-1 px-2 border-r ${theme.tableBorder} text-center font-mono-num font-bold`}>
                            {rr.isOverallAbsent ? 'ABS' : `${rr.totalObtained}/${rr.totalMax}`}
                          </td>
                          <td className="py-1 px-2 text-center font-mono-num">{rr.percentage}%</td>
                        </tr>
                      ))}
                      <tr className={`${theme.totalRowBg} font-bold border-t-2 ${theme.outerBorder}`}>
                        <td className={`py-1.5 px-2 border-r ${theme.tableBorder}`}>Combined Total</td>
                        {result.subjectDetails.map((sd) => (
                          <td
                            key={sd.subjectId}
                            className={`py-1.5 px-1.5 border-r ${theme.tableBorder} text-center font-mono-num`}
                          >
                            {sd.obtainedMarks}/{sd.maxMarks}
                          </td>
                        ))}
                        <td className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center font-mono-num`}>
                          {result.totalObtained}/{result.totalMax}
                        </td>
                        <td className="py-1.5 px-2 text-center font-mono-num">{result.percentage}%</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* STYLE 1: STANDARD SHEET */}
            {style === 'standard' && (
              <>
                <div className="overflow-x-auto">
                  <table className={`w-full text-left border-collapse border ${theme.tableBorder} text-xs`}>
                    <thead>
                      <tr className={`${theme.tableHeaderBg} ${theme.tableHeaderText} border-b ${theme.tableBorder} font-bold`}>
                        <th className={`py-1.5 px-2.5 border-r ${theme.tableBorder} w-9`}>#</th>
                        <th className={`py-1.5 px-2.5 border-r ${theme.tableBorder}`}>Subject</th>
                        <th className={`py-1.5 px-2.5 border-r ${theme.tableBorder} text-center`}>Max Marks</th>
                        <th className={`py-1.5 px-2.5 border-r ${theme.tableBorder} text-center`}>Obtained</th>
                        <th className={`py-1.5 px-2.5 border-r ${theme.tableBorder} text-center`}>%</th>
                        <th className={`py-1.5 px-2.5 border-r ${theme.tableBorder} text-center`}>Grade</th>
                        <th className="py-1.5 px-2.5 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.subjectDetails.map((sub, idx) => (
                        <tr
                          key={sub.subjectId}
                          className={`border-b ${theme.tableBorder} ${idx % 2 === 1 ? theme.zebraRow : 'bg-white'}`}
                        >
                          <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder} font-mono-num text-slate-500`}>
                            {idx + 1}
                          </td>
                          <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder} font-semibold text-slate-900`}>
                            {sub.subjectName}
                          </td>
                          <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder} text-center font-mono-num`}>
                            {sub.maxMarks}
                          </td>
                          <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder} text-center font-mono-num font-bold`}>
                            {sub.isAbsent ? 'ABS' : sub.obtainedMarks}
                          </td>
                          <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder} text-center font-mono-num`}>
                            {sub.isAbsent ? '—' : `${sub.percentage}%`}
                          </td>
                          <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder} text-center font-mono-num font-semibold`}>
                            {sub.grade}
                          </td>
                          <td className="py-1.5 px-2.5 text-center font-bold text-[11px]">
                            <span
                              className={
                                sub.isAbsent
                                  ? 'text-amber-700'
                                  : sub.passed
                                    ? 'text-emerald-700'
                                    : 'text-red-700'
                              }
                            >
                              {sub.isAbsent ? 'ABSENT' : sub.passed ? 'PASS' : failStatusText}
                            </span>
                          </td>
                        </tr>
                      ))}
                      <tr className={`${theme.totalRowBg} border-t-2 ${theme.outerBorder} font-bold ${theme.headingText}`}>
                        <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder}`} colSpan={2}>
                          Grand Total
                        </td>
                        <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder} text-center font-mono-num`}>
                          {result.totalMax}
                        </td>
                        <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder} text-center font-mono-num`}>
                          {result.statusLabel === 'ABSENT' ? 'ABS' : result.totalObtained}
                        </td>
                        <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder} text-center font-mono-num`}>
                          {result.percentage}%
                        </td>
                        <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder} text-center font-mono-num`}>
                          {result.grade}
                        </td>
                        <td className="py-1.5 px-2.5 text-center">
                          <span className={statusTextColor}>{overallDisplayStatus}</span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Summary KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                  <div className={`border ${theme.kpiCardBorder} ${theme.kpiCardBg} p-2 rounded-[2px]`}>
                    <span className={`text-[10px] uppercase tracking-wide block font-semibold ${theme.kpiLabelText}`}>
                      Obtained / Max
                    </span>
                    <span className={`text-sm font-bold font-mono-num ${theme.kpiValueText}`}>
                      {result.totalObtained} / {result.totalMax}
                    </span>
                  </div>
                  <div className={`border ${theme.kpiCardBorder} ${theme.kpiCardBg} p-2 rounded-[2px]`}>
                    <span className={`text-[10px] uppercase tracking-wide block font-semibold ${theme.kpiLabelText}`}>
                      Percentage
                    </span>
                    <span className={`text-sm font-bold font-mono-num ${theme.kpiValueText}`}>
                      {result.percentage}%
                    </span>
                  </div>
                  <div className={`border ${theme.kpiCardBorder} ${theme.kpiCardBg} p-2 rounded-[2px]`}>
                    <span className={`text-[10px] uppercase tracking-wide block font-semibold ${theme.kpiLabelText}`}>
                      Grade
                    </span>
                    <span className={`text-sm font-bold font-mono-num ${theme.kpiValueText}`}>
                      {result.grade}
                    </span>
                  </div>
                  <div className={`border ${theme.kpiCardBorder} ${theme.kpiCardBg} p-2 rounded-[2px]`}>
                    <span className={`text-[10px] uppercase tracking-wide block font-semibold ${theme.kpiLabelText}`}>
                      Position in Class
                    </span>
                    <span className={`text-sm font-bold font-mono-num ${theme.kpiValueText}`}>
                      {result.positionLabel}
                    </span>
                  </div>
                </div>

                {/* Teacher Remarks */}
                <div className={`border ${theme.tableBorder} p-2.5 min-h-[48px] bg-white`}>
                  <span className={`text-xs font-bold block mb-0.5 ${theme.kpiLabelText}`}>
                    Teacher Remarks:
                  </span>
                  <p className="text-xs text-slate-900">
                    {latestRemarks.trim() || 'No additional remarks recorded.'}
                  </p>
                </div>
              </>
            )}

            {/* STYLE 2: COMPACT SUMMARY (Visual Score Bars + Grade Key) */}
            {style === 'compact' && (
              <>
                <div className="overflow-x-auto">
                  <table className={`w-full text-left border-collapse border ${theme.tableBorder} text-xs`}>
                    <thead>
                      <tr className={`${theme.tableHeaderBg} ${theme.tableHeaderText} border-b ${theme.tableBorder} font-bold`}>
                        <th className={`py-1.5 px-2.5 border-r ${theme.tableBorder}`}>Subject</th>
                        <th className={`py-1.5 px-2.5 border-r ${theme.tableBorder} text-center w-28`}>
                          Marks
                        </th>
                        <th className={`py-1.5 px-2.5 border-r ${theme.tableBorder}`}>
                          Performance Bar
                        </th>
                        <th className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center w-14`}>
                          Grade
                        </th>
                        <th className="py-1.5 px-2 text-center w-16">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.subjectDetails.map((sub, idx) => {
                        const pctClamped = Math.max(0, Math.min(100, sub.isAbsent ? 0 : sub.percentage));
                        return (
                          <tr
                            key={sub.subjectId}
                            className={`border-b ${theme.tableBorder} ${idx % 2 === 1 ? theme.zebraRow : 'bg-white'}`}
                          >
                            <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder} font-semibold text-slate-900`}>
                              {sub.subjectName}
                            </td>
                            <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder} text-center font-mono-num`}>
                              {sub.isAbsent ? (
                                <span className="text-amber-700 font-bold">ABS</span>
                              ) : (
                                <span>
                                  <strong>{sub.obtainedMarks}</strong> / {sub.maxMarks}
                                </span>
                              )}
                            </td>
                            <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder}`}>
                              <div className="flex items-center gap-2">
                                <div className="flex-1 h-2.5 bg-slate-200 rounded-sm overflow-hidden">
                                  <div
                                    className={`h-full ${
                                      sub.isAbsent
                                        ? 'bg-amber-400'
                                        : sub.passed
                                          ? theme.barFill
                                          : 'bg-red-600'
                                    }`}
                                    style={{ width: `${pctClamped}%` }}
                                  />
                                </div>
                                <span className="font-mono-num text-[11px] font-bold w-11 text-right text-slate-700">
                                  {sub.isAbsent ? '—' : `${sub.percentage}%`}
                                </span>
                              </div>
                            </td>
                            <td className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center font-mono-num font-bold`}>
                              {sub.grade}
                            </td>
                            <td className="py-1.5 px-2 text-center font-bold text-[10px]">
                              <span
                                className={
                                  sub.isAbsent
                                    ? 'text-amber-700'
                                    : sub.passed
                                      ? 'text-emerald-700'
                                      : 'text-red-700'
                                }
                              >
                                {sub.isAbsent ? 'ABS' : sub.passed ? 'PASS' : compactSubFail}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                      <tr className={`${theme.totalRowBg} border-t-2 ${theme.outerBorder} font-bold ${theme.headingText}`}>
                        <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder}`}>Grand Total</td>
                        <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder} text-center font-mono-num`}>
                          {result.statusLabel === 'ABSENT'
                            ? 'ABS'
                            : `${result.totalObtained} / ${result.totalMax}`}
                        </td>
                        <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder} font-mono-num text-[11px]`}>
                          Overall: {result.percentage}% · Position: {result.positionLabel}
                        </td>
                        <td className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center font-mono-num`}>
                          {result.grade}
                        </td>
                        <td className="py-1.5 px-2 text-center text-[11px]">
                          <span className={statusTextColor}>{overallDisplayStatus}</span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Compact Side-by-Side Remarks & Grading Scale */}
                <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                  <div className={`sm:col-span-3 border ${theme.tableBorder} ${theme.kpiCardBg} p-2.5 rounded-[2px]`}>
                    <span className={`text-[10px] font-bold uppercase tracking-wide block mb-0.5 ${theme.kpiLabelText}`}>
                      Teacher Remarks
                    </span>
                    <p className="text-xs text-slate-900">
                      {latestRemarks.trim() || 'No additional remarks recorded.'}
                    </p>
                  </div>
                  <div className={`sm:col-span-2 border ${theme.kpiCardBorder} bg-white p-2 rounded-[2px]`}>
                    <span className={`text-[10px] font-bold uppercase tracking-wide block mb-1 ${theme.kpiLabelText}`}>
                      Grading Scale
                    </span>
                    <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] font-mono-num text-slate-700">
                      {dynamicGradingScale.map((g) => (
                        <span key={`${g.grade}_${g.range}`}>
                          <strong className={theme.headingText}>{g.grade}</strong> {g.range}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* STYLE 3: ACADEMIC TRANSCRIPT (Formal Board Style with Code + Pass Marks + Watermark) */}
            {style === 'transcript' && (
              <>
                <div className="overflow-x-auto">
                  <table className={`w-full text-left border-collapse border ${theme.tableBorder} text-xs bg-white/85`}>
                    <thead>
                      <tr className={`${theme.tableHeaderBg} ${theme.tableHeaderText} border-b ${theme.tableBorder} font-bold uppercase text-[10px] tracking-wide`}>
                        <th className={`py-1.5 px-2 border-r ${theme.tableBorder} w-16 text-center`}>
                          Code
                        </th>
                        <th className={`py-1.5 px-2.5 border-r ${theme.tableBorder}`}>
                          Subject Title
                        </th>
                        <th className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center w-16`}>
                          Max
                        </th>
                        <th className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center w-16`}>
                          Pass
                        </th>
                        <th className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center w-20`}>
                          Obtained
                        </th>
                        <th className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center w-14`}>
                          Grade
                        </th>
                        <th className="py-1.5 px-2 text-center w-18">Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.subjectDetails.map((sub, idx) => {
                        const code = `SUB-${String(idx + 1).padStart(2, '0')}`;
                        const passMark = Math.ceil((sub.maxMarks * passingPct) / 100);
                        return (
                          <tr
                            key={sub.subjectId}
                            className={`border-b ${theme.tableBorder} ${idx % 2 === 1 ? theme.zebraRow : 'bg-white/75'}`}
                          >
                            <td className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center font-mono-num text-[10px] text-slate-600`}>
                              {code}
                            </td>
                            <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder} font-semibold text-slate-900`}>
                              {sub.subjectName}
                            </td>
                            <td className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center font-mono-num`}>
                              {sub.maxMarks}
                            </td>
                            <td className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center font-mono-num text-slate-600`}>
                              {passMark}
                            </td>
                            <td className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center font-mono-num font-bold`}>
                              {sub.isAbsent ? 'ABS' : sub.obtainedMarks}
                            </td>
                            <td className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center font-mono-num font-semibold`}>
                              {sub.grade}
                            </td>
                            <td className="py-1.5 px-2 text-center font-bold text-[10px]">
                              <span
                                className={
                                  sub.isAbsent
                                    ? 'text-amber-700'
                                    : sub.passed
                                      ? 'text-emerald-700'
                                      : 'text-red-700'
                                }
                              >
                                {sub.isAbsent ? 'ABSENT' : sub.passed ? 'PASS' : failStatusText}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                      <tr className={`${theme.totalRowBg} border-t-2 ${theme.outerBorder} font-bold ${theme.headingText}`}>
                        <td className={`py-1.5 px-2.5 border-r ${theme.tableBorder} uppercase text-[11px]`} colSpan={2}>
                          Aggregate Total
                        </td>
                        <td className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center font-mono-num`}>
                          {result.totalMax}
                        </td>
                        <td className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center font-mono-num text-slate-600`}>
                          {Math.ceil((result.totalMax * passingPct) / 100)}
                        </td>
                        <td className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center font-mono-num`}>
                          {result.statusLabel === 'ABSENT' ? 'ABS' : result.totalObtained}
                        </td>
                        <td className={`py-1.5 px-2 border-r ${theme.tableBorder} text-center font-mono-num`}>
                          {result.grade}
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <span className={statusTextColor}>{overallDisplayStatus}</span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Official Transcript Summary Bar */}
                <div className={`border ${theme.kpiCardBorder} ${theme.kpiCardBg} p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs`}>
                  <div className="flex flex-wrap items-center gap-4 font-mono-num">
                    <span>
                      <strong className={theme.kpiLabelText}>PERCENTAGE:</strong>{' '}
                      <strong className={theme.kpiValueText}>{result.percentage}%</strong>
                    </span>
                    <span>
                      <strong className={theme.kpiLabelText}>GRADE:</strong>{' '}
                      <strong className={theme.kpiValueText}>{result.grade}</strong>
                    </span>
                    <span>
                      <strong className={theme.kpiLabelText}>POSITION:</strong>{' '}
                      <strong className={theme.kpiValueText}>{result.positionLabel}</strong>
                    </span>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest rounded border ${statusBadgeClasses}`}
                  >
                    OFFICIAL RESULT: {overallDisplayStatus}
                  </span>
                </div>

                {/* Formal Remarks */}
                <div className={`border ${theme.tableBorder} p-2.5 min-h-[44px] bg-white/90`}>
                  <span className={`text-[10px] font-bold uppercase tracking-wide block mb-0.5 ${theme.kpiLabelText}`}>
                    Evaluation Remarks & Conduct
                  </span>
                  <p className="text-xs text-slate-900">
                    {latestRemarks.trim() || 'Satisfactory academic performance and conduct.'}
                  </p>
                </div>
              </>
            )}

            {/* Digital Signatures & School Stamp Row */}
            <div className="grid grid-cols-3 gap-4 sm:gap-6 pt-3 pb-1 text-center text-xs font-semibold text-slate-800 items-end">
              <div className="flex flex-col items-center">
                <div className="h-12 w-full flex items-end justify-center pb-1">
                  {schoolConfig.teacherSignatureDataUrl && (
                    <img
                      src={schoolConfig.teacherSignatureDataUrl}
                      alt="Class Teacher Signature"
                      className="max-h-11 max-w-[130px] object-contain mix-blend-multiply"
                    />
                  )}
                </div>
                <div className={`w-full border-t ${theme.sigBorder} pt-1.5 text-[11px] sm:text-xs ${theme.headingText}`}>
                  {schoolConfig.teacherSignatureLabel || 'Class Teacher Signature'}
                </div>
              </div>

              <div className="flex flex-col items-center">
                <div className="h-14 w-full flex items-end justify-center pb-1">
                  {schoolConfig.schoolStampDataUrl && (
                    <img
                      src={schoolConfig.schoolStampDataUrl}
                      alt="Official School Stamp"
                      className="max-h-14 max-w-[96px] object-contain mix-blend-multiply opacity-90"
                    />
                  )}
                </div>
                <div className={`w-full border-t ${theme.sigBorder} pt-1.5 text-[11px] sm:text-xs ${theme.headingText}`}>
                  Issue Date / School Stamp
                </div>
              </div>

              <div className="flex flex-col items-center">
                <div className="h-12 w-full flex items-end justify-center pb-1">
                  {schoolConfig.principalSignatureDataUrl && (
                    <img
                      src={schoolConfig.principalSignatureDataUrl}
                      alt="Principal Signature"
                      className="max-h-11 max-w-[130px] object-contain mix-blend-multiply"
                    />
                  )}
                </div>
                <div className={`w-full border-t ${theme.sigBorder} pt-1.5 text-[11px] sm:text-xs ${theme.headingText}`}>
                  {schoolConfig.principalSignatureLabel || 'Principal Signature'}
                </div>
              </div>
            </div>
          </div>
        </div>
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
  isPrincipal = false,
  onSaveSchoolConfig,
  onOpenCertificate,
}: ResultCardPreviewProps) {
  const [viewMode, setViewMode] = useState<'single' | 'all'>('single');
  const [roundFilter, setRoundFilter] = useState<string>('all');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [printNotice, setPrintNotice] = useState(false);
  const [selectedTheme, setSelectedTheme] = useState<CardTheme>(
    resolveCardTheme(schoolConfig.cardTheme).id
  );
  const [selectedStyle, setSelectedStyle] = useState<ResultStyle>(
    resolveResultStyle(schoolConfig.resultStyle)
  );
  const [savingDesign, setSavingDesign] = useState(false);
  const [savedDesignFlash, setSavedDesignFlash] = useState(false);

  useEffect(() => {
    setSelectedTheme(resolveCardTheme(schoolConfig.cardTheme).id);
  }, [schoolConfig.cardTheme]);

  useEffect(() => {
    setSelectedStyle(resolveResultStyle(schoolConfig.resultStyle));
  }, [schoolConfig.resultStyle]);

  const effectiveConfig = useMemo<SchoolConfig>(
    () => ({
      ...schoolConfig,
      cardTheme: selectedTheme,
      resultStyle: selectedStyle,
    }),
    [schoolConfig, selectedTheme, selectedStyle]
  );

  const hasUnsavedDesign =
    selectedTheme !== resolveCardTheme(schoolConfig.cardTheme).id ||
    selectedStyle !== resolveResultStyle(schoolConfig.resultStyle);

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

  const handleSaveDesign = async () => {
    if (!onSaveSchoolConfig) return;
    setSavingDesign(true);
    try {
      const { updatedAt: _u, ...rest } = schoolConfig;
      await onSaveSchoolConfig({
        ...rest,
        cardTheme: selectedTheme,
        resultStyle: selectedStyle,
      });
      setSavedDesignFlash(true);
      setTimeout(() => setSavedDesignFlash(false), 2000);
    } finally {
      setSavingDesign(false);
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

        {/* Quick Card Design Theme & Result Style Bar */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
            <Palette className="w-3.5 h-3.5 text-slate-400" />
            Card Design:
          </span>

          <div className="flex items-center gap-2">
            <label className="sr-only" htmlFor="card-theme-select">
              Card Color Theme
            </label>
            <select
              id="card-theme-select"
              value={selectedTheme}
              onChange={(e) => setSelectedTheme(e.target.value as CardTheme)}
              className="px-2.5 py-1.5 text-xs font-bold border border-slate-200 rounded-lg bg-slate-50 text-slate-800 focus:outline-none focus:border-[#3d5af1]"
            >
              {CARD_THEME_LIST.map((t) => (
                <option key={t.id} value={t.id}>
                  Theme: {t.label}
                </option>
              ))}
            </select>

            <label className="sr-only" htmlFor="result-style-select">
              Result Sheet Style
            </label>
            <select
              id="result-style-select"
              value={selectedStyle}
              onChange={(e) => setSelectedStyle(e.target.value as ResultStyle)}
              className="px-2.5 py-1.5 text-xs font-bold border border-slate-200 rounded-lg bg-slate-50 text-slate-800 focus:outline-none focus:border-[#3d5af1]"
            >
              {RESULT_STYLE_LIST.map((st) => (
                <option key={st.id} value={st.id}>
                  Style: {st.label}
                </option>
              ))}
            </select>
          </div>

          {isPrincipal && onSaveSchoolConfig && hasUnsavedDesign && (
            <button
              type="button"
              onClick={handleSaveDesign}
              disabled={savingDesign}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors disabled:opacity-60"
            >
              <Check className="w-3.5 h-3.5" />
              {savingDesign ? 'Saving...' : 'Save Design for School'}
            </button>
          )}

          {savedDesignFlash && (
            <span className="text-xs font-bold text-emerald-700">
              Design saved!
            </span>
          )}
        </div>
      </div>

      {/* Rendered A4 Card(s) */}
      {viewMode === 'single' && currentResult ? (
        <SingleResultCardSheet
          schoolConfig={effectiveConfig}
          schoolClass={schoolClass}
          result={currentResult}
          overrideTheme={selectedTheme}
          overrideStyle={selectedStyle}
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
              overrideTheme={selectedTheme}
              overrideStyle={selectedStyle}
            />
          ))}
        </div>
      )}
    </div>
  );
}
