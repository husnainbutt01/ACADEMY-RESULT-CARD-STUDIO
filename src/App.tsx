import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Lock,
  LogOut,
  Plus,
  Printer,
  Unlock,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AccountActivitiesPanel } from './components/AccountActivitiesPanel';
import { AccountSettingsPanel } from './components/AccountSettingsPanel';
import { AIRegisterScanner } from './components/AIRegisterScanner';
import { AnalyticsLists } from './components/AnalyticsLists';
import { AuthGate } from './components/AuthGate';
import { ClassMarksheet } from './components/ClassMarksheet';
import { DashboardHome, type DashboardCardAction } from './components/DashboardHome';
import { HiddenAdminPanel } from './components/HiddenAdminPanel';
import { PrincipalPanel } from './components/PrincipalPanel';
import { OfflineIndicator, PWAInstallButton } from './components/PWAStatus';
import { QuickClassModal } from './components/QuickClassModal';
import { ResultCardPreview, SingleResultCardSheet } from './components/ResultCardPreview';
import { SavedResultsPanel } from './components/SavedResultsPanel';
import { SelectClassPage } from './components/SelectClassPage';
import { DEFAULT_CREST_PATH, DEFAULT_SCHOOL_CONFIG, auth } from './firebase';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  addStudent,
  addStudentsBatch,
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
  isStaffAccountDeactivated,
  isStaffAccountExpired,
  saveSchoolConfig,
  saveStudentsBatch,
  syncStaffUser,
  updateClass,
  updateTeacherInvite,
  upsertStudentsForScanBatch,
} from './services/schoolService';
import type {
  ActivityCategory,
  ActivityItem,
  RoundConfig,
  SchoolClass,
  SchoolConfig,
  StaffUser,
  StudentRecord,
  SubjectConfig,
  TeacherInvite,
} from './types/school';
import { computeClassResults } from './utils/calculations';
import {
  appendActivity,
  cacheAllStudentsMap,
  cacheClasses,
  cacheLastSignedInUser,
  cacheSchoolConfig,
  cacheStaffUsers,
  cacheStudentsForClass,
  cacheTeacherInvites,
  clearActivities,
  clearOfflineCache,
  deleteCachedClass,
  enqueuePendingOp,
  loadActivities,
  loadAllCachedStudentsMap,
  loadCachedClasses,
  loadCachedSchoolConfig,
  loadCachedStaffUsers,
  loadCachedStudentsForClass,
  loadCachedTeacherInvites,
  loadLastSignedInUser,
  loadPendingOps,
  markLastSyncedNow,
  savePendingOps,
} from './utils/offlineStore';
import { downloadClassBulkPdf, downloadSingleStudentPdf } from './utils/pdfExport';
import { sanitizeLogoUrl } from './utils/sanitize';

type WorkspaceTab =
  | 'dashboard'
  | 'select-class'
  | 'marksheet'
  | 'method2'
  | 'saved'
  | 'cards'
  | 'analytics'
  | 'principal'
  | 'activities'
  | 'settings'
  | 'admin-hidden';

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
  const isOnline = useOnlineStatus();
  const [authReady, setAuthReady] = useState(false);
  const [staffUser, setStaffUser] = useState<StaffUser | null>(null);
  const [offlineModeActive, setOfflineModeActive] = useState(false);

  const [schoolConfig, setSchoolConfig] = useState<SchoolConfig>(
    () => loadCachedSchoolConfig() || { ...DEFAULT_SCHOOL_CONFIG }
  );
  const [classes, setClasses] = useState<SchoolClass[]>(() => sortSchoolClasses(loadCachedClasses()));
  const [studentsByClass, setStudentsByClass] = useState<Record<string, StudentRecord[]>>(() =>
    loadAllCachedStudentsMap()
  );
  const [activeClassId, setActiveClassId] = useState<string>(
    () => sortSchoolClasses(loadCachedClasses())[0]?.id || ''
  );
  const [teacherInvites, setTeacherInvites] = useState<TeacherInvite[]>(() =>
    loadCachedTeacherInvites()
  );
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>(() => loadCachedStaffUsers());
  const [activities, setActivities] = useState<ActivityItem[]>(() => loadActivities());
  const [pendingCount, setPendingCount] = useState<number>(() => loadPendingOps().length);
  const [syncing, setSyncing] = useState(false);

  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('dashboard');
  const [principalInitialTab, setPrincipalInitialTab] = useState<'branding' | 'classes' | 'teachers'>(
    'teachers'
  );
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [exportingBulk, setExportingBulk] = useState(false);
  const [printState, setPrintState] = useState<{
    classId: string;
    target: 'all' | string;
  } | null>(null);
  const [showQuickClassModal, setShowQuickClassModal] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const logoTapRef = useRef(0);
  const logoTapTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 4000);
  }, []);

  // Secret triggers for Hidden Admin Panel: #admin, #admin-panel, or /admin
  useEffect(() => {
    const checkRoute = () => {
      const h = window.location.hash.toLowerCase();
      const p = window.location.pathname.toLowerCase();
      if (h === '#admin-panel' || h === '#admin' || p === '/admin') {
        setActiveTab('admin-hidden');
      }
    };
    checkRoute();
    window.addEventListener('hashchange', checkRoute);
    return () => window.removeEventListener('hashchange', checkRoute);
  }, []);

  // Keyboard shortcut (Ctrl + Shift + A / Cmd + Shift + A) for Principals
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.key.toLowerCase() !== 'a') return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (staffUser?.role !== 'principal') return;
      e.preventDefault();
      setActiveTab('admin-hidden');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [staffUser?.role]);

  const handleHeaderBrandTap = () => {
    logoTapRef.current += 1;
    if (logoTapTimerRef.current) {
      window.clearTimeout(logoTapTimerRef.current);
    }
    if (logoTapRef.current >= 5) {
      logoTapRef.current = 0;
      window.location.hash = '#admin-panel';
      setActiveTab('admin-hidden');
      return;
    }
    logoTapTimerRef.current = window.setTimeout(() => {
      logoTapRef.current = 0;
    }, 2200);
    setActiveTab('dashboard');
  };

  const cachedLastUser = useMemo(() => loadLastSignedInUser(), [authReady, staffUser]);

  const students = useMemo(
    () => (activeClassId ? studentsByClass[activeClassId] || [] : []),
    [activeClassId, studentsByClass]
  );

  const logAction = useCallback(
    (category: ActivityCategory, title: string, detail: string, offline = false) => {
      const actor = staffUser?.displayName || staffUser?.email || 'Staff';
      const updated = appendActivity(category, title, detail, actor, offline);
      setActivities(updated);
    },
    [staffUser]
  );

  const hydrateFromCache = useCallback(() => {
    const cachedCfg = loadCachedSchoolConfig();
    if (cachedCfg) setSchoolConfig(cachedCfg);
    const cachedCls = sortSchoolClasses(loadCachedClasses());
    setClasses(cachedCls);
    setActiveClassId((prev) => (cachedCls.some((c) => c.id === prev) ? prev : cachedCls[0]?.id || ''));
    setStudentsByClass(loadAllCachedStudentsMap());
    setTeacherInvites(loadCachedTeacherInvites());
    setStaffUsers(loadCachedStaffUsers());
    setActivities(loadActivities());
    setPendingCount(loadPendingOps().length);
  }, []);

  const loadWorkspaceData = useCallback(
    async (user: StaffUser) => {
      if (
        user.role === 'pending' ||
        isStaffAccountDeactivated(user) ||
        isStaffAccountExpired(user)
      ) {
        return;
      }
      if (!navigator.onLine) {
        hydrateFromCache();
        return;
      }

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
        cacheSchoolConfig(cfg);
        setClasses(sortedClasses);
        cacheClasses(sortedClasses);

        const firstId = sortedClasses[0]?.id || '';
        setActiveClassId((prev) => (sortedClasses.some((c) => c.id === prev) ? prev : firstId));

        // Pre-fetch students for accessible classes so Saved Results count & offline cache stay complete
        const studentEntries = await Promise.all(
          sortedClasses.map(async (cls) => {
            try {
              const list = await fetchStudents(cls.id);
              return [cls.id, list] as const;
            } catch {
              return [cls.id, loadCachedStudentsForClass(cls.id)] as const;
            }
          })
        );
        const map: Record<string, StudentRecord[]> = {};
        for (const [cid, list] of studentEntries) {
          map[cid] = list;
        }
        setStudentsByClass(map);
        cacheAllStudentsMap(map);

        if (user.role === 'principal') {
          const [invites, users] = await Promise.all([
            fetchTeacherInvites(),
            fetchAllStaffUsers(),
          ]);
          setTeacherInvites(invites);
          cacheTeacherInvites(invites);
          setStaffUsers(users);
          cacheStaffUsers(users);
        }
        markLastSyncedNow();
      } catch {
        // Fallback smoothly to cached data if network drops mid-fetch
        hydrateFromCache();
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [hydrateFromCache]
  );

  // Sync any queued offline operations when online & authenticated
  const syncPendingOps = useCallback(async () => {
    if (!navigator.onLine || !auth.currentUser) return;
    const ops = loadPendingOps();
    if (ops.length === 0) return;

    setSyncing(true);
    const remaining: typeof ops = [];
    let syncedCount = 0;

    for (const op of ops) {
      try {
        if (op.type === 'saveConfig') {
          await saveSchoolConfig(op.payload as Omit<SchoolConfig, 'updatedAt'>);
        } else if (op.type === 'updateClass') {
          const p = op.payload as {
            classId: string;
            updates: Partial<
              Pick<
                SchoolClass,
                'name' | 'section' | 'examTitle' | 'passingPercentage' | 'resultsLocked' | 'subjects' | 'rounds'
              >
            >;
          };
          await updateClass(p.classId, p.updates);
        } else if (op.type === 'deleteClass') {
          const p = op.payload as { classId: string };
          await deleteClass(p.classId);
        } else if (op.type === 'saveStudents') {
          const p = op.payload as { classId: string; students: StudentRecord[] };
          await saveStudentsBatch(p.classId, p.students);
        } else if (op.type === 'addStudent') {
          const p = op.payload as {
            classId: string;
            student: Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>;
          };
          await addStudent(p.classId, p.student);
        } else if (op.type === 'deleteStudent') {
          const p = op.payload as { classId: string; studentId: string };
          await deleteStudent(p.classId, p.studentId);
        }
        syncedCount += 1;
      } catch {
        remaining.push(op);
      }
    }

    savePendingOps(remaining);
    setPendingCount(remaining.length);
    setSyncing(false);

    if (syncedCount > 0) {
      markLastSyncedNow();
      logAction(
        'offline',
        'Offline Changes Synced',
        `${syncedCount} pending update${syncedCount > 1 ? 's' : ''} cloud par sync ho gayi.`,
        false
      );
      if (staffUser && staffUser.role !== 'pending') {
        await loadWorkspaceData(staffUser);
      }
    }
  }, [loadWorkspaceData, logAction, staffUser]);

  // Auto-sync when connectivity returns
  useEffect(() => {
    if (isOnline && auth.currentUser && pendingCount > 0 && !syncing) {
      syncPendingOps();
    }
  }, [isOnline, pendingCount, syncing, syncPendingOps]);

  const refreshCurrentUser = useCallback(async () => {
    const fbUser = auth.currentUser;
    if (!fbUser) {
      setStaffUser(null);
      return;
    }
    const synced = await syncStaffUser(fbUser);
    setStaffUser(synced);
    cacheLastSignedInUser(synced);
    if (synced.role !== 'pending') {
      setOfflineModeActive(false);
      await loadWorkspaceData(synced);
    }
  }, [loadWorkspaceData]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        if (!offlineModeActive) {
          setStaffUser(null);
        }
        setAuthReady(true);
        return;
      }
      try {
        if (!navigator.onLine) {
          const cached = loadLastSignedInUser();
          if (cached) {
            setStaffUser(cached);
            hydrateFromCache();
            setAuthReady(true);
            return;
          }
        }
        const synced = await syncStaffUser(fbUser);
        setStaffUser(synced);
        cacheLastSignedInUser(synced);
        setOfflineModeActive(false);
        if (synced.role !== 'pending') {
          await loadWorkspaceData(synced);
        }
      } catch {
        const cached = loadLastSignedInUser();
        if (cached) {
          setStaffUser(cached);
          hydrateFromCache();
        }
      } finally {
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, [hydrateFromCache, loadWorkspaceData, offlineModeActive]);

  // Ensure selected student stays valid when active class changes
  useEffect(() => {
    if (!activeClassId) {
      setSelectedStudentId(null);
      return;
    }
    const list = studentsByClass[activeClassId] || [];
    setSelectedStudentId((prev) => (list.some((s) => s.id === prev) ? prev : list[0]?.id || null));
  }, [activeClassId, studentsByClass]);

  const activeClass = useMemo(
    () => classes.find((c) => c.id === activeClassId) || null,
    [classes, activeClassId]
  );

  const computedResults = useMemo(() => {
    if (!activeClass) return [];
    return computeClassResults(activeClass, students, schoolConfig.passingPercentage);
  }, [activeClass, students, schoolConfig.passingPercentage]);

  const totalSavedResults = useMemo(() => {
    return Object.values(studentsByClass).reduce((sum, list) => sum + list.length, 0);
  }, [studentsByClass]);

  const isPrincipal = staffUser?.role === 'principal';
  const subUsersCount = isPrincipal ? teacherInvites.length : 1;

  const isClassLockedForTeacher = Boolean(
    !isPrincipal && (schoolConfig.globalResultsLocked || activeClass?.resultsLocked)
  );

  const handleContinueOffline = () => {
    hydrateFromCache();
    const cached = loadLastSignedInUser();
    const fallbackUser: StaffUser = cached || {
      uid: 'offline_local_user',
      email: 'offline@local.device',
      displayName: 'Offline Staff',
      role: 'teacher',
      assignedClassIds: [],
    };
    setStaffUser(fallbackUser);
    setOfflineModeActive(true);
    setActiveTab('dashboard');
    logAction('offline', 'Offline Mode Opened', 'Saved device cache ke sath offline mode khola gaya.', true);
  };

  // Instant Print helper
  const triggerInstantPrint = (classId: string, target: 'all' | string) => {
    const cls = classes.find((c) => c.id === classId);
    const list = studentsByClass[classId] || [];
    if (!cls || list.length === 0) return;

    flushSync(() => {
      setPrintState({ classId, target });
    });

    logAction(
      'result',
      target === 'all' ? 'Printed Class Result Cards' : 'Printed Student Result Card',
      `Class ${cls.name}${cls.section ? ` (${cls.section})` : ''}`,
      !isOnline || offlineModeActive
    );

    window.setTimeout(() => {
      try {
        window.print();
      } catch {
        // Overlay remains interactive for Save / Print PDF fallback
      }
    }, 80);
  };

  const canUseCloud = isOnline && !offlineModeActive && Boolean(auth.currentUser);

  const assertPrincipalAccess = (actionLabel: string): boolean => {
    if (isPrincipal) return true;
    showToast(`Access denied: Sirf Principal ${actionLabel} kar sakte hain.`);
    return false;
  };

  const assertCanMutateClass = (classId: string, allowLocked = false): boolean => {
    if (isPrincipal) return true;
    if (!staffUser || staffUser.role !== 'teacher') {
      showToast('Access denied: Is action ke liye permission nahi hai.');
      return false;
    }
    if (!staffUser.assignedClassIds.includes(classId)) {
      showToast('Access denied: Ye class aap ko assigned nahi hai.');
      return false;
    }
    if (!allowLocked) {
      const targetCls = classes.find((c) => c.id === classId);
      if (schoolConfig.globalResultsLocked) {
        showToast('Locked: Master Lock ON hai — editing band hai.');
        return false;
      }
      if (targetCls?.resultsLocked) {
        showToast(`Locked: Class ${targetCls.name} locked hai.`);
        return false;
      }
    }
    return true;
  };

  // Handlers with offline-first persistence + role/lock enforcement
  const handleSaveSchoolConfig = async (cfg: Omit<SchoolConfig, 'updatedAt'>) => {
    if (!assertPrincipalAccess('school settings update')) return;
    const safeCfg: Omit<SchoolConfig, 'updatedAt'> = {
      ...cfg,
      logoDataUrl: sanitizeLogoUrl(cfg.logoDataUrl, 80000),
    };
    const nextCfg: SchoolConfig = { ...safeCfg };
    setSchoolConfig(nextCfg);
    cacheSchoolConfig(nextCfg);

    if (canUseCloud) {
      await saveSchoolConfig(safeCfg);
      markLastSyncedNow();
      logAction('settings', 'Updated School Settings', `Updated branding for ${safeCfg.schoolName}`);
    } else {
      const q = enqueuePendingOp('saveConfig', safeCfg);
      setPendingCount(q.length);
      logAction(
        'settings',
        'Updated School Settings',
        `Saved offline for ${safeCfg.schoolName}`,
        true
      );
    }
  };

  const handleCreateClass = async (
    cls: Omit<SchoolClass, 'id' | 'classKey' | 'createdAt' | 'updatedAt'>
  ): Promise<SchoolClass> => {
    if (!isPrincipal) {
      showToast('Access denied: Sirf Principal new class bana sakte hain.');
      throw new Error('Unauthorized: Only Principal can create classes.');
    }
    if (canUseCloud) {
      const created = await createClass(cls);
      const next = sortSchoolClasses([...classes, created]);
      setClasses(next);
      cacheClasses(next);
      setStudentsByClass((prev) => {
        const updated = { ...prev, [created.id]: [] };
        cacheAllStudentsMap(updated);
        return updated;
      });
      setActiveClassId(created.id);
      markLastSyncedNow();
      logAction('class', 'Created New Class', `Class ${created.name} ${created.section || ''}`);
      return created;
    } else {
      const localId = `class_local_${Date.now().toString(36)}`;
      const localClass: SchoolClass = {
        ...cls,
        id: localId,
        classKey: localId,
      };
      const next = sortSchoolClasses([...classes, localClass]);
      setClasses(next);
      cacheClasses(next);
      setStudentsByClass((prev) => {
        const updated = { ...prev, [localId]: [] };
        cacheAllStudentsMap(updated);
        return updated;
      });
      setActiveClassId(localId);
      logAction(
        'class',
        'Created Class Offline',
        `Class ${localClass.name} device cache mein save hui.`,
        true
      );
      return localClass;
    }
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
    if (!assertCanMutateClass(classId)) return;

    // Teachers may only modify subjects and rounds on unlocked assigned classes
    const safeUpdates = isPrincipal
      ? updates
      : {
          ...(updates.subjects !== undefined ? { subjects: updates.subjects } : {}),
          ...(updates.rounds !== undefined ? { rounds: updates.rounds } : {}),
        };
    if (Object.keys(safeUpdates).length === 0) return;

    const targetCls = classes.find((c) => c.id === classId);
    const next = sortSchoolClasses(
      classes.map((c) => (c.id === classId ? { ...c, ...safeUpdates } : c))
    );
    setClasses(next);
    cacheClasses(next);

    if (canUseCloud) {
      await updateClass(classId, safeUpdates);
      markLastSyncedNow();
    } else {
      const q = enqueuePendingOp('updateClass', { classId, updates: safeUpdates });
      setPendingCount(q.length);
    }

    if (typeof safeUpdates.resultsLocked === 'boolean') {
      logAction(
        'result',
        safeUpdates.resultsLocked ? 'Result Locked (Band)' : 'Result Unlocked (Open)',
        `Class ${targetCls?.name || classId}`,
        !canUseCloud
      );
    } else if (safeUpdates.rounds) {
      logAction(
        'class',
        'Updated Assessment Rounds',
        `Class ${targetCls?.name || classId} · ${safeUpdates.rounds.length} rounds`,
        !canUseCloud
      );
    } else if (safeUpdates.subjects) {
      logAction(
        'class',
        'Updated Subjects',
        `Class ${targetCls?.name || classId} · ${safeUpdates.subjects.length} subjects`,
        !canUseCloud
      );
    }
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
    if (!assertPrincipalAccess('class delete')) return;
    const targetCls = classes.find((c) => c.id === classId);
    const remaining = classes.filter((c) => c.id !== classId);
    setClasses(remaining);
    deleteCachedClass(classId);
    setStudentsByClass((prev) => {
      const copy = { ...prev };
      delete copy[classId];
      return copy;
    });
    if (activeClassId === classId) {
      setActiveClassId(remaining[0]?.id || '');
    }

    if (canUseCloud) {
      await deleteClass(classId);
      markLastSyncedNow();
    } else {
      const q = enqueuePendingOp('deleteClass', { classId });
      setPendingCount(q.length);
    }

    logAction('class', 'Deleted Class', `Class ${targetCls?.name || classId}`, !canUseCloud);
  };

  const handleAddStudent = async (
    studentData: Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>
  ) => {
    if (!activeClassId || !assertCanMutateClass(activeClassId)) return;
    const clsName = activeClass?.name || activeClassId;

    if (canUseCloud) {
      const created = await addStudent(activeClassId, studentData);
      setStudentsByClass((prev) => {
        const nextList = [...(prev[activeClassId] || []), created].sort((a, b) =>
          a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
        );
        cacheStudentsForClass(activeClassId, nextList);
        return { ...prev, [activeClassId]: nextList };
      });
      markLastSyncedNow();
    } else {
      const localStu: StudentRecord = {
        ...studentData,
        id: `stu_local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        classId: activeClassId,
      };
      setStudentsByClass((prev) => {
        const nextList = [...(prev[activeClassId] || []), localStu].sort((a, b) =>
          a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
        );
        cacheStudentsForClass(activeClassId, nextList);
        return { ...prev, [activeClassId]: nextList };
      });
      const q = enqueuePendingOp('addStudent', { classId: activeClassId, student: studentData });
      setPendingCount(q.length);
    }

    logAction(
      'marks',
      'Added Student',
      `${studentData.name} (Roll ${studentData.rollNo}) in Class ${clsName}`,
      !canUseCloud
    );
  };

  const handleAddStudentsBatch = async (
    studentsList: Array<Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>>
  ) => {
    if (!activeClassId || studentsList.length === 0 || !assertCanMutateClass(activeClassId)) return;
    const clsName = activeClass?.name || activeClassId;

    if (canUseCloud) {
      const created = await addStudentsBatch(activeClassId, studentsList);
      setStudentsByClass((prev) => {
        const nextList = [...(prev[activeClassId] || []), ...created].sort((a, b) =>
          a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
        );
        cacheStudentsForClass(activeClassId, nextList);
        return { ...prev, [activeClassId]: nextList };
      });
      markLastSyncedNow();
    } else {
      const stamp = Date.now().toString(36);
      const localCreated: StudentRecord[] = studentsList.map((studentData, idx) => ({
        ...studentData,
        id: `stu_local_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        classId: activeClassId,
      }));
      setStudentsByClass((prev) => {
        const nextList = [...(prev[activeClassId] || []), ...localCreated].sort((a, b) =>
          a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
        );
        cacheStudentsForClass(activeClassId, nextList);
        return { ...prev, [activeClassId]: nextList };
      });
      for (const s of studentsList) {
        enqueuePendingOp('addStudent', { classId: activeClassId, student: s });
      }
      setPendingCount(loadPendingOps().length);
    }

    logAction(
      'marks',
      'Bulk Imported Students',
      `${studentsList.length} students imported in Class ${clsName}`,
      !canUseCloud
    );
  };

  const handleSaveStudents = async (updatedSubset: StudentRecord[]) => {
    if (!activeClassId || !assertCanMutateClass(activeClassId)) return;
    const updatedMap = new Map(updatedSubset.map((s) => [s.id, s]));
    setStudentsByClass((prev) => {
      const nextList = (prev[activeClassId] || [])
        .map((s) => updatedMap.get(s.id) || s)
        .sort((a, b) => a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true }));
      cacheStudentsForClass(activeClassId, nextList);
      return { ...prev, [activeClassId]: nextList };
    });

    if (canUseCloud) {
      await saveStudentsBatch(activeClassId, updatedSubset);
      markLastSyncedNow();
    } else {
      const q = enqueuePendingOp('saveStudents', {
        classId: activeClassId,
        students: updatedSubset,
      });
      setPendingCount(q.length);
    }

    logAction(
      'marks',
      'Saved Class Marks',
      `${updatedSubset.length} student record${updatedSubset.length > 1 ? 's' : ''} updated in Class ${activeClass?.name || activeClassId}`,
      !canUseCloud
    );
  };

  const handleSaveScannedBatch = async (
    classId: string,
    roundLabel: string,
    items: Array<{
      existingId?: string;
      student: Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>;
    }>
  ) => {
    if (items.length === 0) return;
    if (!assertCanMutateClass(classId)) {
      throw new Error('Unauthorized or class is locked.');
    }
    const targetCls = classes.find((c) => c.id === classId);
    const clsName = targetCls?.name || classId;

    if (canUseCloud) {
      const saved = await upsertStudentsForScanBatch(classId, items);
      setStudentsByClass((prev) => {
        const existingList = prev[classId] || [];
        const byId = new Map(existingList.map((s) => [s.id, s]));
        for (const row of saved) {
          byId.set(row.id, row);
        }
        const merged = Array.from(byId.values()).sort((a, b) =>
          a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
        );
        cacheStudentsForClass(classId, merged);
        return { ...prev, [classId]: merged };
      });
      markLastSyncedNow();
    } else {
      const stamp = Date.now().toString(36);
      const localRows: StudentRecord[] = items.map((entry, idx) => ({
        ...entry.student,
        id: entry.existingId || `stu_local_${stamp}_${idx}`,
        classId,
      }));
      setStudentsByClass((prev) => {
        const existingList = prev[classId] || [];
        const byId = new Map(existingList.map((s) => [s.id, s]));
        for (const row of localRows) {
          byId.set(row.id, row);
        }
        const merged = Array.from(byId.values()).sort((a, b) =>
          a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
        );
        cacheStudentsForClass(classId, merged);
        return { ...prev, [classId]: merged };
      });
      const existingToSave = localRows.filter((r) => items.some((i) => i.existingId === r.id));
      const newToAdd = items.filter((i) => !i.existingId);
      if (existingToSave.length > 0) {
        enqueuePendingOp('saveStudents', { classId, students: existingToSave });
      }
      for (const n of newToAdd) {
        enqueuePendingOp('addStudent', { classId, student: n.student });
      }
      setPendingCount(loadPendingOps().length);
    }

    logAction(
      'marks',
      'AI Register Scan Saved',
      `${items.length} students saved to Class ${clsName} (${roundLabel})`,
      !canUseCloud
    );
    showToast(`${items.length} students saved to Class ${clsName} (${roundLabel})!`);
  };

  const handleDeleteStudent = async (studentId: string) => {
    if (!activeClassId || !assertCanMutateClass(activeClassId)) return;
    const stu = (studentsByClass[activeClassId] || []).find((s) => s.id === studentId);
    setStudentsByClass((prev) => {
      const nextList = (prev[activeClassId] || []).filter((s) => s.id !== studentId);
      cacheStudentsForClass(activeClassId, nextList);
      return { ...prev, [activeClassId]: nextList };
    });

    if (canUseCloud) {
      await deleteStudent(activeClassId, studentId);
      markLastSyncedNow();
    } else {
      const q = enqueuePendingOp('deleteStudent', { classId: activeClassId, studentId });
      setPendingCount(q.length);
    }

    logAction(
      'marks',
      'Removed Student',
      `${stu?.name || studentId} from Class ${activeClass?.name || activeClassId}`,
      !canUseCloud
    );
  };

  const handleCreateInvite = async (
    email: string,
    teacherName: string,
    assignedClassIds: string[]
  ) => {
    if (!assertPrincipalAccess('teacher invite create')) return;
    const created = await createTeacherInvite(email, teacherName, assignedClassIds);
    const next = [...teacherInvites, created];
    setTeacherInvites(next);
    cacheTeacherInvites(next);
    logAction('user', 'Created Sub User Account', `${teacherName} (${email})`);
  };

  const handleUpdateInvite = async (
    inviteId: string,
    updates: Partial<Pick<TeacherInvite, 'email' | 'teacherName' | 'assignedClassIds' | 'active'>>
  ) => {
    if (!assertPrincipalAccess('teacher invite update')) return;
    await updateTeacherInvite(inviteId, updates);
    const next = teacherInvites.map((inv) => (inv.id === inviteId ? { ...inv, ...updates } : inv));
    setTeacherInvites(next);
    cacheTeacherInvites(next);
    logAction('user', 'Updated Sub User Access', `Updated permissions for ${inviteId}`);
  };

  const handleDeleteInvite = async (inviteId: string) => {
    if (!assertPrincipalAccess('teacher invite delete')) return;
    const target = teacherInvites.find((i) => i.id === inviteId);
    await deleteTeacherInvite(inviteId);
    const next = teacherInvites.filter((inv) => inv.id !== inviteId);
    setTeacherInvites(next);
    cacheTeacherInvites(next);
    logAction('user', 'Removed Sub User', target?.teacherName || inviteId);
  };

  const handleBulkPdf = async (classId: string, autoPrint = false) => {
    const cls = classes.find((c) => c.id === classId);
    const list = studentsByClass[classId] || [];
    if (!cls || list.length === 0) return;
    const computed = computeClassResults(cls, list, schoolConfig.passingPercentage);
    setExportingBulk(true);
    try {
      await downloadClassBulkPdf(schoolConfig, cls, computed, autoPrint);
      logAction(
        'result',
        'Exported Class Bulk PDF',
        `Class ${cls.name}${cls.section ? ` (${cls.section})` : ''} · ${computed.length} cards`,
        !canUseCloud
      );
    } finally {
      setExportingBulk(false);
    }
  };

  const handleDashboardNavigate = (action: DashboardCardAction) => {
    if (action === 'method1') {
      setActiveTab('select-class');
    } else if (action === 'method2') {
      setActiveTab('method2');
    } else if (action === 'saved') {
      setActiveTab('saved');
    } else if (action === 'subusers') {
      setPrincipalInitialTab('teachers');
      setActiveTab('principal');
    } else if (action === 'activities') {
      setActiveTab('activities');
    } else if (action === 'settings') {
      setActiveTab('settings');
    }
  };

  const handleSignOutOrExit = async () => {
    clearOfflineCache();
    const h = window.location.hash.toLowerCase();
    const p = window.location.pathname.toLowerCase();
    if (h === '#admin-panel' || h === '#admin' || p === '/admin') {
      window.history.replaceState(null, '', (p === '/admin' ? '/' : window.location.pathname) + window.location.search);
    }
    if (offlineModeActive) {
      setOfflineModeActive(false);
      setStaffUser(null);
      return;
    }
    await signOut(auth);
  };

  const isAccountBlocked =
    Boolean(staffUser) &&
    (isStaffAccountDeactivated(staffUser!) || isStaffAccountExpired(staffUser!));

  if (!authReady || !staffUser || staffUser.role === 'pending' || isAccountBlocked) {
    return (
      <AuthGate
        firebaseLoading={!authReady}
        staffUser={staffUser}
        cachedUser={cachedLastUser}
        onRefreshAccess={refreshCurrentUser}
        onContinueOffline={handleContinueOffline}
      />
    );
  }

  const printClass = printState ? classes.find((c) => c.id === printState.classId) || null : null;
  const printResultsList =
    printState && printClass
      ? (() => {
          const all = computeClassResults(
            printClass,
            studentsByClass[printClass.id] || [],
            schoolConfig.passingPercentage
          );
          return printState.target === 'all'
            ? all
            : all.filter((r) => r.student.id === printState.target);
        })()
      : [];

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
  const isResultWorkspace =
    activeTab === 'marksheet' || activeTab === 'cards' || activeTab === 'analytics';

  return (
    <div className="min-h-screen bg-[#f4f6fa] text-slate-900">
      {/* Subtle cohesive top accent bar echoing the 6 dashboard cards */}
      <div
        aria-hidden="true"
        className="no-print h-1 w-full"
        style={{
          background:
            'linear-gradient(90deg, #4b8bff 0%, #39d24a 25%, #ff9d00 45%, #8b00ff 65%, #00a896 82%, #ff2e2e 100%)',
        }}
      />
      {/* Clean Top Bar */}
      <header className="no-print bg-white/95 backdrop-blur-sm border-b border-slate-200/80 px-4 sm:px-6 py-3 sticky top-0 z-30 shadow-[0_2px_12px_-6px_rgba(15,23,42,0.08)]">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4 sm:gap-8">
          {/* Brand Button -> Home Dashboard (5 quick taps opens Hidden Admin Panel) */}
          <button
            type="button"
            onClick={handleHeaderBrandTap}
            className="flex items-center gap-2.5 text-left min-w-0 shrink-0"
          >
            <img
              src={sanitizeLogoUrl(schoolConfig.logoDataUrl) || DEFAULT_CREST_PATH}
              alt="Logo"
              referrerPolicy="no-referrer"
              className="w-8 h-8 object-contain rounded-lg border border-slate-200 bg-white p-0.5 shrink-0"
            />
            <span className="text-sm sm:text-base font-extrabold tracking-tight text-slate-900 whitespace-nowrap truncate max-w-[180px] sm:max-w-[240px]">
              {schoolConfig.schoolName}
            </span>
          </button>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-5 text-xs font-semibold text-slate-600">
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'dashboard'
                  ? 'border-[#3d5af1] text-[#3d5af1]'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('select-class')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'select-class' || isResultWorkspace
                  ? 'border-[#3d5af1] text-[#3d5af1]'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Generate Result
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('saved')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'saved'
                  ? 'border-[#3d5af1] text-[#3d5af1]'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Saved Results
            </button>
            <button
              type="button"
              onClick={() => {
                setPrincipalInitialTab('teachers');
                setActiveTab('principal');
              }}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'principal'
                  ? 'border-[#3d5af1] text-[#3d5af1]'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Sub Users
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('activities')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'activities'
                  ? 'border-[#3d5af1] text-[#3d5af1]'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Activities
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'settings'
                  ? 'border-[#3d5af1] text-[#3d5af1]'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Settings
            </button>
          </nav>

          {/* Right Status + Install + Sign Out */}
          <div className="flex items-center gap-2.5 shrink-0">
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                isOnline && !offlineModeActive
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-800'
              }`}
            >
              {isOnline && !offlineModeActive ? (
                <Wifi className="w-3 h-3" />
              ) : (
                <WifiOff className="w-3 h-3" />
              )}
              {isOnline && !offlineModeActive ? 'Online' : 'Offline'}
            </span>
            <PWAInstallButton />
            <button
              type="button"
              onClick={handleSignOutOrExit}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              {offlineModeActive ? 'Exit Offline' : 'Sign Out'}
            </button>
          </div>
        </div>

        {/* Mobile Navigation Strip */}
        <div className="lg:hidden flex items-center gap-4 pt-2.5 mt-2.5 border-t border-slate-100 overflow-x-auto text-xs font-semibold text-slate-600">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className={`pb-1 border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'dashboard'
                ? 'border-[#3d5af1] text-[#3d5af1]'
                : 'border-transparent'
            }`}
          >
            Dashboard
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('select-class')}
            className={`pb-1 border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'select-class' || isResultWorkspace
                ? 'border-[#3d5af1] text-[#3d5af1]'
                : 'border-transparent'
            }`}
          >
            Generate Result
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('saved')}
            className={`pb-1 border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'saved'
                ? 'border-[#3d5af1] text-[#3d5af1]'
                : 'border-transparent'
            }`}
          >
            Saved Results
          </button>
          <button
            type="button"
            onClick={() => {
              setPrincipalInitialTab('teachers');
              setActiveTab('principal');
            }}
            className={`pb-1 border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'principal'
                ? 'border-[#3d5af1] text-[#3d5af1]'
                : 'border-transparent'
            }`}
          >
            Sub Users
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('activities')}
            className={`pb-1 border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'activities'
                ? 'border-[#3d5af1] text-[#3d5af1]'
                : 'border-transparent'
            }`}
          >
            Activities
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`pb-1 border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'settings'
                ? 'border-[#3d5af1] text-[#3d5af1]'
                : 'border-transparent'
            }`}
          >
            Settings
          </button>
        </div>
      </header>

      {/* Class Context Banner — Matching Dashboard Card 1 (Generate Result — Method 1) */}
      {isResultWorkspace && (
        <div className="no-print max-w-7xl mx-auto px-4 sm:px-6 pt-5">
          <div className="grad-method1 relative overflow-hidden rounded-2xl p-5 sm:p-6 text-white shadow-[0_12px_30px_-12px_rgba(61,90,241,0.5)]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-12 -top-12 w-56 h-56 rounded-full bg-white/10"
            />
            <div className="relative z-10 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() => setActiveTab('select-class')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-white/20 hover:bg-white/30 backdrop-blur-sm rounded-xl transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Classes
                  </button>

                  <div>
                    <h2 className="text-lg sm:text-xl font-extrabold tracking-tight leading-tight">
                      Generate Result — Method 1
                    </h2>
                    <p className="text-xs text-white/85">
                      {activeClass
                        ? `Class ${activeClass.name}${activeClass.section ? ` (${activeClass.section})` : ''} · ${
                            schoolConfig.globalResultsLocked || activeClass.resultsLocked
                              ? 'Result Band (Locked)'
                              : 'Result Open for Editing'
                          }`
                        : 'Select or create a class to start'}
                    </p>
                  </div>
                </div>

                {activeClass && (
                  <div className="flex flex-wrap items-center gap-2">
                    {classes.length > 0 && (
                      <select
                        id="class-select"
                        aria-label="Select Class"
                        value={activeClassId}
                        onChange={(e) => setActiveClassId(e.target.value)}
                        className="px-3 py-2 text-xs font-bold text-slate-900 bg-white rounded-xl focus:outline-none shadow-sm cursor-pointer"
                      >
                        {classes.map((cls) => (
                          <option key={cls.id} value={cls.id}>
                            Class {cls.name} {cls.section ? `(${cls.section})` : ''}
                          </option>
                        ))}
                      </select>
                    )}

                    {isPrincipal && (
                      <button
                        type="button"
                        onClick={() => setShowQuickClassModal(true)}
                        className="inline-flex items-center gap-1 px-3 py-2 text-xs font-bold text-white bg-white/20 hover:bg-white/30 rounded-xl transition-colors whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        New Class
                      </button>
                    )}

                    {isPrincipal && (
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateClass(activeClass.id, {
                            resultsLocked: !activeClass.resultsLocked,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-white/20 hover:bg-white/30 rounded-xl transition-colors whitespace-nowrap shrink-0"
                      >
                        {activeClass.resultsLocked ? (
                          <>
                            <Unlock className="w-3.5 h-3.5" />
                            Result Kholna
                          </>
                        ) : (
                          <>
                            <Lock className="w-3.5 h-3.5" />
                            Result Band
                          </>
                        )}
                      </button>
                    )}

                    {computedResults.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => triggerInstantPrint(activeClass.id, 'all')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#3d5af1] bg-white hover:bg-blue-50 rounded-xl shadow-sm transition-colors whitespace-nowrap shrink-0"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Print Class (A4)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBulkPdf(activeClass.id, false)}
                          disabled={exportingBulk}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-slate-900/80 hover:bg-slate-900 rounded-xl transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {exportingBulk ? 'Exporting...' : 'All Class PDF'}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Inner Workspace Sub-Tabs */}
              <div className="flex flex-wrap items-center gap-1.5 bg-white/15 backdrop-blur-sm p-1 rounded-xl w-fit text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setActiveTab('marksheet')}
                  className={`px-3.5 py-1.5 rounded-lg transition-all ${
                    activeTab === 'marksheet'
                      ? 'bg-white text-[#3d5af1] shadow-sm'
                      : 'text-white/90 hover:text-white hover:bg-white/10'
                  }`}
                >
                  Class Marksheet
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('cards')}
                  className={`px-3.5 py-1.5 rounded-lg transition-all ${
                    activeTab === 'cards'
                      ? 'bg-white text-[#3d5af1] shadow-sm'
                      : 'text-white/90 hover:text-white hover:bg-white/10'
                  }`}
                >
                  Result Cards
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('analytics')}
                  className={`px-3.5 py-1.5 rounded-lg transition-all ${
                    activeTab === 'analytics'
                      ? 'bg-white text-[#3d5af1] shadow-sm'
                      : 'text-white/90 hover:text-white hover:bg-white/10'
                  }`}
                >
                  Toppers &amp; Fail List
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main
        key={activeTab}
        className={`animate-view-in max-w-7xl mx-auto p-4 sm:p-6 ${printState ? 'no-print' : ''}`}
      >
        {loadingWorkspace ? (
          <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-6 py-8">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="h-44 rounded-2xl bg-slate-200/70 animate-pulse" />
            ))}
          </div>
        ) : activeTab === 'dashboard' ? (
          <DashboardHome
            schoolConfig={schoolConfig}
            staffUser={staffUser}
            totalSavedResults={totalSavedResults}
            subUsersCount={subUsersCount}
            onNavigate={handleDashboardNavigate}
          />
        ) : activeTab === 'select-class' ? (
          <SelectClassPage
            classes={classes}
            studentsByClass={studentsByClass}
            isPrincipal={isPrincipal}
            defaultPassingPercentage={schoolConfig.passingPercentage}
            onSelectClass={(cid) => {
              setActiveClassId(cid);
              setActiveTab('marksheet');
            }}
            onOpenNewClassModal={() => setShowQuickClassModal(true)}
            onQuickCreateClass={async (cls) => {
              await handleCreateClass(cls);
              setActiveTab('marksheet');
            }}
            onBackToDashboard={() => setActiveTab('dashboard')}
          />
        ) : activeTab === 'method2' ? (
          <AIRegisterScanner
            schoolConfig={schoolConfig}
            classes={classes}
            studentsByClass={studentsByClass}
            isPrincipal={isPrincipal}
            onBackToDashboard={() => setActiveTab('dashboard')}
            onCreateClass={handleCreateClass}
            onUpdateClassMeta={(cid, updates) => handleUpdateClass(cid, updates)}
            onSaveScannedBatch={handleSaveScannedBatch}
            onRedirectToSaved={(cid) => {
              setActiveClassId(cid);
              setActiveTab('saved');
            }}
          />
        ) : activeTab === 'saved' ? (
          <SavedResultsPanel
            schoolConfig={schoolConfig}
            classes={classes}
            studentsByClass={studentsByClass}
            onBackToDashboard={() => setActiveTab('dashboard')}
            onEditClass={(cid) => {
              setActiveClassId(cid);
              setActiveTab('marksheet');
            }}
            onViewStudentCard={(cid, sid) => {
              setActiveClassId(cid);
              setSelectedStudentId(sid);
              setActiveTab('cards');
            }}
            onPrintStudent={(cid, sid) => triggerInstantPrint(cid, sid)}
            onPrintClass={(cid) => triggerInstantPrint(cid, 'all')}
            onDownloadClassPdf={(cid) => handleBulkPdf(cid, false)}
            onViewAnalytics={(cid) => {
              setActiveClassId(cid);
              setActiveTab('analytics');
            }}
          />
        ) : activeTab === 'activities' ? (
          <AccountActivitiesPanel
            activities={activities}
            onBackToDashboard={() => setActiveTab('dashboard')}
            onClearActivities={() => {
              clearActivities();
              setActivities([]);
            }}
          />
        ) : activeTab === 'settings' ? (
          <AccountSettingsPanel
            staffUser={staffUser}
            schoolConfig={schoolConfig}
            classes={classes}
            studentsByClass={studentsByClass}
            isPrincipal={isPrincipal}
            onSaveSchoolConfig={handleSaveSchoolConfig}
            onBackToDashboard={() => setActiveTab('dashboard')}
            onBackupRestored={() => hydrateFromCache()}
            onOpenAdminPanel={() => setActiveTab('admin-hidden')}
          />
        ) : activeTab === 'admin-hidden' ? (
          <HiddenAdminPanel
            currentUser={staffUser}
            schoolConfig={schoolConfig}
            classes={classes}
            studentsByClass={studentsByClass}
            onClose={() => {
              const h = window.location.hash.toLowerCase();
              const p = window.location.pathname.toLowerCase();
              if (h === '#admin-panel' || h === '#admin' || p === '/admin') {
                window.history.replaceState(
                  null,
                  '',
                  (p === '/admin' ? '/' : window.location.pathname) + window.location.search
                );
              }
              setActiveTab('dashboard');
            }}
            onUsersUpdated={(list) => {
              setStaffUsers(list);
              cacheStaffUsers(list);
            }}
          />
        ) : activeTab === 'principal' ? (
          isPrincipal ? (
            <PrincipalPanel
              schoolConfig={schoolConfig}
              classes={classes}
              teacherInvites={teacherInvites}
              staffUsers={staffUsers}
              initialSectionTab={principalInitialTab}
              onBackToDashboard={() => setActiveTab('dashboard')}
              onSaveSchoolConfig={handleSaveSchoolConfig}
              onCreateClass={async (cls) => {
                await handleCreateClass(cls);
              }}
              onUpdateClass={handleUpdateClass}
              onDeleteClass={handleDeleteClass}
              onCreateInvite={handleCreateInvite}
              onUpdateInvite={handleUpdateInvite}
              onDeleteInvite={handleDeleteInvite}
            />
          ) : (
            <div className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
              <h2 className="text-lg font-extrabold text-slate-900">Sub Users (Principal Only)</h2>
              <p className="text-sm text-slate-600">
                Class Teacher accounts sirf apni assigned classes dekh aur edit kar sakte hain. Naye sub-user accounts banane ke liye Principal login darkar hai.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                Back to Dashboard
              </button>
            </div>
          )
        ) : !activeClass ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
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
                onAddStudentsBatch={handleAddStudentsBatch}
                onSaveStudents={handleSaveStudents}
                onDeleteStudent={handleDeleteStudent}
                onUpdateSubjects={handleUpdateActiveSubjects}
                onUpdateRounds={handleUpdateActiveRounds}
                onUpdateClassMeta={(updates) => handleUpdateClass(activeClass.id, updates)}
                onOpenStudentCard={(sid) => {
                  setSelectedStudentId(sid);
                  setActiveTab('cards');
                }}
                onInstantPrintStudent={(sid) => triggerInstantPrint(activeClass.id, sid)}
                onInstantPrintAll={() => triggerInstantPrint(activeClass.id, 'all')}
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

      {/* Offline Connectivity & Sync Status Banner */}
      <OfflineIndicator
        pendingCount={pendingCount}
        syncing={syncing}
        onSyncNow={canUseCloud ? syncPendingOps : undefined}
      />

      {/* Success Toast Notification */}
      {toastMsg && (
        <div
          role="status"
          className="no-print fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-slate-900 text-white text-xs sm:text-sm font-bold shadow-xl border border-emerald-500/40"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Quick Class Creation Modal */}
      {showQuickClassModal && isPrincipal && (
        <QuickClassModal
          existingClasses={classes}
          currentClass={activeClass}
          onClose={() => setShowQuickClassModal(false)}
          onCreateClass={async (cls) => {
            await handleCreateClass(cls);
          }}
        />
      )}

      {/* Interactive Print Sheet Overlay + Native Print Portal */}
      {printState && printClass && printResultsList.length > 0 && (
        <div className="fixed inset-0 z-50 bg-slate-900/75 overflow-y-auto print:static print:bg-white print:overflow-visible">
          <div className="no-print sticky top-0 z-10 bg-white border-b border-slate-200 px-6 py-3 shadow-sm">
            <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  A4 Print Preview · Class {printClass.name} · {printResultsList.length} Result Card
                  {printResultsList.length > 1 ? 's' : ''}
                </h3>
                {isInIframe && (
                  <p className="text-[11px] text-amber-700">
                    Agar preview window mein Print dialog na khule to &quot;Save / Print PDF&quot; dabaein ya app ko naye browser tab mein kholein.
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
                    if (printResultsList.length === 1) {
                      await downloadSingleStudentPdf(
                        schoolConfig,
                        printClass,
                        printResultsList[0],
                        true
                      );
                    } else {
                      await downloadClassBulkPdf(
                        schoolConfig,
                        printClass,
                        printResultsList,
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
                  onClick={() => setPrintState(null)}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg"
                >
                  <X className="w-4 h-4" />
                  Close
                </button>
              </div>
            </div>
          </div>

          <div className="p-4 sm:p-8 print:p-0">
            {printResultsList.map((res) => (
              <SingleResultCardSheet
                key={res.student.id}
                schoolConfig={schoolConfig}
                schoolClass={printClass}
                result={res}
                pageBreak={printResultsList.length > 1}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
