import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CalendarClock,
  Check,
  Copy,
  Database,
  Eye,
  EyeOff,
  FileDown,
  KeyRound,
  Lock,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  UserPlus,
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
  deleteStaffUserRecord,
  fetchAdminLock,
  fetchAllStaffUsers,
  fetchClassesAndStudentsForAdminBackup,
  getPrincipalCountsByShard,
  getRemainingDays,
  isStaffAccountDeactivated,
  isStaffAccountExpired,
  migrateLegacyDocsToOwner,
  provisionStaffAccountWithExpiry,
  saveAdminLock,
  timestampToMillis,
  updateStaffAccountAccess,
} from '../services/schoolService';
import type {
  AdminLockDoc,
  SchoolClass,
  SchoolConfig,
  StaffUser,
  StudentRecord,
  UserRole,
} from '../types/school';
import {
  generateStrongPassword,
  hashAdminPassword,
  verifyAdminPassword,
} from '../utils/adminCrypto';
import { AcademyBackupModal } from './AcademyBackupModal';
import { AdminRecoveryVault } from './AdminRecoveryVault';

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

  // Users list state
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userSearch, setUserSearch] = useState('');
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

  // Create account form
  const [newName, setNewName] = useState('');
  const [newAcademyName, setNewAcademyName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState(() => generateStrongPassword(10));
  const [newRole, setNewRole] = useState<Extract<UserRole, 'teacher' | 'principal'>>('principal');
  const [newOwnerPrincipalId, setNewOwnerPrincipalId] = useState<string>(currentUser.uid);
  const [newDays, setNewDays] = useState<number>(30);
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
    if (!q) return users;
    return users.filter((u) => {
      const academy = (u.academyName || '').toLowerCase();
      return (
        academy.includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
      );
    });
  }, [userSearch, users]);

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

  const loadUsers = async () => {
    setLoadingUsers(true);
    try {
      const list = await fetchAllStaffUsers();
      list.sort((a, b) => a.email.localeCompare(b.email));
      setUsers(list);
      onUsersUpdated(list);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Users load nahi ho sake.');
    } finally {
      setLoadingUsers(false);
    }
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
        `${created.academyName || created.email} (${newDays === 0 ? 'Unlimited' : `${newDays} days`}) account "${dbLabel}" par ban gaya!`
      );
      setNewName('');
      setNewAcademyName('');
      setNewEmail('');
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
      <div className="max-w-md mx-auto my-10 bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-[0_24px_60px_-20px_rgba(15,23,42,0.22)]">
        <div className="bg-slate-950 p-6 text-white flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold tracking-tight">
              {isFirstSetup ? 'Set Admin Panel Password' : 'Hidden Admin Console'}
            </h1>
            <p className="text-xs text-slate-300 mt-0.5">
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
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold text-white bg-slate-900 rounded-xl hover:bg-slate-800 disabled:opacity-50"
            >
              <Unlock className="w-4 h-4" />
              {gateBusy ? 'Checking...' : isFirstSetup ? 'Save & Unlock Panel' : 'Unlock Admin Panel'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-bold text-slate-600 bg-slate-100 rounded-xl hover:bg-slate-200"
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
      {/* Header Banner */}
      <div className="bg-slate-950 text-white rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-lg">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 transition-colors"
            aria-label="Back to Dashboard"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              Hidden Admin Panel
            </h1>
            <p className="text-xs text-slate-300 mt-0.5">
              Accounts banayein, days limit lagayein, aur data security manage karein
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={migratingLegacy}
            onClick={handleMigrateLegacyData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${migratingLegacy ? 'animate-spin' : ''}`} />
            {migratingLegacy ? 'Migrating...' : 'Tag Legacy Data'}
          </button>
          <button
            type="button"
            onClick={() => setShowChangePw((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-white/10 hover:bg-white/20 rounded-xl transition-colors"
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
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-red-600 hover:bg-red-700 rounded-xl transition-colors"
          >
            <Lock className="w-3.5 h-3.5" />
            Lock Panel
          </button>
        </div>
      </div>

      {panelError && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs font-semibold text-red-700">
          {panelError}
        </div>
      )}
      {panelMsg && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs font-semibold text-emerald-700 flex items-center gap-2">
          <Check className="w-4 h-4" />
          {panelMsg}
        </div>
      )}

      {/* Optional Change Admin Panel Password Form */}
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
            className="px-4 py-2 text-xs font-bold text-white bg-slate-900 rounded-xl hover:bg-slate-800 disabled:opacity-50"
          >
            {savingAdminPw ? 'Updating...' : 'Update Lock Password'}
          </button>
        </form>
      )}

      {/* Multi-Database Shard Router & Quota Failover Monitor */}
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
                className="px-3 py-1.5 text-[11px] font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl"
              >
                Clear Alerts
              </button>
            )}
            <button
              type="button"
              disabled={probingShards}
              onClick={handleProbeShards}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl disabled:opacity-60"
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

      {/* All Academies Backup & 15-Day Deleted-Data Recovery Vault */}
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

      {/* Create New Account with Days Limit */}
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

      {/* Registered Academies & Users Management Table */}
      <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-sm">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Registered Academies &amp; Users ({filteredUsers.length})
            </h2>
            <p className="text-xs text-slate-500">
              Kisi bhi academy ke naam par click karein — tamam records &amp; results dekh kar PDF backup download karein.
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
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-slate-900 w-52"
              />
            </div>
            <button
              type="button"
              onClick={loadUsers}
              disabled={loadingUsers}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingUsers ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                <th className="py-3 px-4">Registered Academy (Click for Records)</th>
                <th className="py-3 px-3">User &amp; Email</th>
                <th className="py-3 px-3">Records</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3">Days Left / Expiry</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredUsers.map((u) => {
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

                return (
                  <tr key={u.uid} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        disabled={loadingAcademyUid === u.uid}
                        onClick={() => handleOpenAcademyBackup(u)}
                        className="group text-left flex items-center gap-2.5 disabled:opacity-60"
                      >
                        <div className="w-8 h-8 rounded-xl bg-indigo-50 text-[#3d5af1] group-hover:bg-[#3d5af1] group-hover:text-white flex items-center justify-center shrink-0 transition-colors">
                          <Building2 className="w-4 h-4" />
                        </div>
                        <div>
                          <p className="font-extrabold text-slate-900 group-hover:text-[#3d5af1] underline decoration-slate-300 group-hover:decoration-[#3d5af1] underline-offset-2">
                            {academyTitle}
                          </p>
                          <p className="text-[10px] font-semibold text-slate-500 flex items-center gap-1">
                            <FileDown className="w-3 h-3" />
                            {loadingAcademyUid === u.uid
                              ? 'Loading isolated records...'
                              : 'View Records & PDF Backup'}
                          </p>
                        </div>
                      </button>
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-bold text-slate-900">
                        {u.displayName}{' '}
                        <span className="text-[10px] font-semibold text-slate-500 capitalize">
                          ({u.role}{isRoot ? ' · Owner' : ''})
                        </span>
                      </p>
                      <p className="text-[11px] font-mono-num text-slate-500">{u.email}</p>
                    </td>
                    <td className="py-3 px-3 font-mono-num text-slate-700">
                      {isOwnerTenant ? (
                        <>
                          <div className="font-bold text-slate-900">{studentCount} students</div>
                          <div className="text-[10px] text-slate-500">
                            {classCount} class{classCount === 1 ? '' : 'es'}
                          </div>
                        </>
                      ) : (
                        <div className="space-y-0.5">
                          <div className="text-[10px] font-semibold text-emerald-700">
                            Isolated Tenant
                          </div>
                          <div className="text-[10px] font-mono-num text-slate-500">
                            {normalizeDatabaseId(u.databaseId) === PRIMARY_DATABASE_ID
                              ? 'Primary DB'
                              : normalizeDatabaseId(u.databaseId)}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 font-bold">
                      {deactivated ? (
                        <span className="text-red-700">Deactivated</span>
                      ) : expired ? (
                        <span className="text-amber-700">Expired</span>
                      ) : (
                        <span className="text-emerald-700">Active</span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono-num">
                      {isRoot || remaining === null ? (
                        <span className="text-slate-600 font-semibold">Unlimited</span>
                      ) : remaining <= 0 ? (
                        <span className="text-red-700 font-bold">0 days left</span>
                      ) : (
                        <div>
                          <span className="font-bold text-slate-900">{remaining} days left</span>
                          {expMs && (
                            <div className="text-[10px] text-slate-500">
                              Until {new Date(expMs).toLocaleDateString()}
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {isRoot || isSelf ? (
                        <span className="text-[11px] text-slate-400">Protected</span>
                      ) : editingDaysUid === u.uid ? (
                        <div className="inline-flex flex-col items-end gap-1.5 bg-slate-50 border border-slate-200 rounded-xl p-2">
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] font-bold text-slate-600">Set Days:</span>
                            <input
                              type="number"
                              min={0}
                              max={3650}
                              value={editingDaysValue}
                              onChange={(e) => setEditingDaysValue(e.target.value)}
                              className="w-16 px-2 py-1 text-[11px] font-mono-num font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => handleSetExactDays(u, Number(editingDaysValue))}
                              className="px-2 py-1 text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingDaysUid(null)}
                              className="px-2 py-1 text-[11px] font-bold text-slate-600 bg-slate-200 hover:bg-slate-300 rounded-lg"
                            >
                              Cancel
                            </button>
                          </div>
                          <div className="flex items-center gap-1">
                            {[5, 15, 30].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setEditingDaysValue(String(preset))}
                                className="px-1.5 py-0.5 text-[10px] font-bold bg-white border border-slate-200 text-slate-700 rounded hover:bg-slate-100"
                              >
                                {preset}d
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => setEditingDaysValue('0')}
                              className="px-1.5 py-0.5 text-[10px] font-bold bg-red-50 border border-red-200 text-red-700 rounded hover:bg-red-100"
                            >
                              0d (Expire)
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleExtendDays(u, 7)}
                            className="px-2 py-1 text-[11px] font-bold bg-indigo-50 text-[#3d5af1] rounded-lg hover:bg-indigo-100"
                          >
                            +7d
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExtendDays(u, 30)}
                            className="px-2 py-1 text-[11px] font-bold bg-indigo-50 text-[#3d5af1] rounded-lg hover:bg-indigo-100"
                          >
                            +30d
                          </button>
                          {remaining !== null && (
                            <button
                              type="button"
                              onClick={() => handleCutDays(u, 7)}
                              className="px-2 py-1 text-[11px] font-bold bg-rose-50 text-rose-700 rounded-lg hover:bg-rose-100"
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
                            className="px-2 py-1 text-[11px] font-bold bg-orange-50 text-orange-700 border border-orange-200 rounded-lg hover:bg-orange-100"
                            title="Exact days set ya cut karein (e.g. 150 se 5)"
                          >
                            Set Days
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExtendDays(u, 0)}
                            className="px-2 py-1 text-[11px] font-bold bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200"
                          >
                            ∞
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(u)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg ${
                              deactivated
                                ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                            }`}
                          >
                            <Power className="w-3 h-3" />
                            {deactivated ? 'Activate' : 'Deactivate'}
                          </button>
                          {confirmDeleteUid === u.uid ? (
                            <button
                              type="button"
                              onClick={() => handleDeleteUser(u.uid, u.email)}
                              className="px-2 py-1 text-[11px] font-bold text-white bg-red-600 rounded-lg"
                            >
                              Confirm
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUid(u.uid)}
                              className="p-1.5 text-slate-400 hover:text-red-700 rounded-lg"
                              title="Delete account record"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Data Flow & Security Overview */}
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
    </div>
  );
}
