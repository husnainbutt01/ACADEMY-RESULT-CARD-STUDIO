import { FileText, Printer, ScrollText, X } from './Icons';
import type { ComputedStudentResult, SchoolClass } from '../types/school';

interface QuickStudentDrawerProps {
  schoolClass: SchoolClass;
  result: ComputedStudentResult | null;
  activeRoundLabel: string;
  activeRoundRemarks: string;
  onClose: () => void;
  onInstantPrint: (studentId: string) => void;
  onOpenFullCard: (studentId: string) => void;
  onOpenCertificate?: (studentId: string) => void;
}

export function QuickStudentDrawer({
  schoolClass,
  result,
  activeRoundLabel,
  activeRoundRemarks,
  onClose,
  onInstantPrint,
  onOpenFullCard,
  onOpenCertificate,
}: QuickStudentDrawerProps) {
  if (!result) return null;

  const { student } = result;
  const statusTone =
    result.statusLabel === 'PASS'
      ? 'rs-text-emerald-700 rs-bg-emerald-50'
      : result.statusLabel === 'ABSENT'
        ? 'rs-text-amber-800 rs-bg-amber-50'
        : 'rs-text-red-700 rs-bg-red-50';

  return (
    <div className="student-drawer__box">
      <div className="student-drawer__box--2 animate-view-in">
        <div className="student-drawer__box--3 grad-method1">
          <div>
            <p className="student-drawer__text">
              Class {schoolClass.name} {schoolClass.section ? `(${schoolClass.section})` : ''} · Roll #{student.rollNo} · {activeRoundLabel}
            </p>
            <h2 className="student-drawer__heading">{student.name}</h2>
            {student.fatherName && (
              <p className="student-drawer__text--2">S/O, D/O: {student.fatherName}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="student-drawer__btn"
            aria-label="Close quick preview"
          >
            <X className="student-drawer__icon" />
          </button>
        </div>

        {/* Body */}
        <div className="student-drawer__box--4">
          <div className="student-drawer__box--5">
            <div className="student-drawer__box--6">
              <p className="student-drawer__text--3">Total Marks</p>
              <p className="student-drawer__text--4 font-mono-num">
                {result.totalObtained}/{result.totalMax}
              </p>
            </div>
            <div className="student-drawer__box--6">
              <p className="student-drawer__text--3">Percentage</p>
              <p className="student-drawer__text--5 font-mono-num">
                {result.percentage}%
              </p>
            </div>
            <div className="student-drawer__box--6">
              <p className="student-drawer__text--3">Grade / Pos</p>
              <p className="student-drawer__text--4 font-mono-num">
                {result.grade} · {result.positionLabel}
              </p>
            </div>
          </div>

          <div className="student-drawer__box--7">
            <span className="student-drawer__label">Overall Result Status</span>
            <span className={`rs-px-2_5 rs-py-1 rs-rounded-md rs-font-extrabold ${statusTone}`}>
              {result.displayStatusLabel || result.statusLabel}
            </span>
          </div>

          {/* Subject Progress Bars */}
          <div className="student-drawer__box--8">
            <h3 className="student-drawer__subheading">Subject Breakdown</h3>
            <div className="student-drawer__box--9">
              {result.subjectDetails.map((d) => {
                const pct = d.maxMarks > 0 ? Math.min(100, Math.round((d.obtainedMarks / d.maxMarks) * 100)) : 0;
                const barColor = d.isAbsent
                  ? 'rs-bg-amber-400'
                  : d.passed
                    ? 'rs-bg-emerald-500'
                    : 'rs-bg-red-500';
                return (
                  <div key={d.subjectId} className="student-drawer__box--10">
                    <div className="student-drawer__box--11">
                      <span className="student-drawer__label--2">{d.subjectName}</span>
                      <span className="student-drawer__label--3 font-mono-num">
                        {d.isAbsent ? 'ABS' : `${d.obtainedMarks}/${d.maxMarks}`}
                        <span className="student-drawer__label--4">
                          ({d.isAbsent ? '0%' : `${pct}%`})
                        </span>
                      </span>
                    </div>
                    <div className="student-drawer__box--12">
                      <div className={`rs-h-full rs-rounded-full rs-transition-all ${barColor}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Attendance & Remarks */}
          <div className="student-drawer__box--13">
            <div className="student-drawer__box--14">
              <span className="student-drawer__label">Attendance</span>
              <span className="student-drawer__label--3 font-mono-num">
                {result.combinedPresentDays}/{result.combinedTotalDays} days ({result.combinedLateDays} late)
              </span>
            </div>
            <div className="student-drawer__box--15">
              <span className="student-drawer__label--5">Teacher Remarks</span>
              <p className="student-drawer__text--6">
                {activeRoundRemarks || 'No remarks added yet.'}
              </p>
            </div>
          </div>
        </div>

        {/* Sticky Footer Actions */}
        <div className="student-drawer__box--16">
          <div className="student-drawer__box--17">
            <button
              type="button"
              onClick={() => onInstantPrint(student.id)}
              className="student-drawer__btn--2 grad-method1"
            >
              <Printer className="student-drawer__icon" />
              Print Result Card
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenFullCard(student.id);
                onClose();
              }}
              className="student-drawer__btn--3"
            >
              <FileText className="student-drawer__icon" />
              Full Preview / PDF
            </button>
          </div>
          {onOpenCertificate && (
            <button
              type="button"
              onClick={() => {
                onOpenCertificate(student.id);
                onClose();
              }}
              className="student-drawer__btn--4"
            >
              <ScrollText className="student-drawer__icon" />
              Generate Leaving / Character Certificate (SLC)
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
