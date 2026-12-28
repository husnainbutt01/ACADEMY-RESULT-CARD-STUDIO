import {
  browserLocalPersistence,
  browserSessionPersistence,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import {
  AlertTriangle,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { DEFAULT_CREST_PATH, auth } from '../firebase';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { isStaffAccountDeactivated, isStaffAccountExpired } from '../services/schoolService';
import type { StaffUser } from '../types/school';
import { clearOfflineCache } from '../utils/offlineStore';
import { PAID_PLAN_LIST, PLAN_DEFINITIONS, PRICING_POSTER_IMAGE } from '../utils/plans';
import { PWAInstallButton } from './PWAStatus';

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
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(true);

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
        await setPersistence(
          auth,
          keepSignedIn ? browserLocalPersistence : browserSessionPersistence
        );
        await signInWithEmailAndPassword(auth, cleanEmail, password);
      } else if (mode === 'reset') {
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
              width={56}
              height={56}
              loading="lazy"
              decoding="async"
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
    <main className="min-h-screen w-full bg-white flex flex-col items-center justify-center p-4 sm:p-6 gap-6">
      <div className="w-full max-w-[920px] min-h-[820px] md:min-h-[540px] bg-white border border-slate-200/80 rounded-[20px] overflow-hidden shadow-[0_24px_70px_-20px_rgba(24,19,68,0.28)] grid grid-cols-1 md:grid-cols-2 items-stretch">
        {/* Left Deep Navy-to-Violet Brand Panel */}
        <div
          className="relative overflow-hidden text-white p-8 sm:p-10 md:p-11 flex flex-col justify-between min-h-[390px] md:min-h-[540px]"
          style={{
            background: 'linear-gradient(145deg, #0b1228 0%, #17163b 48%, #2e1561 100%)',
          }}
        >
          {/* Subtle Glowing Grid Backdrop */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-60"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(139,92,246,0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(139,92,246,0.16) 1px, transparent 1px)',
              backgroundSize: '42px 42px',
              maskImage:
                'radial-gradient(circle at 88% 12%, black 0%, transparent 55%), radial-gradient(circle at 12% 92%, black 0%, transparent 45%)',
              WebkitMaskImage:
                'radial-gradient(circle at 88% 12%, black 0%, transparent 55%), radial-gradient(circle at 12% 92%, black 0%, transparent 45%)',
            }}
          />
          {/* Soft Ambient Glows */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-16 -right-16 w-64 h-64 rounded-full opacity-30 blur-3xl"
            style={{ background: 'radial-gradient(circle, #7c3aed 0%, transparent 70%)' }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-16 -left-12 w-52 h-52 rounded-full opacity-25 blur-3xl"
            style={{ background: 'radial-gradient(circle, #2dd4bf 0%, transparent 70%)' }}
          />

          {/* Top Brand Lockup */}
          <div className="relative z-10 flex items-center gap-3 min-h-[40px]">
            <img
              src="/assets/aistudio/resultstudio_2718dd6f.png"
              alt="Result Studio logo"
              width={40}
              height={40}
              className="w-10 h-10 rounded-[12px] object-cover shrink-0 shadow-sm"
            />
            <h1 className="text-[1.4rem] leading-8 font-extrabold tracking-tight text-white">
              Result Studio
            </h1>
          </div>

          {/* Center Value Proposition */}
          <div className="relative z-10 my-10">
            <p className="text-[11px] font-bold uppercase tracking-wider text-violet-200/90 mb-2">
              Online Result Maker Studio · Result Card Management Portal
            </p>
            <h2 className="text-[1.75rem] sm:text-[1.95rem] font-extrabold tracking-tight leading-[1.2] text-white mb-7 min-h-[76px] [text-wrap:balance]">
              Smart Result Management for Schools &amp; Academies
            </h2>

            <ul className="space-y-4 text-sm text-white/95 font-medium">
              <li className="flex items-center gap-3">
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0">
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </span>
                <span>AI Handwritten Register Scanner</span>
              </li>
              <li className="flex items-center gap-3">
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0">
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </span>
                <span>Instant Marksheets &amp; Class Positions</span>
              </li>
              <li className="flex items-center gap-3">
                <span className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0">
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </span>
                <span>Custom School Logo &amp; Print-Ready PDFs</span>
              </li>
            </ul>
          </div>

          {/* Bottom Domain & Trial Strip */}
          <div className="relative z-10 flex items-center">
            <div className="inline-flex flex-wrap items-center gap-2.5 px-3.5 py-2 rounded-lg border border-white/15 bg-white/[0.06] text-xs font-medium text-white/90">
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-400' : 'bg-amber-400'}`}
                />
                <span>resultstudio.web.app</span>
              </span>
              <span className="text-white/30" aria-hidden="true">|</span>
              <span>3-Day Free Trial</span>
            </div>
          </div>
        </div>

        {/* Right Pure White Login Panel */}
        <div className="bg-white p-8 sm:p-10 md:p-11 flex flex-col justify-center min-h-[430px] md:min-h-[540px]">
          <div className="flex items-start justify-between gap-3 mb-6 min-h-[60px]">
            <div className="min-w-0 flex-1">
              <h2 className="text-[1.7rem] font-extrabold tracking-tight text-black leading-[1.25] min-h-[34px]">
                {mode === 'login'
                  ? 'Welcome Back'
                  : mode === 'signup'
                    ? 'Get Your Account'
                    : 'Reset Password'}
              </h2>
              <p className="text-sm text-slate-500 mt-1 leading-5 min-h-[20px]">
                {mode === 'login'
                  ? 'Sign in to your school or academy dashboard'
                  : mode === 'signup'
                    ? 'Plans dekhein aur account ke liye rabta karein'
                    : 'Enter your email to receive a password reset link'}
              </p>
            </div>
            <div className="min-w-[108px] h-[32px] shrink-0 flex items-center justify-end">
              <PWAInstallButton />
            </div>
          </div>

          {!isOnline && mode !== 'signup' && (
            <div className="mb-4 inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs font-medium text-amber-800">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span>Offline mode — internet is required for first-time login</span>
            </div>
          )}

          {mode === 'signup' ? (
            <div className="space-y-4">
              {/* Contact Instruction Card */}
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 space-y-3">
                <div className="space-y-1">
                  <p className="text-sm font-extrabold text-emerald-950">
                    Naya Account Banwane Ke Liye Rabta Karein
                  </p>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    Yahan koi form ya email code ki zaroorat nahi hai. Apna school ya academy account activate karwane aur 3-Day Free Trial ya package ke liye seedha <strong>{ACTIVATION_CONTACT_NAME}</strong> se rabta karein.
                  </p>
                </div>

                <div className="rounded-xl bg-white border border-emerald-200 px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold text-slate-500">
                      Call / WhatsApp ({ACTIVATION_CONTACT_NAME})
                    </p>
                    <p className="text-base font-extrabold text-slate-900 tracking-wide">
                      {ACTIVATION_CONTACT_NUMBER}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <a
                    href={ACTIVATION_PHONE_HREF}
                    aria-label={`Call ${ACTIVATION_CONTACT_NAME} on ${ACTIVATION_CONTACT_NUMBER}`}
                    className="h-[44px] inline-flex items-center justify-center gap-2 px-4 rounded-xl bg-slate-900 text-white text-sm font-bold hover:opacity-90 transition-opacity"
                  >
                    <Phone className="w-4 h-4 shrink-0" />
                    Call Karein
                  </a>
                  <a
                    href={ACTIVATION_WHATSAPP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`WhatsApp ${ACTIVATION_CONTACT_NAME} on ${ACTIVATION_CONTACT_NUMBER}`}
                    className="h-[44px] inline-flex items-center justify-center gap-2 px-4 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-500 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    WhatsApp
                  </a>
                </div>
              </div>

              {/* Package Plans Card */}
              <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="inline-flex items-center gap-1.5 text-sm font-extrabold text-amber-950">
                    <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                    Package Plans
                  </p>
                  <span className="text-[11px] font-bold text-amber-900">
                    3-Day Free Trial
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  {PAID_PLAN_LIST.map((plan) => (
                    <div
                      key={plan.id}
                      className={`rounded-xl bg-white border p-2.5 ${
                        plan.mostPopular ? 'border-emerald-400 ring-1 ring-emerald-200' : 'border-amber-200'
                      }`}
                    >
                      <p
                        className={`text-[11px] font-bold ${
                          plan.mostPopular ? 'text-emerald-700' : 'text-slate-600'
                        }`}
                      >
                        {plan.name}
                      </p>
                      <p className="text-sm font-extrabold text-slate-900 mt-0.5">{plan.priceLabel}</p>
                      <p className="text-[10px] font-medium text-slate-500">{plan.durationLabel}</p>
                      <p className="text-[10px] font-bold text-indigo-700 mt-1">
                        {plan.dailyScanLimit} Scans/Day
                      </p>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setShowPackageModal(true)}
                  className="w-full h-[44px] inline-flex items-center justify-center gap-2 px-4 text-sm font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-xl transition-colors"
                >
                  <Eye className="w-4 h-4 shrink-0" />
                  See Pricing Plan
                </button>
              </div>
            </div>
          ) : (
            <>
              {authError && (
                <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-700">
                  {authError}
                </div>
              )}
              {authInfo && (
                <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-medium text-emerald-700">
                  {authInfo}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-black mb-1.5">Email Address</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="principal@school.edu.pk"
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm text-black bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#6d28d9] focus:ring-2 focus:ring-[#6d28d9]/15"
                    />
                  </div>
                </div>

                {mode !== 'reset' && (
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="block text-xs font-semibold text-black">Password</label>
                      {mode === 'login' && (
                        <button
                          type="button"
                          onClick={() => {
                            setMode('reset');
                            setAuthError(null);
                            setAuthInfo(null);
                          }}
                          className="text-xs font-medium text-slate-500 hover:text-[#6d28d9] transition-colors"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full pl-10 pr-10 py-2.5 text-sm text-black bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#6d28d9] focus:ring-2 focus:ring-[#6d28d9]/15"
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

                {mode !== 'reset' && (
                  <label className="flex items-center gap-2.5 cursor-pointer select-none pt-0.5">
                    <input
                      type="checkbox"
                      checked={keepSignedIn}
                      onChange={(e) => setKeepSignedIn(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 accent-[#6d28d9] cursor-pointer"
                    />
                    <span className="text-xs font-medium text-black">Keep me signed in</span>
                  </label>
                )}

                <button
                  type="submit"
                  disabled={busy || !isOnline || firebaseLoading}
                  className="w-full h-[46px] inline-flex items-center justify-center gap-2 px-6 text-sm font-bold text-white rounded-lg shadow-[0_10px_24px_-8px_rgba(109,40,217,0.55)] hover:opacity-95 transition-opacity disabled:opacity-50"
                  style={{
                    background: 'linear-gradient(90deg, #4f46e5 0%, #7c3aed 100%)',
                  }}
                >
                  {mode === 'reset' ? <KeyRound className="w-4 h-4 shrink-0" /> : null}
                  {firebaseLoading
                    ? 'Checking session...'
                    : busy
                      ? 'Please wait...'
                      : !isOnline
                        ? 'Internet Required for Login'
                        : mode === 'login'
                          ? 'Sign In to Dashboard'
                          : 'Send Reset Link'}
                </button>
              </form>

              {mode === 'login' && (
                <button
                  type="button"
                  onClick={() => setShowPackageModal(true)}
                  className="mt-3.5 w-full h-[44px] inline-flex items-center justify-center gap-2 px-4 text-sm font-extrabold text-slate-950 bg-amber-400 hover:bg-amber-300 border border-amber-500/40 rounded-lg shadow-sm transition-colors"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  See Pricing Plan
                </button>
              )}
            </>
          )}

          {cachedUser && !isStaffAccountExpired(cachedUser) && !isStaffAccountDeactivated(cachedUser) && (
            <button
              type="button"
              onClick={onContinueOffline}
              className="mt-3 w-full inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-semibold text-slate-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 transition-colors"
            >
              <WifiOff className="w-4 h-4 text-amber-700" />
              Continue Offline as {cachedUser.displayName}
            </button>
          )}

          <p className="mt-6 text-center text-xs text-slate-600">
            {mode === 'login' ? (
              <>
                New School or Academy?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setAuthError(null);
                    setAuthInfo(null);
                  }}
                  className="font-bold text-[#4f46e5] hover:text-[#6d28d9] transition-colors"
                >
                  Sign Up / View Plans
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setAuthError(null);
                    setAuthInfo(null);
                  }}
                  className="font-bold text-[#4f46e5] hover:text-[#6d28d9] transition-colors"
                >
                  Sign In
                </button>
              </>
            )}
          </p>
        </div>
      </div>

      {/* SEO-friendly About Result Studio Section */}
      <section
        aria-labelledby="about-result-studio"
        className="w-full max-w-[920px] min-h-[215px] bg-white border border-slate-200/80 rounded-[20px] p-6 sm:p-8 shadow-sm"
      >
        <h2
          id="about-result-studio"
          className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 mb-2"
        >
          About Result Studio
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed mb-4">
          <strong>Result Studio</strong> is Pakistan&apos;s official <strong>Online Result Maker Studio</strong> and{' '}
          <strong>Result Card Management Portal</strong> built for schools, academies, and teachers. Enter class marks manually or scan handwritten register pages to instantly generate structured <strong>Monthly Student Personal Report</strong> sheets, calculate percentages, grades, and class positions automatically, and print crisp A4 PDF report cards with no watermarks or browser headers. Paid plans start from <strong>Rs. 3,000/month</strong> (with a 3-day free trial available).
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
                src={PRICING_POSTER_IMAGE}
                alt="Result Studio Pricing Plans: 3-Day Free Trial (5 Pages/Day), Starter Rs. 3,000/1 Month (10 Pages/Day), Term Pro Rs. 7,500/3 Months (25 Pages/Day), Premium Rs. 18,000/1 Year (50 Pages/Day)"
                width={520}
                height={693}
                loading="lazy"
                decoding="async"
                className="w-full max-w-[520px] max-h-[68vh] object-contain rounded-2xl border border-slate-200 shadow-md"
              />

              <div className="w-full grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                {[PLAN_DEFINITIONS.trial, ...PAID_PLAN_LIST].map((plan) => (
                  <div
                    key={plan.id}
                    className={`rounded-xl border p-2.5 ${
                      plan.mostPopular
                        ? 'border-emerald-400 bg-emerald-50'
                        : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    <p className="text-[11px] font-extrabold text-slate-900">{plan.name}</p>
                    <p className="text-xs font-extrabold text-emerald-700 mt-0.5">{plan.priceLabel}</p>
                    <p className="text-[10px] text-slate-500">{plan.durationLabel}</p>
                    <p className="text-[10px] font-bold text-indigo-700 mt-1">
                      AI Scan: {plan.dailyScanLimit}/day
                    </p>
                  </div>
                ))}
              </div>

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

      <footer className="w-full max-w-[920px] text-center text-xs text-slate-500 pt-1 pb-4">
        <p>
          © 2026{' '}
          <a
            href="https://resultstudio.web.app/"
            className="font-semibold text-slate-700 hover:underline"
          >
            Result Studio
          </a>{' '}
          — Official Online Academic Result Card &amp; Mark Sheet Generator for schools, academies, teachers, and students.
        </p>
      </footer>
    </main>
  );
}
