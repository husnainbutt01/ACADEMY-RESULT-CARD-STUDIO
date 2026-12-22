import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserPlus,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { DEFAULT_CREST_PATH, auth } from '../firebase';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { isStaffAccountDeactivated, isStaffAccountExpired } from '../services/schoolService';
import type { StaffUser } from '../types/school';
import { clearOfflineCache } from '../utils/offlineStore';
import { PWAInstallButton } from './PWAStatus';

const PACKAGE_PLAN_IMAGE = '/assets/aistudio/package_plan_a9c58a82.jpeg';
const ACTIVATION_CONTACT_NAME = 'Husnain Butt';
const ACTIVATION_CONTACT_NUMBER = '0323-8849928';
const ACTIVATION_PHONE_HREF = 'tel:03238849928';
const ACTIVATION_WHATSAPP_URL =
  'https://wa.me/923238849928?text=Assalam-o-Alaikum%20Husnain%20Butt%2C%20I%20want%20to%20activate%20my%20Result%20Studio%20account%20and%20check%20package%20payment%20details.';

interface AuthGateProps {
  firebaseLoading: boolean;
  staffUser: StaffUser | null;
  cachedUser: StaffUser | null;
  onRefreshAccess: () => Promise<void>;
  onContinueOffline: () => void;
}

function formatAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password')) {
    return 'Email ya password ghalat hai. Dobara check karein.';
  }
  if (raw.includes('auth/user-not-found')) {
    return 'Is email ka account maujood nahi. Admin se account banwayein.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'Ye email pehle se registered hai. Sign In par click karein.';
  }
  if (raw.includes('auth/weak-password')) {
    return 'Password kam az kam 6 characters ka hona chahiye.';
  }
  if (raw.includes('auth/invalid-email')) {
    return 'Please valid email address darj karein.';
  }
  if (raw.includes('auth/too-many-requests')) {
    return 'Bohat zyada koshishein ki gayi hain. Kuch der baad dobara koshish karein.';
  }
  if (raw.includes('auth/operation-not-allowed')) {
    return 'Firebase Console mein Email/Password Sign-In enable karein (Authentication -> Sign-in method -> Email/Password -> Enable).';
  }
  return raw || 'Authentication failed. Please try again.';
}

export function AuthGate({
  firebaseLoading,
  staffUser,
  cachedUser,
  onRefreshAccess,
  onContinueOffline,
}: AuthGateProps) {
  const isOnline = useOnlineStatus();
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sendingVerify, setSendingVerify] = useState(false);
  const [showPackageModal, setShowPackageModal] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setAuthError('Pehli dafa sign-in karne ke liye internet zaroori hai.');
      return;
    }

    setBusy(true);
    setAuthError(null);
    setAuthInfo(null);

    try {
      const cleanEmail = email.trim().toLowerCase();
      if (mode === 'login') {
        await signInWithEmailAndPassword(auth, cleanEmail, password);
      } else if (mode === 'signup') {
        if (password.length < 6) {
          setAuthError('Password kam az kam 6 characters ka hona chahiye.');
          setBusy(false);
          return;
        }
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        if (fullName.trim()) {
          await updateProfile(cred.user, { displayName: fullName.trim().slice(0, 80) });
        }
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // Optional if email verification fails silently
        }
        setAuthInfo('Account ban gaya hai! Apna inbox check karein (verify link bheja gaya hai).');
      } else {
        await sendPasswordResetEmail(auth, cleanEmail);
        setAuthInfo('Password reset link aapke email par bhej diya gaya hai.');
      }
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSendVerify = async () => {
    if (!auth.currentUser) return;
    setSendingVerify(true);
    setAuthError(null);
    try {
      await sendEmailVerification(auth.currentUser);
      setAuthInfo('Verification email dobara bhej diya gaya hai. Link par click karke Refresh dabayein.');
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setSendingVerify(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    setAuthError(null);
    try {
      if (auth.currentUser) {
        await auth.currentUser.reload();
      }
      await onRefreshAccess();
    } finally {
      setRefreshing(false);
    }
  };

  const handleSafeSignOut = async () => {
    clearOfflineCache();
    await signOut(auth);
  };

  if (firebaseLoading) {
    return (
      <div className="min-h-screen bg-[#f4f6fa] flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-3xl p-8 text-center shadow-sm">
          <div className="grad-method1 w-14 h-14 rounded-2xl mx-auto mb-4 animate-pulse" />
          <div className="h-5 w-48 bg-slate-100 rounded-lg mx-auto mb-2 animate-pulse" />
          <div className="h-4 w-64 bg-slate-100 rounded-lg mx-auto animate-pulse" />
        </div>
      </div>
    );
  }

  // Account manually deactivated or expired by days limit
  if (staffUser && (isStaffAccountDeactivated(staffUser) || isStaffAccountExpired(staffUser))) {
    const expired = isStaffAccountExpired(staffUser);
    return (
      <div className="min-h-screen bg-[#f4f6fa] flex items-center justify-center p-6">
        <div className="w-full max-w-lg bg-white border border-red-200 rounded-3xl overflow-hidden shadow-sm">
          <div className="grad-settings p-6 text-white flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold">
                {expired ? 'Account Expire Ho Gaya Hai' : 'Account Deactivate Hai'}
              </h1>
              <p className="text-xs text-white/90 mt-0.5">{staffUser.email}</p>
            </div>
          </div>
          <div className="p-6 space-y-5">
            <p className="text-sm text-slate-700 leading-relaxed">
              {expired
                ? 'Aapke account ke validity days khatam ho chuke hain. Server ne security ke liye aapka access automatic band kar diya hai. Account extend karwane ke liye Admin se rabta karein.'
                : 'Aapka account Admin ki taraf se temporarily deactivate kiya gaya hai. Access dobara kholne ke liye Admin se rabta karein.'}
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing}
                className="grad-method1 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white rounded-xl hover:opacity-95 disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                {refreshing ? 'Checking...' : 'Dobara Check Karein'}
              </button>
              <button
                type="button"
                onClick={handleSafeSignOut}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-slate-700 bg-slate-100 rounded-xl hover:bg-slate-200"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Logged in, waiting for assignment OR email verification
  if (staffUser && staffUser.role === 'pending') {
    const needsVerify = Boolean(auth.currentUser && !auth.currentUser.emailVerified);
    return (
      <div className="min-h-screen bg-[#f4f6fa] flex items-center justify-center p-6">
        <div className="w-full max-w-lg bg-white border border-slate-200 rounded-3xl p-8 shadow-sm">
          <div className="flex items-center gap-4 mb-6">
            <img
              src={DEFAULT_CREST_PATH}
              alt="School Crest"
              referrerPolicy="no-referrer"
              className="w-14 h-14 object-contain rounded-2xl border border-slate-200 bg-white p-1"
            />
            <div>
              <h1 className="text-xl font-extrabold text-slate-900">
                {needsVerify ? 'Email Verify Karein / Pending' : 'Class Assignment Pending'}
              </h1>
              <p className="text-sm text-slate-500">
                Signed in as <span className="font-semibold text-slate-800">{staffUser.email}</span>
              </p>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 mb-5 text-sm text-slate-700 leading-relaxed space-y-2">
            <p>
              Aapka Email/Password account login ho chuka hai, lekin abhi class/role access active nahi hua.
            </p>
            {needsVerify && (
              <p className="text-xs font-semibold text-amber-800">
                Agar aap Principal hain to apna email inbox verify karein, phir neeche Refresh button dabayein.
              </p>
            )}
            <p className="text-xs text-slate-500">
              Teachers apna email (<span className="font-mono-num font-semibold">{staffUser.email}</span>) Admin ko dein taake woh hidden Admin Panel se active days limit ke sath class assign karein.
            </p>
          </div>

          {authError && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700">
              {authError}
            </div>
          )}
          {authInfo && (
            <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-700">
              {authInfo}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="grad-method1 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white rounded-xl hover:opacity-95 transition-opacity disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? 'Checking...' : 'Refresh Access'}
            </button>
            {needsVerify && (
              <button
                type="button"
                onClick={handleSendVerify}
                disabled={sendingVerify}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-bold text-[#3d5af1] bg-indigo-50 rounded-xl hover:bg-indigo-100 disabled:opacity-50"
              >
                <Mail className="w-4 h-4" />
                {sendingVerify ? 'Sending...' : 'Send Verify Email'}
              </button>
            )}
            <button
              type="button"
              onClick={handleSafeSignOut}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Switch Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f4f6fa] flex flex-col items-center justify-center p-4 sm:p-6 gap-6">
      <div className="w-full max-w-5xl bg-white border border-slate-200/80 rounded-3xl overflow-hidden shadow-[0_24px_60px_-20px_rgba(30,41,59,0.16)] grid grid-cols-1 md:grid-cols-12 items-stretch">
        {/* Left Vibrant Hero Panel */}
        <div
          className="md:col-span-5 relative overflow-hidden text-white p-8 sm:p-10 flex flex-col justify-between"
          style={{
            background: 'linear-gradient(145deg, #4b8bff 0%, #3d5af1 48%, #7b2cff 100%)',
          }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 -right-20 w-64 h-64 rounded-full bg-white/15"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-16 -left-16 w-52 h-52 rounded-full bg-white/10"
          />

          <div className="relative z-10">
            <div className="w-16 h-16 bg-white rounded-2xl p-1.5 shadow-md mb-6">
              <img
                src={DEFAULT_CREST_PATH}
                alt="School Crest"
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain rounded-xl"
              />
            </div>

            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight mb-1.5">
              Result Studio
            </h1>
            <p className="text-sm font-semibold text-white/95 mb-3">
              Academic Result Card &amp; Marksheet Maker
            </p>
            <p className="text-sm text-white/90 leading-relaxed">
              Multi-round marksheets, auto grades &amp; positions, Top 3 toppers list, aur clean A4 Print / PDF studio — online aur offline dono.
            </p>
          </div>

          <div className="relative z-10 pt-8 mt-8 border-t border-white/20 space-y-3.5 text-xs text-white/95">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div>
                <p className="font-bold">Vibrant Dashboard &amp; Class Grid</p>
                <p className="text-white/80">Ek click mein class select karein aur result editor kholein</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <p className="font-bold">Email &amp; Password Security</p>
                <p className="text-white/80">Har account days limit ke sath server par protected hai</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                <UserCheck className="w-4 h-4" />
              </div>
              <div>
                <p className="font-bold">Offline Support Built-In</p>
                <p className="text-white/80">Internet band hone par bhi kaam aur print/PDF save chalta rahe</p>
              </div>
            </div>
          </div>
        </div>

        {/* Right Crisp White Email/Password Login Panel */}
        <div className="md:col-span-7 p-8 sm:p-11 flex flex-col justify-center">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold ${
                isOnline
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {isOnline ? 'Online · HTTPS Encrypted' : 'Offline · Device Cache Ready'}
            </span>
            <PWAInstallButton />
          </div>

          <div className="mb-5">
            <p className="text-xs font-semibold text-[#3d5af1] mb-1">
              Internal School Portal · Print &amp; PDF Only
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
              {mode === 'login'
                ? 'Email & Password Sign In'
                : mode === 'signup'
                  ? 'Create Staff Account'
                  : 'Reset Password'}
            </h2>
          </div>

          {/* Segmented Mode Tabs */}
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl mb-5 w-fit text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setAuthError(null);
                setAuthInfo(null);
              }}
              className={`px-3.5 py-1.5 rounded-lg transition-colors ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setAuthError(null);
                setAuthInfo(null);
              }}
              className={`px-3.5 py-1.5 rounded-lg transition-colors ${
                mode === 'signup' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Sign Up
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('reset');
                setAuthError(null);
                setAuthInfo(null);
              }}
              className={`px-3.5 py-1.5 rounded-lg transition-colors ${
                mode === 'reset' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Forgot Password
            </button>
          </div>

          {mode === 'signup' && (
            <div className="mb-4 rounded-2xl border border-amber-400/50 bg-amber-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-amber-800">
                    <Sparkles className="w-3.5 h-3.5" />
                    Result Studio Packages &amp; 3-Day Free Trial
                  </p>
                  <p className="text-[11px] text-slate-700 mt-1 leading-relaxed">
                    Starter <strong>Rs. 3,000</strong>/1mo · Term Pro <strong>Rs. 7,500</strong>/3mo · Premium <strong>Rs. 18,000</strong>/1yr
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPackageModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-xl shadow-sm transition-colors shrink-0"
                >
                  <Eye className="w-3.5 h-3.5" />
                  View Package Plan
                </button>
              </div>
              <div className="pt-2.5 border-t border-amber-200/80 text-[11px] text-slate-700 leading-relaxed flex flex-wrap items-center justify-between gap-2">
                <span>
                  Account open karwane, activation code lene, ya payment karne ke liye{' '}
                  <strong>{ACTIVATION_CONTACT_NAME}</strong> se rabta karein:
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={ACTIVATION_PHONE_HREF}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white font-bold hover:opacity-90"
                  >
                    <Phone className="w-3 h-3" />
                    {ACTIVATION_CONTACT_NUMBER}
                  </a>
                  <a
                    href={ACTIVATION_WHATSAPP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-500"
                  >
                    <MessageCircle className="w-3 h-3" />
                    WhatsApp
                  </a>
                </div>
              </div>
            </div>
          )}

          {authError && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-medium text-red-700">
              {authError}
            </div>
          )}
          {authInfo && (
            <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-700">
              {authInfo}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'signup' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Muhammad Usman"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-[#3d5af1]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Email Address</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="staff@school.com"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-[#3d5af1]"
                />
              </div>
            </div>

            {mode !== 'reset' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full pl-10 pr-10 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-[#3d5af1]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={busy || !isOnline}
              className="grad-method1 w-full inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-bold text-white rounded-xl shadow-[0_10px_24px_-8px_rgba(61,90,241,0.55)] hover:opacity-95 transition-all disabled:opacity-50"
            >
              {mode === 'login' ? (
                <LogIn className="w-4 h-4" />
              ) : mode === 'signup' ? (
                <UserPlus className="w-4 h-4" />
              ) : (
                <KeyRound className="w-4 h-4" />
              )}
              {busy
                ? 'Please wait...'
                : !isOnline
                  ? 'Internet Required for Login'
                  : mode === 'login'
                    ? 'Sign In'
                    : mode === 'signup'
                      ? 'Create Account'
                      : 'Send Reset Link'}
            </button>
          </form>

          {cachedUser && !isStaffAccountExpired(cachedUser) && !isStaffAccountDeactivated(cachedUser) && (
            <button
              type="button"
              onClick={onContinueOffline}
              className="mt-3 w-full inline-flex items-center justify-center gap-2.5 px-6 py-2.5 text-sm font-bold text-slate-800 bg-amber-50 border border-amber-200 rounded-xl hover:bg-amber-100 transition-colors"
            >
              <WifiOff className="w-4 h-4 text-amber-700" />
              Continue Offline as {cachedUser.displayName}
            </button>
          )}

          <p className="mt-6 pt-5 border-t border-slate-100 text-xs text-slate-500 leading-relaxed">
            Tamam data encrypted HTTPS connection ke zariye Firebase par mehfooz rehta hai. Expire ya deactivate hone wale accounts ko server automatically block kar deta hai.
          </p>
        </div>
      </div>

      {/* SEO-friendly About Result Studio Section */}
      <section
        aria-labelledby="about-result-studio"
        className="w-full max-w-5xl bg-white border border-slate-200/80 rounded-3xl p-6 sm:p-8 shadow-sm"
      >
        <h2
          id="about-result-studio"
          className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 mb-2"
        >
          About Result Studio
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed mb-4">
          <strong>Result Studio</strong> is a free online academic result card and marksheet generator built for schools, academies, and teachers. Enter class marks manually or scan handwritten register pages to instantly generate structured <strong>Monthly Student Personal Report</strong> sheets, calculate percentages, grades, and class positions automatically, and print crisp A4 PDF report cards with no watermarks or browser headers.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4">
            <h3 className="font-bold text-slate-900 mb-1">Fast Marksheet Entry &amp; Scan</h3>
            <p className="text-slate-600 leading-relaxed">
              Manage subjects and multi-round exams across every class, or upload a photo of your handwritten register to extract student names and marks in seconds.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4">
            <h3 className="font-bold text-slate-900 mb-1">Auto Grades, Positions &amp; Toppers</h3>
            <p className="text-slate-600 leading-relaxed">
              Result Studio automatically totals obtained and maximum marks, applies custom passing criteria and grading scales, and highlights class toppers and fail lists.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4">
            <h3 className="font-bold text-slate-900 mb-1">Print-Ready A4 Report Cards</h3>
            <p className="text-slate-600 leading-relaxed">
              Preview, print directly in A4 landscape format, or export bulk class PDFs of clean black-bordered Monthly Student Personal Report cards ready for parents.
            </p>
          </div>
        </div>
      </section>

      {/* Package Plan Poster Modal */}
      {showPackageModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
          onClick={() => setShowPackageModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="package-plan-modal-title"
        >
          <div
            className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-white border border-slate-200 rounded-3xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-3.5 bg-white border-b border-slate-200">
              <div>
                <h2
                  id="package-plan-modal-title"
                  className="text-sm sm:text-base font-extrabold text-slate-900"
                >
                  Result Studio — Package Plan
                </h2>
                <p className="text-[11px] text-slate-500">
                  3-Day Free Trial Available · Starter, Term Pro &amp; Premium
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPackageModal(false)}
                aria-label="Close Package Plan"
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 sm:p-5 flex flex-col items-center gap-4">
              <img
                src={PACKAGE_PLAN_IMAGE}
                alt="Result Studio Package Plans: Starter Rs. 3,000/1 Month, Term Pro Rs. 7,500/3 Months, Premium Rs. 18,000/1 Year"
                className="w-full max-w-[520px] max-h-[68vh] object-contain rounded-2xl border border-slate-200 shadow-md"
              />

              <div className="w-full rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center space-y-2">
                <p className="text-xs sm:text-sm font-bold text-emerald-800">
                  Account open karwane, activation code lene, ya payment karne ke liye{' '}
                  {ACTIVATION_CONTACT_NAME} se rabta karein
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <a
                    href={ACTIVATION_PHONE_HREF}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:opacity-90"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    Call: {ACTIVATION_CONTACT_NUMBER}
                  </a>
                  <a
                    href={ACTIVATION_WHATSAPP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-500"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp ({ACTIVATION_CONTACT_NAME})
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
