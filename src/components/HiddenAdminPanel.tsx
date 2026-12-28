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
} from 'lucide-react';
import { Timestamp } from 'firebase/firestore';
import { useEffect, useMemo, useState } from 'react';
import {
  BOOTSTRAPPED_PRINCIPAL_EMAIL,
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
  PlanId,
  SchoolClass,
  SchoolConfig,
  StaffUser,
  StudentRecord,
  UserRole,
} from '../types/school';
import {
  PLAN_DEFINITIONS,
  PLAN_LIST,
  getEffectiveDailyScanLimit,
  getEffectivePlan,
  getEffectivePlanId,
  getScansUsedToday,
  hasCustomScanOverride,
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
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>(() =>
    classes[0] ? [classes[0].id] : []
  );
  const [creating, setCreating] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Delete inline confirm
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);

  // Set / Cut exact validity days inline editor
  const [editingDaysUid, setEditingDaysUid] = useState<string | null>(null);
  const [editingDaysValue, setEditingDaysValue] = useState<string>('5');

  // Plan Upgrade & Custom Daily Scan Limit Editor modal state
  const [editingPlanUser, setEditingPlanUser] = useState<StaffUser | null>(null);
  const [editPlanId, setEditPlanId] = useState<PlanId>('starter');
  const [editCustomLimit, setEditCustomLimit] = useState<string>('');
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

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setPanelError(null);
    if (!newEmail.trim() || newPassword.length < 6) {
      setPanelError('Valid email aur kam az kam 6-character password darj karein.');
      return;
    }
    if (newRole === 'teacher' && newOwnerPrincipalId === currentUser.uid && selectedClassIds.length === 0) {
      setPanelError('Teacher ke liye kam az kam 1 class select karein.');
      return;
    }

    setCreating(true);
    try {
      const parsedCustomLimit =
        newCustomScanLimit.trim() !== '' ? Math.max(1, Math.min(1000, Math.floor(Number(newCustomScanLimit)))) : null;
      const created = await provisionStaffAccountWithExpiry({
        email: newEmail.trim(),
        password: newPassword,
        displayName: newName.trim() || newEmail.split('@')[0],
        academyName:
          newAcademyName.trim() ||
          (newRole === 'principal' ? `${newName.trim() || 'New'} Academy` : schoolConfig.schoolName),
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
        existingUsersForSharding: users,
      });
      const updated = [...users, created].sort((a, b) => a.email.localeCompare(b.email));
      setUsers(updated);
      onUsersUpdated(updated);
      const dbLabel =
        normalizeDatabaseId(created.databaseId) === PRIMARY_DATABASE_ID
          ? 'Primary DB'
          : created.databaseId;
      flashMsg(
        `${created.academyName || created.email} (${PLAN_DEFINITIONS[newPlanId].name} · ${newDays === 0 ? 'Unlimited' : `${newDays} days`}) account "${dbLabel}" par ban gaya!`
      );
      setNewName('');
      setNewAcademyName('');
      setNewEmail('');
      setNewCustomScanLimit('');
      setNewPassword(generateStrongPassword(10));
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (raw.includes('auth/email-already-in-use')) {
        setPanelError('Ye email pehle se registered hai.');
      } else if (raw.includes('auth/operation-not-allowed')) {
        setPanelError(
          'Firebase Console mein Email/Password Sign-In enable karein (Authentication -> Sign-in method -> Email/Password).'
        );
      } else {
        setPanelError(raw);
      }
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
        validityDays?: number;
        expiresAt?: Timestamp | null;
      } = {
        planId: editPlanId,
        customDailyScanLimit: parsedCustom,
      };
      if (editSyncDaysWithPlan) {
        payload.validityDays = planDef.durationDays;
        payload.expiresAt = computeExpiresAtFromDays(planDef.durationDays);
      }
      await updateStaffPlanAndLimits(editingPlanUser.uid, payload);
      await loadUsers();
      const effectiveLimit = parsedCustom ?? planDef.dailyScanLimit;
      flashMsg(
        `${editingPlanUser.email} updated: ${planDef.name} plan · ${effectiveLimit} AI scans/day${
          parsedCustom !== null ? ' (Custom Limit)' : ''
        }${editSyncDaysWithPlan ? ` · Validity set to ${planDef.durationDays} days` : ''}.`
      );
      setEditingPlanUser(null);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Plan & limit update failed.');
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

  if (!isWebsiteOwner) {
    return (
      <div className="max-w-lg mx-auto my-12 bg-white border border-red-200 rounded-3xl p-8 text-center shadow-sm space-y-4">
        <Lock className="w-10 h-10 text-red-600 mx-auto" />
        <h2 className="text-xl font-extrabold text-slate-900">Restricted Area</h2>
        <p className="text-sm text-slate-600">
          Ye master Admin Panel sirf Website Owner ({BOOTSTRAPPED_PRINCIPAL_EMAIL}) ke liye hai. Kisi bhi regular Principal account ko iski access nahi hai.
        </p>
        <button
          type="button"
          onClick={onClose}
          className="px-5 py-2.5 text-xs font-bold text-white bg-slate-900 rounded-xl hover:bg-slate-800"
        >
          Back to App
        </button>
      </div>
    );
  }

  if (loadingLock) {
    return (
      <div className="max-w-md mx-auto my-16 bg-white border border-slate-200 rounded-3xl p-8 text-center shadow-sm">
        <div className="w-12 h-12 rounded-2xl bg-slate-900 mx-auto mb-4 animate-pulse" />
        <p className="text-sm font-semibold text-slate-600">Verifying security lock...</p>
      </div>
    );
  }

  // PASSWORD GATE (First-run setup OR Unlock)
  if (!unlocked) {
    const isFirstSetup = !lockDoc;
    return (
      <div className="max-w-md mx-auto my-10 bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-[0_24px_60px_-20px_rgba(30,58,138,0.28)]">
        <div className="bg-gradient-to-br from-[#0f172a] via-[#1e3a8a] to-[#4c1d95] p-6 text-white flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-500 flex items-center justify-center shrink-0 shadow-md">
            <ShieldCheck className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold tracking-tight">
              {isFirstSetup ? 'Set Admin Panel Password' : 'Admin Control Center'}
            </h1>
            <p className="text-xs text-blue-100/90 mt-0.5">
              {isFirstSetup
                ? 'Pehli dafa apna secret Admin password set karein'
                : 'Aage barhne ke liye Admin password darj karein'}
            </p>
          </div>
        </div>

        <form
          onSubmit={isFirstSetup ? handleSetupFirstPassword : handleUnlock}
          className="p-6 space-y-4"
        >
          {gateError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700">
              {gateError}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {isFirstSetup ? 'New Admin Password' : 'Admin Password'}
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={showGatePw ? 'text' : 'password'}
                required
                autoFocus
                minLength={6}
                value={gatePassword}
                onChange={(e) => setGatePassword(e.target.value)}
                placeholder="Enter secret password"
                className="w-full pl-9 pr-10 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-slate-900"
              />
              <button
                type="button"
                onClick={() => setShowGatePw((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                aria-label="Toggle password visibility"
              >
                {showGatePw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {isFirstSetup && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Confirm Admin Password
              </label>
              <input
                type={showGatePw ? 'text' : 'password'}
                required
                minLength={6}
                value={gateConfirm}
                onChange={(e) => setGateConfirm(e.target.value)}
                placeholder="Re-enter password"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-slate-900"
              />
              <p className="mt-1.5 text-[11px] text-slate-500">
                Ye password PBKDF2-SHA256 salted hash ke tor par Firestore mein encrypt ho kar save hota hai — plain password kahin bhi store nahi hota.
              </p>
            </div>
          )}

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="submit"
              disabled={gateBusy}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-extrabold text-white bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 rounded-xl shadow-md transition-all disabled:opacity-50"
            >
              <Unlock className="w-4 h-4" />
              {gateBusy ? 'Checking...' : isFirstSetup ? 'Save & Unlock Panel' : 'Unlock Admin Panel'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-extrabold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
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
    <div className="space-y-6 animate-view-in">
      {/* Vibrant Gradient Admin Header Banner */}
      <div className="bg-gradient-to-r from-[#0f172a] via-[#1e3a8a] to-[#581c87] text-white rounded-3xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 shadow-[0_18px_42px_-18px_rgba(30,58,138,0.55)]">
        <div className="flex items-center gap-3.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-white/15 hover:bg-white/25 text-white transition-colors shrink-0"
            aria-label="Back to Dashboard"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight truncate">
              Admin Control Center
            </h1>
            <p className="text-xs text-blue-100/90 mt-0.5">
              Users, plans, AI scan limits, activity, warnings aur notices ek jagah se manage karein
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={migratingLegacy}
            onClick={handleMigrateLegacyData}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 rounded-xl shadow-sm transition-all whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${migratingLegacy ? 'animate-spin' : ''}`} />
            {migratingLegacy ? 'Migrating...' : 'Tag Legacy Data'}
          </button>
          <button
            type="button"
            onClick={() => setShowChangePw((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-violet-500 to-fuchsia-500 hover:from-violet-400 hover:to-fuchsia-400 rounded-xl shadow-sm transition-all whitespace-nowrap shrink-0"
          >
            <KeyRound className="w-3.5 h-3.5" />
            Change Password
          </button>
          <button
            type="button"
            onClick={() => {
              setUnlocked(false);
              setGatePassword('');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-rose-500 to-red-600 hover:from-rose-400 hover:to-red-500 rounded-xl shadow-sm transition-all whitespace-nowrap shrink-0"
          >
            <Lock className="w-3.5 h-3.5" />
            Lock Panel
          </button>
        </div>
      </div>

      {panelError && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs font-bold text-red-700 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{panelError}</span>
        </div>
      )}
      {panelMsg && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs font-bold text-emerald-800 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{panelMsg}</span>
        </div>
      )}

      {/* 4-Column Live KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => {
            setAdminTab('users');
            setUserStatusFilter('all');
          }}
          className="text-left bg-white border border-slate-200 hover:border-blue-300 rounded-2xl p-4 flex items-center gap-3.5 transition-all hover:shadow-sm"
        >
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Users className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-slate-500 truncate">Total Accounts</p>
            <p className="text-xl font-extrabold text-slate-900 font-mono-num leading-tight">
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
          className="text-left bg-white border border-slate-200 hover:border-emerald-300 rounded-2xl p-4 flex items-center gap-3.5 transition-all hover:shadow-sm"
        >
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-slate-500 truncate">Active Accounts</p>
            <p className="text-xl font-extrabold text-emerald-700 font-mono-num leading-tight">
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
          className="text-left bg-white border border-slate-200 hover:border-rose-300 rounded-2xl p-4 flex items-center gap-3.5 transition-all hover:shadow-sm"
        >
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-500 to-rose-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-slate-500 truncate">Active Warnings</p>
            <p className="text-xl font-extrabold text-rose-700 font-mono-num leading-tight">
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
          className="text-left bg-white border border-slate-200 hover:border-violet-300 rounded-2xl p-4 flex items-center gap-3.5 transition-all hover:shadow-sm"
        >
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Bell className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-slate-500 truncate">Live Notices</p>
            <p className="text-xl font-extrabold text-violet-700 font-mono-num leading-tight">
              {activeNoticesCount}
            </p>
          </div>
        </button>
      </div>

      {/* Colorful 6-Section Navigation Buttons */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {(
          [
            {
              id: 'users',
              label: 'Users',
              icon: Users,
              badge: users.length,
              activeCls: 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-[0_10px_24px_-10px_rgba(37,99,235,0.65)]',
              idleIconCls: 'bg-blue-50 text-blue-700',
              idleHoverCls: 'hover:border-blue-300 hover:bg-blue-50/40',
            },
            {
              id: 'activity',
              label: 'Activity',
              icon: Activity,
              badge: activityLogs.length,
              activeCls: 'bg-gradient-to-r from-cyan-600 to-teal-600 text-white shadow-[0_10px_24px_-10px_rgba(8,145,178,0.65)]',
              idleIconCls: 'bg-cyan-50 text-cyan-700',
              idleHoverCls: 'hover:border-cyan-300 hover:bg-cyan-50/40',
            },
            {
              id: 'warnings',
              label: 'Warnings',
              icon: ShieldAlert,
              badge: unresolvedWarningsCount,
              activeCls: 'bg-gradient-to-r from-amber-500 to-rose-600 text-white shadow-[0_10px_24px_-10px_rgba(225,29,72,0.6)]',
              idleIconCls: 'bg-rose-50 text-rose-700',
              idleHoverCls: 'hover:border-rose-300 hover:bg-rose-50/40',
            },
            {
              id: 'notices',
              label: 'Notices',
              icon: Bell,
              badge: activeNoticesCount,
              activeCls: 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white shadow-[0_10px_24px_-10px_rgba(124,58,237,0.65)]',
              idleIconCls: 'bg-violet-50 text-violet-700',
              idleHoverCls: 'hover:border-violet-300 hover:bg-violet-50/40',
            },
            {
              id: 'trash',
              label: 'Trash',
              icon: Trash2,
              badge: 0,
              activeCls: 'bg-gradient-to-r from-orange-500 to-amber-600 text-white shadow-[0_10px_24px_-10px_rgba(234,88,12,0.6)]',
              idleIconCls: 'bg-orange-50 text-orange-700',
              idleHoverCls: 'hover:border-orange-300 hover:bg-orange-50/40',
            },
            {
              id: 'system',
              label: 'Shards',
              icon: Database,
              badge: 0,
              activeCls: 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-[0_10px_24px_-10px_rgba(5,150,105,0.65)]',
              idleIconCls: 'bg-emerald-50 text-emerald-700',
              idleHoverCls: 'hover:border-emerald-300 hover:bg-emerald-50/40',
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
              className={`flex items-center justify-between gap-2 px-3.5 py-3 rounded-2xl text-xs font-extrabold transition-all whitespace-nowrap shrink-0 border ${
                active
                  ? `${tab.activeCls} border-transparent`
                  : `bg-white border-slate-200 text-slate-800 ${tab.idleHoverCls}`
              }`}
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <span
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                    active ? 'bg-white/20 text-white' : tab.idleIconCls
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </span>
                <span className="truncate">{tab.label}</span>
              </span>
              {tab.badge > 0 && (
                <span
                  className={`font-mono-num text-[11px] font-extrabold shrink-0 ${
                    active ? 'text-white' : 'text-slate-600'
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
          className="bg-white border border-slate-200 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              New Admin Password
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={nextAdminPw}
              onChange={(e) => setNextAdminPw(e.target.value)}
              placeholder="Min 6 chars"
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Confirm Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={nextAdminPwConfirm}
              onChange={(e) => setNextAdminPwConfirm(e.target.value)}
              placeholder="Re-enter"
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
            />
          </div>
          <button
            type="submit"
            disabled={savingAdminPw}
            className="px-4 py-2.5 text-xs font-extrabold text-white bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 rounded-xl shadow-sm transition-all disabled:opacity-50"
          >
            {savingAdminPw ? 'Updating...' : 'Update Lock Password'}
          </button>
        </form>
      )}

      {/* TAB: ACTIVITY */}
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

      {/* TAB: WARNINGS */}
      {adminTab === 'warnings' && (
        <AdminWarningsTab
          warnings={warnings}
          loading={loadingWarnings}
          onRefresh={() => void loadWarnings()}
          onResolve={handleResolveWarning}
          onDelete={handleDeleteWarning}
        />
      )}

      {/* TAB: NOTICES */}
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

      {/* TAB: SYSTEM & SHARDS */}
      {adminTab === 'system' && (
      <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 text-[#3d5af1] flex items-center justify-center">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                Multi-Database Shard Router ({DATABASE_SHARDS.length} Databases)
              </h2>
              <p className="text-xs text-slate-500">
                30 schools per shard · Auto-failover on quota limit · Next signup →{' '}
                <strong className="font-mono-num text-[#3d5af1]">
                  {nextSignupShard === PRIMARY_DATABASE_ID ? 'Primary' : nextSignupShard}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {failoverEvents.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  clearFailoverEvents();
                  setFailoverEvents([]);
                }}
                className="px-3.5 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 rounded-xl shadow-sm transition-all whitespace-nowrap shrink-0"
              >
                Clear Alerts
              </button>
            )}
            <button
              type="button"
              disabled={probingShards}
              onClick={handleProbeShards}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 rounded-xl shadow-sm transition-all whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${probingShards ? 'animate-spin' : ''}`} />
              {probingShards ? 'Checking...' : 'Test Shards'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {DATABASE_SHARDS.map((shard) => {
            const count = shardCounts[shard] || 0;
            const pct = Math.min(100, Math.round((count / SHARD_SCHOOL_CAPACITY) * 100));
            const isPrimary = shard === PRIMARY_DATABASE_ID;
            const isNext = shard === nextSignupShard;
            const probe = shardProbes[shard];
            return (
              <div
                key={shard}
                className={`border rounded-2xl p-3.5 space-y-2 ${
                  isNext ? 'border-[#3d5af1] bg-indigo-50/30' : 'border-slate-200 bg-slate-50/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-900 truncate">
                    {isPrimary ? 'Primary DB' : shard}
                  </span>
                  {isNext && (
                    <span className="text-[10px] font-bold text-[#3d5af1] bg-indigo-100 px-2 py-0.5 rounded-md shrink-0">
                      Active Target
                    </span>
                  )}
                </div>
                <p className="text-[10px] font-mono-num text-slate-500 truncate">{shard}</p>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-mono-num">
                    <span className="font-bold text-slate-800">
                      {count} / {SHARD_SCHOOL_CAPACITY} schools
                    </span>
                    <span className="text-slate-500">{pct}%</span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        count >= SHARD_SCHOOL_CAPACITY ? 'bg-amber-500' : 'bg-emerald-600'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
                {probe && (
                  <p
                    className={`text-[10px] font-bold ${
                      probe.status === 'online'
                        ? 'text-emerald-700'
                        : probe.status === 'missing'
                          ? 'text-amber-700'
                          : 'text-red-700'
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
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 space-y-1.5">
            <p className="text-[11px] font-extrabold text-amber-900 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              Recent Quota Failover / Shard Notices ({failoverEvents.length})
            </p>
            <div className="max-h-24 overflow-y-auto space-y-1 text-[11px] text-amber-800">
              {failoverEvents.slice(0, 5).map((ev) => (
                <p key={ev.id}>
                  <span className="font-mono-num text-[10px] text-amber-600 mr-1.5">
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

      {/* TAB: TRASH & RECOVERY VAULT */}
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

      {/* TAB: USERS & ACCOUNTS */}
      {adminTab === 'users' && (
      <div className="space-y-5">
      {/* Colorful Filter & Create Account Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All (${users.length})`, activeCls: 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-sm' },
              {
                id: 'active',
                label: `Active (${users.filter((u) => !isStaffAccountDeactivated(u) && !isStaffAccountExpired(u)).length})`,
                activeCls: 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-sm',
              },
              {
                id: 'expired',
                label: `Expired (${users.filter((u) => isStaffAccountExpired(u)).length})`,
                activeCls: 'bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-sm',
              },
              {
                id: 'deactivated',
                label: `Deactivated (${users.filter((u) => isStaffAccountDeactivated(u)).length})`,
                activeCls: 'bg-gradient-to-r from-rose-500 to-red-600 text-white shadow-sm',
              },
              {
                id: 'pw_changed',
                label: `Password Changed (${pwChangedUsersCount})`,
                activeCls: 'bg-gradient-to-r from-violet-500 to-purple-600 text-white shadow-sm',
              },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setUserStatusFilter(f.id)}
              className={`px-3 py-1.5 text-xs font-extrabold rounded-xl transition-all whitespace-nowrap shrink-0 ${
                userStatusFilter === f.id
                  ? f.activeCls
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowCreateUserForm((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 rounded-xl shadow-md transition-all whitespace-nowrap shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          {showCreateUserForm ? 'Hide Create Form' : 'Create New Account'}
        </button>
      </div>

      {/* Create New Account with Days Limit */}
      {showCreateUserForm && (
      <form
        onSubmit={handleCreateAccount}
        className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-5"
      >
        <div className="flex items-center gap-2.5">
          <div className="grad-subusers w-9 h-9 rounded-xl flex items-center justify-center text-white">
            <UserPlus className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Create Staff Account (With Days Limit)
            </h2>
            <p className="text-xs text-slate-500">
              Ye seedha Firebase Auth mein Email/Password account banata hai aur specified dino ke baad server par auto-expire ho jata hai.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Academy / School Name *
            </label>
            <input
              type="text"
              required
              maxLength={120}
              value={newAcademyName}
              onChange={(e) => setNewAcademyName(e.target.value)}
              placeholder="e.g. Al-Noor Science Academy"
              className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Full Name *</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Sir Ahmed"
              className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Email Address *</label>
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="teacher@school.com"
              className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Password *</label>
            <div className="flex gap-1.5">
              <input
                type="text"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="flex-1 min-w-0 px-3 py-2.5 text-xs font-mono-num font-semibold border border-slate-200 rounded-xl"
              />
              <button
                type="button"
                title="Generate random strong password"
                onClick={() => setNewPassword(generateStrongPassword(10))}
                className="px-2.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-slate-700"
              >
                <RefreshCw className="w-3.5 h-3.5" />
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
                className="px-2.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-slate-700"
              >
                {copiedKey === 'new' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>

        {/* Plan Selector & Custom Scan Limit */}
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
              <Crown className="w-4 h-4 text-amber-600" />
              Subscription Plan (Select to auto-set features &amp; daily AI scan limit)
            </label>
            <span className="text-[11px] font-bold text-indigo-700">
              Active limit: {newCustomScanLimit.trim() !== '' ? `${newCustomScanLimit} (Custom)` : `${PLAN_DEFINITIONS[newPlanId].dailyScanLimit}`} pages/day
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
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
                  className={`text-left rounded-xl border p-3 transition-all ${
                    selected
                      ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-200'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-extrabold text-slate-900">{plan.name}</span>
                    <span className="text-[10px] font-bold text-emerald-700">{plan.priceLabel}</span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5">{plan.durationLabel}</p>
                  <p className="text-[11px] font-bold text-indigo-700 mt-1">
                    AI Scanner: {plan.dailyScanLimit} pages/day
                  </p>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <label className="text-xs font-semibold text-slate-700">
              Optional Custom AI Scan Limit (pages/day, blank = plan default):
            </label>
            <input
              type="number"
              min={1}
              max={1000}
              value={newCustomScanLimit}
              onChange={(e) => setNewCustomScanLimit(e.target.value)}
              placeholder={`${PLAN_DEFINITIONS[newPlanId].dailyScanLimit}`}
              className="w-24 px-2.5 py-1.5 text-xs font-mono-num font-bold bg-white border border-slate-200 rounded-lg"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Role & Validity Days */}
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="text-xs font-bold text-slate-700">Role:</span>
              <div className="inline-flex p-1 bg-slate-100 rounded-xl text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setNewRole('teacher')}
                  className={`px-3 py-1 rounded-lg ${newRole === 'teacher' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
                >
                  Teacher
                </button>
                <button
                  type="button"
                  onClick={() => setNewRole('principal')}
                  className={`px-3 py-1 rounded-lg ${newRole === 'principal' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
                >
                  Principal
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-[#3d5af1]" />
                Account Validity Days Limit
              </label>
              <div className="flex flex-wrap gap-1.5">
                {PRESET_DAYS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setNewDays(opt.value)}
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors ${
                      newDays === opt.value
                        ? 'grad-method1 text-white shadow-sm'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 pt-1">
                <span className="text-xs text-slate-500">Custom days (0 = unlimited):</span>
                <input
                  type="number"
                  min={0}
                  max={3650}
                  value={newDays}
                  onChange={(e) => setNewDays(Math.max(0, Number(e.target.value) || 0))}
                  className="w-24 px-2.5 py-1.5 text-xs font-mono-num font-bold border border-slate-200 rounded-lg"
                />
              </div>
            </div>
          </div>

          {/* Owner Academy & Class Assignment for Teacher */}
          {newRole === 'teacher' && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Belongs to Academy / Principal
                </label>
                <select
                  value={newOwnerPrincipalId}
                  onChange={(e) => setNewOwnerPrincipalId(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl bg-white focus:outline-none focus:border-slate-900"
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
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700">
                    Assign Classes ({selectedClassIds.length} selected)
                  </label>
                  <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto p-2.5 bg-slate-50 border border-slate-200 rounded-xl">
                    {classes.length === 0 ? (
                      <p className="text-xs text-slate-500">Pehle koi class create karein.</p>
                    ) : (
                      classes.map((cls) => {
                        const checked = selectedClassIds.includes(cls.id);
                        return (
                          <label
                            key={cls.id}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer border transition-colors ${
                              checked
                                ? 'bg-indigo-50 border-[#3d5af1] text-[#3d5af1]'
                                : 'bg-white border-slate-200 text-slate-700'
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
                              className="accent-[#3d5af1]"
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

        <button
          type="submit"
          disabled={creating}
          className="grad-method1 inline-flex items-center gap-2 px-6 py-2.5 text-sm font-bold text-white rounded-xl shadow-md hover:opacity-95 disabled:opacity-50"
        >
          <UserPlus className="w-4 h-4" />
          {creating
            ? 'Creating Account...'
            : `Create Account (${newDays === 0 ? 'Unlimited' : `${newDays} Days`})`}
        </button>
      </form>
      )}

      {/* Registered Academies & Users Card Directory */}
      <div className="space-y-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Registered Academies &amp; Users ({filteredUsers.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Har account ke neeche colorful action buttons se Plan, Scan Limit, Activity, Notice aur Validity manage karein
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search academy or email..."
                className="pl-8 pr-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600 w-56"
              />
            </div>
            <button
              type="button"
              onClick={loadUsers}
              disabled={loadingUsers}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 rounded-xl shadow-sm transition-all whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingUsers ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {filteredUsers.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3 shadow-sm">
            <Users className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-800">Koi account match nahi hua</p>
            <p className="text-xs text-slate-500">Search ya filter clear kar ke dobara check karein.</p>
            <button
              type="button"
              onClick={() => {
                setUserSearch('');
                setUserStatusFilter('all');
              }}
              className="px-4 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-blue-600 to-indigo-600 rounded-xl shadow-sm"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="space-y-3">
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
                'from-blue-600 to-indigo-600',
                'from-emerald-500 to-teal-600',
                'from-violet-600 to-purple-600',
                'from-amber-500 to-orange-600',
                'from-cyan-600 to-blue-600',
                'from-rose-500 to-pink-600',
              ];
              const avatarGrad = isRoot
                ? 'from-amber-500 to-orange-600'
                : avatarGradients[idx % avatarGradients.length];

              return (
                <div
                  key={u.uid}
                  className="bg-white border border-slate-200 hover:border-slate-300 rounded-2xl overflow-hidden shadow-sm transition-all"
                >
                  {/* Top Structured Info Grid */}
                  <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                    {/* Academy & User Identity */}
                    <div className="md:col-span-5 flex items-start gap-3.5 min-w-0">
                      <button
                        type="button"
                        disabled={loadingAcademyUid === u.uid}
                        onClick={() => handleOpenAcademyBackup(u)}
                        className={`w-11 h-11 rounded-xl bg-gradient-to-br ${avatarGrad} text-white flex items-center justify-center shrink-0 shadow-sm hover:opacity-90 transition-opacity`}
                        title="Open Academy Records & PDF Backup"
                      >
                        <Building2 className="w-5 h-5" />
                      </button>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <button
                            type="button"
                            disabled={loadingAcademyUid === u.uid}
                            onClick={() => handleOpenAcademyBackup(u)}
                            className="text-sm font-extrabold text-slate-900 hover:text-blue-700 truncate text-left"
                          >
                            {academyTitle}
                          </button>
                          <span className="text-[11px] font-semibold text-slate-500 capitalize">
                            {u.role}{isRoot ? ' · Owner' : ''}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 truncate">
                          {u.displayName} <span className="text-slate-300">·</span>{' '}
                          <span className="font-mono-num text-slate-600">{u.email}</span>
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                          <span className="font-mono-num">
                            Login:{' '}
                            {timestampToMillis(u.lastLoginAt)
                              ? new Date(timestampToMillis(u.lastLoginAt)!).toLocaleDateString()
                              : 'Never'}
                          </span>
                          <span aria-hidden="true">·</span>
                          {u.lastPasswordChangedAt || (u.passwordChangeCount && u.passwordChangeCount > 0) ? (
                            <span className="text-amber-700 font-bold font-mono-num">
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
                    <div className="md:col-span-3 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-extrabold text-slate-900 inline-flex items-center gap-1">
                          <Crown className="w-3.5 h-3.5 text-amber-500" />
                          {effPlan.name}
                        </span>
                        {isCustom && !isRoot && (
                          <span className="text-[10px] font-extrabold text-purple-700">
                            · Custom Limit
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono-num font-bold text-slate-700">
                        {isRoot ? 'Unlimited AI Scans' : `${usedToday} / ${effLimit} pages today`}
                      </p>
                      {!isRoot && (
                        <div className="w-full max-w-[180px] h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              scanPct >= 100
                                ? 'bg-red-500'
                                : scanPct >= 80
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-500'
                            }`}
                            style={{ width: `${scanPct}%` }}
                          />
                        </div>
                      )}
                    </div>

                    {/* Records / DB Tenant */}
                    <div className="md:col-span-2 text-xs">
                      {isOwnerTenant ? (
                        <>
                          <p className="font-extrabold text-slate-900 font-mono-num">
                            {studentCount} students
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono-num">
                            {classCount} class{classCount === 1 ? '' : 'es'}
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="font-extrabold text-emerald-700">Isolated DB</p>
                          <p className="text-[11px] font-mono-num text-slate-500 truncate">
                            {normalizeDatabaseId(u.databaseId) === PRIMARY_DATABASE_ID
                              ? 'Primary'
                              : normalizeDatabaseId(u.databaseId)}
                          </p>
                        </>
                      )}
                    </div>

                    {/* Status & Days Left */}
                    <div className="md:col-span-2 md:text-right space-y-0.5">
                      <p
                        className={`text-xs font-extrabold ${
                          deactivated
                            ? 'text-red-700'
                            : expired
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {deactivated ? 'Deactivated' : expired ? 'Expired' : 'Active'}
                      </p>
                      {isRoot || remaining === null ? (
                        <p className="text-[11px] font-mono-num font-bold text-slate-600">
                          Unlimited
                        </p>
                      ) : remaining <= 0 ? (
                        <p className="text-[11px] font-mono-num font-bold text-red-700">
                          0 days left
                        </p>
                      ) : (
                        <>
                          <p className="text-[11px] font-mono-num font-bold text-slate-900">
                            {remaining} days left
                          </p>
                          {expMs && (
                            <p className="text-[10px] font-mono-num text-slate-500">
                              Until {new Date(expMs).toLocaleDateString()}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Dedicated Colorful Action Toolbar */}
                  <div className="bg-slate-50/90 border-t border-slate-100 px-4 sm:px-5 py-3">
                    {isRoot || isSelf ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-500">
                          Owner Account (Protected from deactivation or deletion)
                        </span>
                        <button
                          type="button"
                          disabled={loadingAcademyUid === u.uid}
                          onClick={() => handleOpenAcademyBackup(u)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-extrabold text-white bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 rounded-xl shadow-sm transition-all whitespace-nowrap shrink-0"
                        >
                          <FileDown className="w-3.5 h-3.5" />
                          {loadingAcademyUid === u.uid ? 'Loading...' : 'Records & PDF'}
                        </button>
                      </div>
                    ) : editingDaysUid === u.uid ? (
                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-extrabold text-slate-700">
                            Set Exact Days:
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={3650}
                            value={editingDaysValue}
                            onChange={(e) => setEditingDaysValue(e.target.value)}
                            className="w-20 px-2.5 py-1.5 text-xs font-mono-num font-bold bg-white border border-orange-300 rounded-lg focus:outline-none focus:border-orange-500"
                            autoFocus
                          />
                          {[5, 15, 30, 90].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setEditingDaysValue(String(preset))}
                              className="px-2.5 py-1.5 text-[11px] font-extrabold bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-100"
                            >
                              {preset}d
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setEditingDaysValue('0')}
                            className="px-2.5 py-1.5 text-[11px] font-extrabold bg-red-600 text-white rounded-lg hover:bg-red-700"
                          >
                            0d (Expire)
                          </button>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSetExactDays(u, Number(editingDaysValue))}
                            className="px-4 py-1.5 text-xs font-extrabold text-white bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 rounded-xl shadow-sm"
                          >
                            Save Days
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingDaysUid(null)}
                            className="px-3 py-1.5 text-xs font-extrabold text-slate-700 bg-slate-200 hover:bg-slate-300 rounded-xl"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {/* Primary Colorful Actions */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={loadingAcademyUid === u.uid}
                            onClick={() => handleOpenAcademyBackup(u)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-extrabold text-white bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 rounded-xl shadow-sm transition-all whitespace-nowrap shrink-0 disabled:opacity-60"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                            {loadingAcademyUid === u.uid ? 'Loading...' : 'Records & PDF'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openPlanEditor(u)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-extrabold text-white bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 rounded-xl shadow-sm transition-all whitespace-nowrap shrink-0"
                            title="Plan upgrade karein ya plan badle baghair AI scan limit barhayein"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            Plan / Limit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActivityUserFilter(u.email);
                              setAdminTab('activity');
                              if (activityLogs.length === 0) void loadCrossAcademyActivity();
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-extrabold text-white bg-gradient-to-r from-sky-500 to-cyan-600 hover:from-sky-400 hover:to-cyan-500 rounded-xl shadow-sm transition-all whitespace-nowrap shrink-0"
                          >
                            <Activity className="w-3.5 h-3.5" />
                            Activity
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setNoticeTargetUid(u.uid);
                              setAdminTab('notices');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-extrabold text-white bg-gradient-to-r from-violet-500 to-purple-600 hover:from-violet-400 hover:to-purple-500 rounded-xl shadow-sm transition-all whitespace-nowrap shrink-0"
                          >
                            <Bell className="w-3.5 h-3.5" />
                            Notice
                          </button>
                        </div>

                        {/* Validity & Account Controls */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleExtendDays(u, 7)}
                            className="px-2.5 py-1.5 text-[11px] font-extrabold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
                          >
                            +7d
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExtendDays(u, 30)}
                            className="px-2.5 py-1.5 text-[11px] font-extrabold text-white bg-teal-600 hover:bg-teal-500 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
                          >
                            +30d
                          </button>
                          {remaining !== null && (
                            <button
                              type="button"
                              onClick={() => handleCutDays(u, 7)}
                              className="px-2.5 py-1.5 text-[11px] font-extrabold text-white bg-rose-500 hover:bg-rose-400 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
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
                            className="px-2.5 py-1.5 text-[11px] font-extrabold text-white bg-orange-500 hover:bg-orange-400 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
                          >
                            Set Days
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExtendDays(u, 0)}
                            className="px-2.5 py-1.5 text-[11px] font-extrabold text-white bg-slate-700 hover:bg-slate-600 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
                            title="Unlimited access"
                          >
                            ∞
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(u)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-extrabold text-white rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0 ${
                              deactivated
                                ? 'bg-emerald-700 hover:bg-emerald-600'
                                : 'bg-amber-600 hover:bg-amber-500'
                            }`}
                          >
                            <Power className="w-3 h-3" />
                            {deactivated ? 'Activate' : 'Pause'}
                          </button>
                          {confirmDeleteUid === u.uid ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleDeleteUser(u.uid, u.email)}
                                className="px-2.5 py-1.5 text-[11px] font-extrabold text-white bg-red-600 hover:bg-red-700 rounded-lg shadow-sm whitespace-nowrap shrink-0"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUid(null)}
                                className="px-2 py-1.5 text-[11px] font-bold text-slate-700 bg-slate-200 hover:bg-slate-300 rounded-lg whitespace-nowrap shrink-0"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUid(u.uid)}
                              className="inline-flex items-center justify-center p-1.5 text-white bg-red-600 hover:bg-red-500 rounded-lg shadow-sm transition-colors shrink-0"
                              title="Delete account record"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
      <div className="bg-slate-50 border border-slate-200 rounded-3xl p-6 space-y-2.5 text-xs text-slate-700 leading-relaxed">
        <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-700" />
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

      {/* Plan Upgrade & Custom Daily Scan Limit Editor Modal */}
      {editingPlanUser && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditingPlanUser(null)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSavePlanAndLimit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-2xl"
          >
            <div className="bg-slate-950 text-white px-6 py-4 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold flex items-center gap-2">
                  <Crown className="w-4 h-4 text-amber-400" />
                  Manage Plan &amp; AI Scan Limit
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  {editingPlanUser.academyName || editingPlanUser.displayName} · {editingPlanUser.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPlanUser(null)}
                className="px-3 py-1.5 text-xs font-bold bg-white/10 hover:bg-white/20 rounded-xl"
              >
                Close
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Plan Selection */}
              <div className="space-y-2">
                <label className="block text-xs font-extrabold text-slate-800">
                  1. Subscription Plan Upgrade / Change
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {PLAN_LIST.map((plan) => {
                    const selected = editPlanId === plan.id;
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        onClick={() => setEditPlanId(plan.id)}
                        className={`text-left rounded-2xl border p-3 transition-all ${
                          selected
                            ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-200'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-extrabold text-slate-900">{plan.name}</span>
                          <span className="text-[11px] font-extrabold text-emerald-700">
                            {plan.priceLabel}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500 mt-0.5">{plan.durationLabel}</p>
                        <p className="text-[11px] font-bold text-indigo-700 mt-1">
                          Default Limit: {plan.dailyScanLimit} pages/day
                        </p>
                        <p className="text-[10px] text-slate-600 mt-0.5">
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
                <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={editSyncDaysWithPlan}
                    onChange={(e) => setEditSyncDaysWithPlan(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  <span className="text-xs font-semibold text-slate-700">
                    Validity days bhi plan ke mutabiq set karein ({PLAN_DEFINITIONS[editPlanId].durationDays} days from today)
                  </span>
                </label>
              </div>

              {/* Custom Daily AI Scan Limit Override (without changing plan) */}
              <div className="rounded-2xl border border-purple-200 bg-purple-50/60 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-extrabold text-purple-950">
                    2. Custom Daily AI Scan Limit (Plan change kiye baghair limit barhayein)
                  </label>
                  {editCustomLimit.trim() !== '' && (
                    <button
                      type="button"
                      onClick={() => setEditCustomLimit('')}
                      className="text-[11px] font-bold text-purple-700 hover:underline"
                    >
                      Reset to Plan Default ({PLAN_DEFINITIONS[editPlanId].dailyScanLimit})
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={editCustomLimit}
                    onChange={(e) => setEditCustomLimit(e.target.value)}
                    placeholder={`Default: ${PLAN_DEFINITIONS[editPlanId].dailyScanLimit}`}
                    className="w-36 px-3 py-2 text-sm font-mono-num font-bold bg-white border border-purple-300 rounded-xl focus:outline-none focus:border-purple-600"
                  />
                  <span className="text-xs text-slate-600">pages / day</span>
                  {[20, 35, 75, 100].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setEditCustomLimit(String(preset))}
                      className="px-2.5 py-1 text-[11px] font-bold bg-white border border-purple-200 text-purple-800 rounded-lg hover:bg-purple-100"
                    >
                      {preset}/day
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-slate-600">
                  Agar ye box khaali chhorein to user ko <strong>{PLAN_DEFINITIONS[editPlanId].name}</strong> plan ki default limit (<strong>{PLAN_DEFINITIONS[editPlanId].dailyScanLimit} pages/day</strong>) milegi. Number likhne se wahi plan rahega lekin limit custom ho jayegi.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingPlanUser(null)}
                  className="px-4 py-2.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPlanEdit}
                  className="px-5 py-2.5 text-xs font-extrabold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl disabled:opacity-50"
                >
                  {savingPlanEdit ? 'Saving...' : 'Save Plan & Limit'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
