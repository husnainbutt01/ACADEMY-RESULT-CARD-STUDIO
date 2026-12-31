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
} from './Icons';
import { useEffect, useState } from 'react';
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

  useEffect(() => {
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    const isLoginRoute = path === '/login';
    const pageUrl = isLoginRoute
      ? 'https://resultstudio.web.app/login'
      : 'https://resultstudio.web.app/';
    const canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const ogUrlEl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    const twitterUrlEl = document.querySelector<HTMLMetaElement>('meta[name="twitter:url"]');
    const prevCanonical = canonicalEl?.getAttribute('href') ?? null;
    const prevOgUrl = ogUrlEl?.getAttribute('content') ?? null;
    const prevTwitterUrl = twitterUrlEl?.getAttribute('content') ?? null;

    canonicalEl?.setAttribute('href', pageUrl);
    ogUrlEl?.setAttribute('content', pageUrl);
    twitterUrlEl?.setAttribute('content', pageUrl);

    return () => {
      if (canonicalEl && prevCanonical) canonicalEl.setAttribute('href', prevCanonical);
      if (ogUrlEl && prevOgUrl) ogUrlEl.setAttribute('content', prevOgUrl);
      if (twitterUrlEl && prevTwitterUrl) twitterUrlEl.setAttribute('content', prevTwitterUrl);
    };
  }, []);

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
      <div className="auth-gate__box">
        <div className="auth-gate__box--2">
          <div className="auth-gate__box--3 grad-settings">
            <div className="auth-gate__box--4">
              <AlertTriangle className="auth-gate__icon" />
            </div>
            <div>
              <h1 className="auth-gate__title">
                {expired ? 'Account Expire Ho Gaya Hai' : 'Account Deactivate Hai'}
              </h1>
              <p className="auth-gate__text">{staffUser.email}</p>
            </div>
          </div>
          <div className="auth-gate__box--5">
            <p className="auth-gate__text--2">
              {expired
                ? 'Aapke account ke validity days khatam ho chuke hain. Server ne security ke liye aapka access automatic band kar diya hai. Account extend karwane ke liye Admin se rabta karein.'
                : 'Aapka account Admin ki taraf se temporarily deactivate kiya gaya hai. Access dobara kholne ke liye Admin se rabta karein.'}
            </p>
            <div className="auth-gate__box--6">
              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing}
                className="auth-gate__btn grad-method1"
              >
                <RefreshCw className={`rs-w-4 rs-h-4 ${refreshing ? 'rs-animate-spin' : ''}`} />
                {refreshing ? 'Checking...' : 'Dobara Check Karein'}
              </button>
              <button
                type="button"
                onClick={handleSafeSignOut}
                className="auth-gate__btn--2"
              >
                <LogOut className="auth-gate__icon--2" />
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
      <div className="auth-gate__box">
        <div className="auth-gate__box--7">
          <div className="auth-gate__box--8">
            <img
              src={DEFAULT_CREST_PATH}
              alt="School Crest"
              width={56}
              height={56}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="auth-gate__img"
            />
            <div>
              <h1 className="auth-gate__title--2">
                {needsVerify ? 'Email Verify Karein / Pending' : 'Class Assignment Pending'}
              </h1>
              <p className="auth-gate__text--3">
                Signed in as <span className="auth-gate__label">{staffUser.email}</span>
              </p>
            </div>
          </div>

          <div className="auth-gate__box--9">
            <p>
              Aapka Email/Password account login ho chuka hai, lekin abhi class/role access active nahi hua.
            </p>
            {needsVerify && (
              <p className="auth-gate__text--4">
                Agar aap Principal hain to apna email inbox verify karein, phir neeche Refresh button dabayein.
              </p>
            )}
            <p className="auth-gate__text--5">
              Teachers apna email (<span className="auth-gate__label--2 font-mono-num">{staffUser.email}</span>) Admin ko dein taake woh hidden Admin Panel se active days limit ke sath class assign karein.
            </p>
          </div>

          {authError && (
            <div className="auth-gate__box--10">
              {authError}
            </div>
          )}
          {authInfo && (
            <div className="auth-gate__box--11">
              {authInfo}
            </div>
          )}

          <div className="auth-gate__box--12">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="auth-gate__btn--3 grad-method1"
            >
              <RefreshCw className={`rs-w-4 rs-h-4 ${refreshing ? 'rs-animate-spin' : ''}`} />
              {refreshing ? 'Checking...' : 'Refresh Access'}
            </button>
            {needsVerify && (
              <button
                type="button"
                onClick={handleSendVerify}
                disabled={sendingVerify}
                className="auth-gate__btn--4"
              >
                <Mail className="auth-gate__icon--2" />
                {sendingVerify ? 'Sending...' : 'Send Verify Email'}
              </button>
            )}
            <button
              type="button"
              onClick={handleSafeSignOut}
              className="auth-gate__btn--5"
            >
              <LogOut className="auth-gate__icon--2" />
              Switch Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <main className="auth-gate__main">
      <div className="auth-gate__box--13">
        <div
          className="auth-gate__box--14"
          style={{
            background: 'linear-gradient(145deg, #0b1228 0%, #17163b 48%, #2e1561 100%)',
          }}
        >
          {/* Subtle Glowing Grid Backdrop */}
          <div
            aria-hidden="true"
            className="auth-gate__box--15"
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
            className="auth-gate__box--16"
            style={{ background: 'radial-gradient(circle, #7c3aed 0%, transparent 70%)' }}
          />
          <div
            aria-hidden="true"
            className="auth-gate__box--17"
            style={{ background: 'radial-gradient(circle, #2dd4bf 0%, transparent 70%)' }}
          />

          {/* Top Brand Lockup */}
          <div className="auth-gate__box--18">
            <img
              src="/assets/aistudio/resultstudio_2718dd6f.png"
              alt="Result Studio logo"
              width={40}
              height={40}
              fetchPriority="high"
              decoding="sync"
              className="auth-gate__img--2"
            />
            <h1 className="auth-gate__title--3">
              Result Studio
            </h1>
          </div>

          {/* Center Value Proposition */}
          <div className="auth-gate__box--19">
            <p className="auth-gate__text--6">
              Online Result Maker Studio · Result Card Management Portal
            </p>
            <h2 className="auth-gate__heading">
              Smart Result Management for Schools &amp; Academies
            </h2>

            <ul className="auth-gate__list">
              <li className="auth-gate__item">
                <span className="auth-gate__label--3">
                  <Check className="auth-gate__icon--3" />
                </span>
                <span>AI Handwritten Register Scanner</span>
              </li>
              <li className="auth-gate__item">
                <span className="auth-gate__label--3">
                  <Check className="auth-gate__icon--3" />
                </span>
                <span>Instant Marksheets &amp; Class Positions</span>
              </li>
              <li className="auth-gate__item">
                <span className="auth-gate__label--3">
                  <Check className="auth-gate__icon--3" />
                </span>
                <span>Custom School Logo &amp; Print-Ready PDFs</span>
              </li>
            </ul>
          </div>

          <div className="auth-gate__box--20">
            <div className="auth-gate__box--21">
              <span className="auth-gate__label--4">
                <span
                  aria-hidden="true"
                  className={`rs-w-2 rs-h-2 rs-rounded-full ${isOnline ? 'rs-bg-emerald-400' : 'rs-bg-amber-400'}`}
                />
                <span>resultstudio.web.app</span>
              </span>
              <span className="auth-gate__label--5" aria-hidden="true">|</span>
              <span>3-Day Free Trial</span>
            </div>
          </div>
        </div>

        <div className="auth-gate__box--22">
          <div className="auth-gate__box--23">
            <div className="auth-gate__box--24">
              <h2 className="auth-gate__heading--2">
                {mode === 'login'
                  ? 'Welcome Back'
                  : mode === 'signup'
                    ? 'Get Your Account'
                    : 'Reset Password'}
              </h2>
              <p className="auth-gate__text--7">
                {mode === 'login'
                  ? 'Sign in to your school or academy dashboard'
                  : mode === 'signup'
                    ? 'Plans dekhein aur account ke liye rabta karein'
                    : 'Enter your email to receive a password reset link'}
              </p>
            </div>
            <div className="auth-gate__box--25">
              <PWAInstallButton />
            </div>
          </div>

          {!isOnline && mode !== 'signup' && (
            <div className="auth-gate__box--26">
              <WifiOff className="auth-gate__icon--4" />
              <span>Offline mode — internet is required for first-time login</span>
            </div>
          )}

          {mode === 'signup' ? (
            <div className="auth-gate__box--27">
              <div className="auth-gate__box--28">
                <div className="auth-gate__box--29">
                  <p className="auth-gate__text--8">
                    Naya Account Banwane Ke Liye Rabta Karein
                  </p>
                  <p className="auth-gate__text--9">
                    Yahan koi form ya email code ki zaroorat nahi hai. Apna school ya academy account activate karwane aur 3-Day Free Trial ya package ke liye seedha <strong>{ACTIVATION_CONTACT_NAME}</strong> se rabta karein.
                  </p>
                </div>

                <div className="auth-gate__box--30">
                  <div>
                    <p className="auth-gate__text--10">
                      Call / WhatsApp ({ACTIVATION_CONTACT_NAME})
                    </p>
                    <p className="auth-gate__text--11">
                      {ACTIVATION_CONTACT_NUMBER}
                    </p>
                  </div>
                </div>

                <div className="auth-gate__box--31">
                  <a
                    href={ACTIVATION_PHONE_HREF}
                    aria-label={`Call ${ACTIVATION_CONTACT_NAME} on ${ACTIVATION_CONTACT_NUMBER}`}
                    className="auth-gate__link"
                  >
                    <Phone className="auth-gate__icon--5" />
                    Call Karein
                  </a>
                  <a
                    href={ACTIVATION_WHATSAPP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`WhatsApp ${ACTIVATION_CONTACT_NAME} on ${ACTIVATION_CONTACT_NUMBER}`}
                    className="auth-gate__link--2"
                  >
                    <MessageCircle className="auth-gate__icon--5" />
                    WhatsApp
                  </a>
                </div>
              </div>

              <div className="auth-gate__box--32">
                <div className="auth-gate__box--33">
                  <p className="auth-gate__text--12">
                    <Sparkles className="auth-gate__icon--6" />
                    Package Plans
                  </p>
                  <span className="auth-gate__label--6">
                    3-Day Free Trial
                  </span>
                </div>

                <div className="auth-gate__box--34">
                  {PAID_PLAN_LIST.map((plan) => (
                    <div
                      key={plan.id}
                      className={`rs-rounded-xl rs-bg-white rs-border rs-p-2_5 ${
                        plan.mostPopular ? 'rs-border-emerald-400 rs-ring-1 rs-ring-emerald-200' : 'rs-border-amber-200'
                      }`}
                    >
                      <p
                        className={`rs-text-11px rs-font-bold ${
                          plan.mostPopular ? 'rs-text-emerald-700' : 'rs-text-slate-600'
                        }`}
                      >
                        {plan.name}
                      </p>
                      <p className="auth-gate__text--13">{plan.priceLabel}</p>
                      <p className="auth-gate__text--14">{plan.durationLabel}</p>
                      <p className="auth-gate__text--15">
                        {plan.dailyScanLimit} Scans/Day
                      </p>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setShowPackageModal(true)}
                  className="auth-gate__btn--6"
                >
                  <Eye className="auth-gate__icon--5" />
                  See Pricing Plan
                </button>
              </div>
            </div>
          ) : (
            <>
              {authError && (
                <div className="auth-gate__box--35">
                  {authError}
                </div>
              )}
              {authInfo && (
                <div className="auth-gate__box--36">
                  {authInfo}
                </div>
              )}

              <form onSubmit={handleSubmit} className="auth-gate__box--27">
                <div>
                  <label className="auth-gate__field-label">Email Address</label>
                  <div className="auth-gate__box--37">
                    <Mail className="auth-gate__icon--7" />
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="principal@school.edu.pk"
                      className="auth-gate__input"
                    />
                  </div>
                </div>

                {mode !== 'reset' && (
                  <div>
                    <div className="auth-gate__box--38">
                      <label className="auth-gate__field-label--2">Password</label>
                      {mode === 'login' && (
                        <button
                          type="button"
                          onClick={() => {
                            setMode('reset');
                            setAuthError(null);
                            setAuthInfo(null);
                          }}
                          className="auth-gate__btn--7"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="auth-gate__box--37">
                      <Lock className="auth-gate__icon--7" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="auth-gate__input--2"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="auth-gate__btn--8"
                      >
                        {showPassword ? <EyeOff className="auth-gate__icon--2" /> : <Eye className="auth-gate__icon--2" />}
                      </button>
                    </div>
                  </div>
                )}

                {mode !== 'reset' && (
                  <label className="auth-gate__field-label--3">
                    <input
                      type="checkbox"
                      checked={keepSignedIn}
                      onChange={(e) => setKeepSignedIn(e.target.checked)}
                      className="auth-gate__input--3"
                    />
                    <span className="auth-gate__label--7">Keep me signed in</span>
                  </label>
                )}

                <button
                  type="submit"
                  disabled={busy || !isOnline || firebaseLoading}
                  className="auth-gate__btn--9"
                  style={{
                    background: 'linear-gradient(90deg, #4f46e5 0%, #7c3aed 100%)',
                  }}
                >
                  {mode === 'reset' ? <KeyRound className="auth-gate__icon--5" /> : null}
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
                  className="auth-gate__btn--10"
                >
                  <Sparkles className="auth-gate__icon--5" />
                  See Pricing Plan
                </button>
              )}
            </>
          )}

          {cachedUser && !isStaffAccountExpired(cachedUser) && !isStaffAccountDeactivated(cachedUser) && (
            <button
              type="button"
              onClick={onContinueOffline}
              className="auth-gate__btn--11"
            >
              <WifiOff className="auth-gate__icon--8" />
              Continue Offline as {cachedUser.displayName}
            </button>
          )}

          <p className="auth-gate__text--16">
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
                  className="auth-gate__btn--12"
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
                  className="auth-gate__btn--12"
                >
                  Sign In
                </button>
              </>
            )}
          </p>
        </div>
      </div>

      <section
        aria-labelledby="about-result-studio"
        className="auth-gate__section"
      >
        <h2
          id="about-result-studio"
          className="auth-gate__heading--3"
        >
          About Result Studio
        </h2>
        <p className="auth-gate__text--17">
          <strong>Result Studio</strong> is Pakistan&apos;s official <strong>Online Result Maker Studio</strong> and{' '}
          <strong>Result Card Management Portal</strong> built for schools, academies, and teachers. Enter class marks manually or scan handwritten register pages to instantly generate structured <strong>Monthly Student Personal Report</strong> sheets, calculate percentages, grades, and class positions automatically, and print crisp A4 PDF report cards with no watermarks or browser headers. Paid plans start from <strong>Rs. 3,000/month</strong> (with a 3-day free trial available).
        </p>
        <div className="auth-gate__box--39">
          <div className="auth-gate__box--40">
            <h3 className="auth-gate__subheading">Fast Marksheet Entry &amp; Scan</h3>
            <p className="auth-gate__text--18">
              Manage subjects and multi-round exams across every class, or upload a photo of your handwritten register to extract student names and marks in seconds.
            </p>
          </div>
          <div className="auth-gate__box--40">
            <h3 className="auth-gate__subheading">Auto Grades, Positions &amp; Toppers</h3>
            <p className="auth-gate__text--18">
              Result Studio automatically totals obtained and maximum marks, applies custom passing criteria and grading scales, and highlights class toppers and fail lists.
            </p>
          </div>
          <div className="auth-gate__box--40">
            <h3 className="auth-gate__subheading">Print-Ready A4 Report Cards</h3>
            <p className="auth-gate__text--18">
              Preview, print directly in A4 landscape format, or export bulk class PDFs of clean black-bordered Monthly Student Personal Report cards ready for parents.
            </p>
          </div>
        </div>
      </section>

      {showPackageModal && (
        <div
          className="auth-gate__box--41"
          onClick={() => setShowPackageModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="package-plan-modal-title"
        >
          <div
            className="auth-gate__box--42"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="auth-gate__box--43">
              <div>
                <h2
                  id="package-plan-modal-title"
                  className="auth-gate__heading--4"
                >
                  Result Studio — Package Plan
                </h2>
                <p className="auth-gate__text--19">
                  3-Day Free Trial Available · Starter, Term Pro &amp; Premium
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPackageModal(false)}
                aria-label="Close Package Plan"
                className="auth-gate__btn--13"
              >
                <X className="auth-gate__icon--2" />
              </button>
            </div>

            <div className="auth-gate__box--44">
              <img
                src={PRICING_POSTER_IMAGE}
                alt="Result Studio Pricing Plans: 3-Day Free Trial (5 Pages/Day), Starter Rs. 3,000/1 Month (10 Pages/Day), Term Pro Rs. 7,500/3 Months (25 Pages/Day), Premium Rs. 18,000/1 Year (50 Pages/Day)"
                width={520}
                height={693}
                loading="lazy"
                decoding="async"
                className="auth-gate__img--3"
              />

              <div className="auth-gate__box--45">
                {[PLAN_DEFINITIONS.trial, ...PAID_PLAN_LIST].map((plan) => (
                  <div
                    key={plan.id}
                    className={`rs-rounded-xl rs-border rs-p-2_5 ${
                      plan.mostPopular
                        ? 'rs-border-emerald-400 rs-bg-emerald-50'
                        : 'rs-border-slate-200 rs-bg-slate-50'
                    }`}
                  >
                    <p className="auth-gate__text--20">{plan.name}</p>
                    <p className="auth-gate__text--21">{plan.priceLabel}</p>
                    <p className="auth-gate__text--22">{plan.durationLabel}</p>
                    <p className="auth-gate__text--15">
                      AI Scan: {plan.dailyScanLimit}/day
                    </p>
                  </div>
                ))}
              </div>

              <div className="auth-gate__box--46">
                <p className="auth-gate__text--23">
                  Account open karwane, activation code lene, ya payment karne ke liye{' '}
                  {ACTIVATION_CONTACT_NAME} se rabta karein
                </p>
                <div className="auth-gate__box--47">
                  <a
                    href={ACTIVATION_PHONE_HREF}
                    className="auth-gate__link--3"
                  >
                    <Phone className="auth-gate__icon--9" />
                    Call: {ACTIVATION_CONTACT_NUMBER}
                  </a>
                  <a
                    href={ACTIVATION_WHATSAPP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="auth-gate__link--4"
                  >
                    <MessageCircle className="auth-gate__icon--9" />
                    WhatsApp ({ACTIVATION_CONTACT_NAME})
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <footer className="auth-gate__footer">
        <p>
          © 2026{' '}
          <a
            href="/home"
            className="auth-gate__link--5"
          >
            Result Studio
          </a>{' '}
          — Official Online Academic Result Card &amp; Mark Sheet Generator ·{' '}
          <a href="/home" className="auth-gate__link--5">
            Features, Plans &amp; Contact
          </a>
        </p>
      </footer>
    </main>
  );
}
