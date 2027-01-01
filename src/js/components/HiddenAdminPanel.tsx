import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bell,
  Building2,
  CalendarClock,
  Check,
  Copy,
  Crown,
  Database,
  Eye,
  EyeOff,
  FileDown,
  KeyRound,
  Lock,
  Power,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Unlock,
  UserPlus,
  Users,
} from './Icons';
import { sendPasswordResetEmail } from 'firebase/auth';
import { Timestamp } from 'firebase/firestore';
import { useEffect, useMemo, useState } from 'react';
import {
  BOOTSTRAPPED_PRINCIPAL_EMAIL,
  auth,
  DATABASE_SHARDS,
  PRIMARY_DATABASE_ID,
  SHARD_SCHOOL_CAPACITY,
  clearFailoverEvents,
  loadFailoverEvents,
  normalizeDatabaseId,
  probeShardAvailability,
  selectTargetDatabaseForNewPrincipal,
  type FailoverEvent,
} from '../firebase';
import {
  computeExpiresAtFromDays,
  createAdminNotice,
  deleteAdminNotice,
  deleteAdminWarning,
  deleteStaffUserRecord,
  fetchAdminLock,
  fetchAdminWarnings,
  fetchAllAdminNotices,
  fetchAllStaffUsers,
  fetchClassesAndStudentsForAdminBackup,
  fetchCrossAcademyAuditLogs,
  getPrincipalCountsByShard,
  getRemainingDays,
  isStaffAccountDeactivated,
  isStaffAccountExpired,
  migrateLegacyDocsToOwner,
  provisionStaffAccountWithExpiry,
  resolveAdminWarning,
  saveAdminLock,
  timestampToMillis,
  toggleAdminNoticeActive,
  updateStaffAccountAccess,
  updateStaffPlanAndLimits,
  type CrossAcademyAuditLogItem,
} from '../services/schoolService';
import type {
  AdminLockDoc,
  AdminNoticeRecord,
  AdminNoticeSeverity,
  AdminNoticeTargetType,
  AdminWarningRecord,
  EnabledFeatures,
  PlanId,
  SchoolClass,
  SchoolConfig,
  StaffUser,
  StudentRecord,
  UserRole,
} from '../types/school';
import {
  ACCOUNT_FEATURE_OPTIONS,
  DEFAULT_ENABLED_FEATURES,
  PLAN_DEFINITIONS,
  PLAN_LIST,
  getEffectiveDailyScanLimit,
  getEffectiveEnabledFeatures,
  getEffectivePlan,
  getEffectivePlanId,
  getScansUsedToday,
  hasCustomScanOverride,
  summarizeEnabledFeatures,
} from '../utils/plans';
import {
  generateStrongPassword,
  hashAdminPassword,
  verifyAdminPassword,
} from '../utils/adminCrypto';
import { AcademyBackupModal } from './AcademyBackupModal';
import { AdminActivityTab } from './AdminActivityTab';
import { AdminNoticesTab } from './AdminNoticesTab';
import { AdminRecoveryVault } from './AdminRecoveryVault';
import { AdminWarningsTab } from './AdminWarningsTab';
import { AiApiLiveMonitorCard } from './AiApiLiveMonitorCard';

interface HiddenAdminPanelProps {
  currentUser: StaffUser;
  isWebsiteOwner: boolean;
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  onClose: () => void;
  onUsersUpdated: (users: StaffUser[]) => void;
  onLegacyMigrated?: () => Promise<void>;
}

const PRESET_DAYS = [
  { label: '7 Days', value: 7 },
  { label: '15 Days', value: 15 },
  { label: '30 Days', value: 30 },
  { label: '90 Days', value: 90 },
  { label: '1 Year', value: 365 },
  { label: 'Unlimited', value: 0 },
];

export function HiddenAdminPanel({
  currentUser,
  isWebsiteOwner,
  schoolConfig,
  classes,
  studentsByClass,
  onClose,
  onUsersUpdated,
  onLegacyMigrated,
}: HiddenAdminPanelProps) {
  const [loadingLock, setLoadingLock] = useState(true);
  const [lockDoc, setLockDoc] = useState<AdminLockDoc | null>(null);
  const [unlocked, setUnlocked] = useState(false);

  // Unlock / Setup form state
  const [gatePassword, setGatePassword] = useState('');
  const [gateConfirm, setGateConfirm] = useState('');
  const [showGatePw, setShowGatePw] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);
  const [gateBusy, setGateBusy] = useState(false);

  // Tab navigation
  const [adminTab, setAdminTab] = useState<
    'users' | 'activity' | 'warnings' | 'notices' | 'trash' | 'system'
  >('users');

  // Users list state
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<
    'all' | 'active' | 'expired' | 'deactivated' | 'pw_changed'
  >('all');
  const [showCreateUserForm, setShowCreateUserForm] = useState(false);
  const [selectedAcademyUser, setSelectedAcademyUser] = useState<StaffUser | null>(null);
  const [selectedAcademyData, setSelectedAcademyData] = useState<{
    schoolConfig: SchoolConfig;
    classes: SchoolClass[];
    studentsByClass: Record<string, StudentRecord[]>;
  } | null>(null);
  const [loadingAcademyUid, setLoadingAcademyUid] = useState<string | null>(null);
  const [migratingLegacy, setMigratingLegacy] = useState(false);
  const [panelMsg, setPanelMsg] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);

  // Activity, Warnings & Notices state
  const [activityLogs, setActivityLogs] = useState<CrossAcademyAuditLogItem[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(false);
  const [activityFailedShards, setActivityFailedShards] = useState(0);
  const [activityUserFilter, setActivityUserFilter] = useState('');

  const [warnings, setWarnings] = useState<AdminWarningRecord[]>([]);
  const [loadingWarnings, setLoadingWarnings] = useState(false);

  const [notices, setNotices] = useState<AdminNoticeRecord[]>([]);
  const [loadingNotices, setLoadingNotices] = useState(false);
  const [noticeTargetUid, setNoticeTargetUid] = useState('');

  // Create account form
  const [newName, setNewName] = useState('');
  const [newAcademyName, setNewAcademyName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState(() => generateStrongPassword(10));
  const [newRole, setNewRole] = useState<Extract<UserRole, 'teacher' | 'principal'>>('principal');
  const [newOwnerPrincipalId, setNewOwnerPrincipalId] = useState<string>(currentUser.uid);
  const [newDays, setNewDays] = useState<number>(30);
  const [newPlanId, setNewPlanId] = useState<PlanId>('starter');
  const [newCustomScanLimit, setNewCustomScanLimit] = useState<string>('');
  const [newFeatures, setNewFeatures] = useState<EnabledFeatures>({ ...DEFAULT_ENABLED_FEATURES });
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>(() =>
    classes[0] ? [classes[0].id] : []
  );
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [sendingResetUid, setSendingResetUid] = useState<string | null>(null);

  // Delete inline confirm
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);

  // Set / Cut exact validity days inline editor
  const [editingDaysUid, setEditingDaysUid] = useState<string | null>(null);
  const [editingDaysValue, setEditingDaysValue] = useState<string>('5');

  // Plan Upgrade, Custom Daily Scan Limit & Feature Access Editor modal state
  const [editingPlanUser, setEditingPlanUser] = useState<StaffUser | null>(null);
  const [editPlanId, setEditPlanId] = useState<PlanId>('starter');
  const [editCustomLimit, setEditCustomLimit] = useState<string>('');
  const [editFeatures, setEditFeatures] = useState<EnabledFeatures>({ ...DEFAULT_ENABLED_FEATURES });
  const [editSyncFeaturesToTeachers, setEditSyncFeaturesToTeachers] = useState<boolean>(true);
  const [editSyncDaysWithPlan, setEditSyncDaysWithPlan] = useState<boolean>(false);
  const [savingPlanEdit, setSavingPlanEdit] = useState<boolean>(false);

  // Change Admin Panel Password form
  const [showChangePw, setShowChangePw] = useState(false);
  const [nextAdminPw, setNextAdminPw] = useState('');
  const [nextAdminPwConfirm, setNextAdminPwConfirm] = useState('');
  const [savingAdminPw, setSavingAdminPw] = useState(false);

  // Multi-database shard health & failover alerts
  const [failoverEvents, setFailoverEvents] = useState<FailoverEvent[]>(() => loadFailoverEvents());
  const [shardProbes, setShardProbes] = useState<
    Record<string, { status: 'online' | 'missing' | 'quota' | 'error'; detail: string }>
  >({});
  const [probingShards, setProbingShards] = useState(false);

  const principalUsers = useMemo(
    () => users.filter((u) => u.role === 'principal'),
    [users]
  );

  const shardCounts = useMemo(() => getPrincipalCountsByShard(users), [users]);
  const nextSignupShard = useMemo(
    () => selectTargetDatabaseForNewPrincipal(shardCounts),
    [shardCounts]
  );

  const handleProbeShards = async () => {
    setProbingShards(true);
    try {
      const results = await Promise.all(DATABASE_SHARDS.map((s) => probeShardAvailability(s)));
      const next: typeof shardProbes = {};
      results.forEach((r) => {
        next[r.databaseId] = { status: r.status, detail: r.detail };
      });
      setShardProbes(next);
      setFailoverEvents(loadFailoverEvents());
    } finally {
      setProbingShards(false);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      const deactivated = isStaffAccountDeactivated(u);
      const expired = isStaffAccountExpired(u);
      if (userStatusFilter === 'active' && (deactivated || expired)) return false;
      if (userStatusFilter === 'expired' && !expired) return false;
      if (userStatusFilter === 'deactivated' && !deactivated) return false;
      if (userStatusFilter === 'pw_changed' && !u.lastPasswordChangedAt && !(u.passwordChangeCount && u.passwordChangeCount > 0)) {
        return false;
      }
      if (!q) return true;
      const academy = (u.academyName || '').toLowerCase();
      return (
        academy.includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
      );
    });
  }, [userSearch, userStatusFilter, users]);

  const unresolvedWarningsCount = useMemo(
    () => warnings.filter((w) => !w.resolved).length,
    [warnings]
  );

  const activeNoticesCount = useMemo(
    () =>
      notices.filter((n) => {
        if (!n.active) return false;
        const expMs = timestampToMillis(n.expiresAt);
        return expMs !== null && expMs > Date.now();
      }).length,
    [notices]
  );

  const pwChangedUsersCount = useMemo(
    () => users.filter((u) => Boolean(u.lastPasswordChangedAt) || (u.passwordChangeCount || 0) > 0).length,
    [users]
  );

  const getUserCounts = (u: StaffUser) => {
    const ownerUid = u.role === 'principal' ? u.uid : u.principalId || '';
    if (ownerUid !== currentUser.uid) {
      return { isOwnerTenant: false, classCount: 0, studentCount: 0 };
    }
    const clsList =
      u.role === 'principal'
        ? classes
        : classes.filter((c) => (u.assignedClassIds || []).includes(c.id));
    const stuCount = clsList.reduce(
      (sum, c) => sum + (studentsByClass[c.id]?.length || 0),
      0
    );
    return { isOwnerTenant: true, classCount: clsList.length, studentCount: stuCount };
  };

  const flashMsg = (msg: string) => {
    setPanelError(null);
    setPanelMsg(msg);
    window.setTimeout(() => setPanelMsg(null), 4500);
  };

  useEffect(() => {
    if (!isWebsiteOwner) {
      setLoadingLock(false);
      return;
    }
    let mounted = true;
    (async () => {
      try {
        const doc = await fetchAdminLock();
        if (mounted) setLockDoc(doc);
      } catch (err) {
        if (mounted) {
          setGateError(
            err instanceof Error ? err.message : 'Admin security lock load nahi ho saka.'
          );
        }
      } finally {
        if (mounted) setLoadingLock(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [isWebsiteOwner]);

  const loadWarnings = async () => {
    setLoadingWarnings(true);
    try {
      const list = await fetchAdminWarnings();
      setWarnings(list);
    } catch {
      // Keep panel usable even if warnings read fails
    } finally {
      setLoadingWarnings(false);
    }
  };

  const loadNotices = async () => {
    setLoadingNotices(true);
    try {
      const list = await fetchAllAdminNotices();
      setNotices(list);
    } catch {
      // Keep panel usable even if notices read fails
    } finally {
      setLoadingNotices(false);
    }
  };

  const loadCrossAcademyActivity = async (userList?: StaffUser[]) => {
    const source = userList && userList.length > 0 ? userList : users;
    if (source.length === 0) return;
    setLoadingActivity(true);
    try {
      const { logs, failedCount } = await fetchCrossAcademyAuditLogs(source, 40);
      setActivityLogs(logs);
      setActivityFailedShards(failedCount);
    } catch {
      setActivityFailedShards(1);
    } finally {
      setLoadingActivity(false);
    }
  };

  const loadUsers = async () => {
    setLoadingUsers(true);
    try {
      const list = await fetchAllStaffUsers();
      list.sort((a, b) => a.email.localeCompare(b.email));
      setUsers(list);
      onUsersUpdated(list);
      void loadWarnings();
      void loadNotices();
      void loadCrossAcademyActivity(list);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Users load nahi ho sake.');
    } finally {
      setLoadingUsers(false);
    }
  };

  const handleResolveWarning = async (warningId: string) => {
    await resolveAdminWarning(warningId, currentUser.uid);
    setWarnings((prev) =>
      prev.map((w) =>
        w.id === warningId ? { ...w, resolved: true, resolvedByUid: currentUser.uid } : w
      )
    );
    flashMsg('Warning resolved mark ho gayi.');
  };

  const handleDeleteWarning = async (warningId: string) => {
    await deleteAdminWarning(warningId);
    setWarnings((prev) => prev.filter((w) => w.id !== warningId));
    flashMsg('Warning delete ho gayi.');
  };

  const handleCreateNotice = async (params: {
    targetType: AdminNoticeTargetType;
    targetUser?: StaffUser | null;
    title: string;
    message: string;
    severity: AdminNoticeSeverity;
    durationDays: number;
    allowDismiss: boolean;
  }) => {
    await createAdminNotice({ ...params, createdBy: currentUser });
    await loadNotices();
    flashMsg(
      params.targetType === 'global'
        ? `Global website notice publish ho gaya (${params.durationDays} din ke liye).`
        : `Notice send ho gaya to ${params.targetUser?.email} (${params.durationDays} din).`
    );
  };

  const handleToggleNoticeActive = async (noticeId: string, active: boolean) => {
    await toggleAdminNoticeActive(noticeId, active);
    setNotices((prev) => prev.map((n) => (n.id === noticeId ? { ...n, active } : n)));
    flashMsg(active ? 'Notice dubara live kar diya gaya.' : 'Notice pause kar diya gaya.');
  };

  const handleDeleteNotice = async (noticeId: string) => {
    await deleteAdminNotice(noticeId);
    setNotices((prev) => prev.filter((n) => n.id !== noticeId));
    flashMsg('Notice delete ho gaya.');
  };

  const handleSetupFirstPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setGateError(null);
    if (gatePassword.length < 6) {
      setGateError('Admin password kam az kam 6 characters ka rakhein.');
      return;
    }
    if (gatePassword !== gateConfirm) {
      setGateError('Dono passwords same nahi hain.');
      return;
    }
    setGateBusy(true);
    try {
      const hashed = await hashAdminPassword(gatePassword);
      await saveAdminLock({ ...hashed, updatedBy: currentUser.uid });
      setLockDoc({ ...hashed, updatedBy: currentUser.uid });
      setGatePassword('');
      setGateConfirm('');
      setUnlocked(true);
      await loadUsers();
      flashMsg('Admin Panel password set aur encrypt ho gaya!');
    } catch (err) {
      setGateError(err instanceof Error ? err.message : 'Password save nahi ho saka.');
    } finally {
      setGateBusy(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lockDoc) return;
    setGateError(null);
    setGateBusy(true);
    try {
      const ok = await verifyAdminPassword(
        gatePassword,
        lockDoc.salt,
        lockDoc.passwordHash,
        lockDoc.iterations
      );
      if (!ok) {
        setGateError('Ghalat Admin Password! Dobara koshish karein.');
        return;
      }
      setGatePassword('');
      setUnlocked(true);
      await loadUsers();
    } catch {
      setGateError('Password verify karne mein error aaya.');
    } finally {
      setGateBusy(false);
    }
  };

  // Ensure first class is selected automatically if classes load after mount
  useEffect(() => {
    if (classes.length > 0 && selectedClassIds.length === 0) {
      setSelectedClassIds([classes[0].id]);
    }
  }, [classes, selectedClassIds.length]);

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setPanelError(null);
    setCreateError(null);
    setCreateSuccess(null);
    const trimmedEmail = newEmail.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      const msg = 'Valid email address darj karein (e.g. academy@school.com).';
      setPanelError(msg);
      setCreateError(msg);
      return;
    }
    if (newPassword.length < 6) {
      const msg = 'Password kam az kam 6 characters ka hona chahiye.';
      setPanelError(msg);
      setCreateError(msg);
      return;
    }
    if (newRole === 'principal' && !newAcademyName.trim()) {
      const msg = 'Principal account ke liye Academy / School Name darj karein.';
      setPanelError(msg);
      setCreateError(msg);
      return;
    }
    if (
      newRole === 'teacher' &&
      newOwnerPrincipalId === currentUser.uid &&
      classes.length > 0 &&
      selectedClassIds.length === 0
    ) {
      const msg = 'Teacher ke liye kam az kam 1 class select karein.';
      setPanelError(msg);
      setCreateError(msg);
      return;
    }

    setCreating(true);
    try {
      const parsedCustomLimit =
        newCustomScanLimit.trim() !== '' ? Math.max(1, Math.min(1000, Math.floor(Number(newCustomScanLimit)))) : null;
      const selectedPrincipal = principalUsers.find((p) => p.uid === newOwnerPrincipalId);
      const resolvedAcademy =
        newAcademyName.trim() ||
        (newRole === 'principal'
          ? `${newName.trim() || 'New'} Academy`
          : selectedPrincipal?.academyName || schoolConfig.schoolName);
      const created = await provisionStaffAccountWithExpiry({
        email: trimmedEmail,
        password: newPassword,
        displayName: newName.trim() || trimmedEmail.split('@')[0],
        academyName: resolvedAcademy,
        role: newRole,
        ownerPrincipalId: newRole === 'principal' ? undefined : newOwnerPrincipalId,
        assignedClassIds:
          newRole === 'principal'
            ? []
            : newOwnerPrincipalId === currentUser.uid
              ? selectedClassIds
              : [],
        validityDays: newDays,
        planId: newPlanId,
        customDailyScanLimit: Number.isFinite(parsedCustomLimit) ? parsedCustomLimit : null,
        enabledFeatures: newFeatures,
        existingUsersForSharding: users,
      });
      const updated = [...users, created].sort((a, b) => a.email.localeCompare(b.email));
      setUsers(updated);
      onUsersUpdated(updated);
      const dbLabel =
        normalizeDatabaseId(created.databaseId) === PRIMARY_DATABASE_ID
          ? 'Primary DB'
          : created.databaseId;
      const successText = `${created.academyName || created.email} (${PLAN_DEFINITIONS[newPlanId].name} · ${newDays === 0 ? 'Unlimited' : `${newDays} days`} · ${summarizeEnabledFeatures(created)}) account "${dbLabel}" par ban gaya!`;
      flashMsg(successText);
      setCreateSuccess(successText);
      setNewName('');
      setNewAcademyName('');
      setNewEmail('');
      setNewCustomScanLimit('');
      setNewFeatures({ ...DEFAULT_ENABLED_FEATURES });
      setNewPassword(generateStrongPassword(10));
    } catch (err) {
      const code = (err as { code?: string } | null)?.code || '';
      const raw = err instanceof Error ? err.message : String(err);
      let friendly = raw;
      if (code === 'auth/email-already-in-use' || raw.includes('auth/email-already-in-use')) {
        friendly = 'Ye email pehle se registered hai. Koi doosra email use karein.';
      } else if (code === 'auth/invalid-email' || raw.includes('auth/invalid-email')) {
        friendly = 'Email format sahih nahi hai.';
      } else if (code === 'auth/weak-password' || raw.includes('auth/weak-password')) {
        friendly = 'Password kamzor hai — kam az kam 6 strong characters rakhein.';
      } else if (code === 'auth/operation-not-allowed' || raw.includes('auth/operation-not-allowed')) {
        friendly =
          'Firebase Console mein Email/Password Sign-In enable karein (Authentication -> Sign-in method -> Email/Password).';
      } else if (code === 'auth/network-request-failed' || raw.includes('network-request-failed')) {
        friendly = 'Internet / network connection check karein aur dubara try karein.';
      } else if (raw.includes('Missing or insufficient permissions') || raw.includes('permission-denied')) {
        friendly =
          'Firestore permission denied: Verify karein ke aap verified Owner email (hbontop01@gmail.com) se signed in hain.';
      }
      setPanelError(friendly);
      setCreateError(friendly);
    } finally {
      setCreating(false);
    }
  };

  const handleOpenAcademyBackup = async (u: StaffUser) => {
    setPanelError(null);
    setLoadingAcademyUid(u.uid);
    try {
      const targetPrincipalId = u.role === 'principal' ? u.uid : u.principalId || currentUser.uid;
      const targetDbId = normalizeDatabaseId(u.databaseId);
      if (targetPrincipalId === currentUser.uid && targetDbId === PRIMARY_DATABASE_ID) {
        setSelectedAcademyData({ schoolConfig, classes, studentsByClass });
      } else {
        const data = await fetchClassesAndStudentsForAdminBackup(targetPrincipalId, targetDbId);
        setSelectedAcademyData(data);
      }
      setSelectedAcademyUser(u);
    } catch (err) {
      setPanelError(
        err instanceof Error ? err.message : 'Is academy ke isolated records load nahi ho sake.'
      );
    } finally {
      setLoadingAcademyUid(null);
    }
  };

  const handleMigrateLegacyData = async () => {
    setPanelError(null);
    setMigratingLegacy(true);
    try {
      const res = await migrateLegacyDocsToOwner(currentUser.uid);
      await loadUsers();
      if (onLegacyMigrated) {
        await onLegacyMigrated();
      }
      const total =
        (res.schoolConfigMigrated ? 1 : 0) +
        res.classesUpdated +
        res.studentsUpdated +
        res.invitesUpdated +
        res.usersUpdated;
      flashMsg(
        total === 0
          ? 'Tamam documents pehle se principalId ke sath isolated hain!'
          : `Legacy migration complete: ${res.classesUpdated} classes, ${res.studentsUpdated} students, ${res.invitesUpdated} invites, ${res.usersUpdated} users tagged.`
      );
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Legacy migration fail ho gayi.');
    } finally {
      setMigratingLegacy(false);
    }
  };

  const handleExtendDays = async (user: StaffUser, addDays: number) => {
    setPanelError(null);
    try {
      let nextExpiry;
      let nextValidityDays = addDays;
      if (addDays === 0) {
        nextExpiry = null;
        nextValidityDays = 0;
      } else {
        const currentExpMs = timestampToMillis(user.expiresAt);
        const baseMs = currentExpMs && currentExpMs > Date.now() ? currentExpMs : Date.now();
        const totalMs = baseMs + addDays * 24 * 60 * 60 * 1000;
        const daysFromNow = Math.ceil((totalMs - Date.now()) / (1000 * 60 * 60 * 24));
        nextExpiry = computeExpiresAtFromDays(daysFromNow);
        nextValidityDays = daysFromNow;
      }
      await updateStaffAccountAccess(user.uid, {
        accountActive: true,
        validityDays: nextValidityDays,
        expiresAt: nextExpiry,
      });
      await loadUsers();
      flashMsg(
        addDays === 0
          ? `${user.email} ko Unlimited access mil gaya.`
          : `${user.email} mein +${addDays} days add ho gaye.`
      );
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleSetExactDays = async (user: StaffUser, exactDays: number) => {
    setPanelError(null);
    const cleanDays = Math.max(0, Math.min(3650, Math.floor(Number(exactDays) || 0)));
    try {
      const nextExpiry =
        cleanDays === 0
          ? Timestamp.fromMillis(Date.now() - 60_000)
          : computeExpiresAtFromDays(cleanDays);
      await updateStaffAccountAccess(user.uid, {
        accountActive: true,
        validityDays: cleanDays,
        expiresAt: nextExpiry,
      });
      setEditingDaysUid(null);
      await loadUsers();
      flashMsg(
        cleanDays === 0
          ? `${user.email} ki validity khatam (0 days — Expired) kar di gayi.`
          : `${user.email} ki validity ab exactly ${cleanDays} day${cleanDays === 1 ? '' : 's'} set ho gayi.`
      );
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Days update failed.');
    }
  };

  const handleCutDays = async (user: StaffUser, cutDays: number) => {
    const currentRemaining = getRemainingDays(user.expiresAt);
    if (currentRemaining === null) {
      setEditingDaysUid(user.uid);
      setEditingDaysValue('5');
      return;
    }
    const nextDays = Math.max(0, currentRemaining - cutDays);
    await handleSetExactDays(user, nextDays);
  };

  const openPlanEditor = (u: StaffUser) => {
    setEditingPlanUser(u);
    setEditPlanId(getEffectivePlanId(u));
    setEditCustomLimit(hasCustomScanOverride(u) ? String(u.customDailyScanLimit) : '');
    setEditFeatures(getEffectiveEnabledFeatures(u));
    setEditSyncFeaturesToTeachers(u.role === 'principal');
    setEditSyncDaysWithPlan(false);
  };

  const handleSavePlanAndLimit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlanUser) return;
    setPanelError(null);
    setSavingPlanEdit(true);
    try {
      const trimmed = editCustomLimit.trim();
      const parsedCustom =
        trimmed === ''
          ? null
          : Math.max(1, Math.min(1000, Math.floor(Number(trimmed))));
      if (trimmed !== '' && (!Number.isFinite(parsedCustom) || parsedCustom === null)) {
        setPanelError('Custom daily scan limit 1 se 1000 ke darmiyan valid number hona chahiye.');
        setSavingPlanEdit(false);
        return;
      }
      const planDef = PLAN_DEFINITIONS[editPlanId];
      const payload: {
        planId: PlanId;
        customDailyScanLimit: number | null;
        enabledFeatures: EnabledFeatures;
        syncFeaturesToTeachers: boolean;
        validityDays?: number;
        expiresAt?: Timestamp | null;
      } = {
        planId: editPlanId,
        customDailyScanLimit: parsedCustom,
        enabledFeatures: editFeatures,
        syncFeaturesToTeachers: editingPlanUser.role === 'principal' && editSyncFeaturesToTeachers,
      };
      if (editSyncDaysWithPlan) {
        payload.validityDays = planDef.durationDays;
        payload.expiresAt = computeExpiresAtFromDays(planDef.durationDays);
      }
      const syncedTeachers = await updateStaffPlanAndLimits(editingPlanUser.uid, payload);
      await loadUsers();
      const effectiveLimit = parsedCustom ?? planDef.dailyScanLimit;
      const teacherNote = syncedTeachers > 0 ? ` · ${syncedTeachers} teacher(s) synced` : '';
      flashMsg(
        `${editingPlanUser.email} updated: ${planDef.name} · ${effectiveLimit} AI scans/day${
          parsedCustom !== null ? ' (Custom Limit)' : ''
        } · Features saved${teacherNote}${editSyncDaysWithPlan ? ` · Validity set to ${planDef.durationDays} days` : ''}.`
      );
      setEditingPlanUser(null);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Plan & features update failed.');
    } finally {
      setSavingPlanEdit(false);
    }
  };

  const handleToggleActive = async (user: StaffUser) => {
    setPanelError(null);
    const nextActive = isStaffAccountDeactivated(user);
    try {
      await updateStaffAccountAccess(user.uid, { accountActive: nextActive });
      await loadUsers();
      flashMsg(`${user.email} ${nextActive ? 'Reactivate' : 'Deactivate'} ho gaya.`);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Status change failed.');
    }
  };

  const handleDeleteUser = async (uid: string, email: string) => {
    setPanelError(null);
    try {
      const targetUser = users.find((u) => u.uid === uid);
      await deleteStaffUserRecord(uid, {
        academyName: targetUser?.academyName || targetUser?.displayName,
      });
      setConfirmDeleteUid(null);
      if (selectedAcademyUser?.uid === uid) setSelectedAcademyUser(null);
      await loadUsers();
      flashMsg(`${email} ka record 15-day Recovery Vault mein archive ho kar hata diya gaya.`);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleSaveAcademyName = async (uid: string, academyName: string) => {
    setPanelError(null);
    try {
      await updateStaffAccountAccess(uid, { academyName });
      const updated = users.map((u) => (u.uid === uid ? { ...u, academyName } : u));
      setUsers(updated);
      onUsersUpdated(updated);
      setSelectedAcademyUser((prev) => (prev && prev.uid === uid ? { ...prev, academyName } : prev));
      flashMsg(`Academy name "${academyName}" save ho gaya.`);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Academy name update failed.');
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (nextAdminPw.length < 6 || nextAdminPw !== nextAdminPwConfirm) {
      setPanelError('Naya password kam az kam 6 characters aur dono boxes mein same hona chahiye.');
      return;
    }
    setSavingAdminPw(true);
    try {
      const hashed = await hashAdminPassword(nextAdminPw);
      await saveAdminLock({ ...hashed, updatedBy: currentUser.uid });
      setLockDoc({ ...hashed, updatedBy: currentUser.uid });
      setNextAdminPw('');
      setNextAdminPwConfirm('');
      setShowChangePw(false);
      flashMsg('Admin Panel password update ho gaya!');
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Password change failed.');
    } finally {
      setSavingAdminPw(false);
    }
  };

  const copyCredentials = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(label);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSendPasswordReset = async (user: StaffUser) => {
    const targetEmail = (user.email || '').trim();
    if (!isWebsiteOwner || !targetEmail) return;
    setPanelError(null);
    setSendingResetUid(user.uid);
    try {
      await sendPasswordResetEmail(auth, targetEmail);
      flashMsg(`Password reset link "${targetEmail}" par bhej diya gaya hai.`);
    } catch (err) {
      setPanelError(
        err instanceof Error ? err.message : 'Password reset email send failed.'
      );
    } finally {
      setSendingResetUid(null);
    }
  };

  if (!isWebsiteOwner) {
    return (
      <div className="admin-panel__box">
        <Lock className="admin-panel__icon" />
        <h2 className="admin-panel__heading">Restricted Area</h2>
        <p className="admin-panel__text">
          Ye master Admin Panel sirf Website Owner ({BOOTSTRAPPED_PRINCIPAL_EMAIL}) ke liye hai. Kisi bhi regular Principal account ko iski access nahi hai.
        </p>
        <button
          type="button"
          onClick={onClose}
          className="admin-panel__btn"
        >
          Back to App
        </button>
      </div>
    );
  }

  if (loadingLock) {
    return (
      <div className="admin-panel__box--2">
        <div className="admin-panel__box--3" />
        <p className="admin-panel__text--2">Verifying security lock...</p>
      </div>
    );
  }

  // PASSWORD GATE (First-run setup OR Unlock)
  if (!unlocked) {
    const isFirstSetup = !lockDoc;
    return (
      <div className="admin-panel__box--4">
        <div className="admin-panel__box--5">
          <div className="admin-panel__box--6">
            <ShieldCheck className="admin-panel__icon--2" />
          </div>
          <div>
            <h1 className="admin-panel__title">
              {isFirstSetup ? 'Set Admin Panel Password' : 'Admin Control Center'}
            </h1>
            <p className="admin-panel__text--3">
              {isFirstSetup
                ? 'Pehli dafa apna secret Admin password set karein'
                : 'Aage barhne ke liye Admin password darj karein'}
            </p>
          </div>
        </div>

        <form
          onSubmit={isFirstSetup ? handleSetupFirstPassword : handleUnlock}
          className="admin-panel__form"
        >
          {gateError && (
            <div className="admin-panel__box--7">
              {gateError}
            </div>
          )}

          <div>
            <label className="admin-panel__field-label">
              {isFirstSetup ? 'New Admin Password' : 'Admin Password'}
            </label>
            <div className="admin-panel__box--8">
              <KeyRound className="admin-panel__icon--3" />
              <input
                type={showGatePw ? 'text' : 'password'}
                required
                autoFocus
                minLength={6}
                value={gatePassword}
                onChange={(e) => setGatePassword(e.target.value)}
                placeholder="Enter secret password"
                className="admin-panel__input"
              />
              <button
                type="button"
                onClick={() => setShowGatePw((v) => !v)}
                className="admin-panel__btn--2"
                aria-label="Toggle password visibility"
              >
                {showGatePw ? <EyeOff className="admin-panel__icon--4" /> : <Eye className="admin-panel__icon--4" />}
              </button>
            </div>
          </div>

          {isFirstSetup && (
            <div>
              <label className="admin-panel__field-label">
                Confirm Admin Password
              </label>
              <input
                type={showGatePw ? 'text' : 'password'}
                required
                minLength={6}
                value={gateConfirm}
                onChange={(e) => setGateConfirm(e.target.value)}
                placeholder="Re-enter password"
                className="admin-panel__input--2"
              />
              <p className="admin-panel__text--4">
                Ye password PBKDF2-SHA256 salted hash ke tor par Firestore mein encrypt ho kar save hota hai — plain password kahin bhi store nahi hota.
              </p>
            </div>
          )}

          <div className="admin-panel__box--9">
            <button
              type="submit"
              disabled={gateBusy}
              className="admin-panel__btn--3"
            >
              <Unlock className="admin-panel__icon--4" />
              {gateBusy ? 'Checking...' : isFirstSetup ? 'Save & Unlock Panel' : 'Unlock Admin Panel'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="admin-panel__btn--4"
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    );
  }

  // UNLOCKED ADMIN CONSOLE
  return (
    <div className="admin-panel__box--10 animate-view-in">
      {/* Vibrant Gradient Admin Header Banner */}
      <div className="admin-panel__box--11">
        <div className="admin-panel__box--12">
          <button
            type="button"
            onClick={onClose}
            className="admin-panel__btn--5"
            aria-label="Back to Dashboard"
          >
            <ArrowLeft className="admin-panel__icon--4" />
          </button>
          <div className="admin-panel__box--13">
            <h1 className="admin-panel__title--2">
              Admin Control Center
            </h1>
            <p className="admin-panel__text--3">
              Users, plans, AI scan limits, activity, warnings aur notices ek jagah se manage karein
            </p>
          </div>
        </div>

        <div className="admin-panel__box--14">
          <button
            type="button"
            disabled={migratingLegacy}
            onClick={handleMigrateLegacyData}
            className="admin-panel__btn--6"
          >
            <RefreshCw className={`rs-w-3_5 rs-h-3_5 ${migratingLegacy ? 'rs-animate-spin' : ''}`} />
            {migratingLegacy ? 'Migrating...' : 'Tag Legacy Data'}
          </button>
          <button
            type="button"
            onClick={() => setShowChangePw((v) => !v)}
            className="admin-panel__btn--7"
          >
            <KeyRound className="admin-panel__icon--5" />
            Change Password
          </button>
          <button
            type="button"
            onClick={() => {
              setUnlocked(false);
              setGatePassword('');
            }}
            className="admin-panel__btn--8"
          >
            <Lock className="admin-panel__icon--5" />
            Lock Panel
          </button>
        </div>
      </div>

      {panelError && (
        <div className="admin-panel__box--15">
          <AlertTriangle className="admin-panel__icon--6" />
          <span>{panelError}</span>
        </div>
      )}
      {panelMsg && (
        <div className="admin-panel__box--16">
          <Check className="admin-panel__icon--6" />
          <span>{panelMsg}</span>
        </div>
      )}

      {/* 4-Column Live KPI Summary Strip */}
      <div className="admin-panel__box--17">
        <button
          type="button"
          onClick={() => {
            setAdminTab('users');
            setUserStatusFilter('all');
          }}
          className="admin-panel__btn--9"
        >
          <div className="admin-panel__box--18">
            <Users className="admin-panel__icon--7" />
          </div>
          <div className="admin-panel__box--13">
            <p className="admin-panel__text--5">Total Accounts</p>
            <p className="admin-panel__text--6 font-mono-num">
              {users.length}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setAdminTab('users');
            setUserStatusFilter('active');
          }}
          className="admin-panel__btn--10"
        >
          <div className="admin-panel__box--19">
            <ShieldCheck className="admin-panel__icon--7" />
          </div>
          <div className="admin-panel__box--13">
            <p className="admin-panel__text--5">Active Accounts</p>
            <p className="admin-panel__text--7 font-mono-num">
              {users.filter((u) => !isStaffAccountDeactivated(u) && !isStaffAccountExpired(u)).length}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setAdminTab('warnings');
            if (warnings.length === 0) void loadWarnings();
          }}
          className="admin-panel__btn--11"
        >
          <div className="admin-panel__box--20">
            <ShieldAlert className="admin-panel__icon--7" />
          </div>
          <div className="admin-panel__box--13">
            <p className="admin-panel__text--5">Active Warnings</p>
            <p className="admin-panel__text--8 font-mono-num">
              {unresolvedWarningsCount}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setAdminTab('notices');
            if (notices.length === 0) void loadNotices();
          }}
          className="admin-panel__btn--12"
        >
          <div className="admin-panel__box--21">
            <Bell className="admin-panel__icon--7" />
          </div>
          <div className="admin-panel__box--13">
            <p className="admin-panel__text--5">Live Notices</p>
            <p className="admin-panel__text--9 font-mono-num">
              {activeNoticesCount}
            </p>
          </div>
        </button>
      </div>

      <div className="admin-panel__box--22">
        {(
          [
            {
              id: 'users',
              label: 'Users',
              icon: Users,
              badge: users.length,
              activeCls: 'rs-bg-gradient-to-r rs-from-blue-600 rs-to-indigo-600 rs-text-white rs-shadow-0-10px-24px-10px-rgba-37-99-235-0-65',
              idleIconCls: 'rs-bg-blue-50 rs-text-blue-700',
              idleHoverCls: 'rs-h-border-blue-300 rs-h-bg-blue-50-40',
            },
            {
              id: 'activity',
              label: 'Activity',
              icon: Activity,
              badge: activityLogs.length,
              activeCls: 'rs-bg-gradient-to-r rs-from-cyan-600 rs-to-teal-600 rs-text-white rs-shadow-0-10px-24px-10px-rgba-8-145-178-0-65',
              idleIconCls: 'rs-bg-cyan-50 rs-text-cyan-700',
              idleHoverCls: 'rs-h-border-cyan-300 rs-h-bg-cyan-50-40',
            },
            {
              id: 'warnings',
              label: 'Warnings',
              icon: ShieldAlert,
              badge: unresolvedWarningsCount,
              activeCls: 'rs-bg-gradient-to-r rs-from-amber-500 rs-to-rose-600 rs-text-white rs-shadow-0-10px-24px-10px-rgba-225-29-72-0-6',
              idleIconCls: 'rs-bg-rose-50 rs-text-rose-700',
              idleHoverCls: 'rs-h-border-rose-300 rs-h-bg-rose-50-40',
            },
            {
              id: 'notices',
              label: 'Notices',
              icon: Bell,
              badge: activeNoticesCount,
              activeCls: 'rs-bg-gradient-to-r rs-from-violet-600 rs-to-fuchsia-600 rs-text-white rs-shadow-0-10px-24px-10px-rgba-124-58-237-0-65',
              idleIconCls: 'rs-bg-violet-50 rs-text-violet-700',
              idleHoverCls: 'rs-h-border-violet-300 rs-h-bg-violet-50-40',
            },
            {
              id: 'trash',
              label: 'Trash',
              icon: Trash2,
              badge: 0,
              activeCls: 'rs-bg-gradient-to-r rs-from-orange-500 rs-to-amber-600 rs-text-white rs-shadow-0-10px-24px-10px-rgba-234-88-12-0-6',
              idleIconCls: 'rs-bg-orange-50 rs-text-orange-700',
              idleHoverCls: 'rs-h-border-orange-300 rs-h-bg-orange-50-40',
            },
            {
              id: 'system',
              label: 'Shards',
              icon: Database,
              badge: 0,
              activeCls: 'rs-bg-gradient-to-r rs-from-emerald-600 rs-to-teal-600 rs-text-white rs-shadow-0-10px-24px-10px-rgba-5-150-105-0-65',
              idleIconCls: 'rs-bg-emerald-50 rs-text-emerald-700',
              idleHoverCls: 'rs-h-border-emerald-300 rs-h-bg-emerald-50-40',
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = adminTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setAdminTab(tab.id);
                if (tab.id === 'warnings' && warnings.length === 0) void loadWarnings();
                if (tab.id === 'notices' && notices.length === 0) void loadNotices();
                if (tab.id === 'activity' && activityLogs.length === 0) void loadCrossAcademyActivity();
              }}
              className={`rs-flex rs-items-center rs-justify-between rs-gap-2 rs-px-3_5 rs-py-3 rs-rounded-2xl rs-text-xs rs-font-extrabold rs-transition-all rs-whitespace-nowrap rs-shrink-0 rs-border ${
                active
                  ? `${tab.activeCls} rs-border-transparent`
                  : `rs-bg-white rs-border-slate-200 rs-text-slate-800 ${tab.idleHoverCls}`
              }`}
            >
              <span className="admin-panel__label">
                <span
                  className={`rs-w-7 rs-h-7 rs-rounded-lg rs-flex rs-items-center rs-justify-center rs-shrink-0 ${
                    active ? 'rs-bg-white-20 rs-text-white' : tab.idleIconCls
                  }`}
                >
                  <Icon className="admin-panel__icon--4" />
                </span>
                <span className="admin-panel__label--2">{tab.label}</span>
              </span>
              {tab.badge > 0 && (
                <span
                  className={`font-mono-num rs-text-11px rs-font-extrabold rs-shrink-0 ${
                    active ? 'rs-text-white' : 'rs-text-slate-600'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Live AI Scanner Quota & Model Health Monitor (1:00 PM PKT / 08:00 UTC Daily Cycle) */}
      <AiApiLiveMonitorCard defaultExpanded />

      {/* Optional Change Admin Panel Password Form (visible inside System or via header shortcut) */}
      {showChangePw && (
        <form
          onSubmit={handleChangeAdminPassword}
          className="admin-panel__form--2"
        >
          <div>
            <label className="admin-panel__field-label">
              New Admin Password
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={nextAdminPw}
              onChange={(e) => setNextAdminPw(e.target.value)}
              placeholder="Min 6 chars"
              className="admin-panel__input--3"
            />
          </div>
          <div>
            <label className="admin-panel__field-label">Confirm Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={nextAdminPwConfirm}
              onChange={(e) => setNextAdminPwConfirm(e.target.value)}
              placeholder="Re-enter"
              className="admin-panel__input--3"
            />
          </div>
          <button
            type="submit"
            disabled={savingAdminPw}
            className="admin-panel__btn--13"
          >
            {savingAdminPw ? 'Updating...' : 'Update Lock Password'}
          </button>
        </form>
      )}

      {adminTab === 'activity' && (
        <AdminActivityTab
          logs={activityLogs}
          users={users}
          loading={loadingActivity}
          failedShardCount={activityFailedShards}
          initialUserFilter={activityUserFilter}
          onClearInitialFilter={() => setActivityUserFilter('')}
          onRefresh={() => void loadCrossAcademyActivity()}
        />
      )}

      {adminTab === 'warnings' && (
        <AdminWarningsTab
          warnings={warnings}
          loading={loadingWarnings}
          onRefresh={() => void loadWarnings()}
          onResolve={handleResolveWarning}
          onDelete={handleDeleteWarning}
        />
      )}

      {adminTab === 'notices' && (
        <AdminNoticesTab
          users={users}
          notices={notices}
          loading={loadingNotices}
          preselectedTargetUid={noticeTargetUid}
          onClearPreselectedTarget={() => setNoticeTargetUid('')}
          onRefresh={() => void loadNotices()}
          onCreateNotice={handleCreateNotice}
          onToggleActive={handleToggleNoticeActive}
          onDelete={handleDeleteNotice}
        />
      )}

      {adminTab === 'system' && (
      <div className="admin-panel__box--23">
        <div className="admin-panel__box--24">
          <div className="admin-panel__box--25">
            <div className="admin-panel__box--26">
              <Database className="admin-panel__icon--4" />
            </div>
            <div>
              <h2 className="admin-panel__heading--2">
                Multi-Database Shard Router ({DATABASE_SHARDS.length} Databases)
              </h2>
              <p className="admin-panel__text--10">
                30 schools per shard · Auto-failover on quota limit · Next signup →{' '}
                <strong className="admin-panel__strong font-mono-num">
                  {nextSignupShard === PRIMARY_DATABASE_ID ? 'Primary' : nextSignupShard}
                </strong>
              </p>
            </div>
          </div>

          <div className="admin-panel__box--27">
            {failoverEvents.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  clearFailoverEvents();
                  setFailoverEvents([]);
                }}
                className="admin-panel__btn--14"
              >
                Clear Alerts
              </button>
            )}
            <button
              type="button"
              disabled={probingShards}
              onClick={handleProbeShards}
              className="admin-panel__btn--15"
            >
              <RefreshCw className={`rs-w-3_5 rs-h-3_5 ${probingShards ? 'rs-animate-spin' : ''}`} />
              {probingShards ? 'Checking...' : 'Test Shards'}
            </button>
          </div>
        </div>

        <div className="admin-panel__box--28">
          {DATABASE_SHARDS.map((shard) => {
            const count = shardCounts[shard] || 0;
            const pct = Math.min(100, Math.round((count / SHARD_SCHOOL_CAPACITY) * 100));
            const isPrimary = shard === PRIMARY_DATABASE_ID;
            const isNext = shard === nextSignupShard;
            const probe = shardProbes[shard];
            return (
              <div
                key={shard}
                className={`rs-border rs-rounded-2xl rs-p-3_5 rs-space-y-2 ${
                  isNext ? 'rs-border-3d5af1 rs-bg-indigo-50-30' : 'rs-border-slate-200 rs-bg-slate-50-50'
                }`}
              >
                <div className="admin-panel__box--29">
                  <span className="admin-panel__label--3">
                    {isPrimary ? 'Primary DB' : shard}
                  </span>
                  {isNext && (
                    <span className="admin-panel__label--4">
                      Active Target
                    </span>
                  )}
                </div>
                <p className="admin-panel__text--11 font-mono-num">{shard}</p>
                <div className="admin-panel__box--30">
                  <div className="admin-panel__box--31 font-mono-num">
                    <span className="admin-panel__label--5">
                      {count} / {SHARD_SCHOOL_CAPACITY} schools
                    </span>
                    <span className="admin-panel__label--6">{pct}%</span>
                  </div>
                  <div className="admin-panel__box--32">
                    <div
                      className={`rs-h-full rs-rounded-full ${
                        count >= SHARD_SCHOOL_CAPACITY ? 'rs-bg-amber-500' : 'rs-bg-emerald-600'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
                {probe && (
                  <p
                    className={`rs-text-10px rs-font-bold ${
                      probe.status === 'online'
                        ? 'rs-text-emerald-700'
                        : probe.status === 'missing'
                          ? 'rs-text-amber-700'
                          : 'rs-text-red-700'
                    }`}
                  >
                    {probe.status === 'online' ? '● ' : '▲ '}
                    {probe.detail}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {failoverEvents.length > 0 && (
          <div className="admin-panel__box--33">
            <p className="admin-panel__text--12">
              <AlertTriangle className="admin-panel__icon--5" />
              Recent Quota Failover / Shard Notices ({failoverEvents.length})
            </p>
            <div className="admin-panel__box--34">
              {failoverEvents.slice(0, 5).map((ev) => (
                <p key={ev.id}>
                  <span className="admin-panel__label--7 font-mono-num">
                    {new Date(ev.timestamp).toLocaleTimeString()}
                  </span>
                  {ev.message}
                </p>
              ))}
            </div>
          </div>
        )}
      </div>
      )}

      {adminTab === 'trash' && (
      <AdminRecoveryVault
        currentUser={currentUser}
        allUsers={users}
        schoolConfig={schoolConfig}
        classes={classes}
        studentsByClass={studentsByClass}
        onDataRestored={async () => {
          await loadUsers();
          if (onLegacyMigrated) {
            await onLegacyMigrated();
          }
        }}
      />
      )}

      {adminTab === 'users' && (
      <div className="admin-panel__box--35">
      <div className="admin-panel__box--36">
        <div className="admin-panel__box--37">
          {(
            [
              { id: 'all', label: `All (${users.length})`, activeCls: 'rs-bg-gradient-to-r rs-from-blue-600 rs-to-indigo-600 rs-text-white rs-shadow-sm' },
              {
                id: 'active',
                label: `Active (${users.filter((u) => !isStaffAccountDeactivated(u) && !isStaffAccountExpired(u)).length})`,
                activeCls: 'rs-bg-gradient-to-r rs-from-emerald-500 rs-to-teal-600 rs-text-white rs-shadow-sm',
              },
              {
                id: 'expired',
                label: `Expired (${users.filter((u) => isStaffAccountExpired(u)).length})`,
                activeCls: 'rs-bg-gradient-to-r rs-from-amber-500 rs-to-orange-500 rs-text-white rs-shadow-sm',
              },
              {
                id: 'deactivated',
                label: `Deactivated (${users.filter((u) => isStaffAccountDeactivated(u)).length})`,
                activeCls: 'rs-bg-gradient-to-r rs-from-rose-500 rs-to-red-600 rs-text-white rs-shadow-sm',
              },
              {
                id: 'pw_changed',
                label: `Password Changed (${pwChangedUsersCount})`,
                activeCls: 'rs-bg-gradient-to-r rs-from-violet-500 rs-to-purple-600 rs-text-white rs-shadow-sm',
              },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setUserStatusFilter(f.id)}
              className={`rs-px-3 rs-py-1_5 rs-text-xs rs-font-extrabold rs-rounded-xl rs-transition-all rs-whitespace-nowrap rs-shrink-0 ${
                userStatusFilter === f.id
                  ? f.activeCls
                  : 'rs-bg-slate-100 rs-text-slate-700 rs-h-bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowCreateUserForm((v) => !v)}
          className="admin-panel__btn--16"
        >
          <UserPlus className="admin-panel__icon--4" />
          {showCreateUserForm ? 'Hide Create Form' : 'Create New Account'}
        </button>
      </div>

      {/* Create New Account with Days Limit */}
      {showCreateUserForm && (
      <form
        onSubmit={handleCreateAccount}
        noValidate
        className="admin-panel__form--3"
      >
        <div className="admin-panel__box--25">
          <div className="admin-panel__box--38 grad-subusers">
            <UserPlus className="admin-panel__icon--4" />
          </div>
          <div>
            <h2 className="admin-panel__heading--3">
              Create Staff Account (With Days Limit)
            </h2>
            <p className="admin-panel__text--10">
              Ye seedha Firebase Auth mein Email/Password account banata hai aur specified dino ke baad server par auto-expire ho jata hai.
            </p>
          </div>
        </div>

        <div className="admin-panel__box--39">
          <div>
            <label className="admin-panel__field-label">
              Academy / School Name {newRole === 'principal' ? '*' : '(optional)'}
            </label>
            <input
              type="text"
              required={newRole === 'principal'}
              maxLength={120}
              value={newAcademyName}
              onChange={(e) => setNewAcademyName(e.target.value)}
              placeholder="e.g. Al-Noor Science Academy"
              className="admin-panel__input--4"
            />
          </div>
          <div>
            <label className="admin-panel__field-label">Full Name *</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Sir Ahmed"
              className="admin-panel__input--4"
            />
          </div>
          <div>
            <label className="admin-panel__field-label">Email Address *</label>
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="teacher@school.com"
              className="admin-panel__input--4"
            />
          </div>
          <div>
            <label className="admin-panel__field-label">Password *</label>
            <div className="admin-panel__box--40">
              <input
                type="text"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="admin-panel__input--5 font-mono-num"
              />
              <button
                type="button"
                title="Generate random strong password"
                onClick={() => setNewPassword(generateStrongPassword(10))}
                className="admin-panel__btn--17"
              >
                <RefreshCw className="admin-panel__icon--5" />
              </button>
              <button
                type="button"
                title="Copy credentials"
                onClick={() =>
                  copyCredentials(
                    'new',
                    `Email: ${newEmail}\nPassword: ${newPassword}\nValidity: ${newDays === 0 ? 'Unlimited' : `${newDays} days`}`
                  )
                }
                className="admin-panel__btn--17"
              >
                {copiedKey === 'new' ? <Check className="admin-panel__icon--8" /> : <Copy className="admin-panel__icon--5" />}
              </button>
            </div>
          </div>
        </div>

        {/* Plan Selector & Custom Scan Limit */}
        <div className="admin-panel__box--41">
          <div className="admin-panel__box--42">
            <label className="admin-panel__field-label--2">
              <Crown className="admin-panel__icon--9" />
              Subscription Plan (Select to auto-set features &amp; daily AI scan limit)
            </label>
            <span className="admin-panel__label--8">
              Active limit: {newCustomScanLimit.trim() !== '' ? `${newCustomScanLimit} (Custom)` : `${PLAN_DEFINITIONS[newPlanId].dailyScanLimit}`} pages/day
            </span>
          </div>
          <div className="admin-panel__box--43">
            {PLAN_LIST.map((plan) => {
              const selected = newPlanId === plan.id;
              return (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => {
                    setNewPlanId(plan.id);
                    setNewDays(plan.durationDays);
                  }}
                  className={`rs-text-left rs-rounded-xl rs-border rs-p-3 rs-transition-all ${
                    selected
                      ? 'rs-border-emerald-500 rs-bg-emerald-50 rs-ring-2 rs-ring-emerald-200'
                      : 'rs-border-slate-200 rs-bg-white rs-h-border-slate-300'
                  }`}
                >
                  <div className="admin-panel__box--44">
                    <span className="admin-panel__label--9">{plan.name}</span>
                    <span className="admin-panel__label--10">{plan.priceLabel}</span>
                  </div>
                  <p className="admin-panel__text--13">{plan.durationLabel}</p>
                  <p className="admin-panel__text--14">
                    AI Scanner: {plan.dailyScanLimit} pages/day
                  </p>
                </button>
              );
            })}
          </div>
          <div className="admin-panel__box--45">
            <label className="admin-panel__field-label--3">
              Optional Custom AI Scan Limit (pages/day, blank = plan default):
            </label>
            <input
              type="number"
              min={1}
              max={1000}
              value={newCustomScanLimit}
              onChange={(e) => setNewCustomScanLimit(e.target.value)}
              placeholder={`${PLAN_DEFINITIONS[newPlanId].dailyScanLimit}`}
              className="admin-panel__input--6 font-mono-num"
            />
          </div>
        </div>

        <div className="admin-panel__box--46">
          {/* Role & Validity Days */}
          <div className="admin-panel__box--47">
            <div className="admin-panel__box--48">
              <span className="admin-panel__label--11">Role:</span>
              <div className="admin-panel__box--49">
                <button
                  type="button"
                  onClick={() => setNewRole('teacher')}
                  className={`rs-px-3 rs-py-1 rs-rounded-lg ${newRole === 'teacher' ? 'rs-bg-white rs-text-slate-900 rs-shadow-sm' : 'rs-text-slate-600'}`}
                >
                  Teacher
                </button>
                <button
                  type="button"
                  onClick={() => setNewRole('principal')}
                  className={`rs-px-3 rs-py-1 rs-rounded-lg ${newRole === 'principal' ? 'rs-bg-white rs-text-slate-900 rs-shadow-sm' : 'rs-text-slate-600'}`}
                >
                  Principal
                </button>
              </div>
            </div>

            <div className="admin-panel__box--50">
              <label className="admin-panel__field-label--4">
                <CalendarClock className="admin-panel__icon--10" />
                Account Validity Days Limit
              </label>
              <div className="admin-panel__box--51">
                {PRESET_DAYS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setNewDays(opt.value)}
                    className={`rs-px-3 rs-py-1_5 rs-text-xs rs-font-bold rs-rounded-lg rs-transition-colors ${
                      newDays === opt.value
                        ? 'grad-method1 rs-text-white rs-shadow-sm'
                        : 'rs-bg-slate-100 rs-text-slate-700 rs-h-bg-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="admin-panel__box--52">
                <span className="admin-panel__text--10">Custom days (0 = unlimited):</span>
                <input
                  type="number"
                  min={0}
                  max={3650}
                  value={newDays}
                  onChange={(e) => setNewDays(Math.max(0, Number(e.target.value) || 0))}
                  className="admin-panel__input--7 font-mono-num"
                />
              </div>
            </div>
          </div>

          {/* Owner Academy & Class Assignment for Teacher */}
          {newRole === 'teacher' && (
            <div className="admin-panel__box--47">
              <div>
                <label className="admin-panel__field-label">
                  Belongs to Academy / Principal
                </label>
                <select
                  value={newOwnerPrincipalId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setNewOwnerPrincipalId(pid);
                    const parentPrincipal = principalUsers.find((p) => p.uid === pid);
                    if (parentPrincipal) {
                      setNewFeatures(getEffectiveEnabledFeatures(parentPrincipal));
                    }
                  }}
                  className="admin-panel__select"
                >
                  <option value={currentUser.uid}>
                    {schoolConfig.schoolName} (Owner)
                  </option>
                  {principalUsers
                    .filter((p) => p.uid !== currentUser.uid)
                    .map((p) => (
                      <option key={p.uid} value={p.uid}>
                        {p.academyName || p.displayName} ({p.email})
                      </option>
                    ))}
                </select>
              </div>
              {newOwnerPrincipalId === currentUser.uid && (
                <div className="admin-panel__box--50">
                  <label className="admin-panel__field-label--5">
                    Assign Classes ({selectedClassIds.length} selected)
                  </label>
                  <div className="admin-panel__box--53">
                    {classes.length === 0 ? (
                      <p className="admin-panel__text--10">Pehle koi class create karein.</p>
                    ) : (
                      classes.map((cls) => {
                        const checked = selectedClassIds.includes(cls.id);
                        return (
                          <label
                            key={cls.id}
                            className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-2_5 rs-py-1 rs-rounded-lg rs-text-xs rs-font-semibold rs-cursor-pointer rs-border rs-transition-colors ${
                              checked
                                ? 'rs-bg-indigo-50 rs-border-3d5af1 rs-text-3d5af1'
                                : 'rs-bg-white rs-border-slate-200 rs-text-slate-700'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedClassIds((prev) =>
                                  checked ? prev.filter((id) => id !== cls.id) : [...prev, cls.id]
                                )
                              }
                              className="admin-panel__box--54"
                            />
                            Class {cls.name} {cls.section ? `(${cls.section})` : ''}
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Feature Access Selection (Result Methods 1-3, Date Sheet Maker, Charts) */}
        <div className="rs-feat-panel">
          <div className="rs-feat-panel__head">
            <div>
              <h3 className="rs-feat-panel__title">Dashboard Features &amp; Result Methods</h3>
              <p className="rs-feat-panel__sub">
                Select karein ke is account ko dashboard par kon kon se methods aur options show hon
              </p>
            </div>
            <div className="rs-feat-panel__presets">
              <button
                type="button"
                onClick={() => setNewFeatures({ ...DEFAULT_ENABLED_FEATURES })}
                className="rs-feat-preset-btn"
              >
                All ON
              </button>
              <button
                type="button"
                onClick={() =>
                  setNewFeatures({
                    method1: true,
                    method2: true,
                    method3: true,
                    dateSheet: false,
                    charts: false,
                  })
                }
                className="rs-feat-preset-btn"
              >
                Only Methods 1–3
              </button>
              <button
                type="button"
                onClick={() =>
                  setNewFeatures({
                    method1: true,
                    method2: false,
                    method3: false,
                    dateSheet: true,
                    charts: false,
                  })
                }
                className="rs-feat-preset-btn"
              >
                M1 + Date Sheet
              </button>
            </div>
          </div>
          <div className="rs-feat-grid">
            {ACCOUNT_FEATURE_OPTIONS.map((opt) => {
              const checked = newFeatures[opt.key];
              return (
                <label
                  key={opt.key}
                  className={`rs-feat-chip ${checked ? 'is-enabled' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setNewFeatures((prev) => ({ ...prev, [opt.key]: !prev[opt.key] }))
                    }
                  />
                  <div className="rs-feat-chip__copy">
                    <span className="rs-feat-chip__name">{opt.label}</span>
                    <span className="rs-feat-chip__desc">{opt.description}</span>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        {createError && (
          <div className="admin-panel__box--15" role="alert">
            <AlertTriangle className="admin-panel__icon--6" />
            <span>{createError}</span>
          </div>
        )}
        {createSuccess && (
          <div className="admin-panel__box--16" role="status">
            <Check className="admin-panel__icon--6" />
            <span>{createSuccess}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={creating}
          className="admin-panel__btn--18 grad-method1"
        >
          <UserPlus className="admin-panel__icon--4" />
          {creating
            ? 'Creating Account...'
            : `Create Account (${newDays === 0 ? 'Unlimited' : `${newDays} Days`})`}
        </button>
      </form>
      )}

      {/* Registered Academies & Users Card Directory */}
      <div className="admin-panel__box--55">
        <div className="admin-panel__box--56">
          <div>
            <h2 className="admin-panel__heading--3">
              Registered Academies &amp; Users ({filteredUsers.length})
            </h2>
            <p className="admin-panel__text--15">
              Har account ke neeche colorful action buttons se Plan, Scan Limit, Activity, Notice aur Validity manage karein
            </p>
          </div>
          <div className="admin-panel__box--14">
            <div className="admin-panel__box--8">
              <Search className="admin-panel__icon--11" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search academy or email..."
                className="admin-panel__input--8"
              />
            </div>
            <button
              type="button"
              onClick={loadUsers}
              disabled={loadingUsers}
              className="admin-panel__btn--19"
            >
              <RefreshCw className={`rs-w-3_5 rs-h-3_5 ${loadingUsers ? 'rs-animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {filteredUsers.length === 0 ? (
          <div className="admin-panel__box--57">
            <Users className="admin-panel__icon--12" />
            <p className="admin-panel__text--16">Koi account match nahi hua</p>
            <p className="admin-panel__text--10">Search ya filter clear kar ke dobara check karein.</p>
            <button
              type="button"
              onClick={() => {
                setUserSearch('');
                setUserStatusFilter('all');
              }}
              className="admin-panel__btn--20"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="admin-panel__box--47">
            {filteredUsers.map((u, idx) => {
              const isRoot =
                u.email.toLowerCase() === BOOTSTRAPPED_PRINCIPAL_EMAIL.toLowerCase();
              const isSelf = u.uid === currentUser.uid;
              const expired = isStaffAccountExpired(u);
              const deactivated = isStaffAccountDeactivated(u);
              const remaining = getRemainingDays(u.expiresAt);
              const expMs = timestampToMillis(u.expiresAt);
              const academyTitle =
                (u.academyName || '').trim() ||
                (isRoot ? schoolConfig.schoolName : u.displayName);
              const { isOwnerTenant, classCount, studentCount } = getUserCounts(u);
              const effPlan = getEffectivePlan(u);
              const effLimit = getEffectiveDailyScanLimit(u);
              const usedToday = getScansUsedToday(u);
              const isCustom = hasCustomScanOverride(u);
              const scanPct = isRoot
                ? 0
                : Math.min(100, Math.round((usedToday / Math.max(1, effLimit)) * 100));
              const avatarGradients = [
                'rs-from-blue-600 rs-to-indigo-600',
                'rs-from-emerald-500 rs-to-teal-600',
                'rs-from-violet-600 rs-to-purple-600',
                'rs-from-amber-500 rs-to-orange-600',
                'rs-from-cyan-600 rs-to-blue-600',
                'rs-from-rose-500 rs-to-pink-600',
              ];
              const avatarGrad = isRoot
                ? 'rs-from-amber-500 rs-to-orange-600'
                : avatarGradients[idx % avatarGradients.length];

              return (
                <div
                  key={u.uid}
                  className="admin-panel__box--58"
                >
                  <div className="admin-panel__box--59">
                    {/* Academy & User Identity */}
                    <div className="admin-panel__box--60">
                      <button
                        type="button"
                        disabled={loadingAcademyUid === u.uid}
                        onClick={() => handleOpenAcademyBackup(u)}
                        className={`rs-w-11 rs-h-11 rs-rounded-xl rs-bg-gradient-to-br ${avatarGrad} rs-text-white rs-flex rs-items-center rs-justify-center rs-shrink-0 rs-shadow-sm rs-h-opacity-90 rs-transition-opacity`}
                        title="Open Academy Records & PDF Backup"
                      >
                        <Building2 className="admin-panel__icon--7" />
                      </button>
                      <div className="admin-panel__box--61">
                        <div className="admin-panel__box--62">
                          <button
                            type="button"
                            disabled={loadingAcademyUid === u.uid}
                            onClick={() => handleOpenAcademyBackup(u)}
                            className="admin-panel__btn--21"
                          >
                            {academyTitle}
                          </button>
                          <span className="admin-panel__label--12">
                            {u.role}{isRoot ? ' · Owner' : ''}
                          </span>
                        </div>
                        <p className="admin-panel__text--17">
                          {u.displayName} <span className="admin-panel__label--13">·</span>{' '}
                          <span className="admin-panel__label--14 font-mono-num">{u.email}</span>
                        </p>
                        <div className="admin-panel__box--63">
                          <span className="font-mono-num">
                            Login:{' '}
                            {timestampToMillis(u.lastLoginAt)
                              ? new Date(timestampToMillis(u.lastLoginAt)!).toLocaleDateString()
                              : 'Never'}
                          </span>
                          <span aria-hidden="true">·</span>
                          {u.lastPasswordChangedAt || (u.passwordChangeCount && u.passwordChangeCount > 0) ? (
                            <span className="admin-panel__label--15 font-mono-num">
                              PW Changed {u.passwordChangeCount || 1}x
                              {timestampToMillis(u.lastPasswordChangedAt)
                                ? ` (${new Date(timestampToMillis(u.lastPasswordChangedAt)!).toLocaleDateString()})`
                                : ''}
                            </span>
                          ) : (
                            <span>PW unchanged</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Plan & Daily AI Scan Quota */}
                    <div className="admin-panel__box--64">
                      <div className="admin-panel__box--65">
                        <span className="admin-panel__label--16">
                          <Crown className="admin-panel__icon--13" />
                          {effPlan.name}
                        </span>
                        {isCustom && !isRoot && (
                          <span className="admin-panel__label--17">
                            · Custom Limit
                          </span>
                        )}
                      </div>
                      <p className="admin-panel__text--18 font-mono-num">
                        {isRoot ? 'Unlimited AI Scans' : `${usedToday} / ${effLimit} pages today`}
                      </p>
                      {!isRoot && (
                        <div className="admin-panel__box--66">
                          <div
                            className={`rs-h-full rs-rounded-full ${
                              scanPct >= 100
                                ? 'rs-bg-red-500'
                                : scanPct >= 80
                                  ? 'rs-bg-amber-500'
                                  : 'rs-bg-emerald-500'
                            }`}
                            style={{ width: `${scanPct}%` }}
                          />
                        </div>
                      )}
                      {!isRoot && (
                        <p className="rs-feat-summary-pill" title="Enabled dashboard features">
                          {summarizeEnabledFeatures(u)}
                        </p>
                      )}
                    </div>

                    {/* Records / DB Tenant */}
                    <div className="admin-panel__box--67">
                      {isOwnerTenant ? (
                        <>
                          <p className="admin-panel__text--19 font-mono-num">
                            {studentCount} students
                          </p>
                          <p className="admin-panel__text--20 font-mono-num">
                            {classCount} class{classCount === 1 ? '' : 'es'}
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="admin-panel__text--21">Isolated DB</p>
                          <p className="admin-panel__text--22 font-mono-num">
                            {normalizeDatabaseId(u.databaseId) === PRIMARY_DATABASE_ID
                              ? 'Primary'
                              : normalizeDatabaseId(u.databaseId)}
                          </p>
                        </>
                      )}
                    </div>

                    {/* Status & Days Left */}
                    <div className="admin-panel__box--68">
                      <p
                        className={`rs-text-xs rs-font-extrabold ${
                          deactivated
                            ? 'rs-text-red-700'
                            : expired
                              ? 'rs-text-amber-700'
                              : 'rs-text-emerald-700'
                        }`}
                      >
                        {deactivated ? 'Deactivated' : expired ? 'Expired' : 'Active'}
                      </p>
                      {isRoot || remaining === null ? (
                        <p className="admin-panel__text--23 font-mono-num">
                          Unlimited
                        </p>
                      ) : remaining <= 0 ? (
                        <p className="admin-panel__text--24 font-mono-num">
                          0 days left
                        </p>
                      ) : (
                        <>
                          <p className="admin-panel__text--25 font-mono-num">
                            {remaining} days left
                          </p>
                          {expMs && (
                            <p className="admin-panel__text--26 font-mono-num">
                              Until {new Date(expMs).toLocaleDateString()}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Dedicated Colorful Action Toolbar */}
                  <div className="admin-panel__box--69">
                    {isRoot || isSelf ? (
                      <div className="admin-panel__box--42">
                        <span className="admin-panel__label--18">
                          Owner Account (Protected from deactivation or deletion)
                        </span>
                        <button
                          type="button"
                          disabled={loadingAcademyUid === u.uid}
                          onClick={() => handleOpenAcademyBackup(u)}
                          className="admin-panel__btn--22"
                        >
                          <FileDown className="admin-panel__icon--5" />
                          {loadingAcademyUid === u.uid ? 'Loading...' : 'Records & PDF'}
                        </button>
                      </div>
                    ) : editingDaysUid === u.uid ? (
                      <div className="admin-panel__box--70">
                        <div className="admin-panel__box--14">
                          <span className="admin-panel__label--19">
                            Set Exact Days:
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={3650}
                            value={editingDaysValue}
                            onChange={(e) => setEditingDaysValue(e.target.value)}
                            className="admin-panel__input--9 font-mono-num"
                            autoFocus
                          />
                          {[5, 15, 30, 90].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setEditingDaysValue(String(preset))}
                              className="admin-panel__btn--23"
                            >
                              {preset}d
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setEditingDaysValue('0')}
                            className="admin-panel__btn--24"
                          >
                            0d (Expire)
                          </button>
                        </div>
                        <div className="admin-panel__box--27">
                          <button
                            type="button"
                            onClick={() => handleSetExactDays(u, Number(editingDaysValue))}
                            className="admin-panel__btn--25"
                          >
                            Save Days
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingDaysUid(null)}
                            className="admin-panel__btn--26"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="admin-panel__box--42">
                        {/* Primary Colorful Actions */}
                        <div className="admin-panel__box--37">
                          <button
                            type="button"
                            disabled={loadingAcademyUid === u.uid}
                            onClick={() => handleOpenAcademyBackup(u)}
                            className="admin-panel__btn--27"
                          >
                            <FileDown className="admin-panel__icon--5" />
                            {loadingAcademyUid === u.uid ? 'Loading...' : 'Records & PDF'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openPlanEditor(u)}
                            className="admin-panel__btn--28"
                            title="Plan, AI scan limit aur features (Methods 1-3, Date Sheet, Charts) manage karein"
                          >
                            <SlidersHorizontal className="admin-panel__icon--5" />
                            Plan / Features
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActivityUserFilter(u.email);
                              setAdminTab('activity');
                              if (activityLogs.length === 0) void loadCrossAcademyActivity();
                            }}
                            className="admin-panel__btn--29"
                          >
                            <Activity className="admin-panel__icon--5" />
                            Activity
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setNoticeTargetUid(u.uid);
                              setAdminTab('notices');
                            }}
                            className="admin-panel__btn--30"
                          >
                            <Bell className="admin-panel__icon--5" />
                            Notice
                          </button>
                          <button
                            type="button"
                            onClick={() => copyCredentials(`email-${u.uid}`, u.email)}
                            className="admin-panel__btn--29"
                            title="Copy registered email"
                          >
                            {copiedKey === `email-${u.uid}` ? (
                              <Check className="admin-panel__icon--5" />
                            ) : (
                              <Copy className="admin-panel__icon--5" />
                            )}
                            {copiedKey === `email-${u.uid}` ? 'Copied' : 'Copy Email'}
                          </button>
                          <button
                            type="button"
                            disabled={sendingResetUid === u.uid}
                            onClick={() => handleSendPasswordReset(u)}
                            className="admin-panel__btn--29"
                            title="Send password reset link to registered email"
                          >
                            <KeyRound className="admin-panel__icon--5" />
                            {sendingResetUid === u.uid ? 'Sending...' : 'Reset PW'}
                          </button>
                        </div>

                        {/* Validity & Account Controls */}
                        <div className="admin-panel__box--37">
                          <button
                            type="button"
                            onClick={() => handleExtendDays(u, 7)}
                            className="admin-panel__btn--31"
                          >
                            +7d
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExtendDays(u, 30)}
                            className="admin-panel__btn--32"
                          >
                            +30d
                          </button>
                          {remaining !== null && (
                            <button
                              type="button"
                              onClick={() => handleCutDays(u, 7)}
                              className="admin-panel__btn--33"
                              title="7 din kam karein"
                            >
                              -7d
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDaysUid(u.uid);
                              setEditingDaysValue(remaining !== null ? String(Math.min(remaining, 5)) : '5');
                            }}
                            className="admin-panel__btn--34"
                          >
                            Set Days
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExtendDays(u, 0)}
                            className="admin-panel__btn--35"
                            title="Unlimited access"
                          >
                            ∞
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(u)}
                            className={`rs-inline-flex rs-items-center rs-gap-1 rs-px-2_5 rs-py-1_5 rs-text-11px rs-font-extrabold rs-text-white rs-rounded-lg rs-shadow-sm rs-transition-colors rs-whitespace-nowrap rs-shrink-0 ${
                              deactivated
                                ? 'rs-bg-emerald-700 rs-h-bg-emerald-600'
                                : 'rs-bg-amber-600 rs-h-bg-amber-500'
                            }`}
                          >
                            <Power className="admin-panel__icon--14" />
                            {deactivated ? 'Activate' : 'Pause'}
                          </button>
                          {confirmDeleteUid === u.uid ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleDeleteUser(u.uid, u.email)}
                                className="admin-panel__btn--36"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUid(null)}
                                className="admin-panel__btn--37"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUid(u.uid)}
                              className="admin-panel__btn--38"
                              title="Delete account record"
                            >
                              <Trash2 className="admin-panel__icon--5" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      </div>
      )}

      {/* Data Flow & Security Overview (shown in System tab) */}
      {adminTab === 'system' && (
      <div className="admin-panel__box--71">
        <h3 className="admin-panel__subheading">
          <ShieldCheck className="admin-panel__icon--15" />
          Data Flow &amp; Security Protection
        </h3>
        <p>
          • <strong>Encryption in Transit:</strong> Tamam passwords aur student marks encrypted HTTPS/TLS connection ke zariye Google Firebase servers tak jaate hain.
        </p>
        <p>
          • <strong>Server-Side Expiry Lock:</strong> Har account ki expiry date Firebase server clock (`request.time`) se check hoti hai — koi bhi mobile date badal kar expire account use nahi kar sakta.
        </p>
        <p>
          • <strong>Hidden Admin Lock:</strong> Admin Panel ka password salted PBKDF2-SHA256 hash ki shakal mein encrypted store hota hai aur sirf Website Owner ko access hai.
        </p>
        <p>
          • <strong>User Passwords:</strong> Firebase Auth user passwords ko one-way encrypted hash mein rakhta hai, is liye koi bhi (admin samet) asli login password dekh nahi sakta. Har user ki registered email show aur copy hoti hai, aur <strong>Reset PW</strong> button se unki email par secure password reset link bheja ja sakta hai.
        </p>
      </div>
      )}

      {/* Academy Records, Results & PDF Backup Modal (strictly isolated per academy) */}
      {selectedAcademyUser && selectedAcademyData && (
        <AcademyBackupModal
          user={selectedAcademyUser}
          schoolConfig={selectedAcademyData.schoolConfig}
          classes={selectedAcademyData.classes}
          studentsByClass={selectedAcademyData.studentsByClass}
          onClose={() => {
            setSelectedAcademyUser(null);
            setSelectedAcademyData(null);
          }}
          onSaveAcademyName={handleSaveAcademyName}
          onDatabaseChanged={async (pid, nextDbId) => {
            setUsers((prev) =>
              prev.map((u) => {
                const owner = u.role === 'principal' ? u.uid : u.principalId;
                return owner === pid ? { ...u, databaseId: nextDbId } : u;
              })
            );
            setSelectedAcademyUser((prev) =>
              prev ? { ...prev, databaseId: nextDbId } : prev
            );
            await loadUsers();
          }}
        />
      )}

      {editingPlanUser && (
        <div
          className="admin-panel__box--72"
          onClick={() => setEditingPlanUser(null)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSavePlanAndLimit}
            onClick={(e) => e.stopPropagation()}
            className="admin-panel__form--4"
          >
            <div className="admin-panel__box--73">
              <div>
                <h3 className="admin-panel__subheading--2">
                  <Crown className="admin-panel__icon--16" />
                  Manage Plan &amp; AI Scan Limit
                </h3>
                <p className="admin-panel__text--27">
                  {editingPlanUser.academyName || editingPlanUser.displayName} · {editingPlanUser.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPlanUser(null)}
                className="admin-panel__btn--39"
              >
                Close
              </button>
            </div>

            <div className="admin-panel__box--74">
              {/* Plan Selection */}
              <div className="admin-panel__box--50">
                <label className="admin-panel__field-label--6">
                  1. Subscription Plan Upgrade / Change
                </label>
                <div className="admin-panel__box--75">
                  {PLAN_LIST.map((plan) => {
                    const selected = editPlanId === plan.id;
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        onClick={() => setEditPlanId(plan.id)}
                        className={`rs-text-left rs-rounded-2xl rs-border rs-p-3 rs-transition-all ${
                          selected
                            ? 'rs-border-emerald-500 rs-bg-emerald-50 rs-ring-2 rs-ring-emerald-200'
                            : 'rs-border-slate-200 rs-bg-white rs-h-border-slate-300'
                        }`}
                      >
                        <div className="admin-panel__box--44">
                          <span className="admin-panel__label--9">{plan.name}</span>
                          <span className="admin-panel__label--20">
                            {plan.priceLabel}
                          </span>
                        </div>
                        <p className="admin-panel__text--13">{plan.durationLabel}</p>
                        <p className="admin-panel__text--14">
                          Default Limit: {plan.dailyScanLimit} pages/day
                        </p>
                        <p className="admin-panel__text--28">
                          {plan.features.cloudBackupSnapshots
                            ? '✓ Cloud Backup + Toppers'
                            : plan.features.autoPositionsToppers
                              ? '✓ Auto Positions & Toppers'
                              : 'Basic Reports & A4 PDFs'}
                        </p>
                      </button>
                    );
                  })}
                </div>
                <label className="admin-panel__field-label--7">
                  <input
                    type="checkbox"
                    checked={editSyncDaysWithPlan}
                    onChange={(e) => setEditSyncDaysWithPlan(e.target.checked)}
                    className="admin-panel__input--10"
                  />
                  <span className="admin-panel__field-label--3">
                    Validity days bhi plan ke mutabiq set karein ({PLAN_DEFINITIONS[editPlanId].durationDays} days from today)
                  </span>
                </label>
              </div>

              {/* Custom Daily AI Scan Limit Override (without changing plan) */}
              <div className="admin-panel__box--76">
                <div className="admin-panel__box--42">
                  <label className="admin-panel__field-label--8">
                    2. Custom Daily AI Scan Limit (Plan change kiye baghair limit barhayein)
                  </label>
                  {editCustomLimit.trim() !== '' && (
                    <button
                      type="button"
                      onClick={() => setEditCustomLimit('')}
                      className="admin-panel__btn--40"
                    >
                      Reset to Plan Default ({PLAN_DEFINITIONS[editPlanId].dailyScanLimit})
                    </button>
                  )}
                </div>
                <div className="admin-panel__box--14">
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={editCustomLimit}
                    onChange={(e) => setEditCustomLimit(e.target.value)}
                    placeholder={`Default: ${PLAN_DEFINITIONS[editPlanId].dailyScanLimit}`}
                    className="admin-panel__input--11 font-mono-num"
                  />
                  <span className="admin-panel__label--21">pages / day</span>
                  {[20, 35, 75, 100].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setEditCustomLimit(String(preset))}
                      className="admin-panel__btn--41"
                    >
                      {preset}/day
                    </button>
                  ))}
                </div>
                <p className="admin-panel__text--29">
                  Agar ye box khaali chhorein to user ko <strong>{PLAN_DEFINITIONS[editPlanId].name}</strong> plan ki default limit (<strong>{PLAN_DEFINITIONS[editPlanId].dailyScanLimit} pages/day</strong>) milegi. Number likhne se wahi plan rahega lekin limit custom ho jayegi.
                </p>
              </div>

              {/* 3. Feature Access Control */}
              <div className="rs-feat-panel rs-feat-panel--modal">
                <div className="rs-feat-panel__head">
                  <div>
                    <label className="rs-feat-panel__title">
                      3. Enabled Dashboard Features (Result Methods, Date Sheet &amp; Charts)
                    </label>
                    <p className="rs-feat-panel__sub">
                      Jo feature ON hoga sirf wahi is account ke dashboard par show hoga.
                    </p>
                  </div>
                  <div className="rs-feat-panel__presets">
                    <button
                      type="button"
                      onClick={() => setEditFeatures({ ...DEFAULT_ENABLED_FEATURES })}
                      className="rs-feat-preset-btn"
                    >
                      All ON
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditFeatures({
                          method1: true,
                          method2: false,
                          method3: false,
                          dateSheet: false,
                          charts: false,
                        })
                      }
                      className="rs-feat-preset-btn"
                    >
                      Only M1
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditFeatures({
                          method1: true,
                          method2: true,
                          method3: true,
                          dateSheet: false,
                          charts: false,
                        })
                      }
                      className="rs-feat-preset-btn"
                    >
                      Methods 1–3
                    </button>
                  </div>
                </div>

                <div className="rs-feat-grid">
                  {ACCOUNT_FEATURE_OPTIONS.map((opt) => {
                    const checked = editFeatures[opt.key];
                    return (
                      <label
                        key={opt.key}
                        className={`rs-feat-chip ${checked ? 'is-enabled' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setEditFeatures((prev) => ({ ...prev, [opt.key]: !prev[opt.key] }))
                          }
                        />
                        <div className="rs-feat-chip__copy">
                          <span className="rs-feat-chip__name">{opt.label}</span>
                          <span className="rs-feat-chip__desc">{opt.description}</span>
                        </div>
                      </label>
                    );
                  })}
                </div>

                {editingPlanUser.role === 'principal' && (
                  <label className="rs-feat-sync-check">
                    <input
                      type="checkbox"
                      checked={editSyncFeaturesToTeachers}
                      onChange={(e) => setEditSyncFeaturesToTeachers(e.target.checked)}
                    />
                    <span>
                      Is school / academy ke tamam teachers par bhi yahi feature access apply karein
                    </span>
                  </label>
                )}
              </div>

              <div className="admin-panel__box--77">
                <button
                  type="button"
                  onClick={() => setEditingPlanUser(null)}
                  className="admin-panel__btn--42"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPlanEdit}
                  className="admin-panel__btn--43"
                >
                  {savingPlanEdit ? 'Saving...' : 'Save Plan & Features'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
