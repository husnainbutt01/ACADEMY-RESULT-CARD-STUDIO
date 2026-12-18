import { onAuthStateChanged, signOut } from 'firebase/auth';
import { Download, Lock, LogOut, Plus, Printer, Unlock, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { AccountSettingsPanel } from './components/AccountSettingsPanel';
import { AnalyticsLists } from './components/AnalyticsLists';
import { AuthGate } from './components/AuthGate';
import { ClassMarksheet } from './components/ClassMarksheet';
import { PrincipalPanel } from './components/PrincipalPanel';
import { QuickClassModal } from './components/QuickClassModal';
import { ResultCardPreview, SingleResultCardSheet } from './components/ResultCardPreview';
import { DEFAULT_SCHOOL_CONFIG, auth } from './firebase';
import {
  addStudent,
  createClass,
  createTeacherInvite,
  deleteClass,
  deleteStudent,
  deleteTeacherInvite,
  ensureInitialAcademySeed,
  fetchAllStaffUsers,
  fetchClassesForUser,
  fetchSchoolConfig,
  fetchStudents,
  fetchTeacherInvites,
  saveSchoolConfig,
  saveStudentsBatch,
  syncStaffUser,
  updateClass,
  updateTeacherInvite,
} from './services/schoolService';
import type {
  RoundConfig,
  SchoolClass,
  SchoolConfig,
  StaffUser,
  StudentRecord,
  SubjectConfig,
  TeacherInvite,
} from './types/school';
import { computeClassResults } from './utils/calculations';
import { downloadClassBulkPdf, downloadSingleStudentPdf } from './utils/pdfExport';

type WorkspaceTab = 'marksheet' | 'cards' | 'analytics' | 'principal' | 'settings';

const CLASS_ORDER = [
  'playgroup',
  'pg',
  'nursery',
  'prep',
  'kg',
  '1st',
  '2nd',
  '3rd',
  '4th',
  '5th',
  '6th',
  '7th',
  '8th',
  '9th',
  '10th',
  '11th',
  '12th',
];

function sortSchoolClasses(list: SchoolClass[]): SchoolClass[] {
  return [...list].sort((a, b) => {
    const ai = CLASS_ORDER.indexOf(a.name.trim().toLowerCase());
    const bi = CLASS_ORDER.indexOf(b.name.trim().toLowerCase());
    if (ai !== -1 && bi !== -1) return ai - bi;
    if (ai !== -1) return -1;
    if (bi !== -1) return 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true });
  });
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [staffUser, setStaffUser] = useState<StaffUser | null>(null);

  const [schoolConfig, setSchoolConfig] = useState<SchoolConfig>({ ...DEFAULT_SCHOOL_CONFIG });
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [activeClassId, setActiveClassId] = useState<string>('');
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [teacherInvites, setTeacherInvites] = useState<TeacherInvite[]>([]);
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);

  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('marksheet');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [exportingBulk, setExportingBulk] = useState(false);
  const [printTarget, setPrintTarget] = useState<'all' | string | null>(null);
  const [showQuickClassModal, setShowQuickClassModal] = useState(false);

  const loadWorkspaceData = useCallback(async (user: StaffUser) => {
    if (user.role === 'pending') return;
    setLoadingWorkspace(true);
    try {
      if (user.role === 'principal') {
        await ensureInitialAcademySeed(user);
      }

      const [cfg, clsList] = await Promise.all([
        fetchSchoolConfig(),
        fetchClassesForUser(user),
      ]);
      const sortedClasses = sortSchoolClasses(clsList);
      setSchoolConfig(cfg);
      setClasses(sortedClasses);

      const firstId = sortedClasses[0]?.id || '';
      setActiveClassId((prev) => (sortedClasses.some((c) => c.id === prev) ? prev : firstId));

      if (user.role === 'principal') {
        const [invites, users] = await Promise.all([
          fetchTeacherInvites(),
          fetchAllStaffUsers(),
        ]);
        setTeacherInvites(invites);
        setStaffUsers(users);
      }
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  const refreshCurrentUser = useCallback(async () => {
    const fbUser = auth.currentUser;
    if (!fbUser) {
      setStaffUser(null);
      return;
    }
    const synced = await syncStaffUser(fbUser);
    setStaffUser(synced);
    if (synced.role !== 'pending') {
      await loadWorkspaceData(synced);
    }
  }, [loadWorkspaceData]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setStaffUser(null);
        setClasses([]);
        setStudents([]);
        setAuthReady(true);
        return;
      }
      try {
        const synced = await syncStaffUser(fbUser);
        setStaffUser(synced);
        if (synced.role !== 'pending') {
          await loadWorkspaceData(synced);
        }
      } finally {
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, [loadWorkspaceData]);

  useEffect(() => {
    if (!authReady || !staffUser || staffUser.role === 'pending' || !activeClassId) {
      setStudents([]);
      return;
    }
    let cancelled = false;
    fetchStudents(activeClassId).then((list) => {
      if (!cancelled) {
        setStudents(list);
        setSelectedStudentId((prev) =>
          list.some((s) => s.id === prev) ? prev : list[0]?.id || null
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authReady, staffUser, activeClassId]);

  const activeClass = useMemo(
    () => classes.find((c) => c.id === activeClassId) || null,
    [classes, activeClassId]
  );

  const computedResults = useMemo(() => {
    if (!activeClass) return [];
    return computeClassResults(activeClass, students, schoolConfig.passingPercentage);
  }, [activeClass, students, schoolConfig.passingPercentage]);

  const isPrincipal = staffUser?.role === 'principal';
  const isClassLockedForTeacher = Boolean(
    !isPrincipal && (schoolConfig.globalResultsLocked || activeClass?.resultsLocked)
  );

  // Instant Print helper: opens clean Print Sheet Modal immediately + triggers window.print()
  const triggerInstantPrint = (target: 'all' | string) => {
    if (!activeClass || computedResults.length === 0) return;
    flushSync(() => {
      setPrintTarget(target);
    });
    window.setTimeout(() => {
      try {
        window.print();
      } catch {
        // Sandboxed iframe fallback stays open in Print Sheet Modal
      }
    }, 80);
  };

  // Handlers
  const handleSaveSchoolConfig = async (cfg: Omit<SchoolConfig, 'updatedAt'>) => {
    await saveSchoolConfig(cfg);
    setSchoolConfig({ ...cfg });
  };

  const handleCreateClass = async (
    cls: Omit<SchoolClass, 'id' | 'classKey' | 'createdAt' | 'updatedAt'>
  ) => {
    const created = await createClass(cls);
    setClasses((prev) => sortSchoolClasses([...prev, created]));
    setActiveClassId(created.id);
  };

  const handleUpdateClass = async (
    classId: string,
    updates: Partial<
      Pick<
        SchoolClass,
        'name' | 'section' | 'examTitle' | 'passingPercentage' | 'resultsLocked' | 'subjects' | 'rounds'
      >
    >
  ) => {
    await updateClass(classId, updates);
    setClasses((prev) =>
      sortSchoolClasses(prev.map((c) => (c.id === classId ? { ...c, ...updates } : c)))
    );
  };

  const handleUpdateActiveSubjects = async (subjects: SubjectConfig[]) => {
    if (!activeClassId) return;
    await handleUpdateClass(activeClassId, { subjects });
  };

  const handleUpdateActiveRounds = async (rounds: RoundConfig[]) => {
    if (!activeClassId) return;
    await handleUpdateClass(activeClassId, { rounds });
  };

  const handleDeleteClass = async (classId: string) => {
    await deleteClass(classId);
    setClasses((prev) => {
      const remaining = prev.filter((c) => c.id !== classId);
      if (activeClassId === classId) {
        setActiveClassId(remaining[0]?.id || '');
      }
      return remaining;
    });
  };

  const handleAddStudent = async (
    studentData: Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>
  ) => {
    if (!activeClassId) return;
    const created = await addStudent(activeClassId, studentData);
    setStudents((prev) =>
      [...prev, created].sort((a, b) =>
        a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
      )
    );
  };

  const handleSaveStudents = async (updatedSubset: StudentRecord[]) => {
    if (!activeClassId) return;
    await saveStudentsBatch(activeClassId, updatedSubset);
    const updatedMap = new Map(updatedSubset.map((s) => [s.id, s]));
    setStudents((prev) =>
      prev
        .map((s) => updatedMap.get(s.id) || s)
        .sort((a, b) => a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true }))
    );
  };

  const handleDeleteStudent = async (studentId: string) => {
    if (!activeClassId) return;
    await deleteStudent(activeClassId, studentId);
    setStudents((prev) => prev.filter((s) => s.id !== studentId));
  };

  const handleCreateInvite = async (
    email: string,
    teacherName: string,
    assignedClassIds: string[]
  ) => {
    const created = await createTeacherInvite(email, teacherName, assignedClassIds);
    setTeacherInvites((prev) => [...prev, created]);
  };

  const handleUpdateInvite = async (
    inviteId: string,
    updates: Partial<Pick<TeacherInvite, 'email' | 'teacherName' | 'assignedClassIds' | 'active'>>
  ) => {
    await updateTeacherInvite(inviteId, updates);
    setTeacherInvites((prev) =>
      prev.map((inv) => (inv.id === inviteId ? { ...inv, ...updates } : inv))
    );
  };

  const handleDeleteInvite = async (inviteId: string) => {
    await deleteTeacherInvite(inviteId);
    setTeacherInvites((prev) => prev.filter((inv) => inv.id !== inviteId));
  };

  const handleBulkPdf = async (autoPrint = false) => {
    if (!activeClass || computedResults.length === 0) return;
    setExportingBulk(true);
    try {
      await downloadClassBulkPdf(schoolConfig, activeClass, computedResults, autoPrint);
    } finally {
      setExportingBulk(false);
    }
  };

  if (!authReady || !staffUser || staffUser.role === 'pending') {
    return (
      <AuthGate
        firebaseLoading={!authReady}
        staffUser={staffUser}
        onRefreshAccess={refreshCurrentUser}
      />
    );
  }

  const instantPrintResults =
    printTarget === 'all'
      ? computedResults
      : printTarget
        ? computedResults.filter((r) => r.student.id === printTarget)
        : [];

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="no-print bg-white border-b border-slate-200 px-6 py-3.5">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Title */}
          <span className="text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 truncate max-w-[260px]">
            {schoolConfig.schoolName}
          </span>

          {/* Zone 2: Concise single-line navigation links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setActiveTab('marksheet')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'marksheet'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Class Marksheet
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('cards')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'cards'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Result Cards
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('analytics')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'analytics'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Toppers & Fail List
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'settings'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Account Settings
            </button>
            {isPrincipal && (
              <button
                type="button"
                onClick={() => setActiveTab('principal')}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'principal'
                    ? 'border-slate-900 text-slate-900 font-semibold'
                    : 'border-transparent hover:text-slate-900'
                }`}
              >
                Principal Control
              </button>
            )}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>

        {/* Mobile Tab Navigation */}
        <div className="md:hidden flex items-center gap-4 pt-3 mt-3 border-t border-slate-100 overflow-x-auto text-xs font-medium text-slate-600">
          <button
            type="button"
            onClick={() => setActiveTab('marksheet')}
            className={`pb-1 border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'marksheet'
                ? 'border-slate-900 text-slate-900 font-semibold'
                : 'border-transparent'
            }`}
          >
            Marksheet
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('cards')}
            className={`pb-1 border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'cards'
                ? 'border-slate-900 text-slate-900 font-semibold'
                : 'border-transparent'
            }`}
          >
            Result Cards
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('analytics')}
            className={`pb-1 border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'analytics'
                ? 'border-slate-900 text-slate-900 font-semibold'
                : 'border-transparent'
            }`}
          >
            Toppers & Fail
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`pb-1 border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'settings'
                ? 'border-slate-900 text-slate-900 font-semibold'
                : 'border-transparent'
            }`}
          >
            Account Settings
          </button>
          {isPrincipal && (
            <button
              type="button"
              onClick={() => setActiveTab('principal')}
              className={`pb-1 border-b-2 whitespace-nowrap shrink-0 ${
                activeTab === 'principal'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent'
              }`}
            >
              Principal Control
            </button>
          )}
        </div>
      </header>

      {/* Workspace Context Bar */}
      <div className="no-print bg-white border-b border-slate-200 px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <span className="font-semibold text-slate-900">
              {isPrincipal ? 'Principal' : 'Class Teacher'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{staffUser.email}</span>
            <span aria-hidden="true">·</span>
            {classes.length > 0 && (
              <div className="flex items-center gap-2">
                <label htmlFor="class-select" className="text-slate-500">
                  Class:
                </label>
                <select
                  id="class-select"
                  value={activeClassId}
                  onChange={(e) => setActiveClassId(e.target.value)}
                  className="px-2.5 py-1 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-slate-900"
                >
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      Class {cls.name} {cls.section ? `(${cls.section})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {isPrincipal && (
              <button
                type="button"
                onClick={() => setShowQuickClassModal(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                New Class
              </button>
            )}
            {activeClass && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-semibold ${
                    schoolConfig.globalResultsLocked || activeClass.resultsLocked
                      ? 'text-red-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {schoolConfig.globalResultsLocked || activeClass.resultsLocked
                    ? 'Result Band (Locked)'
                    : 'Result Open'}
                </span>
              </>
            )}
          </div>

          {activeClass && (
            <div className="flex flex-wrap items-center gap-2">
              {isPrincipal && (
                <button
                  type="button"
                  onClick={() =>
                    handleUpdateClass(activeClass.id, {
                      resultsLocked: !activeClass.resultsLocked,
                    })
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    activeClass.resultsLocked
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                      : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                  }`}
                >
                  {activeClass.resultsLocked ? (
                    <>
                      <Unlock className="w-3.5 h-3.5" />
                      Result Kholna
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      Result Band Karna
                    </>
                  )}
                </button>
              )}

              {computedResults.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => triggerInstantPrint('all')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Class (A4)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBulkPdf(false)}
                    disabled={exportingBulk}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {exportingBulk ? 'Exporting...' : 'All Class PDF'}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main Content */}
      <main className={`max-w-7xl mx-auto p-4 sm:p-6 ${printTarget ? 'no-print' : ''}`}>
        {loadingWorkspace ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-4">
            <div className="h-6 w-56 bg-slate-100 rounded animate-pulse" />
            <div className="h-40 w-full bg-slate-100 rounded animate-pulse" />
          </div>
        ) : activeTab === 'settings' ? (
          <AccountSettingsPanel
            staffUser={staffUser}
            schoolConfig={schoolConfig}
            classes={classes}
            isPrincipal={isPrincipal}
            onSaveSchoolConfig={handleSaveSchoolConfig}
          />
        ) : activeTab === 'principal' && isPrincipal ? (
          <PrincipalPanel
            schoolConfig={schoolConfig}
            classes={classes}
            teacherInvites={teacherInvites}
            staffUsers={staffUsers}
            onSaveSchoolConfig={handleSaveSchoolConfig}
            onCreateClass={handleCreateClass}
            onUpdateClass={handleUpdateClass}
            onDeleteClass={handleDeleteClass}
            onCreateInvite={handleCreateInvite}
            onUpdateInvite={handleUpdateInvite}
            onDeleteInvite={handleDeleteInvite}
          />
        ) : !activeClass ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
            <h2 className="text-lg font-bold text-slate-900 mb-2">No Classes Available</h2>
            <p className="text-sm text-slate-600 mb-4">
              {isPrincipal
                ? 'Create your first class to begin entering student marks.'
                : 'No classes are currently assigned to your account. Please ask the Principal to assign a class.'}
            </p>
            {isPrincipal && (
              <button
                type="button"
                onClick={() => setShowQuickClassModal(true)}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                Create Class
              </button>
            )}
          </div>
        ) : (
          <>
            {activeTab === 'marksheet' && (
              <ClassMarksheet
                schoolClass={activeClass}
                students={students}
                passingPercentage={schoolConfig.passingPercentage}
                isLocked={isClassLockedForTeacher}
                isPrincipal={isPrincipal}
                onAddStudent={handleAddStudent}
                onSaveStudents={handleSaveStudents}
                onDeleteStudent={handleDeleteStudent}
                onUpdateSubjects={handleUpdateActiveSubjects}
                onUpdateRounds={handleUpdateActiveRounds}
                onOpenStudentCard={(sid) => {
                  setSelectedStudentId(sid);
                  setActiveTab('cards');
                }}
                onInstantPrintStudent={(sid) => triggerInstantPrint(sid)}
                onInstantPrintAll={() => triggerInstantPrint('all')}
              />
            )}

            {activeTab === 'cards' && (
              <ResultCardPreview
                schoolConfig={schoolConfig}
                schoolClass={activeClass}
                students={students}
                selectedStudentId={selectedStudentId}
                onSelectStudentId={setSelectedStudentId}
              />
            )}

            {activeTab === 'analytics' && (
              <AnalyticsLists
                schoolConfig={schoolConfig}
                schoolClass={activeClass}
                results={computedResults}
                onOpenStudentCard={(sid) => {
                  setSelectedStudentId(sid);
                  setActiveTab('cards');
                }}
              />
            )}
          </>
        )}
      </main>

      {/* Quick Class Creation Modal */}
      {showQuickClassModal && isPrincipal && (
        <QuickClassModal
          existingClasses={classes}
          currentClass={activeClass}
          onClose={() => setShowQuickClassModal(false)}
          onCreateClass={handleCreateClass}
        />
      )}

      {/* Interactive Print Sheet Overlay + Native Print Portal */}
      {printTarget && activeClass && instantPrintResults.length > 0 && (
        <div className="fixed inset-0 z-50 bg-slate-900/75 overflow-y-auto print:static print:bg-white print:overflow-visible">
          {/* Print Control Header (Hidden on paper) */}
          <div className="no-print sticky top-0 z-10 bg-white border-b border-slate-200 px-6 py-3 shadow-sm">
            <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  A4 Print Preview · {instantPrintResults.length} Result Card
                  {instantPrintResults.length > 1 ? 's' : ''}
                </h3>
                {isInIframe && (
                  <p className="text-[11px] text-amber-700">
                    Agar preview window mein Print dialog na khule to "Save / Print PDF" dabaein ya app ko naye browser tab mein kholein.
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
                >
                  <Printer className="w-4 h-4" />
                  Print Now
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (instantPrintResults.length === 1) {
                      await downloadSingleStudentPdf(
                        schoolConfig,
                        activeClass,
                        instantPrintResults[0],
                        true
                      );
                    } else {
                      await downloadClassBulkPdf(
                        schoolConfig,
                        activeClass,
                        instantPrintResults,
                        true
                      );
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                >
                  <Download className="w-4 h-4" />
                  Save / Print PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPrintTarget(null)}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg"
                >
                  <X className="w-4 h-4" />
                  Close
                </button>
              </div>
            </div>
          </div>

          <div className="p-4 sm:p-8 print:p-0">
            {instantPrintResults.map((res) => (
              <SingleResultCardSheet
                key={res.student.id}
                schoolConfig={schoolConfig}
                schoolClass={activeClass}
                result={res}
                pageBreak={instantPrintResults.length > 1}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
