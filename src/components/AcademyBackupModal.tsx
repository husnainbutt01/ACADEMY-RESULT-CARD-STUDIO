import {
  Building2,
  Check,
  Download,
  FileDown,
  Pencil,
  Users,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { BOOTSTRAPPED_PRINCIPAL_EMAIL } from '../firebase';
import {
  getRemainingDays,
  isStaffAccountDeactivated,
  isStaffAccountExpired,
  timestampToMillis,
} from '../services/schoolService';
import type { SchoolClass, SchoolConfig, StaffUser, StudentRecord } from '../types/school';
import { computeClassResults } from '../utils/calculations';
import {
  downloadAcademyBackupPdf,
  downloadClassBulkPdf,
  downloadSingleStudentPdf,
} from '../utils/pdfExport';

interface AcademyBackupModalProps {
  user: StaffUser;
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  onClose: () => void;
  onSaveAcademyName: (uid: string, academyName: string) => Promise<void>;
}

export function AcademyBackupModal({
  user,
  schoolConfig,
  classes,
  studentsByClass,
  onClose,
  onSaveAcademyName,
}: AcademyBackupModalProps) {
  const academyLabel = (user.academyName || '').trim() || schoolConfig.schoolName;
  const accessibleClasses = useMemo(() => {
    if (user.role === 'principal') return classes;
    const assigned = new Set(user.assignedClassIds || []);
    return classes.filter((c) => assigned.has(c.id));
  }, [classes, user.assignedClassIds, user.role]);

  const [selectedClassId, setSelectedClassId] = useState<string>(
    () => accessibleClasses[0]?.id || ''
  );
  const [exportingAll, setExportingAll] = useState(false);
  const [exportingClass, setExportingClass] = useState(false);
  const [exportingCards, setExportingCards] = useState(false);

  const [editingAcademy, setEditingAcademy] = useState(false);
  const [draftAcademy, setDraftAcademy] = useState(academyLabel);
  const [savingAcademy, setSavingAcademy] = useState(false);

  const isRoot = user.email.toLowerCase() === BOOTSTRAPPED_PRINCIPAL_EMAIL.toLowerCase();
  const deactivated = isStaffAccountDeactivated(user);
  const expired = isStaffAccountExpired(user);
  const remaining = getRemainingDays(user.expiresAt);
  const expMs = timestampToMillis(user.expiresAt);

  const statusLabel = deactivated ? 'Deactivated' : expired ? 'Expired' : 'Active';
  const expiryLabel =
    isRoot || remaining === null
      ? 'Unlimited'
      : remaining <= 0
        ? '0 days left'
        : `${remaining} days left${expMs ? ` (${new Date(expMs).toLocaleDateString()})` : ''}`;

  const sections = useMemo(
    () =>
      accessibleClasses.map((cls) => {
        const list = studentsByClass[cls.id] || [];
        return {
          schoolClass: cls,
          results: computeClassResults(cls, list, schoolConfig.passingPercentage),
        };
      }),
    [accessibleClasses, schoolConfig.passingPercentage, studentsByClass]
  );

  const totals = useMemo(() => {
    let students = 0;
    let passed = 0;
    let failed = 0;
    let absent = 0;
    for (const sec of sections) {
      students += sec.results.length;
      passed += sec.results.filter((r) => r.statusLabel === 'PASS').length;
      failed += sec.results.filter((r) => r.statusLabel === 'FAIL').length;
      absent += sec.results.filter((r) => r.statusLabel === 'ABSENT').length;
    }
    return { students, passed, failed, absent };
  }, [sections]);

  const activeSection =
    sections.find((s) => s.schoolClass.id === selectedClassId) || sections[0] || null;

  const handleSaveName = async () => {
    const clean = draftAcademy.trim();
    if (!clean) return;
    setSavingAcademy(true);
    try {
      await onSaveAcademyName(user.uid, clean);
      setEditingAcademy(false);
    } finally {
      setSavingAcademy(false);
    }
  };

  const handleDownloadFullBackup = async () => {
    setExportingAll(true);
    try {
      await downloadAcademyBackupPdf({
        academyName: academyLabel,
        schoolConfig,
        ownerName: user.displayName,
        ownerEmail: user.email,
        roleLabel: user.role === 'principal' ? (isRoot ? 'Principal (Owner)' : 'Principal') : 'Teacher',
        statusLabel,
        expiryLabel,
        sections,
      });
    } finally {
      setExportingAll(false);
    }
  };

  const handleDownloadClassBackup = async () => {
    if (!activeSection) return;
    setExportingClass(true);
    try {
      await downloadAcademyBackupPdf({
        academyName: `${academyLabel} — Class ${activeSection.schoolClass.name}`,
        schoolConfig,
        ownerName: user.displayName,
        ownerEmail: user.email,
        roleLabel: user.role === 'principal' ? 'Principal' : 'Teacher',
        statusLabel,
        expiryLabel,
        sections: [activeSection],
      });
    } finally {
      setExportingClass(false);
    }
  };

  const handleDownloadClassCards = async () => {
    if (!activeSection || activeSection.results.length === 0) return;
    setExportingCards(true);
    try {
      await downloadClassBulkPdf(
        { ...schoolConfig, schoolName: academyLabel },
        activeSection.schoolClass,
        activeSection.results,
        false
      );
    } finally {
      setExportingCards(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`${academyLabel} Records and Results Backup`}
    >
      <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="bg-slate-950 text-white px-5 sm:px-6 py-5 flex flex-wrap items-start justify-between gap-4 shrink-0">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-white/10 flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              {editingAcademy ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={draftAcademy}
                    onChange={(e) => setDraftAcademy(e.target.value)}
                    maxLength={120}
                    autoFocus
                    placeholder="Academy / School Name"
                    className="px-3 py-1.5 text-sm font-bold text-slate-900 bg-white rounded-xl focus:outline-none w-64 max-w-full"
                  />
                  <button
                    type="button"
                    disabled={savingAcademy}
                    onClick={handleSaveName}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {savingAcademy ? 'Saving...' : 'Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftAcademy(academyLabel);
                      setEditingAcademy(false);
                    }}
                    className="px-2.5 py-1.5 text-xs font-bold text-slate-300 hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg sm:text-xl font-extrabold tracking-tight truncate">
                    {academyLabel}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftAcademy(academyLabel);
                      setEditingAcademy(true);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-white/10 hover:bg-white/20 rounded-lg text-slate-200"
                    title="Edit academy name"
                  >
                    <Pencil className="w-3 h-3" />
                    Edit
                  </button>
                </div>
              )}
              <p className="text-xs text-slate-300 mt-1">
                {user.displayName} · <span className="font-mono-num">{user.email}</span> ·{' '}
                <span className="capitalize">{user.role}</span> · {statusLabel} · {expiryLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadFullBackup}
              disabled={exportingAll}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-xl transition-colors disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              {exportingAll ? 'Preparing PDF...' : 'Backup All Records (PDF)'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 px-5 sm:px-6 py-4 bg-slate-50 border-b border-slate-200 shrink-0">
          <div className="bg-white border border-slate-200 rounded-xl px-3 py-2">
            <p className="text-[10px] font-semibold text-slate-500 uppercase">Classes</p>
            <p className="font-mono-num text-lg font-extrabold text-slate-900">
              {sections.length}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl px-3 py-2">
            <p className="text-[10px] font-semibold text-slate-500 uppercase">Students</p>
            <p className="font-mono-num text-lg font-extrabold text-slate-900">
              {totals.students}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl px-3 py-2">
            <p className="text-[10px] font-semibold text-emerald-700 uppercase">Passed</p>
            <p className="font-mono-num text-lg font-extrabold text-emerald-700">
              {totals.passed}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl px-3 py-2">
            <p className="text-[10px] font-semibold text-red-700 uppercase">Failed</p>
            <p className="font-mono-num text-lg font-extrabold text-red-700">
              {totals.failed}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl px-3 py-2 col-span-2 sm:col-span-1">
            <p className="text-[10px] font-semibold text-amber-700 uppercase">Absent</p>
            <p className="font-mono-num text-lg font-extrabold text-amber-700">
              {totals.absent}
            </p>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-4 flex-1">
          {sections.length === 0 ? (
            <div className="py-12 text-center bg-slate-50 border border-slate-200 rounded-2xl">
              <Users className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-800">Koi class ya result record nahi mila</p>
              <p className="text-xs text-slate-500 mt-1">
                Is account ko abhi koi class assigned nahi hai ya koi results save nahi hue.
              </p>
            </div>
          ) : (
            <>
              {/* Class Tabs & Per-Class PDF Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  {sections.map((sec) => {
                    const active = sec.schoolClass.id === activeSection?.schoolClass.id;
                    return (
                      <button
                        key={sec.schoolClass.id}
                        type="button"
                        onClick={() => setSelectedClassId(sec.schoolClass.id)}
                        className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition-colors ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        Class {sec.schoolClass.name}
                        {sec.schoolClass.section ? ` (${sec.schoolClass.section})` : ''} ·{' '}
                        <span className="font-mono-num">{sec.results.length}</span>
                      </button>
                    );
                  })}
                </div>

                {activeSection && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadClassBackup}
                      disabled={exportingClass}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl disabled:opacity-50"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      {exportingClass ? 'Exporting...' : 'Class Backup PDF'}
                    </button>
                    {activeSection.results.length > 0 && (
                      <button
                        type="button"
                        onClick={handleDownloadClassCards}
                        disabled={exportingCards}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#3d5af1] hover:bg-[#324bd6] rounded-xl disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {exportingCards ? 'Preparing...' : 'All Result Cards PDF'}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Active Class Results Table */}
              {activeSection && (
                <div className="border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-900">
                      Class {activeSection.schoolClass.name}
                      {activeSection.schoolClass.section
                        ? ` (${activeSection.schoolClass.section})`
                        : ''}{' '}
                      — {activeSection.schoolClass.examTitle}
                    </span>
                    <span className="text-slate-500">
                      {activeSection.schoolClass.subjects.length} subjects ·{' '}
                      {activeSection.schoolClass.rounds?.length || 1} round
                      {(activeSection.schoolClass.rounds?.length || 1) > 1 ? 's' : ''}
                    </span>
                  </div>

                  {activeSection.results.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-500">
                      Is class mein abhi koi student record save nahi hai.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-white border-b border-slate-200 text-slate-600 font-bold">
                            <th className="py-2.5 px-3">Roll #</th>
                            <th className="py-2.5 px-3">Student Name</th>
                            <th className="py-2.5 px-3">Father Name</th>
                            <th className="py-2.5 px-3 text-center">Marks</th>
                            <th className="py-2.5 px-3 text-center">%</th>
                            <th className="py-2.5 px-3 text-center">Grade</th>
                            <th className="py-2.5 px-3 text-center">Position</th>
                            <th className="py-2.5 px-3 text-center">Status</th>
                            <th className="py-2.5 px-3 text-right">Card PDF</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {activeSection.results.map((r) => (
                            <tr key={r.student.id} className="hover:bg-slate-50/70">
                              <td className="py-2.5 px-3 font-mono-num font-semibold text-slate-700">
                                {r.student.rollNo}
                              </td>
                              <td className="py-2.5 px-3 font-bold text-slate-900">
                                {r.student.name}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600">
                                {r.student.fatherName || '—'}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono-num font-semibold text-slate-900">
                                {r.statusLabel === 'ABSENT'
                                  ? 'ABS'
                                  : `${r.totalObtained}/${r.totalMax}`}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono-num">
                                {r.percentage}%
                              </td>
                              <td className="py-2.5 px-3 text-center font-bold">{r.grade}</td>
                              <td className="py-2.5 px-3 text-center text-slate-700">
                                {r.positionLabel}
                              </td>
                              <td className="py-2.5 px-3 text-center font-bold">
                                {r.statusLabel === 'PASS' ? (
                                  <span className="text-emerald-700">PASS</span>
                                ) : r.statusLabel === 'ABSENT' ? (
                                  <span className="text-amber-700">ABSENT</span>
                                ) : (
                                  <span className="text-red-700">FAIL</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    downloadSingleStudentPdf(
                                      { ...schoolConfig, schoolName: academyLabel },
                                      activeSection.schoolClass,
                                      r,
                                      false
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                                  title="Download Student Result Card PDF"
                                >
                                  <Download className="w-3 h-3" />
                                  PDF
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
