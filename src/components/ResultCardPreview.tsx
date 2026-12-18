import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileStack,
  Printer,
  User,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_CREST_PATH } from '../firebase';
import type { ComputedStudentResult, SchoolClass, SchoolConfig, StudentRecord } from '../types/school';
import { computeClassResults, getClassRounds } from '../utils/calculations';
import { downloadClassBulkPdf, downloadSingleStudentPdf } from '../utils/pdfExport';

interface ResultCardPreviewProps {
  schoolConfig: SchoolConfig;
  schoolClass: SchoolClass;
  students: StudentRecord[];
  selectedStudentId: string | null;
  onSelectStudentId: (id: string) => void;
}

export function SingleResultCardSheet({
  schoolConfig,
  schoolClass,
  result,
  pageBreak,
}: {
  schoolConfig: SchoolConfig;
  schoolClass: SchoolClass;
  result: ComputedStudentResult;
  pageBreak?: boolean;
}) {
  const s = result.student;
  const logoSrc = schoolConfig.logoDataUrl || DEFAULT_CREST_PATH;
  const isMultiRound = result.roundResults.length > 1;
  const latestRemarks =
    [...result.roundResults]
      .reverse()
      .find((rr) => rr.remarks.trim().length > 0)?.remarks || s.remarks;

  return (
    <div
      className={`a4-card-sheet bg-white border border-slate-300 mx-auto w-full max-w-[210mm] p-5 sm:p-7 text-slate-900 shadow-sm ${
        pageBreak ? 'a4-page-break mb-8 print:mb-0' : ''
      }`}
    >
      {/* Institutional Double Border */}
      <div className="border-2 border-slate-900 p-4 sm:p-5 space-y-4">
        {/* School Header */}
        <div className="flex items-center gap-4 border-b border-slate-300 pb-3">
          <img
            src={logoSrc}
            alt="School Crest"
            referrerPolicy="no-referrer"
            className="w-16 h-16 sm:w-20 sm:h-20 object-contain shrink-0 border border-slate-200 rounded bg-white p-1"
          />
          <div className="flex-1 text-center">
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 uppercase">
              {schoolConfig.schoolName}
            </h2>
            {schoolConfig.subtitle && (
              <p className="text-xs sm:text-sm font-medium text-slate-600 mt-0.5">
                {schoolConfig.subtitle}
              </p>
            )}
            {(schoolConfig.address || schoolConfig.contact) && (
              <p className="text-[11px] text-slate-500 mt-1">
                {schoolConfig.address}
                {schoolConfig.address && schoolConfig.contact ? ' · ' : ''}
                {schoolConfig.contact ? `Contact: ${schoolConfig.contact}` : ''}
              </p>
            )}
          </div>
          <div className="hidden sm:block w-16 shrink-0" />
        </div>

        {/* Report Title Banner */}
        <div className="bg-slate-900 text-white py-1.5 px-4 text-center">
          <p className="text-xs sm:text-sm font-bold tracking-wide uppercase">
            {schoolConfig.reportTitle} · {schoolClass.examTitle}
            {!isMultiRound && result.roundResults[0]
              ? ` · ${result.roundResults[0].round.label} (${result.roundResults[0].round.month})`
              : ` · ${result.roundResults.length} Rounds Combined`}
            {schoolConfig.examSession ? ` (${schoolConfig.examSession})` : ''}
          </p>
        </div>

        {/* Student Bio & Attendance Grid */}
        <div className="border border-slate-300 grid grid-cols-2 sm:grid-cols-3 text-xs sm:text-sm">
          <div className="p-2 border-b border-r border-slate-200">
            <span className="text-slate-500 text-[11px] block">Student Name</span>
            <span className="font-bold text-slate-900">{s.name}</span>
          </div>
          <div className="p-2 border-b sm:border-r border-slate-200">
            <span className="text-slate-500 text-[11px] block">Father Name</span>
            <span className="font-semibold text-slate-900">{s.fatherName || '—'}</span>
          </div>
          <div className="p-2 border-b border-r sm:border-r-0 border-slate-200">
            <span className="text-slate-500 text-[11px] block">Roll Number</span>
            <span className="font-mono-num font-bold text-slate-900">{s.rollNo}</span>
          </div>
          <div className="p-2 border-b sm:border-b-0 border-r border-slate-200">
            <span className="text-slate-500 text-[11px] block">Class & Section</span>
            <span className="font-semibold text-slate-900">
              {schoolClass.name} {schoolClass.section ? `(${schoolClass.section})` : ''}
            </span>
          </div>
          <div className="p-2 border-r border-slate-200">
            <span className="text-slate-500 text-[11px] block">Attendance</span>
            <span className="font-mono-num font-semibold text-slate-900">
              {result.combinedPresentDays}/{result.combinedTotalDays} Days ({result.attendancePercentage}%) · Late:{' '}
              {result.combinedLateDays}
            </span>
          </div>
          <div className="p-2">
            <span className="text-slate-500 text-[11px] block">Class Position & Result</span>
            <span className="font-mono-num font-bold">
              {result.positionLabel} ·{' '}
              <span
                className={
                  result.statusLabel === 'PASS'
                    ? 'text-emerald-700'
                    : result.statusLabel === 'ABSENT'
                      ? 'text-amber-700'
                      : 'text-red-700'
                }
              >
                {result.statusLabel}
              </span>
            </span>
          </div>
        </div>

        {/* Multi-Round Monthly Breakdown Matrix (Matching Academy Card!) */}
        {isMultiRound && (
          <div className="space-y-1.5">
            <p className="text-xs font-bold text-slate-800 uppercase tracking-wide">
              Round-Wise Monthly Marks Breakdown
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse border border-slate-300 text-[11px]">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-300 text-slate-800 font-bold">
                    <th className="py-1.5 px-2 border-r border-slate-300">Round / Month</th>
                    {result.subjectDetails.map((sub) => (
                      <th
                        key={sub.subjectId}
                        className="py-1.5 px-1.5 border-r border-slate-300 text-center"
                      >
                        {sub.subjectName}
                        <div className="text-[9px] font-normal text-slate-500">Obt / Max</div>
                      </th>
                    ))}
                    <th className="py-1.5 px-2 border-r border-slate-300 text-center">Total</th>
                    <th className="py-1.5 px-2 text-center">%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {result.roundResults.map((rr) => (
                    <tr key={rr.round.id}>
                      <td className="py-1.5 px-2 border-r border-slate-200 font-semibold whitespace-nowrap">
                        {rr.round.label} ({rr.round.month})
                      </td>
                      {rr.subjectDetails.map((sd) => (
                        <td
                          key={sd.subjectId}
                          className="py-1.5 px-1.5 border-r border-slate-200 text-center font-mono-num"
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
                      <td className="py-1.5 px-2 border-r border-slate-200 text-center font-mono-num font-bold">
                        {rr.isOverallAbsent ? 'ABS' : `${rr.totalObtained}/${rr.totalMax}`}
                      </td>
                      <td className="py-1.5 px-2 text-center font-mono-num">
                        {rr.percentage}%
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 border-t-2 border-slate-300 font-bold">
                    <td className="py-1.5 px-2 border-r border-slate-300">Combined Total</td>
                    {result.subjectDetails.map((sd) => (
                      <td
                        key={sd.subjectId}
                        className="py-1.5 px-1.5 border-r border-slate-300 text-center font-mono-num"
                      >
                        {sd.obtainedMarks}/{sd.maxMarks}
                      </td>
                    ))}
                    <td className="py-1.5 px-2 border-r border-slate-300 text-center font-mono-num">
                      {result.totalObtained}/{result.totalMax}
                    </td>
                    <td className="py-1.5 px-2 text-center font-mono-num">
                      {result.percentage}%
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Subject Marks Summary Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse border border-slate-300 text-xs">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-300 text-slate-800 font-bold">
                <th className="py-1.5 px-2.5 border-r border-slate-300 w-9">#</th>
                <th className="py-1.5 px-2.5 border-r border-slate-300">Subject</th>
                <th className="py-1.5 px-2.5 border-r border-slate-300 text-center">Max Marks</th>
                <th className="py-1.5 px-2.5 border-r border-slate-300 text-center">Obtained</th>
                <th className="py-1.5 px-2.5 border-r border-slate-300 text-center">%</th>
                <th className="py-1.5 px-2.5 border-r border-slate-300 text-center">Grade</th>
                <th className="py-1.5 px-2.5 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {result.subjectDetails.map((sub, idx) => (
                <tr key={sub.subjectId}>
                  <td className="py-1 px-2.5 border-r border-slate-200 font-mono-num text-slate-500">
                    {idx + 1}
                  </td>
                  <td className="py-1 px-2.5 border-r border-slate-200 font-semibold text-slate-900">
                    {sub.subjectName}
                  </td>
                  <td className="py-1 px-2.5 border-r border-slate-200 text-center font-mono-num">
                    {sub.maxMarks}
                  </td>
                  <td className="py-1 px-2.5 border-r border-slate-200 text-center font-mono-num font-bold">
                    {sub.isAbsent ? 'ABS' : sub.obtainedMarks}
                  </td>
                  <td className="py-1 px-2.5 border-r border-slate-200 text-center font-mono-num">
                    {sub.isAbsent ? '—' : `${sub.percentage}%`}
                  </td>
                  <td className="py-1 px-2.5 border-r border-slate-200 text-center font-mono-num font-semibold">
                    {sub.grade}
                  </td>
                  <td className="py-1 px-2.5 text-center font-bold text-[11px]">
                    <span
                      className={
                        sub.isAbsent
                          ? 'text-amber-700'
                          : sub.passed
                            ? 'text-emerald-700'
                            : 'text-red-700'
                      }
                    >
                      {sub.isAbsent ? 'ABSENT' : sub.passed ? 'PASS' : 'FAIL'}
                    </span>
                  </td>
                </tr>
              ))}
              <tr className="bg-slate-50 border-t-2 border-slate-300 font-bold text-slate-900">
                <td className="py-1.5 px-2.5 border-r border-slate-300" colSpan={2}>
                  Grand Total
                </td>
                <td className="py-1.5 px-2.5 border-r border-slate-300 text-center font-mono-num">
                  {result.totalMax}
                </td>
                <td className="py-1.5 px-2.5 border-r border-slate-300 text-center font-mono-num">
                  {result.statusLabel === 'ABSENT' ? 'ABS' : result.totalObtained}
                </td>
                <td className="py-1.5 px-2.5 border-r border-slate-300 text-center font-mono-num">
                  {result.percentage}%
                </td>
                <td className="py-1.5 px-2.5 border-r border-slate-300 text-center font-mono-num">
                  {result.grade}
                </td>
                <td className="py-1.5 px-2.5 text-center">
                  <span
                    className={
                      result.statusLabel === 'PASS'
                        ? 'text-emerald-700'
                        : result.statusLabel === 'ABSENT'
                          ? 'text-amber-700'
                          : 'text-red-700'
                    }
                  >
                    {result.statusLabel}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
          <div className="border border-slate-300 p-2">
            <span className="text-[11px] text-slate-500 block">Obtained / Max</span>
            <span className="text-sm font-bold font-mono-num text-slate-900">
              {result.totalObtained} / {result.totalMax}
            </span>
          </div>
          <div className="border border-slate-300 p-2">
            <span className="text-[11px] text-slate-500 block">Percentage</span>
            <span className="text-sm font-bold font-mono-num text-slate-900">
              {result.percentage}%
            </span>
          </div>
          <div className="border border-slate-300 p-2">
            <span className="text-[11px] text-slate-500 block">Grade</span>
            <span className="text-sm font-bold font-mono-num text-slate-900">{result.grade}</span>
          </div>
          <div className="border border-slate-300 p-2">
            <span className="text-[11px] text-slate-500 block">Position in Class</span>
            <span className="text-sm font-bold font-mono-num text-slate-900">
              {result.positionLabel}
            </span>
          </div>
        </div>

        {/* Teacher Remarks */}
        <div className="border border-slate-300 p-2.5 min-h-[48px]">
          <span className="text-xs font-bold text-slate-600 block mb-0.5">Teacher Remarks:</span>
          <p className="text-xs text-slate-900">
            {latestRemarks.trim() || 'No additional remarks recorded.'}
          </p>
        </div>

        {/* Signature Row */}
        <div className="grid grid-cols-3 gap-6 pt-8 pb-1 text-center text-xs font-semibold text-slate-800">
          <div>
            <div className="border-t border-slate-500 pt-1.5">
              {schoolConfig.teacherSignatureLabel || 'Class Teacher Signature'}
            </div>
          </div>
          <div>
            <div className="border-t border-slate-500 pt-1.5">Issue Date / School Stamp</div>
          </div>
          <div>
            <div className="border-t border-slate-500 pt-1.5">
              {schoolConfig.principalSignatureLabel || 'Principal Signature'}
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
}: ResultCardPreviewProps) {
  const [viewMode, setViewMode] = useState<'single' | 'all'>('single');
  const [roundFilter, setRoundFilter] = useState<string>('all');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [printNotice, setPrintNotice] = useState(false);

  const rounds = useMemo(() => getClassRounds(schoolClass), [schoolClass]);

  const results = useMemo(
    () =>
      computeClassResults(
        schoolClass,
        students,
        schoolConfig.passingPercentage,
        roundFilter === 'all' ? undefined : roundFilter
      ),
    [schoolClass, students, schoolConfig.passingPercentage, roundFilter]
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

  const handleDownloadPdf = async (autoPrint = false) => {
    if (results.length === 0) return;
    setExportingPdf(true);
    try {
      if (viewMode === 'all') {
        await downloadClassBulkPdf(schoolConfig, schoolClass, results, autoPrint);
      } else if (currentResult) {
        await downloadSingleStudentPdf(schoolConfig, schoolClass, currentResult, autoPrint);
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
    <div className="space-y-6">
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

      {/* Print & PDF Export Controls */}
      <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('single')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'single'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              Single Student
            </button>
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'all'
                  ? 'bg-white text-slate-900 shadow-sm'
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
              className="px-3 py-2 text-xs font-semibold border border-slate-200 rounded-lg bg-slate-50 focus:outline-none focus:border-slate-900"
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
                className="p-2 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40"
                title="Previous Student"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                value={currentResult.student.id}
                onChange={(e) => onSelectStudentId(e.target.value)}
                className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-slate-900"
              >
                {results.map((r) => (
                  <option key={r.student.id} value={r.student.id}>
                    Roll #{r.student.rollNo} · {r.student.name} ({r.statusLabel})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={currentIdx >= results.length - 1}
                onClick={() => onSelectStudentId(results[currentIdx + 1].student.id)}
                className="p-2 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40"
                title="Next Student"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handlePrintClick}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            {viewMode === 'all' ? 'Print All Class (A4)' : 'Print A4 Card'}
          </button>
          <button
            type="button"
            onClick={() => handleDownloadPdf(false)}
            disabled={exportingPdf}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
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

      {/* Rendered A4 Card(s) */}
      {viewMode === 'single' && currentResult ? (
        <SingleResultCardSheet
          schoolConfig={schoolConfig}
          schoolClass={schoolClass}
          result={currentResult}
        />
      ) : (
        <div>
          {results.map((r) => (
            <SingleResultCardSheet
              key={r.student.id}
              schoolConfig={schoolConfig}
              schoolClass={schoolClass}
              result={r}
              pageBreak
            />
          ))}
        </div>
      )}
    </div>
  );
}
