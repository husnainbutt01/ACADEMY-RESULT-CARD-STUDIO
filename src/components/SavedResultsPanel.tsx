import {
  ArrowLeft,
  Download,
  Edit3,
  Eye,
  Lock,
  Printer,
  ScrollText,
  Search,
  Trophy,
  Unlock,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ComputedStudentResult, SchoolClass, SchoolConfig, StudentRecord } from '../types/school';
import { computeClassResults, getFailStatusLabel } from '../utils/calculations';

interface SavedResultsPanelProps {
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  onBackToDashboard: () => void;
  onEditClass: (classId: string) => void;
  onViewStudentCard: (classId: string, studentId: string) => void;
  onPrintStudent: (classId: string, studentId: string) => void;
  onPrintClass: (classId: string) => void;
  onDownloadClassPdf: (classId: string) => void;
  onViewAnalytics: (classId: string) => void;
  onOpenCertificate?: (classId: string, studentId: string) => void;
}

interface FlatResultRow {
  schoolClass: SchoolClass;
  computed: ComputedStudentResult;
}

export function SavedResultsPanel({
  schoolConfig,
  classes,
  studentsByClass,
  onBackToDashboard,
  onEditClass,
  onViewStudentCard,
  onPrintStudent,
  onPrintClass,
  onDownloadClassPdf,
  onViewAnalytics,
  onOpenCertificate,
}: SavedResultsPanelProps) {
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'PASS' | 'FAIL' | 'ABSENT'>('all');

  const failStatusText = getFailStatusLabel(schoolConfig.failStatusLabel);
  const failTitleLabel = `${failStatusText.charAt(0)}${failStatusText.slice(1).toLowerCase()}`;

  const classSummaries = useMemo(() => {
    return classes.map((cls) => {
      const list = studentsByClass[cls.id] || [];
      const computed = computeClassResults(cls, list, schoolConfig.passingPercentage, undefined, {
        failStatusLabel: schoolConfig.failStatusLabel,
        failGradeLabel: schoolConfig.failGradeLabel,
        gradingScale: schoolConfig.gradingScale,
      });
      const passCount = computed.filter((r) => r.statusLabel === 'PASS').length;
      const failCount = computed.filter((r) => r.statusLabel === 'FAIL').length;
      const absentCount = computed.filter((r) => r.statusLabel === 'ABSENT').length;
      return {
        schoolClass: cls,
        computed,
        total: computed.length,
        passCount,
        failCount,
        absentCount,
      };
    });
  }, [
    classes,
    studentsByClass,
    schoolConfig.passingPercentage,
    schoolConfig.failStatusLabel,
    schoolConfig.failGradeLabel,
    schoolConfig.gradingScale,
  ]);

  const flatRows = useMemo<FlatResultRow[]>(() => {
    const q = search.trim().toLowerCase();
    const out: FlatResultRow[] = [];
    for (const s of classSummaries) {
      if (classFilter !== 'all' && s.schoolClass.id !== classFilter) continue;
      for (const r of s.computed) {
        if (statusFilter !== 'all' && r.statusLabel !== statusFilter) continue;
        if (
          q &&
          !r.student.name.toLowerCase().includes(q) &&
          !r.student.rollNo.toLowerCase().includes(q) &&
          !s.schoolClass.name.toLowerCase().includes(q)
        ) {
          continue;
        }
        out.push({ schoolClass: s.schoolClass, computed: r });
      }
    }
    return out;
  }, [classSummaries, classFilter, statusFilter, search]);

  const totalStudents = classSummaries.reduce((sum, s) => sum + s.total, 0);

  return (
    <div className="space-y-6">
      {/* Vibrant Amber-Orange Header Banner matching Dashboard Card 3 */}
      <div className="grad-saved relative overflow-hidden rounded-2xl p-6 text-white shadow-[0_12px_30px_-12px_rgba(255,140,0,0.55)] flex flex-wrap items-center justify-between gap-4">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 w-52 h-52 rounded-full bg-white/15"
        />
        <div className="relative z-10 flex items-center gap-3.5">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-white/25 hover:bg-white/35 rounded-xl transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Dashboard
          </button>
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">Saved Results</h2>
            <p className="text-xs sm:text-sm text-white/90">
              Tamam classes aur students — Edit, Preview, Print ya PDF save karein.
            </p>
          </div>
        </div>
        <div className="relative z-10 text-right">
          <span className="font-mono-num text-4xl sm:text-5xl font-extrabold leading-none">
            {totalStudents}
          </span>
          <span className="block text-[11px] font-semibold text-white/90 mt-0.5">
            Total Result Cards
          </span>
        </div>
      </div>

      {/* Per-Class Quick Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {classSummaries.map(({ schoolClass, total, passCount, failCount, absentCount }) => {
          const isLocked = schoolConfig.globalResultsLocked || schoolClass.resultsLocked;
          return (
            <div
              key={schoolClass.id}
              className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4 hover:border-slate-300 transition-colors"
            >
              <div>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Class {schoolClass.name}{' '}
                      {schoolClass.section ? `· ${schoolClass.section}` : ''}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {schoolClass.subjects.length} subjects ·{' '}
                      {(schoolClass.rounds?.length || 1)} round
                      {(schoolClass.rounds?.length || 1) > 1 ? 's' : ''}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                      isLocked
                        ? 'bg-red-50 text-red-700 border border-red-100'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-100'
                    }`}
                  >
                    {isLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    {isLocked ? 'Locked' : 'Open'}
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-2 pt-3 border-t border-slate-100 text-center">
                  <div>
                    <p className="font-mono-num text-base font-bold text-slate-900">{total}</p>
                    <p className="text-[10px] text-slate-500">Total</p>
                  </div>
                  <div>
                    <p className="font-mono-num text-base font-bold text-emerald-700">
                      {passCount}
                    </p>
                    <p className="text-[10px] text-slate-500">Pass</p>
                  </div>
                  <div>
                    <p className="font-mono-num text-base font-bold text-red-600">{failCount}</p>
                    <p className="text-[10px] text-slate-500">{failTitleLabel}</p>
                  </div>
                  <div>
                    <p className="font-mono-num text-base font-bold text-amber-600">
                      {absentCount}
                    </p>
                    <p className="text-[10px] text-slate-500">Absent</p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onEditClass(schoolClass.id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#3d5af1] hover:bg-[#324ad1] rounded-lg transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit Marks
                </button>
                <button
                  type="button"
                  onClick={() => onViewAnalytics(schoolClass.id)}
                  disabled={total === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-lg transition-colors disabled:opacity-40"
                >
                  <Trophy className="w-3.5 h-3.5" />
                  Top 3
                </button>
                <button
                  type="button"
                  onClick={() => onPrintClass(schoolClass.id)}
                  disabled={total === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors disabled:opacity-40"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => onDownloadClassPdf(schoolClass.id)}
                  disabled={total === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  PDF
                </button>
              </div>
            </div>
          );
        })}

        {classes.length === 0 && (
          <div className="md:col-span-2 lg:col-span-3 bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
            Abhi koi class ya result saved nahi hai.
          </div>
        )}
      </div>

      {/* Searchable All-Students Saved Results Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student name, roll no, class..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#3d5af1]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#3d5af1]"
            >
              <option value="all">All Classes</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  Class {cls.name} {cls.section ? `(${cls.section})` : ''}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'PASS' | 'FAIL' | 'ABSENT')
              }
              className="px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#3d5af1]"
            >
              <option value="all">All Status</option>
              <option value="PASS">PASS</option>
              <option value="FAIL">{failStatusText}</option>
              <option value="ABSENT">ABSENT</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-3 px-4">Roll #</th>
                <th className="py-3 px-4">Student Name</th>
                <th className="py-3 px-4">Class</th>
                <th className="py-3 px-4 text-right">Marks</th>
                <th className="py-3 px-4 text-right">%</th>
                <th className="py-3 px-4 text-center">Grade</th>
                <th className="py-3 px-4 text-center">Pos</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {flatRows.map(({ schoolClass, computed }) => (
                <tr key={`${schoolClass.id}_${computed.student.id}`} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-mono-num font-semibold text-slate-700">
                    {computed.student.rollNo}
                  </td>
                  <td className="py-3 px-4">
                    <p className="font-semibold text-slate-900">{computed.student.name}</p>
                    {computed.student.fatherName && (
                      <p className="text-[11px] text-slate-500">
                        S/O {computed.student.fatherName}
                      </p>
                    )}
                  </td>
                  <td className="py-3 px-4 text-slate-600">
                    Class {schoolClass.name}
                    {schoolClass.section ? ` (${schoolClass.section})` : ''}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num font-semibold text-slate-900">
                    {computed.totalObtained} / {computed.totalMax}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-slate-700">
                    {computed.percentage.toFixed(1)}%
                  </td>
                  <td className="py-3 px-4 text-center font-bold text-slate-900">
                    {computed.grade}
                  </td>
                  <td className="py-3 px-4 text-center font-mono-num text-slate-600">
                    {computed.positionLabel || '—'}
                  </td>
                  <td className="py-3 px-4 text-center">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-md font-semibold text-[11px] ${
                        computed.statusLabel === 'PASS'
                          ? 'bg-emerald-50 text-emerald-700'
                          : computed.statusLabel === 'FAIL'
                            ? 'bg-red-50 text-red-700'
                            : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {computed.displayStatusLabel || computed.statusLabel}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onViewStudentCard(schoolClass.id, computed.student.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                        title="View Card"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Card
                      </button>
                      <button
                        type="button"
                        onClick={() => onPrintStudent(schoolClass.id, computed.student.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md"
                        title="Print A4 Result Card"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Print
                      </button>
                      {onOpenCertificate && (
                        <button
                          type="button"
                          onClick={() => onOpenCertificate(schoolClass.id, computed.student.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md"
                          title="Generate Leaving / Character Certificate (SLC)"
                        >
                          <ScrollText className="w-3.5 h-3.5" />
                          Certificate
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {flatRows.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    Koi saved student result nahi mila. Filter ya search change karke dekhein.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
