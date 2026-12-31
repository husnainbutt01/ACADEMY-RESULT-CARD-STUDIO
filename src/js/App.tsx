import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Lock,
  Plus,
  Printer,
  Unlock,
  Wifi,
  WifiOff,
  X,
} from './components/Icons';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AuthGate } from './components/AuthGate';
import type { ChartTabId } from './components/ChartsHub';
import { DashboardHome, type DashboardCardAction } from './components/DashboardHome';
import { ErrorBoundary } from './components/ErrorBoundary';
import type {
  Method3SavePayload,
  Method3SaveResult,
} from './components/Method3ResultCardEditor';
import { OfflineIndicator, PWAInstallButton } from './components/PWAStatus';
import {
  DEFAULT_SCHOOL_CONFIG,
  auth,
  clearPrincipalDatabaseCache,
  isWebsiteOwnerUser,
} from './firebase';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  addStudent,
  addStudentsBatch,
  clearSessionTenantRouting,
  createClass,
  createTeacherInvite,
  deleteAllResultsForAccount,
  deleteClass,
  deleteStudent,
  deleteTeacherInvite,
  ensureDailyCloudSnapshotIfNeeded,
  ensureInitialAcademySeed,
  fetchClassesForUser,
  fetchSchoolConfig,
  fetchStaffUsersForPrincipal,
  fetchStudents,
  fetchTeacherInvites,
  getEffectivePrincipalId,
  isStaffAccountDeactivated,
  isStaffAccountExpired,
  mapStudentForTargetClass,
  moveStudentsBetweenClasses,
  provisionStaffAccountWithExpiry,
  recordAdminWarning,
  recordAuditLog,
  recordLastLoginAt,
  saveSchoolConfig,
  saveStudentsBatch,
  subscribeActiveNoticesForUser,
  subscribeClassesForUser,
  subscribeSchoolConfig,
  subscribeStudents,
  syncStaffUser,
  updateClass,
  updateStaffAccountAccess,
  updateTeacherInvite,
  upsertStudentsForScanBatch,
} from './services/schoolService';
import { getEffectivePlan } from './utils/plans';
import type {
  ActivityCategory,
  ActivityItem,
  AdminNoticeRecord,
  RoundConfig,
  SchoolClass,
  SchoolConfig,
  StaffUser,
  StudentRecord,
  SubjectConfig,
  TeacherInvite,
} from './types/school';
import { AdminNoticesBanner } from './components/AdminNoticesBanner';
import { computeClassResults, getClassRounds, getStudentRoundEntry } from './utils/calculations';
import type { VoiceMarksApplyPayload } from './components/VoiceMarksEntry';
import {
  isStudentResultQrSynced,
  publishDirectVerifiedPayload,
  publishVerifiedResultWithStatus,
  setActiveVerificationPrincipalId,
  type VerifiedResultRecord,
} from './utils/resultVerification';
import {
  appendActivity,
  cacheAllStudentsMap,
  cacheClasses,
  cacheLastSignedInUser,
  cacheOwnerUid,
  cacheSchoolConfig,
  cacheStaffUsers,
  cacheStudentsForClass,
  cacheTeacherInvites,
  clearActivities,
  clearLocalUnsyncedClass,
  clearLocalUnsyncedStudents,
  clearOfflineCache,
  clearOfflineCacheIfOwnerChanged,
  deleteCachedClass,
  enqueuePendingOp,
  loadActiveClassIdCache,
  loadActivities,
  loadAllCachedStudentsMap,
  loadCachedClasses,
  loadCachedOwnerUid,
  loadCachedSchoolConfig,
  loadCachedStaffUsers,
  loadCachedStudentsForClass,
  loadCachedTeacherInvites,
  loadLastSignedInUser,
  loadLastSyncedAt,
  loadLocalUnsyncedClassIds,
  loadLocalUnsyncedStudentIds,
  loadPendingOps,
  loadSelectedStudentIdCache,
  markLastSyncedNow,
  markLocalUnsyncedClass,
  markLocalUnsyncedStudents,
  saveActiveClassIdCache,
  savePendingOps,
  saveSelectedStudentIdCache,
} from './utils/offlineStore';

import { sanitizeLogoUrl } from './utils/sanitize';

const AccountActivitiesPanel = lazy(() =>
  import('./components/AccountActivitiesPanel').then((m) => ({ default: m.AccountActivitiesPanel }))
);
const AccountSettingsPanel = lazy(() =>
  import('./components/AccountSettingsPanel').then((m) => ({ default: m.AccountSettingsPanel }))
);
const AIRegisterScanner = lazy(() =>
  import('./components/AIRegisterScanner').then((m) => ({ default: m.AIRegisterScanner }))
);
const AnalyticsLists = lazy(() =>
  import('./components/AnalyticsLists').then((m) => ({ default: m.AnalyticsLists }))
);
const CertificateModal = lazy(() =>
  import('./components/CertificateModal').then((m) => ({ default: m.CertificateModal }))
);
const ChartsHub = lazy(() =>
  import('./components/ChartsHub').then((m) => ({ default: m.ChartsHub }))
);
const ClassMarksheet = lazy(() =>
  import('./components/ClassMarksheet').then((m) => ({ default: m.ClassMarksheet }))
);
const HiddenAdminPanel = lazy(() =>
  import('./components/HiddenAdminPanel').then((m) => ({ default: m.HiddenAdminPanel }))
);
const HomePage = lazy(() =>
  import('./components/HomePage').then((m) => ({ default: m.HomePage }))
);
const Method3ResultCardEditor = lazy(() =>
  import('./components/Method3ResultCardEditor').then((m) => ({ default: m.Method3ResultCardEditor }))
);
const PrincipalPanel = lazy(() =>
  import('./components/PrincipalPanel').then((m) => ({ default: m.PrincipalPanel }))
);
const QuickClassModal = lazy(() =>
  import('./components/QuickClassModal').then((m) => ({ default: m.QuickClassModal }))
);
const ResultCardPreview = lazy(() =>
  import('./components/ResultCardPreview').then((m) => ({ default: m.ResultCardPreview }))
);
const SingleResultCardSheet = lazy(() =>
  import('./components/ResultCardPreview').then((m) => ({ default: m.SingleResultCardSheet }))
);
const ResultVerifyPage = lazy(() =>
  import('./components/ResultVerifyPage').then((m) => ({ default: m.ResultVerifyPage }))
);
const SavedResultsPanel = lazy(() =>
  import('./components/SavedResultsPanel').then((m) => ({ default: m.SavedResultsPanel }))
);
const SelectClassPage = lazy(() =>
  import('./components/SelectClassPage').then((m) => ({ default: m.SelectClassPage }))
);
const VoiceMarksEntry = lazy(() =>
  import('./components/VoiceMarksEntry').then((m) => ({ default: m.VoiceMarksEntry }))
);

function LazyViewFallback() {
  return (
    <div className="app-shell__box--15">
      <div className="app-shell__box--16">
        <div className="rs-spinner" aria-hidden="true" />
        <p className="app-shell__text--3">Loading view...</p>
      </div>
    </div>
  );
}

type WorkspaceTab =
  | 'dashboard'
  | 'select-class'
  | 'marksheet'
  | 'method2'
  | 'method3'
  | 'method4'
  | 'saved'
  | 'charts'
  | 'cards'
  | 'analytics'
  | 'principal'
  | 'activities'
  | 'settings'
  | 'admin-hidden';

const TAB_TO_PATH: Record<WorkspaceTab, string> = {
  dashboard: '/dashboard',
  'select-class': '/classes',
  marksheet: '/marksheet',
  method2: '/scanner',
  method3: '/editor',
  method4: '/voice',
  saved: '/saved',
  charts: '/charts',
  cards: '/cards',
  analytics: '/analytics',
  principal: '/sub-users',
  activities: '/activities',
  settings: '/settings',
  'admin-hidden': '/admin',
};

const PATH_TO_TAB: Record<string, WorkspaceTab> = {
  '/': 'dashboard',
  '/login': 'dashboard',
  '/dashboard': 'dashboard',
  '/classes': 'select-class',
  '/select-class': 'select-class',
  '/marksheet': 'marksheet',
  '/scanner': 'method2',
  '/method2': 'method2',
  '/editor': 'method3',
  '/method3': 'method3',
  '/voice': 'method4',
  '/method4': 'method4',
  '/saved': 'saved',
  '/charts': 'charts',
  '/cards': 'cards',
  '/analytics': 'analytics',
  '/sub-users': 'principal',
  '/principal': 'principal',
  '/activities': 'activities',
  '/settings': 'settings',
  '/admin': 'admin-hidden',
};

function normalizePathname(raw: string): string {
  const clean = (raw || '/').split('?')[0].split('#')[0].toLowerCase().replace(/\/+$/, '');
  return clean || '/';
}

function getTabFromLocation(): WorkspaceTab {
  if (typeof window === 'undefined') return 'dashboard';
  const hash = window.location.hash.toLowerCase();
  if (hash === '#admin-panel' || hash === '#admin') return 'admin-hidden';
  const path = normalizePathname(window.location.pathname);
  return PATH_TO_TAB[path] || 'dashboard';
}

function getVerifyCodeFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const path = normalizePathname(window.location.pathname);
  const params = new URLSearchParams(window.location.search);
  const queryCode = params.get('code') || params.get('verify');
  if (path === '/verify') {
    return (queryCode || '').trim();
  }
  if (path.startsWith('/verify/')) {
    return decodeURIComponent(path.slice('/verify/'.length)).trim();
  }
  if (queryCode) {
    const trimmed = queryCode.trim();
    if (/^rs[_-][a-z0-9_-]{6,}$/i.test(trimmed)) {
      return trimmed;
    }
  }
  return null;
}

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
  const [showPublicHome, setShowPublicHome] = useState<boolean>(() =>
    typeof window !== 'undefined' ? normalizePathname(window.location.pathname) === '/home' : false
  );

  const [schoolConfig, setSchoolConfig] = useState<SchoolConfig>(() => ({
    ...DEFAULT_SCHOOL_CONFIG,
  }));
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [studentsByClass, setStudentsByClass] = useState<Record<string, StudentRecord[]>>({});
  const [activeClassId, setActiveClassId] = useState<string>(() => loadActiveClassIdCache());
  const [teacherInvites, setTeacherInvites] = useState<TeacherInvite[]>([]);
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [syncing, setSyncing] = useState(false);
  const [activeNotices, setActiveNotices] = useState<AdminNoticeRecord[]>([]);
  const blockedWarningSentRef = useRef<string | null>(null);
  const adminAttemptWarningSentRef = useRef<string | null>(null);

  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [activeTab, setActiveTabState] = useState<WorkspaceTab>(() => getTabFromLocation());
  const setActiveTab = useCallback((tab: WorkspaceTab, options?: { replace?: boolean }) => {
    setActiveTabState(tab);
    if (typeof window === 'undefined') return;
    const targetPath = TAB_TO_PATH[tab] || '/dashboard';
    const currentPath = normalizePathname(window.location.pathname);
    const shouldClearAdminHash =
      tab !== 'admin-hidden' &&
      (window.location.hash.toLowerCase() === '#admin-panel' ||
        window.location.hash.toLowerCase() === '#admin');
    if (currentPath !== targetPath || shouldClearAdminHash) {
      const nextUrl = targetPath + window.location.search;
      if (options?.replace) {
        window.history.replaceState({ tab }, '', nextUrl);
      } else {
        window.history.pushState({ tab }, '', nextUrl);
      }
    }
  }, []);
  const [principalInitialTab, setPrincipalInitialTab] = useState<'branding' | 'classes' | 'teachers'>(
    'teachers'
  );
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(() =>
    loadSelectedStudentIdCache()
  );
  const [exportingBulk, setExportingBulk] = useState(false);
  const [printState, setPrintState] = useState<{
    classId: string;
    target: 'all' | string;
  } | null>(null);
  const [certificateTarget, setCertificateTarget] = useState<{
    classId: string;
    studentId: string;
  } | null>(null);
  const [showQuickClassModal, setShowQuickClassModal] = useState(false);
  const [chartsLaunch, setChartsLaunch] = useState<{ chart: ChartTabId; classId: string }>({
    chart: 'bar',
    classId: 'all',
  });
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const logoTapRef = useRef(0);
  const logoTapTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const printTimerRef = useRef<number | null>(null);
  const lastLoadedUidRef = useRef<string | null>(null);
  const marksheetFlushRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    saveActiveClassIdCache(activeClassId);
  }, [activeClassId]);

  useEffect(() => {
    saveSelectedStudentIdCache(selectedStudentId);
  }, [selectedStudentId]);

  useEffect(() => {
    return () => {
      if (logoTapTimerRef.current) window.clearTimeout(logoTapTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (printTimerRef.current) window.clearTimeout(printTimerRef.current);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
      toastTimerRef.current = null;
    }, 4000);
  }, []);

  const isWebsiteOwner = Boolean(
    isWebsiteOwnerUser(auth.currentUser) && staffUser?.role === 'principal'
  );

  // Sync browser URL on back/forward navigation (popstate), hashchange, and auth changes
  useEffect(() => {
    const syncFromLocation = () => {
      const currentPath = normalizePathname(window.location.pathname);
      setShowPublicHome(currentPath === '/home');
      if (currentPath === '/home') {
        return;
      }
      const nextTab = getTabFromLocation();
      if (nextTab === 'admin-hidden') {
        if (isWebsiteOwnerUser(auth.currentUser) && staffUser?.role === 'principal') {
          setActiveTabState('admin-hidden');
        } else if (authReady) {
          const fallbackUrl = (staffUser && staffUser.role !== 'pending' ? '/dashboard' : '/login') + window.location.search;
          window.history.replaceState({ tab: 'dashboard' }, '', fallbackUrl);
          setActiveTabState('dashboard');
        }
        return;
      }
      setActiveTabState(nextTab);
    };
    window.addEventListener('popstate', syncFromLocation);
    window.addEventListener('hashchange', syncFromLocation);
    return () => {
      window.removeEventListener('popstate', syncFromLocation);
      window.removeEventListener('hashchange', syncFromLocation);
    };
  }, [authReady, staffUser]);

  // Keep URL aligned with auth state (keep '/' and public '/verify' QR links intact when logged out)
  useEffect(() => {
    if (!authReady || typeof window === 'undefined') return;
    if (getVerifyCodeFromLocation() !== null) return;
    const blocked =
      Boolean(staffUser) &&
      (isStaffAccountDeactivated(staffUser!) || isStaffAccountExpired(staffUser!));
    const isAuthenticated = Boolean(staffUser) && staffUser?.role !== 'pending' && !blocked;
    const currentPath = normalizePathname(window.location.pathname);

    if (currentPath === '/verify' || currentPath.startsWith('/verify/') || currentPath === '/home') {
      return;
    }

    if (!isAuthenticated) {
      if (currentPath !== '/' && currentPath !== '/login') {
        window.history.replaceState({ tab: 'login' }, '', '/login' + window.location.search);
      }
      return;
    }

    const locationTab = getTabFromLocation();
    if (locationTab === 'admin-hidden') {
      if (isWebsiteOwnerUser(auth.currentUser) && staffUser?.role === 'principal') {
        setActiveTabState('admin-hidden');
        if (currentPath !== '/admin') {
          window.history.replaceState({ tab: 'admin-hidden' }, '', '/admin' + window.location.search);
        }
      } else {
        if (staffUser && auth.currentUser && adminAttemptWarningSentRef.current !== staffUser.uid) {
          adminAttemptWarningSentRef.current = staffUser.uid;
          recordAdminWarning({
            type: 'unauthorized_admin',
            severity: 'critical',
            title: 'Unauthorized Admin Access Attempt',
            detail: `${staffUser.displayName || staffUser.email} (${staffUser.role}) tried to open /admin panel.`,
            actorUid: staffUser.uid,
            actorEmail: staffUser.email,
            actorName: staffUser.displayName || '',
            academyName: staffUser.academyName,
            principalId: getEffectivePrincipalId(staffUser) || staffUser.uid,
          });
        }
        setActiveTabState('dashboard');
        window.history.replaceState({ tab: 'dashboard' }, '', '/dashboard' + window.location.search);
      }
      return;
    }

    if (currentPath === '/' || currentPath === '/login' || !PATH_TO_TAB[currentPath]) {
      setActiveTabState('dashboard');
      window.history.replaceState({ tab: 'dashboard' }, '', '/dashboard' + window.location.search);
    } else {
      setActiveTabState((prev) => (prev !== locationTab ? locationTab : prev));
    }
  }, [authReady, staffUser]);

  // Keyboard shortcut (Ctrl + Shift + A / Cmd + Shift + A) strictly for Website Owner
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.key.toLowerCase() !== 'a') return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (!isWebsiteOwnerUser(auth.currentUser) || staffUser?.role !== 'principal') return;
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
      if (isWebsiteOwnerUser(auth.currentUser) && staffUser?.role === 'principal') {
        setActiveTab('admin-hidden');
        return;
      }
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
      if (!offlineModeActive && auth.currentUser && staffUser) {
        recordAuditLog(staffUser, { category, action: title, detail });
      }
    },
    [offlineModeActive, staffUser]
  );

  const resetWorkspaceState = useCallback(() => {
    setSchoolConfig({ ...DEFAULT_SCHOOL_CONFIG });
    setClasses([]);
    setStudentsByClass({});
    setActiveClassId('');
    setTeacherInvites([]);
    setStaffUsers([]);
    setActivities([]);
    setPendingCount(0);
    setSelectedStudentId(null);
    setPrintState(null);
    setCertificateTarget(null);
    setShowQuickClassModal(false);
    setActiveTabState('dashboard');
    clearOfflineCache();
    clearPrincipalDatabaseCache();
    clearSessionTenantRouting();
  }, []);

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
    async (user: StaffUser, options?: { forceRefresh?: boolean }) => {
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

      const tenantPrincipalId = getEffectivePrincipalId(user);
      if (!tenantPrincipalId) {
        return;
      }

      // Cache-first reads: skip Firestore fetch if this exact user synced within the last 30 minutes
      const CACHE_TTL_MS = 30 * 60 * 1000;
      const cachedOwner = loadCachedOwnerUid();
      const lastSyncIso = loadLastSyncedAt();
      const cachedCfg = loadCachedSchoolConfig();
      const cachedCls = loadCachedClasses();
      const lastSyncAge = lastSyncIso ? Date.now() - new Date(lastSyncIso).getTime() : Infinity;
      const cacheIsFresh =
        !options?.forceRefresh &&
        cachedOwner === user.uid &&
        Boolean(cachedCfg) &&
        cachedCls.length > 0 &&
        lastSyncAge >= 0 &&
        lastSyncAge < CACHE_TTL_MS &&
        loadPendingOps().length === 0;

      if (cacheIsFresh) {
        hydrateFromCache();
        return;
      }

      setLoadingWorkspace(true);
      try {
        if (user.role === 'principal' && (!cachedCfg || options?.forceRefresh)) {
          await ensureInitialAcademySeed(user);
        }

        const [cfg, clsList] = await Promise.all([
          fetchSchoolConfig(tenantPrincipalId, {
            allowLegacyOwnerFallback: isWebsiteOwnerUser(auth.currentUser),
            academyNameFallback: user.academyName,
          }),
          fetchClassesForUser(user),
        ]);
        const cachedBefore = loadCachedClasses();
        const unsyncedClassIds = loadLocalUnsyncedClassIds();
        const serverClassIds = new Set(clsList.map((c) => c.id));
        const mergedClasses = [...clsList];
        for (const cachedCls of cachedBefore) {
          if (
            !serverClassIds.has(cachedCls.id) &&
            (cachedCls.id.startsWith('class_local_') || unsyncedClassIds.has(cachedCls.id))
          ) {
            mergedClasses.push(cachedCls);
          }
        }
        const sortedClasses = sortSchoolClasses(mergedClasses);
        setSchoolConfig(cfg);
        cacheSchoolConfig(cfg);
        setClasses(sortedClasses);
        cacheClasses(sortedClasses);

        const cachedActiveId = loadActiveClassIdCache();
        const firstId = sortedClasses[0]?.id || '';
        setActiveClassId((prev) => {
          if (sortedClasses.some((c) => c.id === prev)) return prev;
          if (cachedActiveId && sortedClasses.some((c) => c.id === cachedActiveId)) {
            return cachedActiveId;
          }
          return firstId;
        });

        const unsyncedStudentIds = loadLocalUnsyncedStudentIds();
        const pendingOps = loadPendingOps();
        const pendingStudentsByClass = new Map<string, Map<string, StudentRecord>>();
        for (const op of pendingOps) {
          if (op.type === 'saveStudents') {
            const p = op.payload as { classId: string; students: StudentRecord[] };
            if (p.classId && Array.isArray(p.students)) {
              const subMap = pendingStudentsByClass.get(p.classId) || new Map<string, StudentRecord>();
              for (const ps of p.students) subMap.set(ps.id, ps);
              pendingStudentsByClass.set(p.classId, subMap);
            }
          }
        }

        // Pre-fetch students strictly scoped by principalId for each accessible class
        const studentEntries = await Promise.all(
          sortedClasses.map(async (cls) => {
            const cachedList = loadCachedStudentsForClass(cls.id);
            const cachedMap = new Map(cachedList.map((s) => [s.id, s]));
            const pendingMap = pendingStudentsByClass.get(cls.id) || new Map<string, StudentRecord>();
            try {
              const list = await fetchStudents(cls.id, cls.principalId || tenantPrincipalId);
              const srvIds = new Set(list.map((s) => s.id));
              const merged = list.map((srv) => {
                if (pendingMap.has(srv.id)) return pendingMap.get(srv.id)!;
                if (unsyncedStudentIds.has(srv.id) && cachedMap.has(srv.id)) return cachedMap.get(srv.id)!;
                return srv;
              });
              for (const localStu of cachedList) {
                if (
                  !srvIds.has(localStu.id) &&
                  (localStu.id.startsWith('stu_local_') ||
                    localStu.id.startsWith('local_') ||
                    pendingMap.has(localStu.id) ||
                    unsyncedStudentIds.has(localStu.id))
                ) {
                  merged.push(localStu);
                }
              }
              merged.sort((a, b) => a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true }));
              return [cls.id, merged] as const;
            } catch {
              return [cls.id, cachedList] as const;
            }
          })
        );
        const cachedAllMap = loadAllCachedStudentsMap();
        const map: Record<string, StudentRecord[]> = {};
        for (const [cid, list] of studentEntries) {
          map[cid] = list;
        }
        // Preserve any unsynced cached students in classes not yet in sortedClasses
        for (const [cid, list] of Object.entries(cachedAllMap)) {
          if (!map[cid] && Array.isArray(list) && list.length > 0) {
            const keep = list.filter(
              (s) =>
                s.id.startsWith('stu_local_') ||
                s.id.startsWith('local_') ||
                unsyncedStudentIds.has(s.id) ||
                Boolean(pendingStudentsByClass.get(cid)?.has(s.id))
            );
            if (keep.length > 0) map[cid] = keep;
          }
        }
        setStudentsByClass(map);
        cacheAllStudentsMap(map);

        if (user.role === 'principal') {
          const [invites, users] = await Promise.all([
            fetchTeacherInvites(user.uid),
            fetchStaffUsersForPrincipal(user.uid),
          ]);
          setTeacherInvites(invites);
          cacheTeacherInvites(invites);
          setStaffUsers(users);
          cacheStaffUsers(users);
        } else {
          setTeacherInvites([]);
          cacheTeacherInvites([]);
          setStaffUsers([]);
          cacheStaffUsers([]);
        }
        cacheOwnerUid(user.uid);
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
    if (!navigator.onLine || !auth.currentUser || !staffUser) return;
    const ops = loadPendingOps();
    if (ops.length === 0) return;

    const tenantPrincipalId = getEffectivePrincipalId(staffUser);
    if (!tenantPrincipalId) return;

    setSyncing(true);
    const remaining: typeof ops = [];
    let syncedCount = 0;

    for (const op of ops) {
      try {
        if (op.type === 'saveConfig') {
          await saveSchoolConfig(op.payload as Omit<SchoolConfig, 'updatedAt'>, staffUser.uid);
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
          await deleteClass(p.classId, staffUser.principalId || staffUser.uid, {
            academyName: schoolConfig.schoolName,
          });
        } else if (op.type === 'saveStudents') {
          const p = op.payload as { classId: string; students: StudentRecord[] };
          await saveStudentsBatch(p.classId, p.students);
        } else if (op.type === 'addStudent') {
          const p = op.payload as {
            classId: string;
            student: Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>;
          };
          await addStudent(p.classId, p.student, tenantPrincipalId);
        } else if (op.type === 'deleteStudent') {
          const p = op.payload as { classId: string; studentId: string };
          await deleteStudent(p.classId, p.studentId, staffUser.principalId || staffUser.uid, {
            academyName: schoolConfig.schoolName,
          });
        } else if (op.type === 'publishVerified') {
          const outcome = await publishDirectVerifiedPayload(op.payload as VerifiedResultRecord);
          if (!outcome.ok) {
            throw new Error(outcome.error || 'QR verification sync failed');
          }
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

  useEffect(() => {
    setActiveVerificationPrincipalId(
      staffUser ? getEffectivePrincipalId(staffUser) || staffUser.uid : ''
    );
  }, [staffUser]);

  const refreshCurrentUser = useCallback(async () => {
    const fbUser = auth.currentUser;
    if (!fbUser) {
      lastLoadedUidRef.current = null;
      setStaffUser(null);
      resetWorkspaceState();
      return;
    }
    const synced = await syncStaffUser(fbUser);
    setStaffUser(synced);
    cacheLastSignedInUser(synced);
    cacheOwnerUid(fbUser.uid);
    if (synced.role !== 'pending') {
      setOfflineModeActive(false);
      await loadWorkspaceData(synced);
    }
  }, [loadWorkspaceData, resetWorkspaceState]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        if (!offlineModeActive) {
          lastLoadedUidRef.current = null;
          setStaffUser(null);
          resetWorkspaceState();
        }
        setAuthReady(true);
        return;
      }

      // Immediately clear previous user's React state & localStorage cache on UID switch
      const uidChanged =
        (lastLoadedUidRef.current !== null && lastLoadedUidRef.current !== fbUser.uid) ||
        clearOfflineCacheIfOwnerChanged(fbUser.uid);
      if (uidChanged) {
        resetWorkspaceState();
      }
      lastLoadedUidRef.current = fbUser.uid;
      cacheOwnerUid(fbUser.uid);

      try {
        if (!navigator.onLine) {
          const cached = loadLastSignedInUser();
          if (cached && cached.uid === fbUser.uid) {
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
        setActivities(loadActivities());
        setPendingCount(loadPendingOps().length);
        if (isStaffAccountDeactivated(synced) || isStaffAccountExpired(synced)) {
          if (blockedWarningSentRef.current !== synced.uid) {
            blockedWarningSentRef.current = synced.uid;
            recordAdminWarning({
              type: 'blocked_access',
              severity: 'warning',
              title: isStaffAccountDeactivated(synced)
                ? 'Deactivated Account Login Attempt'
                : 'Expired Account Login Attempt',
              detail: `${synced.displayName || synced.email} tried to sign in while account is ${
                isStaffAccountDeactivated(synced) ? 'deactivated' : 'expired'
              }.`,
              actorUid: synced.uid,
              actorEmail: synced.email,
              actorName: synced.displayName || '',
              academyName: synced.academyName,
              principalId: getEffectivePrincipalId(synced) || synced.uid,
            });
          }
        } else {
          void recordLastLoginAt(synced);
        }
        if (synced.role !== 'pending') {
          await loadWorkspaceData(synced);
        }
      } catch {
        const cached = loadLastSignedInUser();
        if (cached && cached.uid === fbUser.uid) {
          setStaffUser(cached);
          hydrateFromCache();
        }
      } finally {
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, [hydrateFromCache, loadWorkspaceData, offlineModeActive, resetWorkspaceState]);

  // Real-time Firestore onSnapshot listeners (reads from IndexedDB immediately when offline & auto-syncs online)
  const activeAuthUid = auth.currentUser?.uid || '';
  const activeStaffUid = staffUser?.uid || '';
  const activeStaffRole = staffUser?.role || '';
  const activeTenantId = staffUser ? getEffectivePrincipalId(staffUser) : '';
  const activeStaffInactive = staffUser
    ? isStaffAccountDeactivated(staffUser) || isStaffAccountExpired(staffUser)
    : true;
  const activeAssignedKey =
    staffUser?.role === 'teacher' ? [...staffUser.assignedClassIds].sort().join('|') : '';

  // Real-time Admin Notices subscription (Global + Direct User notices with expiry filter)
  useEffect(() => {
    if (
      offlineModeActive ||
      !isOnline ||
      !auth.currentUser ||
      !staffUser ||
      staffUser.role === 'pending' ||
      activeStaffInactive
    ) {
      setActiveNotices([]);
      return;
    }
    return subscribeActiveNoticesForUser(staffUser, setActiveNotices, () => {
      // Fail quietly if offline or temporarily unavailable
    });
  }, [activeStaffInactive, isOnline, offlineModeActive, staffUser]);

  useEffect(() => {
    if (
      offlineModeActive ||
      !activeAuthUid ||
      !activeStaffUid ||
      !activeTenantId ||
      activeStaffRole === 'pending' ||
      activeStaffInactive ||
      !staffUser
    ) {
      return;
    }

    const unsubConfig = subscribeSchoolConfig(
      activeTenantId,
      (cfg) => {
        setSchoolConfig(cfg);
        cacheSchoolConfig(cfg);
      },
      undefined,
      {
        academyNameFallback: staffUser.academyName,
        databaseId: staffUser.databaseId,
      }
    );

    const unsubClasses = subscribeClassesForUser(
      staffUser,
      (clsList) => {
        const unsyncedClassIds = loadLocalUnsyncedClassIds();
        const serverClassIds = new Set(clsList.map((c) => c.id));
        const cachedClasses = loadCachedClasses();
        setClasses((prev) => {
          const mergedMap = new Map<string, SchoolClass>();
          for (const cls of clsList) {
            mergedMap.set(cls.id, cls);
          }
          for (const localCls of [...prev, ...cachedClasses]) {
            if (
              !serverClassIds.has(localCls.id) &&
              (localCls.id.startsWith('class_local_') || unsyncedClassIds.has(localCls.id))
            ) {
              mergedMap.set(localCls.id, localCls);
            }
          }
          const sorted = sortSchoolClasses(Array.from(mergedMap.values()));
          cacheClasses(sorted);
          const cachedActiveId = loadActiveClassIdCache();
          setActiveClassId((prevId) => {
            if (sorted.some((c) => c.id === prevId)) return prevId;
            if (cachedActiveId && sorted.some((c) => c.id === cachedActiveId)) {
              return cachedActiveId;
            }
            return sorted[0]?.id || '';
          });
          return sorted;
        });
      }
    );

    return () => {
      unsubConfig();
      unsubClasses();
    };
  }, [
    offlineModeActive,
    activeAuthUid,
    activeStaffUid,
    activeTenantId,
    activeStaffRole,
    activeStaffInactive,
    activeAssignedKey,
  ]);

  const subscribedClassesKey = useMemo(
    () =>
      classes
        .map((c) => `${c.id}:${c.principalId || activeTenantId}`)
        .sort()
        .join('|'),
    [classes, activeTenantId]
  );

  useEffect(() => {
    if (
      offlineModeActive ||
      !activeAuthUid ||
      !activeTenantId ||
      activeStaffRole === 'pending' ||
      activeStaffInactive ||
      !subscribedClassesKey
    ) {
      return;
    }

    const pairs = subscribedClassesKey
      .split('|')
      .filter(Boolean)
      .map((item) => {
        const sepIdx = item.indexOf(':');
        return {
          classId: item.slice(0, sepIdx),
          principalId: item.slice(sepIdx + 1) || activeTenantId,
        };
      });

    const unsubs = pairs.map(({ classId, principalId }) =>
      subscribeStudents(classId, principalId, (list) => {
        setStudentsByClass((prev) => {
          const pendingOps = loadPendingOps();
          const pendingStudentsById = new Map<string, StudentRecord>();
          for (const op of pendingOps) {
            if (op.type === 'saveStudents') {
              const p = op.payload as { classId: string; students: StudentRecord[] };
              if (p.classId === classId && Array.isArray(p.students)) {
                for (const ps of p.students) {
                  pendingStudentsById.set(ps.id, ps);
                }
              }
            }
          }
          const unsyncedIds = loadLocalUnsyncedStudentIds();
          const prevList = prev[classId] || [];
          const cachedList = loadCachedStudentsForClass(classId);
          const localById = new Map<string, StudentRecord>();
          for (const item of cachedList) localById.set(item.id, item);
          for (const item of prevList) localById.set(item.id, item);

          const serverIds = new Set(list.map((s) => s.id));
          const merged = list.map((srv) => {
            if (pendingStudentsById.has(srv.id)) return pendingStudentsById.get(srv.id)!;
            if (unsyncedIds.has(srv.id) && localById.has(srv.id)) return localById.get(srv.id)!;
            return srv;
          });
          for (const localStu of localById.values()) {
            if (
              !serverIds.has(localStu.id) &&
              (localStu.id.startsWith('stu_local_') ||
                localStu.id.startsWith('local_') ||
                pendingStudentsById.has(localStu.id) ||
                unsyncedIds.has(localStu.id))
            ) {
              merged.push(localStu);
            }
          }
          merged.sort((a, b) => a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true }));
          cacheStudentsForClass(classId, merged);
          return { ...prev, [classId]: merged };
        });
      })
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [
    offlineModeActive,
    activeAuthUid,
    activeTenantId,
    activeStaffRole,
    activeStaffInactive,
    subscribedClassesKey,
  ]);

  // Ensure selected student stays valid when active class or student list changes
  useEffect(() => {
    if (!activeClassId) {
      setSelectedStudentId(null);
      return;
    }
    const list = studentsByClass[activeClassId] || [];
    const cachedSelected = loadSelectedStudentIdCache();
    setSelectedStudentId((prev) => {
      if (prev && list.some((s) => s.id === prev)) return prev;
      if (cachedSelected && list.some((s) => s.id === cachedSelected)) return cachedSelected;
      return list[0]?.id || null;
    });
  }, [activeClassId, studentsByClass]);

  const activeClass = useMemo(
    () => classes.find((c) => c.id === activeClassId) || null,
    [classes, activeClassId]
  );

  const gradingRules = useMemo(
    () => ({
      failStatusLabel: schoolConfig.failStatusLabel,
      failGradeLabel: schoolConfig.failGradeLabel,
      gradingScale: schoolConfig.gradingScale,
    }),
    [schoolConfig.failStatusLabel, schoolConfig.failGradeLabel, schoolConfig.gradingScale]
  );

  const computedResults = useMemo(() => {
    if (!activeClass) return [];
    return computeClassResults(
      activeClass,
      students,
      schoolConfig.passingPercentage,
      undefined,
      gradingRules
    );
  }, [activeClass, students, schoolConfig.passingPercentage, gradingRules]);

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

    if (printTimerRef.current) window.clearTimeout(printTimerRef.current);
    printTimerRef.current = window.setTimeout(() => {
      printTimerRef.current = null;
      try {
        window.print();
      } catch {
        // Overlay remains interactive for Save / Print PDF fallback
      }
    }, 80);
  };

  // Online-only server actions (AI Scanner, teacher account provisioning, pending op flush)
  const canUseCloud = isOnline && !offlineModeActive && Boolean(auth.currentUser);
  // Firestore persistentLocalCache accepts reads, writes, and deletes offline without blocking UI
  const canUseFirestore = !offlineModeActive && Boolean(auth.currentUser);

  // Automated Daily Cloud Backup Snapshot (once per 24h for Premium Principals when online)
  const autoSnapshotCheckedRef = useRef<string>('');
  useEffect(() => {
    if (!isPrincipal || !canUseCloud || !staffUser || classes.length === 0) return;
    if (!getEffectivePlan(staffUser).features.cloudBackupSnapshots) return;
    const pid = getEffectivePrincipalId(staffUser);
    if (!pid) return;
    const today = new Date().toISOString().slice(0, 10);
    const guardKey = `${pid}_${today}`;
    if (autoSnapshotCheckedRef.current === guardKey) return;
    const timer = window.setTimeout(() => {
      autoSnapshotCheckedRef.current = guardKey;
      void ensureDailyCloudSnapshotIfNeeded({
        principalId: pid,
        staffUser,
        schoolConfig,
        classes,
        studentsByClass,
      });
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [isPrincipal, canUseCloud, staffUser, schoolConfig, classes, studentsByClass]);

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

  // QR verification syncing is strictly manual ("Save & Sync QR" / "Sync All QR Codes") — zero auto background writes.

  // Handlers with offline-first persistence + role/lock/tenant enforcement
  const handleSaveSchoolConfig = async (cfg: Omit<SchoolConfig, 'updatedAt'>) => {
    if (!assertPrincipalAccess('school settings update') || !staffUser) return;
    const safeCfg: Omit<SchoolConfig, 'updatedAt'> = {
      ...cfg,
      principalId: staffUser.uid,
      logoDataUrl: sanitizeLogoUrl(cfg.logoDataUrl, 80000),
    };
    const nextCfg: SchoolConfig = { ...safeCfg };

    // Skip no-op Firestore write if nothing changed
    const { updatedAt: _oldU, ...prevComparable } = schoolConfig;
    if (JSON.stringify({ ...prevComparable, principalId: staffUser.uid }) === JSON.stringify(safeCfg)) {
      return;
    }

    setSchoolConfig(nextCfg);
    cacheSchoolConfig(nextCfg);

    if (canUseFirestore) {
      void saveSchoolConfig(safeCfg, staffUser.uid);
      if (isOnline) markLastSyncedNow();
      logAction(
        'settings',
        'Updated School Settings',
        `Updated branding for ${safeCfg.schoolName}`,
        !isOnline
      );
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
    if (!isPrincipal || !staffUser) {
      showToast('Access denied: Sirf Principal new class bana sakte hain.');
      throw new Error('Unauthorized: Only Principal can create classes.');
    }
    if (canUseFirestore) {
      const created = await createClass(cls, staffUser.uid);
      markLocalUnsyncedClass(created.id);
      const next = sortSchoolClasses([...classes, created]);
      setClasses(next);
      cacheClasses(next);
      setStudentsByClass((prev) => {
        const updated = { ...prev, [created.id]: prev[created.id] || [] };
        cacheAllStudentsMap(updated);
        return updated;
      });
      setActiveClassId(created.id);
      saveActiveClassIdCache(created.id);
      if (isOnline) markLastSyncedNow();
      logAction(
        'class',
        'Created New Class',
        `Class ${created.name} ${created.section || ''}`,
        !isOnline
      );
      return created;
    } else {
      const localId = `class_local_${Date.now().toString(36)}`;
      const localClass: SchoolClass = {
        ...cls,
        principalId: staffUser.uid,
        id: localId,
        classKey: localId,
      };
      markLocalUnsyncedClass(localId);
      const next = sortSchoolClasses([...classes, localClass]);
      setClasses(next);
      cacheClasses(next);
      setStudentsByClass((prev) => {
        const updated = { ...prev, [localId]: [] };
        cacheAllStudentsMap(updated);
        return updated;
      });
      setActiveClassId(localId);
      saveActiveClassIdCache(localId);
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

    if (canUseFirestore) {
      void updateClass(classId, safeUpdates);
      if (isOnline) markLastSyncedNow();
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
    if (!assertPrincipalAccess('class delete') || !staffUser) return;
    const targetCls = classes.find((c) => c.id === classId);
    const remaining = classes.filter((c) => c.id !== classId);
    clearLocalUnsyncedClass(classId);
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

    if (canUseFirestore) {
      void deleteClass(classId, targetCls?.principalId || staffUser.uid, {
        academyName: schoolConfig.schoolName,
        className: targetCls?.name || classId,
      });
      if (isOnline) markLastSyncedNow();
    } else {
      const q = enqueuePendingOp('deleteClass', { classId });
      setPendingCount(q.length);
    }

    logAction('class', 'Deleted Class', `Class ${targetCls?.name || classId}`, !isOnline || offlineModeActive);
  };

  const handleDeleteAllResults = async (): Promise<void> => {
    if (!assertPrincipalAccess('tamam saved results delete') || !staffUser) return;
    const classesToDelete = [...classes];
    const totalStudentCount = classesToDelete.reduce(
      (sum, cls) => sum + (studentsByClass[cls.id]?.length || 0),
      0
    );
    if (classesToDelete.length === 0 && totalStudentCount === 0) return;

    const tenantPrincipalId = getEffectivePrincipalId(staffUser);

    if (canUseFirestore) {
      await deleteAllResultsForAccount(
        classesToDelete.map((c) => ({
          id: c.id,
          principalId: c.principalId,
          name: c.name,
        })),
        tenantPrincipalId,
        {
          academyName: schoolConfig.schoolName,
          className: 'All Classes',
        }
      );
      if (isOnline) markLastSyncedNow();
    } else {
      let lastQueueLength = 0;
      for (const cls of classesToDelete) {
        const q = enqueuePendingOp('deleteClass', { classId: cls.id });
        lastQueueLength = q.length;
      }
      setPendingCount(lastQueueLength);
    }

    // Clear React state and local offline cache after deletion succeeds
    for (const cls of classesToDelete) {
      deleteCachedClass(cls.id);
    }
    cacheClasses([]);
    cacheAllStudentsMap({});
    setClasses([]);
    setStudentsByClass({});
    setActiveClassId('');
    setSelectedStudentId('');

    logAction(
      'result',
      'Deleted All Results',
      `${classesToDelete.length} classes, ${totalStudentCount} students deleted`,
      !isOnline || offlineModeActive
    );
    showToast(
      canUseFirestore && isOnline
        ? `Tamam results delete ho gaye (${classesToDelete.length} classes, ${totalStudentCount} students — 15-day Trash mein archive).`
        : `Tamam results local se delete ho gaye (${classesToDelete.length} classes queue mein hain).`
    );
  };

  const handleMoveStudentsBetweenClasses = async (payload: {
    sourceClassId: string;
    targetClassId: string;
    studentIds: string[];
    mode: 'move' | 'copy';
    resetMarks: boolean;
  }): Promise<void> => {
    if (!assertPrincipalAccess('students move') || !staffUser) return;
    const { sourceClassId, targetClassId, studentIds, mode, resetMarks } = payload;
    if (!sourceClassId || !targetClassId || sourceClassId === targetClassId) {
      throw new Error('Source aur Target class alag honi chahiye.');
    }

    const sourceClass = classes.find((c) => c.id === sourceClassId);
    const targetClass = classes.find((c) => c.id === targetClassId);
    if (!sourceClass || !targetClass) {
      throw new Error('Selected class nahi mili.');
    }

    const sourceStudents = studentsByClass[sourceClassId] || [];
    const selectedSet = new Set(studentIds);
    const studentsToMove = sourceStudents.filter((s) => selectedSet.has(s.id));
    if (studentsToMove.length === 0) {
      throw new Error('Kam az kam ek student select karein.');
    }

    const tenantPrincipalId = targetClass.principalId || getEffectivePrincipalId(staffUser);
    let movedStudents: StudentRecord[] = [];
    let removedIds: string[] = [];

    if (canUseFirestore) {
      const result = await moveStudentsBetweenClasses(
        sourceClassId,
        targetClassId,
        studentsToMove,
        tenantPrincipalId,
        {
          mode,
          resetMarks,
          sourceSubjects: sourceClass.subjects,
          targetSubjects: targetClass.subjects,
        }
      );
      movedStudents = result.movedStudents;
      removedIds = result.removedIds;
      if (isOnline) markLastSyncedNow();
    } else {
      const stamp = Date.now().toString(36);
      movedStudents = studentsToMove.map((stu, idx) => {
        const mapped = mapStudentForTargetClass(stu, {
          resetMarks,
          sourceSubjects: sourceClass.subjects,
          targetSubjects: targetClass.subjects,
        });
        enqueuePendingOp('addStudent', { classId: targetClassId, student: mapped });
        if (mode === 'move') {
          enqueuePendingOp('deleteStudent', { classId: sourceClassId, studentId: stu.id });
        }
        return {
          id: `local_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
          principalId: tenantPrincipalId,
          classId: targetClassId,
          ...mapped,
        };
      });
      removedIds = mode === 'move' ? studentsToMove.map((s) => s.id) : [];
      setPendingCount(loadPendingOps().length);
    }

    const removedSet = new Set(removedIds);
    setStudentsByClass((prev) => {
      const next = { ...prev };
      if (mode === 'move' && removedSet.size > 0) {
        next[sourceClassId] = (prev[sourceClassId] || []).filter((s) => !removedSet.has(s.id));
      }
      const existingTarget = prev[targetClassId] || [];
      const merged = [...existingTarget, ...movedStudents].sort((a, b) =>
        a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
      );
      next[targetClassId] = merged;
      cacheAllStudentsMap(next);
      return next;
    });

    if (
      mode === 'move' &&
      activeClassId === sourceClassId &&
      selectedStudentId &&
      removedSet.has(selectedStudentId)
    ) {
      setSelectedStudentId('');
    }

    const actionWord = mode === 'move' ? 'move' : 'copy';
    logAction(
      'result',
      mode === 'move' ? 'Moved Students to Class' : 'Copied Students to Class',
      `${movedStudents.length} students: Class ${sourceClass.name} → Class ${targetClass.name}${resetMarks ? ' (Fresh marks)' : ''}`,
      !isOnline || offlineModeActive
    );
    showToast(
      `${movedStudents.length} student${movedStudents.length === 1 ? '' : 's'} Class ${sourceClass.name} se Class ${targetClass.name} mein ${actionWord} ho gaye!`
    );
  };

  const handleAddStudent = async (
    studentData: Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>
  ) => {
    if (!activeClassId || !assertCanMutateClass(activeClassId)) return;
    const clsName = activeClass?.name || activeClassId;
    const tenantPrincipalId = activeClass?.principalId || getEffectivePrincipalId(staffUser);

    // Local-first: create & persist student to React state + localStorage BEFORE Firestore sync
    const localId = `${canUseFirestore ? 'stu' : 'stu_local'}_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    const localStu: StudentRecord = {
      ...studentData,
      principalId: tenantPrincipalId,
      id: localId,
      classId: activeClassId,
    };

    markLocalUnsyncedStudents([localStu.id]);
    setSelectedStudentId(localStu.id);
    saveSelectedStudentIdCache(localStu.id);
    setStudentsByClass((prev) => {
      const existing = prev[activeClassId] || [];
      const byId = new Map(existing.map((s) => [s.id, s]));
      byId.set(localStu.id, localStu);
      const nextList = Array.from(byId.values()).sort((a, b) =>
        a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
      );
      cacheStudentsForClass(activeClassId, nextList);
      return { ...prev, [activeClassId]: nextList };
    });

    if (canUseFirestore) {
      try {
        await upsertStudentsForScanBatch(
          activeClassId,
          [{ preassignedId: localStu.id, student: studentData }],
          tenantPrincipalId
        );
        clearLocalUnsyncedStudents([localStu.id]);
        if (isOnline) markLastSyncedNow();
      } catch (err) {
        console.warn('[AddStudent] Cloud sync pending:', err);
        const q = enqueuePendingOp('saveStudents', { classId: activeClassId, students: [localStu] });
        setPendingCount(q.length);
        showToast('Saved locally; Cloud sync pending');
      }
    } else {
      const q = enqueuePendingOp('addStudent', { classId: activeClassId, student: studentData });
      setPendingCount(q.length);
    }

    logAction(
      'marks',
      'Added Student',
      `${studentData.name} (Roll ${studentData.rollNo}) in Class ${clsName}`,
      !isOnline || offlineModeActive
    );
  };

  const handleAddStudentsBatch = async (
    studentsList: Array<Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>>
  ) => {
    if (!activeClassId || studentsList.length === 0 || !assertCanMutateClass(activeClassId)) return;
    const clsName = activeClass?.name || activeClassId;
    const tenantPrincipalId = activeClass?.principalId || getEffectivePrincipalId(staffUser);

    if (canUseFirestore) {
      const created = await addStudentsBatch(activeClassId, studentsList, tenantPrincipalId);
      setStudentsByClass((prev) => {
        const byId = new Map((prev[activeClassId] || []).map((s) => [s.id, s]));
        for (const row of created) byId.set(row.id, row);
        const nextList = Array.from(byId.values()).sort((a, b) =>
          a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
        );
        cacheStudentsForClass(activeClassId, nextList);
        return { ...prev, [activeClassId]: nextList };
      });
      if (isOnline) markLastSyncedNow();
    } else {
      const stamp = Date.now().toString(36);
      const localCreated: StudentRecord[] = studentsList.map((studentData, idx) => ({
        ...studentData,
        principalId: tenantPrincipalId,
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
      !isOnline || offlineModeActive
    );
  };

  const handleSaveStudents = async (updatedSubset: StudentRecord[]) => {
    if (!activeClassId || !assertCanMutateClass(activeClassId)) return;

    // Diff-only write: filter out unchanged student records to save Firestore writes
    const currentList = studentsByClass[activeClassId] || [];
    const currentMap = new Map(currentList.map((s) => [s.id, s]));
    const changedSubset = updatedSubset.filter((incoming) => {
      const prev = currentMap.get(incoming.id);
      if (!prev) return true;
      const stripMeta = (r: StudentRecord) => ({
        rollNo: r.rollNo,
        name: r.name,
        fatherName: r.fatherName,
        totalDays: r.totalDays,
        presentDays: r.presentDays,
        lateDays: r.lateDays,
        remarks: r.remarks,
        marks: r.marks,
        absentSubjects: r.absentSubjects,
        isOverallAbsent: r.isOverallAbsent,
        roundData: r.roundData || null,
      });
      return JSON.stringify(stripMeta(prev)) !== JSON.stringify(stripMeta(incoming));
    });

    if (changedSubset.length === 0) return;

    const changedIds = changedSubset.map((s) => s.id);
    markLocalUnsyncedStudents(changedIds);
    const updatedMap = new Map(changedSubset.map((s) => [s.id, s]));
    setStudentsByClass((prev) => {
      const nextList = (prev[activeClassId] || [])
        .map((s) => updatedMap.get(s.id) || s)
        .sort((a, b) => a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true }));
      cacheStudentsForClass(activeClassId, nextList);
      return { ...prev, [activeClassId]: nextList };
    });
    setSelectedStudentId((prevSel) =>
      prevSel && updatedMap.has(prevSel) ? prevSel : prevSel || changedSubset[0]?.id || null
    );

    const targetClassForSave = activeClassId;
    if (canUseFirestore) {
      void saveStudentsBatch(targetClassForSave, changedSubset)
        .then(() => {
          clearLocalUnsyncedStudents(changedIds);
          if (isOnline && activeClass) {
            markLastSyncedNow();
          }
        })
        .catch((err) => {
          console.warn('[SaveStudents] Cloud sync failed; queued offline:', err);
          enqueuePendingOp('saveStudents', {
            classId: targetClassForSave,
            students: changedSubset,
          });
          setPendingCount(loadPendingOps().length);
        });
    } else {
      enqueuePendingOp('saveStudents', {
        classId: targetClassForSave,
        students: changedSubset,
      });
      setPendingCount(loadPendingOps().length);
    }

    const subjectNameMap = new Map(
      (activeClass?.subjects || []).map((sub) => [sub.id, sub.name])
    );
    const roundLabelMap = new Map(
      (activeClass?.rounds || []).map((r) => [r.id, r.label])
    );
    const diffSnippets: string[] = [];
    for (const incoming of changedSubset) {
      const prev = currentMap.get(incoming.id);
      const stuTag = `Roll #${incoming.rollNo}${incoming.name ? ` (${incoming.name})` : ''}`;
      if (!prev) {
        diffSnippets.push(`${stuTag} added`);
        continue;
      }
      if (prev.roundData || incoming.roundData) {
        const roundIds = Array.from(
          new Set([
            ...Object.keys(prev.roundData || {}),
            ...Object.keys(incoming.roundData || {}),
          ])
        );
        let sawRoundDiff = false;
        for (const rid of roundIds) {
          const pRd = prev.roundData?.[rid];
          const nRd = incoming.roundData?.[rid];
          const pMarks = pRd?.marks || {};
          const nMarks = nRd?.marks || {};
          const subIds = Array.from(new Set([...Object.keys(pMarks), ...Object.keys(nMarks)]));
          const rLabel = roundLabelMap.get(rid);
          for (const sid of subIds) {
            const oldV = Number(pMarks[sid] ?? 0);
            const newV = Number(nMarks[sid] ?? 0);
            if (oldV !== newV) {
              const sName = subjectNameMap.get(sid) || sid;
              diffSnippets.push(
                `${stuTag} ${sName}: ${oldV} → ${newV}${rLabel ? ` (${rLabel})` : ''}`
              );
              sawRoundDiff = true;
            }
          }
          if (Boolean(pRd?.isOverallAbsent) !== Boolean(nRd?.isOverallAbsent)) {
            diffSnippets.push(
              `${stuTag} status: ${pRd?.isOverallAbsent ? 'Absent' : 'Present'} → ${nRd?.isOverallAbsent ? 'Absent' : 'Present'}${rLabel ? ` (${rLabel})` : ''}`
            );
            sawRoundDiff = true;
          }
        }
        if (sawRoundDiff) continue;
      }

      const subIds = Array.from(
        new Set([...Object.keys(prev.marks || {}), ...Object.keys(incoming.marks || {})])
      );
      let stuChanged = false;
      for (const sid of subIds) {
        const oldV = Number(prev.marks?.[sid] ?? 0);
        const newV = Number(incoming.marks?.[sid] ?? 0);
        if (oldV !== newV) {
          const sName = subjectNameMap.get(sid) || sid;
          diffSnippets.push(`${stuTag} ${sName}: ${oldV} → ${newV}`);
          stuChanged = true;
        }
      }
      if (!stuChanged) {
        if (prev.rollNo !== incoming.rollNo) {
          diffSnippets.push(`${incoming.name}: Roll #${prev.rollNo} → #${incoming.rollNo}`);
        } else if (prev.name !== incoming.name) {
          diffSnippets.push(`Roll #${incoming.rollNo} name: ${prev.name} → ${incoming.name}`);
        } else if (Boolean(prev.isOverallAbsent) !== Boolean(incoming.isOverallAbsent)) {
          diffSnippets.push(
            `${stuTag} status: ${prev.isOverallAbsent ? 'Absent' : 'Present'} → ${incoming.isOverallAbsent ? 'Absent' : 'Present'}`
          );
        } else if ((prev.remarks || '') !== (incoming.remarks || '')) {
          diffSnippets.push(`${stuTag} remarks updated`);
        } else {
          diffSnippets.push(`${stuTag} attendance/details updated`);
        }
      }
    }

    const MAX_DIFFS = 6;
    const extraCount = Math.max(0, diffSnippets.length - MAX_DIFFS);
    const diffSummary =
      diffSnippets.length > 0
        ? `Class ${activeClass?.name || activeClassId}: ${diffSnippets.slice(0, MAX_DIFFS).join(' · ')}${extraCount > 0 ? ` (+${extraCount} more)` : ''}`.slice(0, 390)
        : `${changedSubset.length} student record${changedSubset.length > 1 ? 's' : ''} updated in Class ${activeClass?.name || activeClassId}`;

    logAction(
      'marks',
      'Updated Marks',
      diffSummary,
      !isOnline || offlineModeActive
    );
  };

  const handleRefreshClassStudents = async (classId: string): Promise<StudentRecord[]> => {
    const targetCls = classes.find((c) => c.id === classId);
    const tenantPrincipalId = targetCls?.principalId || getEffectivePrincipalId(staffUser);
    if (!canUseCloud || !tenantPrincipalId) {
      return studentsByClass[classId] || [];
    }
    const latest = await fetchStudents(classId, tenantPrincipalId);
    setStudentsByClass((prev) => {
      cacheStudentsForClass(classId, latest);
      return { ...prev, [classId]: latest };
    });
    return latest;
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
    const tenantPrincipalId = targetCls?.principalId || getEffectivePrincipalId(staffUser);

    const stamp = Date.now().toString(36);
    const localRows: StudentRecord[] = items.map((entry, idx) => ({
      ...entry.student,
      principalId: tenantPrincipalId,
      id: entry.existingId || `${canUseFirestore ? 'stu' : 'stu_local'}_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      classId,
    }));

    // Local-first: save immediately to React state + localStorage BEFORE attempting cloud sync
    const existingListSnapshot = studentsByClass[classId] || [];
    const mergedById = new Map(existingListSnapshot.map((s) => [s.id, s]));
    for (const row of localRows) {
      mergedById.set(row.id, row);
    }
    const mergedList = Array.from(mergedById.values()).sort((a, b) =>
      a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
    );
    markLocalUnsyncedStudents(localRows.map((r) => r.id));
    cacheStudentsForClass(classId, mergedList);
    setStudentsByClass((prev) => {
      const current = prev[classId] || [];
      const byId = new Map(current.map((s) => [s.id, s]));
      for (const row of localRows) {
        byId.set(row.id, row);
      }
      const nextMerged = Array.from(byId.values()).sort((a, b) =>
        a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
      );
      cacheStudentsForClass(classId, nextMerged);
      return { ...prev, [classId]: nextMerged };
    });

    let scanCloudPending = false;
    if (canUseFirestore) {
      try {
        await upsertStudentsForScanBatch(
          classId,
          items.map((entry, idx) => ({
            existingId: entry.existingId,
            preassignedId: localRows[idx].id,
            student: entry.student,
          })),
          tenantPrincipalId
        );
        clearLocalUnsyncedStudents(localRows.map((r) => r.id));
        if (isOnline && targetCls) {
          markLastSyncedNow();
        }
      } catch (err) {
        scanCloudPending = true;
        console.warn('[ScanBatch] Saved locally; cloud sync pending:', err);
        enqueuePendingOp('saveStudents', { classId, students: localRows });
        setPendingCount(loadPendingOps().length);
      }
    } else {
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
      !isOnline || offlineModeActive || scanCloudPending
    );
    showToast(
      scanCloudPending
        ? 'Saved locally; Cloud QR sync pending'
        : `${items.length} students saved to Class ${clsName} (${roundLabel})!`
    );
  };

  const handleApplyVoiceMarks = async (payload: VoiceMarksApplyPayload) => {
    if (!payload.entries.length) return;
    if (!assertCanMutateClass(payload.classId)) {
      throw new Error('Unauthorized or class is locked.');
    }
    const targetCls = classes.find((c) => c.id === payload.classId);
    if (!targetCls) {
      throw new Error('Selected class was not found.');
    }

    const rounds = getClassRounds(targetCls);
    const firstRoundId = rounds[0]?.id || 'round_1';
    const activeRoundObj = rounds.find((r) => r.id === payload.roundId) || rounds[0];
    const targetRoundId = activeRoundObj?.id || firstRoundId;
    const isFirstRound = targetRoundId === firstRoundId;

    // Optional: sync spoken max marks into the selected round's subjectMaxMarks map
    const maxOverrides = payload.syncMaxMarksBySubject || {};
    if (Object.keys(maxOverrides).length > 0) {
      const nextRounds = rounds.map((r) =>
        r.id === targetRoundId
          ? {
              ...r,
              subjectMaxMarks: {
                ...(r.subjectMaxMarks || {}),
                ...maxOverrides,
              },
            }
          : r
      );
      await handleUpdateClass(payload.classId, { rounds: nextRounds });
    }

    const currentStudents = studentsByClass[payload.classId] || [];
    const byId = new Map(currentStudents.map((s) => [s.id, s]));
    const modifiedIds = new Set<string>();

    for (const entry of payload.entries) {
      const prev = byId.get(entry.studentId);
      if (!prev) continue;

      const existingRound = getStudentRoundEntry(prev, targetRoundId, firstRoundId);
      const nextRoundMarks = { ...existingRound.marks };
      let nextAbsentSubjects = [...existingRound.absentSubjects];

      if (entry.isAbsent) {
        nextRoundMarks[entry.subjectId] = 0;
        if (!nextAbsentSubjects.includes(entry.subjectId)) {
          nextAbsentSubjects.push(entry.subjectId);
        }
      } else {
        nextRoundMarks[entry.subjectId] = entry.obtainedMarks;
        nextAbsentSubjects = nextAbsentSubjects.filter((sid) => sid !== entry.subjectId);
      }

      const nextRoundEntry = {
        ...existingRound,
        marks: nextRoundMarks,
        absentSubjects: nextAbsentSubjects,
        isOverallAbsent: entry.isAbsent ? existingRound.isOverallAbsent : false,
      };

      const nextRoundData = {
        ...(prev.roundData || {}),
        [targetRoundId]: nextRoundEntry,
      };

      const updated: StudentRecord = {
        ...prev,
        roundData: nextRoundData,
        ...(isFirstRound
          ? {
              marks: { ...nextRoundMarks },
              absentSubjects: nextAbsentSubjects,
              isOverallAbsent: nextRoundEntry.isOverallAbsent,
            }
          : {}),
      };

      byId.set(prev.id, updated);
      modifiedIds.add(prev.id);
    }

    const changedSubset = Array.from(modifiedIds)
      .map((id) => byId.get(id))
      .filter((s): s is StudentRecord => Boolean(s));

    if (changedSubset.length === 0) return;

    const changedIdList = changedSubset.map((s) => s.id);
    markLocalUnsyncedStudents(changedIdList);

    const nextClassList = Array.from(byId.values()).sort((a, b) =>
      a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
    );
    cacheStudentsForClass(payload.classId, nextClassList);
    setStudentsByClass((prev) => ({
      ...prev,
      [payload.classId]: nextClassList,
    }));

    let cloudPending = false;
    if (canUseFirestore) {
      try {
        await saveStudentsBatch(payload.classId, changedSubset);
        clearLocalUnsyncedStudents(changedIdList);
        if (isOnline) {
          markLastSyncedNow();
        }
      } catch (err) {
        cloudPending = true;
        console.warn('[VoiceMarks] Saved locally; cloud sync queued:', err);
        enqueuePendingOp('saveStudents', { classId: payload.classId, students: changedSubset });
        setPendingCount(loadPendingOps().length);
      }
    } else {
      cloudPending = true;
      enqueuePendingOp('saveStudents', { classId: payload.classId, students: changedSubset });
      setPendingCount(loadPendingOps().length);
    }

    const roundLabel = activeRoundObj?.label || targetRoundId;
    logAction(
      'marks',
      'Smart Voice Entry Saved',
      `${payload.entries.length} marks applied to Class ${targetCls.name} (${roundLabel})`,
      !isOnline || offlineModeActive || cloudPending
    );
    showToast(
      cloudPending
        ? `${payload.entries.length} voice marks saved locally (sync pending)`
        : `${payload.entries.length} voice marks applied to Class ${targetCls.name} (${roundLabel})!`
    );
  };

  const handleSaveMethod3Result = async (
    payload: Method3SavePayload
  ): Promise<Method3SaveResult> => {
    if (!assertCanMutateClass(payload.classId)) {
      throw new Error('Unauthorized or class is locked.');
    }
    const targetCls = classes.find((c) => c.id === payload.classId);
    if (!targetCls) {
      throw new Error('Selected class was not found.');
    }
    const tenantPrincipalId = targetCls.principalId || getEffectivePrincipalId(staffUser);

    const metaUpdates: Partial<Pick<SchoolClass, 'subjects' | 'rounds'>> = {
      ...(payload.subjectsChanged ? { subjects: payload.nextSubjects } : {}),
      ...(payload.roundsChanged ? { rounds: payload.nextRounds } : {}),
    };
    if (Object.keys(metaUpdates).length > 0) {
      void handleUpdateClass(payload.classId, metaUpdates);
    }
    const updatedClass: SchoolClass = {
      ...targetCls,
      ...metaUpdates,
    };

    // 1. Local-first: assign ID and immediately persist to React state + localStorage BEFORE Firestore sync
    const stamp = Date.now().toString(36);
    const deterministicId =
      payload.existingStudentId ||
      `${canUseFirestore ? 'stu' : 'stu_local'}_${stamp}_${Math.random().toString(36).slice(2, 6)}`;

    const savedStudent: StudentRecord = {
      ...payload.student,
      principalId: tenantPrincipalId,
      id: deterministicId,
      classId: payload.classId,
    };

    markLocalUnsyncedStudents([savedStudent.id]);
    const existingListSnapshot = studentsByClass[payload.classId] || [];
    const mergedMap = new Map(existingListSnapshot.map((s) => [s.id, s]));
    mergedMap.set(savedStudent.id, savedStudent);
    const mergedList = Array.from(mergedMap.values()).sort((a, b) =>
      a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
    );
    cacheStudentsForClass(payload.classId, mergedList);

    setStudentsByClass((prev) => {
      const existingList = prev[payload.classId] || [];
      const byId = new Map(existingList.map((s) => [s.id, s]));
      byId.set(savedStudent.id, savedStudent);
      const nextMerged = Array.from(byId.values()).sort((a, b) =>
        a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
      );
      cacheStudentsForClass(payload.classId, nextMerged);
      return { ...prev, [payload.classId]: nextMerged };
    });

    let studentSyncPending = false;
    let studentSyncError: string | undefined;

    // 2. Save class student record (never auto-writes verifiedResults QR doc; QR sync is manual-only)
    if (canUseFirestore) {
      try {
        await upsertStudentsForScanBatch(
          payload.classId,
          [
            {
              existingId: payload.existingStudentId,
              preassignedId: savedStudent.id,
              student: payload.student,
            },
          ],
          tenantPrincipalId
        );
        clearLocalUnsyncedStudents([savedStudent.id]);
        if (isOnline) {
          markLastSyncedNow();
        }
      } catch (stuSyncErr) {
        studentSyncPending = true;
        studentSyncError = stuSyncErr instanceof Error ? stuSyncErr.message : 'Cloud sync pending';
        console.warn('[Method 3] Student cloud sync failed; preserved in localStorage:', stuSyncErr);
        enqueuePendingOp('saveStudents', { classId: payload.classId, students: [savedStudent] });
        setPendingCount(loadPendingOps().length);
      }
    } else {
      studentSyncPending = true;
      if (payload.existingStudentId) {
        enqueuePendingOp('saveStudents', { classId: payload.classId, students: [savedStudent] });
      } else {
        enqueuePendingOp('addStudent', { classId: payload.classId, student: payload.student });
      }
      setPendingCount(loadPendingOps().length);
    }

    const computed = computeClassResults(
      updatedClass,
      mergedList,
      schoolConfig.passingPercentage,
      undefined,
      gradingRules
    );
    const targetRes = computed.find((r) => r.student.id === savedStudent.id);
    const qrSynced = targetRes
      ? isStudentResultQrSynced(schoolConfig, updatedClass, targetRes)
      : false;

    logAction(
      'marks',
      payload.existingStudentId
        ? 'Updated Result Card (Method 3)'
        : 'Created Result Card (Method 3)',
      `${savedStudent.name} (Roll ${savedStudent.rollNo}) in Class ${updatedClass.name}`,
      !isOnline || offlineModeActive || studentSyncPending
    );

    showToast(
      studentSyncPending
        ? 'Saved locally; click Save & Sync QR when online'
        : 'Result saved locally! Click Save & Sync QR to publish QR.'
    );

    return {
      savedStudent,
      updatedClass,
      qrSyncPending: !qrSynced,
      qrSyncError: studentSyncError,
    };
  };

  const handleRetryMethod3CloudSync = async (
    classId: string,
    studentId: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const targetCls = classes.find((c) => c.id === classId);
    const list = studentsByClass[classId] || [];
    const targetStu = list.find((s) => s.id === studentId);
    if (!targetCls || !targetStu) {
      return { ok: false, error: 'Student or class record not found locally.' };
    }
    if (!isOnline || !auth.currentUser) {
      showToast('Saved locally; connect to internet and click Retry Sync.');
      return { ok: false, error: 'Connect to internet and sign in to sync QR.' };
    }
    try {
      const tenantPrincipalId = targetCls.principalId || getEffectivePrincipalId(staffUser);
      await upsertStudentsForScanBatch(
        classId,
        [
          {
            existingId: targetStu.id.startsWith('stu_local_') ? undefined : targetStu.id,
            preassignedId: targetStu.id,
            student: targetStu,
          },
        ],
        tenantPrincipalId
      );
      const computed = computeClassResults(
        targetCls,
        list,
        schoolConfig.passingPercentage,
        undefined,
        gradingRules
      );
      const targetRes = computed.find((r) => r.student.id === studentId);
      if (!targetRes) {
        return { ok: false, error: 'Unable to compute student verification record.' };
      }
      const outcome = await publishVerifiedResultWithStatus(schoolConfig, targetCls, targetRes, {
        force: true,
        queueIfOffline: false,
      });
      if (outcome.ok) {
        markLastSyncedNow();
        showToast('QR Synced ✓');
        return { ok: true };
      }
      showToast('Saved locally; QR sync failed');
      return { ok: false, error: outcome.error || 'QR sync failed.' };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Cloud sync failed';
      showToast('Saved locally; QR sync failed');
      return { ok: false, error: errMsg };
    }
  };

  const handleDeleteStudent = async (studentId: string) => {
    if (!activeClassId || !assertCanMutateClass(activeClassId)) return;
    const stu = (studentsByClass[activeClassId] || []).find((s) => s.id === studentId);
    clearLocalUnsyncedStudents([studentId]);
    setStudentsByClass((prev) => {
      const nextList = (prev[activeClassId] || []).filter((s) => s.id !== studentId);
      cacheStudentsForClass(activeClassId, nextList);
      return { ...prev, [activeClassId]: nextList };
    });

    if (canUseFirestore) {
      void deleteStudent(
        activeClassId,
        studentId,
        activeClass?.principalId || staffUser?.principalId || staffUser?.uid,
        {
          academyName: schoolConfig.schoolName,
          className: activeClass?.name || activeClassId,
        }
      );
      if (isOnline) markLastSyncedNow();
    } else {
      const q = enqueuePendingOp('deleteStudent', { classId: activeClassId, studentId });
      setPendingCount(q.length);
    }

    logAction(
      'marks',
      'Removed Student',
      `${stu?.name || studentId} from Class ${activeClass?.name || activeClassId}`,
      !isOnline || offlineModeActive
    );
  };

  const handleCreateInvite = async (
    email: string,
    password: string,
    teacherName: string,
    assignedClassIds: string[]
  ) => {
    if (!assertPrincipalAccess('teacher invite create') || !staffUser) return;
    const cleanEmail = email.trim().toLowerCase();

    const createdAccount = await provisionStaffAccountWithExpiry({
      email: cleanEmail,
      password,
      displayName: teacherName,
      academyName: schoolConfig.schoolName,
      role: 'teacher',
      ownerPrincipalId: staffUser.uid,
      assignedClassIds,
      validityDays: 0,
    });

    const nextUsers = [
      ...staffUsers.filter((u) => u.uid !== createdAccount.uid),
      createdAccount,
    ];
    setStaffUsers(nextUsers);
    cacheStaffUsers(nextUsers);

    // 2. Also record the invite entry so Authorized Teachers controls (pause / class toggle / delete) stay synced
    try {
      const created = await createTeacherInvite(cleanEmail, teacherName, assignedClassIds, staffUser.uid);
      const next = [...teacherInvites, created];
      setTeacherInvites(next);
      cacheTeacherInvites(next);
    } catch {
      // Auth account + users/{uid} profile are already active; invite list sync is non-blocking
    }

    logAction('user', 'Created Sub User Account', `${teacherName} (${cleanEmail})`);
  };

  const handleUpdateInvite = async (
    inviteId: string,
    updates: Partial<Pick<TeacherInvite, 'email' | 'teacherName' | 'assignedClassIds' | 'active'>>
  ) => {
    if (!assertPrincipalAccess('teacher invite update')) return;
    const target = teacherInvites.find((inv) => inv.id === inviteId);
    await updateTeacherInvite(inviteId, updates);
    const next = teacherInvites.map((inv) => (inv.id === inviteId ? { ...inv, ...updates } : inv));
    setTeacherInvites(next);
    cacheTeacherInvites(next);

    // Sync assigned classes & active/paused status directly onto the teacher's users/{uid} profile
    if (target) {
      const matchedUser = staffUsers.find(
        (u) => u.role === 'teacher' && u.email.toLowerCase() === target.email.toLowerCase()
      );
      if (matchedUser) {
        const accessUpdates: { assignedClassIds?: string[]; accountActive?: boolean } = {};
        if (Array.isArray(updates.assignedClassIds)) {
          accessUpdates.assignedClassIds = updates.assignedClassIds;
        }
        if (typeof updates.active === 'boolean') {
          accessUpdates.accountActive = updates.active;
        }
        if (Object.keys(accessUpdates).length > 0) {
          await updateStaffAccountAccess(matchedUser.uid, accessUpdates).catch(() => {});
          const nextUsers = staffUsers.map((u) =>
            u.uid === matchedUser.uid ? { ...u, ...accessUpdates } : u
          );
          setStaffUsers(nextUsers);
          cacheStaffUsers(nextUsers);
        }
      }
    }

    logAction('user', 'Updated Sub User Access', `Updated permissions for ${inviteId}`);
  };

  const handleDeleteInvite = async (inviteId: string) => {
    if (!assertPrincipalAccess('teacher invite delete')) return;
    const target = teacherInvites.find((i) => i.id === inviteId);
    await deleteTeacherInvite(inviteId, target?.principalId || staffUser?.uid, {
      academyName: schoolConfig.schoolName,
    });
    const next = teacherInvites.filter((inv) => inv.id !== inviteId);
    setTeacherInvites(next);
    cacheTeacherInvites(next);

    // Immediately deactivate matching teacher login account so access is revoked right away
    if (target) {
      const matchedUser = staffUsers.find(
        (u) => u.role === 'teacher' && u.email.toLowerCase() === target.email.toLowerCase()
      );
      if (matchedUser) {
        await updateStaffAccountAccess(matchedUser.uid, { accountActive: false }).catch(() => {});
        const nextUsers = staffUsers.map((u) =>
          u.uid === matchedUser.uid ? { ...u, accountActive: false } : u
        );
        setStaffUsers(nextUsers);
        cacheStaffUsers(nextUsers);
      }
    }

    logAction('user', 'Removed Sub User', target?.teacherName || inviteId);
  };

  const handleBulkPdf = async (classId: string, autoPrint = false) => {
    const cls = classes.find((c) => c.id === classId);
    const list = studentsByClass[classId] || [];
    if (!cls || list.length === 0) return;
    const computed = computeClassResults(
      cls,
      list,
      schoolConfig.passingPercentage,
      undefined,
      gradingRules
    );
    setExportingBulk(true);
    try {
      const { downloadClassBulkPdf } = await import('./utils/pdfExport');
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
    } else if (action === 'method3') {
      setActiveTab('method3');
    } else if (action === 'method4') {
      setActiveTab('method4');
    } else if (action === 'saved') {
      setActiveTab('saved');
    } else if (action === 'charts') {
      setChartsLaunch({ chart: 'bar', classId: 'all' });
      setActiveTab('charts');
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
    lastLoadedUidRef.current = null;
    resetWorkspaceState();
    window.history.replaceState({ tab: 'login' }, '', '/login' + window.location.search);
    if (offlineModeActive) {
      setOfflineModeActive(false);
      setStaffUser(null);
      return;
    }
    setStaffUser(null);
    await signOut(auth);
  };

  const isAccountBlocked =
    Boolean(staffUser) &&
    (isStaffAccountDeactivated(staffUser!) || isStaffAccountExpired(staffUser!));

  const verifyCodeFromUrl = getVerifyCodeFromLocation();
  if (verifyCodeFromUrl !== null) {
    return (
      <Suspense fallback={<LazyViewFallback />}>
        <ResultVerifyPage
          code={verifyCodeFromUrl}
          onGoHome={() => {
            window.history.replaceState({}, '', '/');
            window.location.reload();
          }}
        />
      </Suspense>
    );
  }

  if (showPublicHome) {
    const isAuthedForHome = Boolean(staffUser) && staffUser?.role !== 'pending' && !isAccountBlocked;
    return (
      <Suspense fallback={<LazyViewFallback />}>
        <HomePage
          isAuthenticated={isAuthedForHome}
          onOpenLogin={() => {
            window.history.pushState({ tab: 'login' }, '', '/login');
            setShowPublicHome(false);
          }}
          onOpenDashboard={() => {
            window.history.pushState({ tab: 'dashboard' }, '', '/dashboard');
            setShowPublicHome(false);
            setActiveTabState('dashboard');
          }}
        />
      </Suspense>
    );
  }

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
            schoolConfig.passingPercentage,
            undefined,
            gradingRules
          );
          return printState.target === 'all'
            ? all
            : all.filter((r) => r.student.id === printState.target);
        })()
      : [];

  const certificateClass = certificateTarget
    ? classes.find((c) => c.id === certificateTarget.classId) || null
    : null;
  const certificateResult =
    certificateTarget && certificateClass
      ? computeClassResults(
          certificateClass,
          studentsByClass[certificateClass.id] || [],
          schoolConfig.passingPercentage,
          undefined,
          gradingRules
        ).find((r) => r.student.id === certificateTarget.studentId) || null
      : null;

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
  const isResultWorkspace =
    activeTab === 'marksheet' || activeTab === 'cards' || activeTab === 'analytics';
  const isDarkDashboard = false;

  return (
    <div className="app-shell__box">
      <div
        aria-hidden="true"
        className="app-shell__box--2 no-print"
        style={{
          background:
            'linear-gradient(90deg, #4b8bff 0%, #2ccb46 25%, #ff9800 45%, #9333ea 65%, #0299a8 82%, #ff2e4c 100%)',
        }}
      />
      <header className="app-shell__header no-print">
        <div className="app-shell__box--3">
          {/* Brand Button -> Home Dashboard (5 quick taps opens Hidden Admin Panel) */}
          <button
            type="button"
            onClick={handleHeaderBrandTap}
            className="app-shell__btn"
          >
            <img
              src="/assets/media/resultstudio_2718dd6f.png"
              alt="Result Studio"
              width={36}
              height={36}
              fetchPriority="high"
              decoding="sync"
              className="app-shell__img"
            />
            <span className="app-shell__label">
              <span
                className={`rs-text-sm rs-sm-text-base rs-font-extrabold rs-tracking-tight rs-whitespace-nowrap rs-leading-tight ${
                  isDarkDashboard ? 'rs-text-white' : 'rs-text-slate-900'
                }`}
              >
                Result Studio
              </span>
              {schoolConfig.schoolName &&
                schoolConfig.schoolName.trim().toLowerCase() !== 'result studio' && (
                  <span className="app-shell__label--2">
                    {schoolConfig.schoolName}
                  </span>
                )}
            </span>
          </button>

          {/* Desktop Navigation */}
          <nav
            className={`rs-hidden rs-lg-flex rs-items-center rs-gap-5 rs-text-xs rs-font-semibold ${
              isDarkDashboard ? 'rs-text-slate-400' : 'rs-text-slate-600'
            }`}
          >
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className={`rs-py-1_5 rs-border-b-2 rs-transition-colors rs-whitespace-nowrap rs-shrink-0 ${
                activeTab === 'dashboard'
                  ? isDarkDashboard
                    ? 'rs-border-4f8cff rs-text-white'
                    : 'rs-border-3d5af1 rs-text-3d5af1'
                  : isDarkDashboard
                    ? 'rs-border-transparent rs-h-text-white'
                    : 'rs-border-transparent rs-h-text-slate-900'
              }`}
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('select-class')}
              className={`rs-py-1_5 rs-border-b-2 rs-transition-colors rs-whitespace-nowrap rs-shrink-0 ${
                activeTab === 'select-class' || isResultWorkspace
                  ? 'rs-border-3d5af1 rs-text-3d5af1'
                  : isDarkDashboard
                    ? 'rs-border-transparent rs-h-text-white'
                    : 'rs-border-transparent rs-h-text-slate-900'
              }`}
            >
              Generate Result
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('saved')}
              className={`rs-py-1_5 rs-border-b-2 rs-transition-colors rs-whitespace-nowrap rs-shrink-0 ${
                activeTab === 'saved'
                  ? 'rs-border-3d5af1 rs-text-3d5af1'
                  : isDarkDashboard
                    ? 'rs-border-transparent rs-h-text-white'
                    : 'rs-border-transparent rs-h-text-slate-900'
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
              className={`rs-py-1_5 rs-border-b-2 rs-transition-colors rs-whitespace-nowrap rs-shrink-0 ${
                activeTab === 'principal'
                  ? 'rs-border-3d5af1 rs-text-3d5af1'
                  : isDarkDashboard
                    ? 'rs-border-transparent rs-h-text-white'
                    : 'rs-border-transparent rs-h-text-slate-900'
              }`}
            >
              Sub Users
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('activities')}
              className={`rs-py-1_5 rs-border-b-2 rs-transition-colors rs-whitespace-nowrap rs-shrink-0 ${
                activeTab === 'activities'
                  ? 'rs-border-3d5af1 rs-text-3d5af1'
                  : isDarkDashboard
                    ? 'rs-border-transparent rs-h-text-white'
                    : 'rs-border-transparent rs-h-text-slate-900'
              }`}
            >
              Activities
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`rs-py-1_5 rs-border-b-2 rs-transition-colors rs-whitespace-nowrap rs-shrink-0 ${
                activeTab === 'settings'
                  ? 'rs-border-3d5af1 rs-text-3d5af1'
                  : isDarkDashboard
                    ? 'rs-border-transparent rs-h-text-white'
                    : 'rs-border-transparent rs-h-text-slate-900'
              }`}
            >
              Settings
            </button>
          </nav>

          {/* Right Status + Install + Sign Out */}
          <div className="app-shell__box--4">
            <span
              role="status"
              aria-live="polite"
              title={
                isOnline && !offlineModeActive
                  ? 'Connected — Real-time sync active'
                  : 'Offline — Changes saved locally & will sync automatically'
              }
              className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-2_5 rs-py-1 rs-rounded-full rs-text-11px rs-font-semibold rs-whitespace-nowrap ${
                isOnline && !offlineModeActive
                  ? isDarkDashboard
                    ? 'rs-bg-emerald-500-15 rs-text-emerald-300 rs-border rs-border-emerald-400-30'
                    : 'rs-bg-emerald-50 rs-text-emerald-700 rs-border rs-border-emerald-200-70'
                  : isDarkDashboard
                    ? 'rs-bg-amber-500-15 rs-text-amber-300 rs-border rs-border-amber-400-30'
                    : 'rs-bg-amber-50 rs-text-amber-800 rs-border rs-border-amber-200-80'
              }`}
            >
              {isOnline && !offlineModeActive ? (
                <Wifi className="app-shell__icon" />
              ) : (
                <WifiOff className="app-shell__icon" />
              )}
              <span>{isOnline && !offlineModeActive ? 'Online' : 'Offline'}</span>
            </span>
            <PWAInstallButton />
          </div>
        </div>
      </header>

      {/* Live Admin Notices Banner (Global or Direct User) */}
      <AdminNoticesBanner uid={staffUser.uid} notices={activeNotices} />

      {(!isOnline || offlineModeActive) && (
        <div
          role="status"
          aria-live="polite"
          className="app-shell__box--5 no-print"
        >
          <div className="app-shell__box--6">
            <WifiOff className="app-shell__icon--3" />
            <span>
              Offline — Changes saved locally &amp; will sync automatically when your connection returns.
            </span>
          </div>
        </div>
      )}

      {/* Class Context Banner — Matching Dashboard Card 1 (Generate Result — Method 1) */}
      {isResultWorkspace && (
        <div className="app-shell__box--7 no-print">
          <div className="app-shell__box--8 grad-method1">
            <div
              aria-hidden="true"
              className="app-shell__box--9"
            />
            <div className="app-shell__box--10">
              <div className="app-shell__box--11">
                <div className="app-shell__box--12">
                  <button
                    type="button"
                    onClick={() => setActiveTab('select-class')}
                    className="app-shell__btn--2"
                  >
                    <ArrowLeft className="app-shell__icon--2" />
                    Classes
                  </button>

                  <div>
                    <h2 className="app-shell__heading">
                      Generate Result — Method 1
                    </h2>
                    <p className="app-shell__text">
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
                  <div className="app-shell__box--13">
                    {classes.length > 0 && (
                      <select
                        id="class-select"
                        aria-label="Select Class"
                        value={activeClassId}
                        onChange={(e) => setActiveClassId(e.target.value)}
                        className="app-shell__select"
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
                        className="app-shell__btn--3"
                      >
                        <Plus className="app-shell__icon--2" />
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
                        className="app-shell__btn--4"
                      >
                        {activeClass.resultsLocked ? (
                          <>
                            <Unlock className="app-shell__icon--2" />
                            Result Kholna
                          </>
                        ) : (
                          <>
                            <Lock className="app-shell__icon--2" />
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
                          className="app-shell__btn--5"
                        >
                          <Printer className="app-shell__icon--2" />
                          Print Class (A4)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBulkPdf(activeClass.id, false)}
                          disabled={exportingBulk}
                          className="app-shell__btn--6"
                        >
                          <Download className="app-shell__icon--2" />
                          {exportingBulk ? 'Exporting...' : 'All Class PDF'}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Inner Workspace Sub-Tabs */}
              <div className="app-shell__box--14">
                <button
                  type="button"
                  onClick={() => setActiveTab('marksheet')}
                  className={`rs-px-3_5 rs-py-1_5 rs-rounded-lg rs-transition-all ${
                    activeTab === 'marksheet'
                      ? 'rs-bg-white rs-text-3d5af1 rs-shadow-sm'
                      : 'rs-text-white-90 rs-h-text-white rs-h-bg-white-10'
                  }`}
                >
                  Class Marksheet
                </button>
                <button
                  type="button"
                  onClick={() => {
                    marksheetFlushRef.current?.();
                    setActiveTab('cards');
                  }}
                  className={`rs-px-3_5 rs-py-1_5 rs-rounded-lg rs-transition-all ${
                    activeTab === 'cards'
                      ? 'rs-bg-white rs-text-3d5af1 rs-shadow-sm'
                      : 'rs-text-white-90 rs-h-text-white rs-h-bg-white-10'
                  }`}
                >
                  Result Cards
                </button>
                <button
                  type="button"
                  onClick={() => {
                    marksheetFlushRef.current?.();
                    setActiveTab('analytics');
                  }}
                  className={`rs-px-3_5 rs-py-1_5 rs-rounded-lg rs-transition-all ${
                    activeTab === 'analytics'
                      ? 'rs-bg-white rs-text-3d5af1 rs-shadow-sm'
                      : 'rs-text-white-90 rs-h-text-white rs-h-bg-white-10'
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
        className={`animate-view-in rs-max-w-7xl rs-mx-auto rs-p-4 rs-sm-p-6 ${
          printState || certificateTarget ? 'no-print' : ''
        }`}
      >
        {loadingWorkspace ? (
          <div className="app-shell__box--15">
            <div className="app-shell__box--16">
              <img
                src="/assets/media/resultstudio_2718dd6f.png"
                alt="Result Studio"
                width={48}
                height={48}
                loading="lazy"
                decoding="async"
                className="app-shell__img--2"
              />
              <div>
                <p className="app-shell__text--2">
                  Result Studio
                </p>
                <p className="app-shell__text--3">Loading your workspace...</p>
              </div>
            </div>
            <div className="app-shell__box--17">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="app-shell__box--18" />
              ))}
            </div>
          </div>
        ) : activeTab === 'dashboard' ? (
          <DashboardHome
            schoolConfig={schoolConfig}
            staffUser={staffUser}
            totalSavedResults={totalSavedResults}
            subUsersCount={subUsersCount}
            onNavigate={handleDashboardNavigate}
          />
        ) : (
          <Suspense fallback={<LazyViewFallback />}>
            {activeTab === 'select-class' ? (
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
          <ErrorBoundary
            variant="section"
            sectionTitle="AI Register Scanner"
            resetKeys={[activeTab, activeClassId]}
            onReset={() => setActiveTab('dashboard')}
          >
            <AIRegisterScanner
              schoolConfig={schoolConfig}
              classes={classes}
              studentsByClass={studentsByClass}
              isPrincipal={isPrincipal}
              staffUser={staffUser}
              onScanUsageUpdated={(aiScanDate, aiScansUsedToday) => {
                setStaffUser((prev) =>
                  prev ? { ...prev, aiScanDate, aiScansUsedToday } : prev
                );
              }}
              onBackToDashboard={() => setActiveTab('dashboard')}
              onCreateClass={handleCreateClass}
              onUpdateClassMeta={(cid, updates) => handleUpdateClass(cid, updates)}
              onSaveScannedBatch={handleSaveScannedBatch}
              onRefreshClassStudents={handleRefreshClassStudents}
              onRedirectToSaved={(cid) => {
                setActiveClassId(cid);
                setActiveTab('saved');
              }}
            />
          </ErrorBoundary>
        ) : activeTab === 'method3' ? (
          <ErrorBoundary
            variant="section"
            sectionTitle="Result Card Editor"
            resetKeys={[activeTab, activeClassId]}
            onReset={() => setActiveTab('dashboard')}
          >
            <Method3ResultCardEditor
              schoolConfig={schoolConfig}
              classes={classes}
              studentsByClass={studentsByClass}
              isPrincipal={isPrincipal}
              onBackToDashboard={() => setActiveTab('dashboard')}
              onCreateClass={handleCreateClass}
              onRefreshClassStudents={handleRefreshClassStudents}
              onSaveResult={handleSaveMethod3Result}
              onRetryCloudSync={handleRetryMethod3CloudSync}
            />
          </ErrorBoundary>
        ) : activeTab === 'method4' ? (
          <ErrorBoundary
            variant="section"
            sectionTitle="Smart Voice Entry"
            resetKeys={[activeTab, activeClassId]}
            onReset={() => setActiveTab('dashboard')}
          >
            <VoiceMarksEntry
              classes={classes}
              studentsByClass={studentsByClass}
              activeClassId={activeClassId}
              isPrincipal={isPrincipal}
              onBackToDashboard={() => setActiveTab('dashboard')}
              onApplyVoiceMarks={handleApplyVoiceMarks}
              onOpenMarksheet={(cid) => {
                setActiveClassId(cid);
                setActiveTab('marksheet');
              }}
              onOpenSavedResults={(cid) => {
                setActiveClassId(cid);
                setActiveTab('saved');
              }}
            />
          </ErrorBoundary>
        ) : activeTab === 'saved' ? (
          <ErrorBoundary
            variant="section"
            sectionTitle="Saved Results"
            resetKeys={[activeTab, activeClassId]}
          >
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
              onOpenCertificate={(cid, sid) => setCertificateTarget({ classId: cid, studentId: sid })}
              onOpenChartsHub={(cid, chartType) => {
                setChartsLaunch({ chart: chartType || 'bar', classId: cid || 'all' });
                setActiveTab('charts');
              }}
              isPrincipal={isPrincipal}
              onDeleteAllResults={handleDeleteAllResults}
              onMoveStudents={handleMoveStudentsBetweenClasses}
              onNotify={showToast}
            />
          </ErrorBoundary>
        ) : activeTab === 'charts' ? (
          <ErrorBoundary
            variant="section"
            sectionTitle="Charts & Analytics"
            resetKeys={[activeTab, chartsLaunch.chart, chartsLaunch.classId]}
            onReset={() => setActiveTab('dashboard')}
          >
            <ChartsHub
              schoolConfig={schoolConfig}
              classes={classes}
              studentsByClass={studentsByClass}
              initialChart={chartsLaunch.chart}
              initialClassId={chartsLaunch.classId}
              onBackToDashboard={() => setActiveTab('dashboard')}
            />
          </ErrorBoundary>
        ) : activeTab === 'activities' ? (
          <AccountActivitiesPanel
            activities={activities}
            staffUser={staffUser}
            canUseFirestore={canUseFirestore}
            onBackToDashboard={() => setActiveTab('dashboard')}
            onClearActivities={() => {
              clearActivities();
              setActivities([]);
            }}
            onTrashRestored={(message) => {
              logAction('class', 'Restored from Trash Bin', message);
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
            onApplyPassingToAllClasses={async (pct) => {
              if (!isPrincipal) return;
              const safePct = Math.min(90, Math.max(1, Math.round(Number(pct) || 33)));
              const updatedClasses = classes.map((cls) => ({
                ...cls,
                passingPercentage: safePct,
                subjects: cls.subjects.map((sub) => ({
                  ...sub,
                  passMarks: Math.ceil((Math.max(0, sub.maxMarks) * safePct) / 100),
                })),
              }));
              setClasses(updatedClasses);
              cacheClasses(updatedClasses);
              for (const cls of updatedClasses) {
                if (canUseCloud) {
                  await updateClass(cls.id, {
                    passingPercentage: cls.passingPercentage,
                    subjects: cls.subjects,
                  });
                } else {
                  const q = enqueuePendingOp('updateClass', {
                    classId: cls.id,
                    updates: {
                      passingPercentage: cls.passingPercentage,
                      subjects: cls.subjects,
                    },
                  });
                  setPendingCount(q.length);
                }
              }
              if (canUseCloud) markLastSyncedNow();
              logAction(
                'settings',
                'Updated Passing % on All Classes',
                `Set passing percentage to ${safePct}% across ${updatedClasses.length} classes`,
                !canUseCloud
              );
            }}
            onRefreshFromCloud={async () => {
              if (staffUser) {
                await loadWorkspaceData(staffUser, { forceRefresh: true });
              }
            }}
            onBackToDashboard={() => setActiveTab('dashboard')}
            onBackupRestored={() => hydrateFromCache()}
            onOpenAdminPanel={isWebsiteOwner ? () => setActiveTab('admin-hidden') : undefined}
            onSignOut={handleSignOutOrExit}
            offlineModeActive={offlineModeActive}
            onBulkImportStudents={async (classId, studentsList) => {
              if (!assertPrincipalAccess('Excel/CSV import') || !staffUser) return [];
              const targetCls = classes.find((c) => c.id === classId);
              const tenantPrincipalId = targetCls?.principalId || getEffectivePrincipalId(staffUser);
              let created: StudentRecord[] = [];
              if (canUseFirestore) {
                created = await addStudentsBatch(classId, studentsList, tenantPrincipalId);
                if (isOnline) markLastSyncedNow();
              } else {
                const stamp = Date.now().toString(36);
                created = studentsList.map((st, idx) => {
                  enqueuePendingOp('addStudent', { classId, student: st });
                  return {
                    id: `local_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
                    principalId: tenantPrincipalId,
                    classId,
                    ...st,
                  };
                });
                setPendingCount(loadPendingOps().length);
              }
              setStudentsByClass((prev) => {
                const existing = prev[classId] || [];
                const merged = [...existing, ...created].sort((a, b) =>
                  a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })
                );
                const next = { ...prev, [classId]: merged };
                cacheAllStudentsMap(next);
                return next;
              });
              logAction(
                'result',
                'Bulk Imported Excel/CSV Class',
                `${created.length} students added to Class ${targetCls?.name || classId}`,
                !isOnline || offlineModeActive
              );
              showToast(`${created.length} students Class ${targetCls?.name || classId} mein import ho gaye!`);
              return created;
            }}
          />
        ) : activeTab === 'admin-hidden' && isWebsiteOwner ? (
          <HiddenAdminPanel
            currentUser={staffUser}
            isWebsiteOwner={isWebsiteOwner}
            schoolConfig={schoolConfig}
            classes={classes}
            studentsByClass={studentsByClass}
            onClose={() => {
              setActiveTab('dashboard', { replace: true });
            }}
            onUsersUpdated={(list) => {
              // Keep workspace staffUsers scoped to owner's own tenant in normal Principal panel
              const ownStaff = list.filter(
                (u) => !u.principalId || u.principalId === staffUser.uid
              );
              setStaffUsers(ownStaff);
              cacheStaffUsers(ownStaff);
            }}
            onLegacyMigrated={async () => {
              await loadWorkspaceData(staffUser);
            }}
          />
        ) : activeTab === 'admin-hidden' ? (
          <DashboardHome
            schoolConfig={schoolConfig}
            staffUser={staffUser}
            totalSavedResults={totalSavedResults}
            subUsersCount={subUsersCount}
            onNavigate={handleDashboardNavigate}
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
            <div className="app-shell__box--19">
              <h2 className="app-shell__heading--2">Sub Users (Principal Only)</h2>
              <p className="app-shell__text--4">
                Class Teacher accounts sirf apni assigned classes dekh aur edit kar sakte hain. Naye sub-user accounts banane ke liye Principal login darkar hai.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className="app-shell__btn--7"
              >
                Back to Dashboard
              </button>
            </div>
          )
        ) : !activeClass ? (
          <div className="app-shell__box--20">
            <h2 className="app-shell__heading--3">No Classes Available</h2>
            <p className="app-shell__text--5">
              {isPrincipal
                ? 'Create your first class to begin entering student marks.'
                : 'No classes are currently assigned to your account. Please ask the Principal to assign a class.'}
            </p>
            {isPrincipal && (
              <button
                type="button"
                onClick={() => setShowQuickClassModal(true)}
                className="app-shell__btn--7"
              >
                Create Class
              </button>
            )}
          </div>
        ) : (
          <>
            {activeTab === 'marksheet' && (
              <ErrorBoundary
                variant="section"
                sectionTitle="Class Marksheet"
                resetKeys={[activeTab, activeClass.id]}
              >
                <ClassMarksheet
                  schoolClass={activeClass}
                  students={students}
                  passingPercentage={schoolConfig.passingPercentage}
                  gradingRules={gradingRules}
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
                  onOpenCertificate={(sid) =>
                    setCertificateTarget({ classId: activeClass.id, studentId: sid })
                  }
                  onRegisterFlush={(fn) => {
                    marksheetFlushRef.current = fn;
                  }}
                />
              </ErrorBoundary>
            )}

            {activeTab === 'cards' && (
              <ErrorBoundary
                variant="section"
                sectionTitle="Result Card Preview"
                resetKeys={[activeTab, activeClass.id]}
              >
                <ResultCardPreview
                  schoolConfig={schoolConfig}
                  schoolClass={activeClass}
                  students={students}
                  selectedStudentId={selectedStudentId}
                  onSelectStudentId={(sid) => {
                    setSelectedStudentId(sid);
                    saveSelectedStudentIdCache(sid);
                  }}
                  isPrincipal={isPrincipal}
                  onSaveSchoolConfig={handleSaveSchoolConfig}
                  onOpenCertificate={(sid) =>
                    setCertificateTarget({ classId: activeClass.id, studentId: sid })
                  }
                  onNotify={showToast}
                />
              </ErrorBoundary>
            )}

            {activeTab === 'analytics' && (
              <ErrorBoundary
                variant="section"
                sectionTitle="Class Analytics"
                resetKeys={[activeTab, activeClass.id]}
              >
                <AnalyticsLists
                  schoolConfig={schoolConfig}
                  schoolClass={activeClass}
                  results={computedResults}
                  onOpenStudentCard={(sid) => {
                    setSelectedStudentId(sid);
                    setActiveTab('cards');
                  }}
                />
              </ErrorBoundary>
            )}
          </>
        )}
          </Suspense>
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
          className="app-shell__box--21 no-print"
        >
          <CheckCircle2 className="app-shell__icon--4" />
          <span>{toastMsg}</span>
        </div>
      )}

      {showQuickClassModal && isPrincipal && (
        <Suspense fallback={null}>
          <QuickClassModal
            existingClasses={classes}
            currentClass={activeClass}
            onClose={() => setShowQuickClassModal(false)}
            onCreateClass={async (cls) => {
              await handleCreateClass(cls);
            }}
          />
        </Suspense>
      )}

      {/* Interactive Print Sheet Overlay + Native Print Portal */}
      {printState && printClass && printResultsList.length > 0 && (
        <div className="app-shell__box--22">
          <div className="app-shell__box--23 no-print">
            <div className="app-shell__box--24">
              <div>
                <h3 className="app-shell__subheading">
                  A4 Print Preview · Class {printClass.name} · {printResultsList.length} Result Card
                  {printResultsList.length > 1 ? 's' : ''}
                </h3>
                {isInIframe && (
                  <p className="app-shell__text--6">
                    Agar preview window mein Print dialog na khule to &quot;Save / Print PDF&quot; dabaein ya app ko naye browser tab mein kholein.
                  </p>
                )}
              </div>

              <div className="app-shell__box--25">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="app-shell__btn--8"
                >
                  <Printer className="app-shell__icon--5" />
                  Print Now
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const { downloadClassBulkPdf, downloadSingleStudentPdf } = await import(
                      './utils/pdfExport'
                    );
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
                  className="app-shell__box--26"
                >
                  <Download className="app-shell__icon--5" />
                  Save / Print PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPrintState(null)}
                  className="app-shell__btn--9"
                >
                  <X className="app-shell__icon--5" />
                  Close
                </button>
              </div>
            </div>
          </div>

          <div className="app-shell__box--27">
            <Suspense fallback={<LazyViewFallback />}>
              {printResultsList.map((res) => (
                <SingleResultCardSheet
                  key={res.student.id}
                  schoolConfig={schoolConfig}
                  schoolClass={printClass}
                  result={res}
                  pageBreak={printResultsList.length > 1}
                  skipAutoPublish
                />
              ))}
            </Suspense>
          </div>
        </div>
      )}

      {certificateTarget && certificateClass && certificateResult && (
        <Suspense fallback={<LazyViewFallback />}>
          <CertificateModal
            schoolConfig={schoolConfig}
            schoolClass={certificateClass}
            result={certificateResult}
            onClose={() => setCertificateTarget(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
