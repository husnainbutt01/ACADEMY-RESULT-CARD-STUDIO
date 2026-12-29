import { AlertOctagon, Award, Download, PhoneCall, Printer } from './Icons';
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
    <div className="analytics-lists__box">
      <div className="analytics-lists__box--2 no-print">
        <div className="analytics-lists__box--3">
          <button
            type="button"
            onClick={() => setActiveList('toppers')}
            className={`rs-inline-flex rs-items-center rs-gap-2 rs-px-4 rs-py-2 rs-text-xs rs-font-bold rs-rounded-lg rs-transition-all rs-whitespace-nowrap rs-shrink-0 ${
              activeList === 'toppers'
                ? 'grad-saved rs-text-white rs-shadow-sm'
                : 'rs-text-slate-600 rs-h-text-slate-900'
            }`}
          >
            <Award className="analytics-lists__icon" />
            Top 3 Toppers ({toppers.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveList('failed')}
            className={`rs-inline-flex rs-items-center rs-gap-2 rs-px-4 rs-py-2 rs-text-xs rs-font-bold rs-rounded-lg rs-transition-all rs-whitespace-nowrap rs-shrink-0 rs-cursor-pointer ${
              activeList === 'failed'
                ? 'grad-settings rs-text-white rs-shadow-sm'
                : 'rs-text-slate-600 rs-h-text-slate-900'
            }`}
          >
            <AlertOctagon className="analytics-lists__icon" />
            {failTitleLabel} / Absent List ({failedStudents.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveList('ptm')}
            className={`rs-inline-flex rs-items-center rs-gap-2 rs-px-4 rs-py-2 rs-text-xs rs-font-bold rs-rounded-lg rs-transition-all rs-whitespace-nowrap rs-shrink-0 rs-cursor-pointer ${
              activeList === 'ptm'
                ? 'rs-bg-gradient-to-r rs-from-rose-600 rs-to-orange-500 rs-text-white rs-shadow-sm'
                : 'rs-text-rose-700 rs-h-text-rose-900 rs-h-bg-rose-50'
            }`}
          >
            <PhoneCall className="analytics-lists__icon" />
            PTM Call List ({failedStudents.length})
          </button>
        </div>

        {activeList !== 'ptm' && (
          <div className="analytics-lists__box--4">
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
              className="analytics-lists__box--5"
            >
              <Printer className="analytics-lists__icon" />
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
              className="analytics-lists__btn grad-method1"
            >
              <Download className="analytics-lists__icon" />
              Download PDF
            </button>
          </div>
        )}
      </div>

      {/* Top 3 Toppers View */}
      {activeList === 'toppers' && (
        <div className="analytics-lists__box--6 a4-card-sheet">
          <div className="analytics-lists__box--7">
            <p className="analytics-lists__text">
              {schoolConfig.schoolName} · Class {schoolClass.name}{' '}
              {schoolClass.section ? `(${schoolClass.section})` : ''} · {schoolClass.examTitle}
            </p>
            <h2 className="analytics-lists__heading">Top 3 Position Holders</h2>
          </div>

          {toppers.length === 0 ? (
            <p className="analytics-lists__text--2">
              No passing students qualify for the Top 3 positions yet.
            </p>
          ) : (
            <div className="analytics-lists__box--8">
              {toppers.map((r, idx) => {
                const gradClass =
                  idx === 0 ? 'grad-saved' : idx === 1 ? 'grad-method1' : 'grad-activities';
                return (
                  <div
                    key={r.student.id}
                    className={`${gradClass} rs-relative rs-overflow-hidden rs-rounded-2xl rs-p-6 rs-text-white rs-shadow-md rs-flex rs-flex-col rs-justify-between rs-h-translate-y-0_5 rs-transition-transform`}
                  >
                    <div
                      aria-hidden="true"
                      className="analytics-lists__box--9"
                    />
                    <div className="analytics-lists__box--10">
                      <div className="analytics-lists__box--11">
                        <span className="analytics-lists__label">
                          <Award className="analytics-lists__icon--2" />
                          {r.positionLabel} Position
                        </span>
                        <span className="analytics-lists__label--2 font-mono-num">
                          Roll #{r.student.rollNo}
                        </span>
                      </div>
                      <h3 className="analytics-lists__subheading">{r.student.name}</h3>
                      {r.student.fatherName && (
                        <p className="analytics-lists__text--3">S/O {r.student.fatherName}</p>
                      )}
                      <div className="analytics-lists__box--12">
                        <div>
                          <span className="analytics-lists__label--3">Marks</span>
                          <span className="analytics-lists__label--4 font-mono-num">
                            {r.totalObtained}/{r.totalMax}
                          </span>
                        </div>
                        <div>
                          <span className="analytics-lists__label--3">Percent</span>
                          <span className="analytics-lists__label--4 font-mono-num">
                            {r.percentage}%
                          </span>
                        </div>
                        <div>
                          <span className="analytics-lists__label--3">Grade</span>
                          <span className="analytics-lists__label--4 font-mono-num">{r.grade}</span>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenStudentCard(r.student.id)}
                      className="analytics-lists__btn--2 no-print"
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
        <div className="analytics-lists__box--13 a4-card-sheet">
          <div className="analytics-lists__box--14 grad-settings">
            <p className="analytics-lists__text--4">
              {schoolConfig.schoolName} · Class {schoolClass.name}{' '}
              {schoolClass.section ? `(${schoolClass.section})` : ''} · {schoolClass.examTitle}
            </p>
            <h2 className="analytics-lists__heading--2">
              {failTitleLabel} &amp; Absent Students List ({failedStudents.length})
            </h2>
          </div>
          <div className="analytics-lists__box--15">

          {failedStudents.length === 0 ? (
            <p className="analytics-lists__text--5">
              All students in this class have passed. Zero failures!
            </p>
          ) : (
            <div className="analytics-lists__box--16">
              <table className="analytics-lists__table">
                <thead>
                  <tr className="analytics-lists__row">
                    <th className="analytics-lists__th">Roll #</th>
                    <th className="analytics-lists__th--2">Student Name</th>
                    <th className="analytics-lists__th--2">Father Name</th>
                    <th className="analytics-lists__th--3">Marks</th>
                    <th className="analytics-lists__th--3">%</th>
                    <th className="analytics-lists__th--2">Status</th>
                    <th className="analytics-lists__th--2">Failed / Absent Subjects</th>
                    <th className="analytics-lists__th--4 no-print">Card</th>
                  </tr>
                </thead>
                <tbody className="analytics-lists__tbody">
                  {failedStudents.map((r) => (
                    <tr key={r.student.id}>
                      <td className="analytics-lists__td font-mono-num">
                        {r.student.rollNo}
                      </td>
                      <td className="analytics-lists__td--2">{r.student.name}</td>
                      <td className="analytics-lists__td--3">{r.student.fatherName || '—'}</td>
                      <td className="analytics-lists__td--4 font-mono-num">
                        {r.totalObtained}/{r.totalMax}
                      </td>
                      <td className="analytics-lists__td--4 font-mono-num">{r.percentage}%</td>
                      <td className="analytics-lists__td--5">{r.displayStatusLabel || r.statusLabel}</td>
                      <td className="analytics-lists__td--6">
                        {r.student.isOverallAbsent
                          ? 'Absent from entire exam'
                          : r.failedSubjects.join(', ') || 'Below overall passing %'}
                      </td>
                      <td className="analytics-lists__td--7 no-print">
                        <button
                          type="button"
                          onClick={() => onOpenStudentCard(r.student.id)}
                          className="analytics-lists__btn--3"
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
