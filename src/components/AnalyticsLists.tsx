import { AlertOctagon, Award, Download, PhoneCall, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ComputedStudentResult, SchoolClass, SchoolConfig } from '../types/school';
import { getFailedStudents, getFailStatusLabel, getTopThreeToppers } from '../utils/calculations';
import { downloadSummaryPdf } from '../utils/pdfExport';
import { PtmCallListPanel } from './PtmCallListPanel';

interface AnalyticsListsProps {
  schoolConfig: SchoolConfig;
  schoolClass: SchoolClass;
  results: ComputedStudentResult[];
  onOpenStudentCard: (studentId: string) => void;
}

export function AnalyticsLists({
  schoolConfig,
  schoolClass,
  results,
  onOpenStudentCard,
}: AnalyticsListsProps) {
  const [activeList, setActiveList] = useState<'toppers' | 'failed' | 'ptm'>('toppers');
  const toppers = getTopThreeToppers(results);
  const failedStudents = getFailedStudents(results);
  const failStatusText = getFailStatusLabel(schoolConfig.failStatusLabel);
  const failTitleLabel = `${failStatusText.charAt(0)}${failStatusText.slice(1).toLowerCase()}`;
  const ptmRows = useMemo(
    () => results.map((result) => ({ schoolClass, result })),
    [schoolClass, results]
  );

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="no-print bg-white border border-slate-200/80 rounded-2xl p-4 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl w-fit">
          <button
            type="button"
            onClick={() => setActiveList('toppers')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg transition-all whitespace-nowrap shrink-0 ${
              activeList === 'toppers'
                ? 'grad-saved text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Award className="w-4 h-4" />
            Top 3 Toppers ({toppers.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveList('failed')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              activeList === 'failed'
                ? 'grad-settings text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <AlertOctagon className="w-4 h-4" />
            {failTitleLabel} / Absent List ({failedStudents.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveList('ptm')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              activeList === 'ptm'
                ? 'bg-gradient-to-r from-rose-600 to-orange-500 text-white shadow-sm'
                : 'text-rose-700 hover:text-rose-900 hover:bg-rose-50'
            }`}
          >
            <PhoneCall className="w-4 h-4" />
            PTM Call List ({failedStudents.length})
          </button>
        </div>

        {activeList !== 'ptm' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                try {
                  window.print();
                } catch {
                  // Ignore iframe print restriction
                }
                if (window.self !== window.top) {
                  downloadSummaryPdf(
                    schoolConfig,
                    schoolClass,
                    activeList === 'toppers' ? toppers : failedStudents,
                    activeList === 'toppers'
                      ? 'Top 3 Position Holders'
                      : `${failTitleLabel} & Absent Students List`
                  );
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-800 bg-slate-100 rounded-xl hover:bg-slate-200 transition-colors"
            >
              <Printer className="w-4 h-4" />
              Print List
            </button>
            <button
              type="button"
              onClick={() =>
                downloadSummaryPdf(
                  schoolConfig,
                  schoolClass,
                  activeList === 'toppers' ? toppers : failedStudents,
                  activeList === 'toppers' ? 'Top 3 Position Holders' : `${failTitleLabel} & Absent Students List`
                )
              }
              className="grad-method1 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white rounded-xl shadow-sm hover:opacity-95 transition-opacity"
            >
              <Download className="w-4 h-4" />
              Download PDF
            </button>
          </div>
        )}
      </div>

      {/* Top 3 Toppers View */}
      {activeList === 'toppers' && (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-sm a4-card-sheet">
          <div className="border-b border-slate-100 pb-4 mb-5">
            <p className="text-xs font-medium text-slate-500">
              {schoolConfig.schoolName} · Class {schoolClass.name}{' '}
              {schoolClass.section ? `(${schoolClass.section})` : ''} · {schoolClass.examTitle}
            </p>
            <h2 className="text-xl font-extrabold text-slate-900 mt-1">Top 3 Position Holders</h2>
          </div>

          {toppers.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">
              No passing students qualify for the Top 3 positions yet.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {toppers.map((r, idx) => {
                const gradClass =
                  idx === 0 ? 'grad-saved' : idx === 1 ? 'grad-method1' : 'grad-activities';
                return (
                  <div
                    key={r.student.id}
                    className={`${gradClass} relative overflow-hidden rounded-2xl p-6 text-white shadow-md flex flex-col justify-between hover:-translate-y-0.5 transition-transform`}
                  >
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -right-10 -top-10 w-36 h-36 rounded-full bg-white/15"
                    />
                    <div className="relative z-10">
                      <div className="flex items-center justify-between mb-4">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white/25 text-xs font-extrabold">
                          <Award className="w-3.5 h-3.5" />
                          {r.positionLabel} Position
                        </span>
                        <span className="text-xs font-mono-num font-bold text-white/90">
                          Roll #{r.student.rollNo}
                        </span>
                      </div>
                      <h3 className="text-xl font-extrabold tracking-tight">{r.student.name}</h3>
                      {r.student.fatherName && (
                        <p className="text-xs text-white/85 mb-4">S/O {r.student.fatherName}</p>
                      )}
                      <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/25 text-xs">
                        <div>
                          <span className="text-white/80 block">Marks</span>
                          <span className="font-mono-num font-extrabold text-sm">
                            {r.totalObtained}/{r.totalMax}
                          </span>
                        </div>
                        <div>
                          <span className="text-white/80 block">Percent</span>
                          <span className="font-mono-num font-extrabold text-sm">
                            {r.percentage}%
                          </span>
                        </div>
                        <div>
                          <span className="text-white/80 block">Grade</span>
                          <span className="font-mono-num font-extrabold text-sm">{r.grade}</span>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenStudentCard(r.student.id)}
                      className="no-print relative z-10 mt-5 w-full py-2.5 text-xs font-bold text-slate-900 bg-white rounded-xl hover:bg-slate-50 shadow-sm transition-colors"
                    >
                      Open Result Card
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Fail Students View */}
      {activeList === 'failed' && (
        <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-sm a4-card-sheet">
          <div className="grad-settings p-5 text-white">
            <p className="text-xs text-white/85 font-medium">
              {schoolConfig.schoolName} · Class {schoolClass.name}{' '}
              {schoolClass.section ? `(${schoolClass.section})` : ''} · {schoolClass.examTitle}
            </p>
            <h2 className="text-xl font-extrabold mt-0.5">
              {failTitleLabel} &amp; Absent Students List ({failedStudents.length})
            </h2>
          </div>
          <div className="p-6">

          {failedStudents.length === 0 ? (
            <p className="text-sm text-emerald-700 font-medium py-6">
              All students in this class have passed. Zero failures!
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 pr-4">Roll #</th>
                    <th className="py-2.5 px-4">Student Name</th>
                    <th className="py-2.5 px-4">Father Name</th>
                    <th className="py-2.5 px-4 text-right">Marks</th>
                    <th className="py-2.5 px-4 text-right">%</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Failed / Absent Subjects</th>
                    <th className="no-print py-2.5 pl-4 text-right">Card</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {failedStudents.map((r) => (
                    <tr key={r.student.id}>
                      <td className="py-3 pr-4 font-mono-num font-semibold text-slate-900">
                        {r.student.rollNo}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900">{r.student.name}</td>
                      <td className="py-3 px-4 text-slate-600">{r.student.fatherName || '—'}</td>
                      <td className="py-3 px-4 text-right font-mono-num">
                        {r.totalObtained}/{r.totalMax}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num">{r.percentage}%</td>
                      <td className="py-3 px-4 font-semibold text-red-700">{r.displayStatusLabel || r.statusLabel}</td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {r.student.isOverallAbsent
                          ? 'Absent from entire exam'
                          : r.failedSubjects.join(', ') || 'Below overall passing %'}
                      </td>
                      <td className="no-print py-3 pl-4 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenStudentCard(r.student.id)}
                          className="text-xs font-semibold text-slate-800 hover:underline"
                        >
                          View Card
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          </div>
        </div>
      )}

      {/* PTM Call List View (Fail / Absent / Weak Students with Call & WhatsApp Invite) */}
      {activeList === 'ptm' && (
        <PtmCallListPanel
          schoolConfig={schoolConfig}
          rows={ptmRows}
          classes={[schoolClass]}
          onViewStudentCard={(_cid, sid) => onOpenStudentCard(sid)}
          title={`PTM Call List — Class ${schoolClass.name}${schoolClass.section ? ` (${schoolClass.section})` : ''}`}
          showClassFilter={false}
        />
      )}
    </div>
  );
}
