import { FileText, Printer, ScrollText, X } from 'lucide-react';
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
      ? 'text-emerald-700 bg-emerald-50'
      : result.statusLabel === 'ABSENT'
        ? 'text-amber-800 bg-amber-50'
        : 'text-red-700 bg-red-50';

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/40 backdrop-blur-[1px]">
      <div className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col animate-view-in">
        {/* Vibrant Header */}
        <div className="grad-method1 p-5 text-white flex items-start justify-between gap-3">
          <div>
            <p className="text-xs text-white/80 font-medium">
              Class {schoolClass.name} {schoolClass.section ? `(${schoolClass.section})` : ''} · Roll #{student.rollNo} · {activeRoundLabel}
            </p>
            <h2 className="text-xl font-extrabold mt-0.5 leading-tight">{student.name}</h2>
            {student.fatherName && (
              <p className="text-xs text-white/85 mt-0.5">S/O, D/O: {student.fatherName}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/20 hover:bg-white/30 flex items-center justify-center shrink-0"
            aria-label="Close quick preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Summary Grid */}
          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <p className="text-[11px] font-semibold text-slate-500">Total Marks</p>
              <p className="text-base font-extrabold font-mono-num text-slate-900 mt-0.5">
                {result.totalObtained}/{result.totalMax}
              </p>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <p className="text-[11px] font-semibold text-slate-500">Percentage</p>
              <p className="text-base font-extrabold font-mono-num text-[#3d5af1] mt-0.5">
                {result.percentage}%
              </p>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <p className="text-[11px] font-semibold text-slate-500">Grade / Pos</p>
              <p className="text-base font-extrabold font-mono-num text-slate-900 mt-0.5">
                {result.grade} · {result.positionLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs border-y border-slate-100 py-3">
            <span className="font-semibold text-slate-600">Overall Result Status</span>
            <span className={`px-2.5 py-1 rounded-md font-extrabold ${statusTone}`}>
              {result.displayStatusLabel || result.statusLabel}
            </span>
          </div>

          {/* Subject Progress Bars */}
          <div className="space-y-3">
            <h3 className="text-xs font-extrabold text-slate-800">Subject Breakdown</h3>
            <div className="space-y-2.5">
              {result.subjectDetails.map((d) => {
                const pct = d.maxMarks > 0 ? Math.min(100, Math.round((d.obtainedMarks / d.maxMarks) * 100)) : 0;
                const barColor = d.isAbsent
                  ? 'bg-amber-400'
                  : d.passed
                    ? 'bg-emerald-500'
                    : 'bg-red-500';
                return (
                  <div key={d.subjectId} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">{d.subjectName}</span>
                      <span className="font-mono-num font-bold text-slate-900">
                        {d.isAbsent ? 'ABS' : `${d.obtainedMarks}/${d.maxMarks}`}
                        <span className="text-slate-400 font-normal ml-1.5">
                          ({d.isAbsent ? '0%' : `${pct}%`})
                        </span>
                      </span>
                    </div>
                    <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Attendance & Remarks */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-600">Attendance</span>
              <span className="font-mono-num font-bold text-slate-900">
                {result.combinedPresentDays}/{result.combinedTotalDays} days ({result.combinedLateDays} late)
              </span>
            </div>
            <div className="pt-2 border-t border-slate-200">
              <span className="block font-semibold text-slate-600 mb-1">Teacher Remarks</span>
              <p className="text-slate-800 italic">
                {activeRoundRemarks || 'No remarks added yet.'}
              </p>
            </div>
          </div>
        </div>

        {/* Sticky Footer Actions */}
        <div className="border-t border-slate-200 p-4 space-y-2 bg-white">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onInstantPrint(student.id)}
              className="grad-method1 flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold text-white rounded-xl shadow-sm hover:opacity-95"
            >
              <Printer className="w-4 h-4" />
              Print Result Card
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenFullCard(student.id);
                onClose();
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl"
            >
              <FileText className="w-4 h-4" />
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
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition-colors"
            >
              <ScrollText className="w-4 h-4" />
              Generate Leaving / Character Certificate (SLC)
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
