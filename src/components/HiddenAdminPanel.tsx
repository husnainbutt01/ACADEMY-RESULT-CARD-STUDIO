import {
  ArrowLeft,
  Building2,
  CalendarClock,
  Check,
  Copy,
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
import { useEffect, useMemo, useState } from 'react';
import { BOOTSTRAPPED_PRINCIPAL_EMAIL } from '../firebase';
import {
  computeExpiresAtFromDays,
  deleteStaffUserRecord,
  fetchAdminLock,
  fetchAllStaffUsers,
  getRemainingDays,
  isStaffAccountDeactivated,
  isStaffAccountExpired,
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

interface HiddenAdminPanelProps {
  currentUser: StaffUser;
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  onClose: () => void;
  onUsersUpdated: (users: StaffUser[]) => void;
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
  schoolConfig,
  classes,
  studentsByClass,
  onClose,
  onUsersUpdated,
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
  const [panelMsg, setPanelMsg] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);

  // Create account form
  const [newName, setNewName] = useState('');
  const [newAcademyName, setNewAcademyName] = useState(() => schoolConfig.schoolName);
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState(() => generateStrongPassword(10));
  const [newRole, setNewRole] = useState<Extract<UserRole, 'teacher' | 'principal'>>('teacher');
  const [newDays, setNewDays] = useState<number>(30);
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>(() =>
    classes[0] ? [classes[0].id] : []
  );
  const [creating, setCreating] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Delete inline confirm
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);

  // Change Admin Panel Password form
  const [showChangePw, setShowChangePw] = useState(false);
  const [nextAdminPw, setNextAdminPw] = useState('');
  const [nextAdminPwConfirm, setNextAdminPwConfirm] = useState('');
  const [savingAdminPw, setSavingAdminPw] = useState(false);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => {
      const academy = (u.academyName || schoolConfig.schoolName).toLowerCase();
      return (
        academy.includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
      );
    });
  }, [schoolConfig.schoolName, userSearch, users]);

  const getUserCounts = (u: StaffUser) => {
    const clsList =
      u.role === 'principal'
        ? classes
        : classes.filter((c) => (u.assignedClassIds || []).includes(c.id));
    const stuCount = clsList.reduce(
      (sum, c) => sum + (studentsByClass[c.id]?.length || 0),
      0
    );
    return { classCount: clsList.length, studentCount: stuCount };
  };

  const isPrincipal = currentUser.role === 'principal';

  const flashMsg = (msg: string) => {
    setPanelError(null);
    setPanelMsg(msg);
    window.setTimeout(() => setPanelMsg(null), 3500);
  };

  useEffect(() => {
    if (!isPrincipal) {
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
  }, [isPrincipal]);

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
    if (newRole === 'teacher' && selectedClassIds.length === 0) {
      setPanelError('Teacher ke liye kam az kam 1 class select karein.');
      return;
    }

    setCreating(true);
    try {
      const created = await provisionStaffAccountWithExpiry({
        email: newEmail.trim(),
        password: newPassword,
        displayName: newName.trim() || newEmail.split('@')[0],
        academyName: newAcademyName.trim() || schoolConfig.schoolName,
        role: newRole,
        assignedClassIds: newRole === 'principal' ? [] : selectedClassIds,
        validityDays: newDays,
      });
      const updated = [...users, created].sort((a, b) => a.email.localeCompare(b.email));
      setUsers(updated);
      onUsersUpdated(updated);
      flashMsg(
        `${created.academyName || created.email} (${newDays === 0 ? 'Unlimited' : `${newDays} days`}) account ban gaya! Email & Password send karein.`
      );
      setNewName('');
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
      await deleteStaffUserRecord(uid);
      setConfirmDeleteUid(null);
      if (selectedAcademyUser?.uid === uid) setSelectedAcademyUser(null);
      await loadUsers();
      flashMsg(`${email} ka database record hata diya gaya.`);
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

  if (!isPrincipal) {
    return (
      <div className="max-w-lg mx-auto my-12 bg-white border border-red-200 rounded-3xl p-8 text-center shadow-sm space-y-4">
        <Lock className="w-10 h-10 text-red-600 mx-auto" />
        <h2 className="text-xl font-extrabold text-slate-900">Restricted Area</h2>
        <p className="text-sm text-slate-600">
          Ye hidden Admin Console sirf authorized Principal account ke liye hai.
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

          {/* Class Assignment */}
          {newRole === 'teacher' && (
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
                const academyTitle = (u.academyName || '').trim() || schoolConfig.schoolName;
                const { classCount, studentCount } = getUserCounts(u);

                return (
                  <tr key={u.uid} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => setSelectedAcademyUser(u)}
                        className="group text-left flex items-center gap-2.5"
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
                            View Results &amp; PDF Backup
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
                      <div className="font-bold text-slate-900">{studentCount} students</div>
                      <div className="text-[10px] text-slate-500">
                        {classCount} class{classCount === 1 ? '' : 'es'}
                      </div>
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
          • <strong>Hidden Admin Lock:</strong> Admin Panel ka password salted PBKDF2-SHA256 hash ki shakal mein encrypted store hota hai aur sirf Principal ko access hai.
        </p>
      </div>

      {/* Academy Records, Results & PDF Backup Modal */}
      {selectedAcademyUser && (
        <AcademyBackupModal
          user={selectedAcademyUser}
          schoolConfig={schoolConfig}
          classes={classes}
          studentsByClass={studentsByClass}
          onClose={() => setSelectedAcademyUser(null)}
          onSaveAcademyName={handleSaveAcademyName}
        />
      )}
    </div>
  );
}
