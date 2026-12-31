import {
  browserLocalPersistence,
  browserSessionPersistence,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { useEffect, useState } from 'react';
import { DEFAULT_CREST_PATH, auth } from '../firebase';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { isStaffAccountDeactivated, isStaffAccountExpired } from '../services/schoolService';
import type { StaffUser } from '../types/school';
import { clearOfflineCache } from '../utils/offlineStore';
import { PAID_PLAN_LIST, PRICING_POSTER_IMAGE } from '../utils/plans';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  WifiOff,
  X,
} from './Icons';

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
    return 'Is email ka account maujood nahi. Admin se rabta karein.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'Ye email pehle se registered hai. Sign In karein.';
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
    return 'Email/Password Sign-In enable karein.';
  }
  return raw || 'Sign-in failed. Please try again.';
}

export function AuthGate({
  firebaseLoading,
  staffUser,
  cachedUser,
  onRefreshAccess,
  onContinueOffline,
}: AuthGateProps) {
  const isOnline = useOnlineStatus();
  const [mode, setMode] = useState<'login' | 'access' | 'reset'>('login');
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
    const pageUrl =
      path === '/login'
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

  useEffect(() => {
    if (!showPackageModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowPackageModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPackageModal]);

  const switchMode = (next: 'login' | 'access' | 'reset') => {
    setMode(next);
    setAuthError(null);
    setAuthInfo(null);
  };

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
      setAuthInfo('Verification email bhej diya gaya hai.');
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

  if (staffUser && (isStaffAccountDeactivated(staffUser) || isStaffAccountExpired(staffUser))) {
    const expired = isStaffAccountExpired(staffUser);
    return (
      <main className="rs-lauth">
        <div className="rs-lauth__state-card">
          <div className="rs-lauth__state-head">
            <div className="rs-lauth__state-icon-box">
              <AlertTriangle className="rs-lauth__btn-icon" />
            </div>
            <div>
              <h1 className="rs-lauth__state-title">
                {expired ? 'Account Expired' : 'Account Deactivated'}
              </h1>
              <p className="rs-lauth__state-email">{staffUser.email}</p>
            </div>
          </div>
          <div className="rs-lauth__state-body">
            <p className="rs-lauth__state-copy">
              {expired
                ? 'Aapke account ke validity days khatam ho chuke hain. Extend karwane ke liye Admin se rabta karein.'
                : 'Aapka account Admin ki taraf se temporarily band hai. Dobara access ke liye rabta karein.'}
            </p>
            <div className="rs-lauth__state-actions">
              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing}
                className="rs-lauth__submit"
              >
                <RefreshCw className={`rs-lauth__btn-icon ${refreshing ? 'rs-animate-spin' : ''}`} />
                {refreshing ? 'Checking...' : 'Check Again'}
              </button>
              <button
                type="button"
                onClick={handleSafeSignOut}
                className="rs-lauth__outline-btn"
              >
                <LogOut className="rs-lauth__btn-icon" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (staffUser && staffUser.role === 'pending') {
    const needsVerify = Boolean(auth.currentUser && !auth.currentUser.emailVerified);
    return (
      <main className="rs-lauth">
        <div className="rs-lauth__state-card">
          <div className="rs-lauth__state-head">
            <img
              src={DEFAULT_CREST_PATH}
              alt="School Crest"
              width={46}
              height={46}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="rs-lauth__state-crest"
            />
            <div>
              <h1 className="rs-lauth__state-title">
                {needsVerify ? 'Email Verification Pending' : 'Access Pending'}
              </h1>
              <p className="rs-lauth__state-email">{staffUser.email}</p>
            </div>
          </div>
          <div className="rs-lauth__state-body">
            <p className="rs-lauth__state-copy">
              {needsVerify
                ? 'Apna email verify karein aur neeche Refresh Access dabayein.'
                : 'Class ya role access abhi active nahi hua. Admin se rabta karein.'}
            </p>

            {authError && (
              <div className="rs-lauth__notice rs-lauth__notice--error" role="alert">
                {authError}
              </div>
            )}
            {authInfo && (
              <div className="rs-lauth__notice rs-lauth__notice--info" role="status">
                {authInfo}
              </div>
            )}

            <div className="rs-lauth__state-actions">
              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing}
                className="rs-lauth__submit"
              >
                <RefreshCw className={`rs-lauth__btn-icon ${refreshing ? 'rs-animate-spin' : ''}`} />
                {refreshing ? 'Checking...' : 'Refresh Access'}
              </button>
              {needsVerify && (
                <button
                  type="button"
                  onClick={handleSendVerify}
                  disabled={sendingVerify}
                  className="rs-lauth__outline-btn"
                >
                  <Mail className="rs-lauth__btn-icon" />
                  {sendingVerify ? 'Sending...' : 'Resend Verification'}
                </button>
              )}
              <button
                type="button"
                onClick={handleSafeSignOut}
                className="rs-lauth__outline-btn"
              >
                <LogOut className="rs-lauth__btn-icon" />
                Switch Account
              </button>
            </div>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="rs-lauth">
      <div className="rs-lauth__shell">
        <aside className="rs-lauth__showcase">
          <img
            src="/assets/luxury-auth-backdrop.webp"
            alt=""
            width={760}
            height={1018}
            fetchPriority="high"
            decoding="sync"
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="rs-lauth__backdrop"
          />
          <div className="rs-lauth__scrim" aria-hidden="true" />

          <a href="/home" className="rs-lauth__brand">
            <img
              src="/assets/aistudio/resultstudio_2718dd6f.png"
              alt="Result Studio"
              width={38}
              height={38}
              fetchPriority="high"
              decoding="sync"
              referrerPolicy="no-referrer"
              className="rs-lauth__logo"
            />
            <span className="rs-lauth__wordmark">Result Studio</span>
          </a>

          <div className="rs-lauth__statement">
            <div className="rs-lauth__rule" aria-hidden="true" />
            <h1 className="rs-lauth__headline">
              Academic records, crafted with distinction.
            </h1>
          </div>

          <nav className="rs-lauth__showcase-nav" aria-label="Portal links">
            <a href="/home" className="rs-lauth__showcase-link">
              Home
            </a>
            <span className="rs-lauth__sep" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setShowPackageModal(true)}
              className="rs-lauth__showcase-link"
            >
              Plans
            </button>
          </nav>
        </aside>

        <section className="rs-lauth__panel" aria-labelledby="rs-lauth-heading">
          <header className="rs-lauth__header">
            <h2 id="rs-lauth-heading" className="rs-lauth__title">
              {mode === 'login'
                ? 'Sign In'
                : mode === 'access'
                  ? 'Request Access'
                  : 'Reset Password'}
            </h2>
            <p className="rs-lauth__subtitle">
              {mode === 'login'
                ? 'School & academy portal'
                : mode === 'access'
                  ? '3-day free trial available'
                  : 'We will email you a reset link'}
            </p>
          </header>

          {!isOnline && mode !== 'access' && (
            <div className="rs-lauth__notice rs-lauth__notice--offline" role="status">
              <WifiOff className="rs-lauth__notice-icon" />
              <span>Internet is required for first-time sign-in.</span>
            </div>
          )}

          {mode === 'access' ? (
            <div className="rs-lauth__access">
              <div className="rs-lauth__contact-card">
                <p className="rs-lauth__contact-label">{ACTIVATION_CONTACT_NAME}</p>
                <p className="rs-lauth__contact-number">{ACTIVATION_CONTACT_NUMBER}</p>
                <div className="rs-lauth__contact-actions">
                  <a
                    href={ACTIVATION_PHONE_HREF}
                    aria-label={`Call ${ACTIVATION_CONTACT_NAME}`}
                    className="rs-lauth__action-link rs-lauth__action-link--primary"
                  >
                    <Phone className="rs-lauth__btn-icon" />
                    Call
                  </a>
                  <a
                    href={ACTIVATION_WHATSAPP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`WhatsApp ${ACTIVATION_CONTACT_NAME}`}
                    className="rs-lauth__action-link rs-lauth__action-link--secondary"
                  >
                    <MessageCircle className="rs-lauth__btn-icon" />
                    WhatsApp
                  </a>
                </div>
              </div>

              <div className="rs-lauth__plans-list">
                {PAID_PLAN_LIST.map((plan) => (
                  <div key={plan.id} className="rs-lauth__plan-row">
                    <div>
                      <span className="rs-lauth__plan-name">{plan.name}</span>
                      <span className="rs-lauth__plan-meta">{plan.durationLabel}</span>
                    </div>
                    <span className="rs-lauth__plan-price">{plan.priceLabel}</span>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setShowPackageModal(true)}
                className="rs-lauth__outline-btn"
              >
                <Eye className="rs-lauth__btn-icon" />
                View Full Poster
              </button>
            </div>
          ) : (
            <>
              {authError && (
                <div className="rs-lauth__notice rs-lauth__notice--error" role="alert">
                  {authError}
                </div>
              )}
              {authInfo && (
                <div className="rs-lauth__notice rs-lauth__notice--info" role="status">
                  {authInfo}
                </div>
              )}

              <form onSubmit={handleSubmit} className="rs-lauth__form">
                <div className="rs-lauth__field">
                  <label htmlFor="rs-lauth-email" className="rs-lauth__label">
                    Email
                  </label>
                  <div className="rs-lauth__input-wrap">
                    <Mail className="rs-lauth__input-icon" aria-hidden="true" />
                    <input
                      id="rs-lauth-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="principal@school.edu.pk"
                      className="rs-lauth__input"
                    />
                  </div>
                </div>

                {mode !== 'reset' && (
                  <div className="rs-lauth__field">
                    <div className="rs-lauth__label-row">
                      <label htmlFor="rs-lauth-password" className="rs-lauth__label">
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => switchMode('reset')}
                        className="rs-lauth__text-btn"
                      >
                        Forgot?
                      </button>
                    </div>
                    <div className="rs-lauth__input-wrap">
                      <Lock className="rs-lauth__input-icon" aria-hidden="true" />
                      <input
                        id="rs-lauth-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="rs-lauth__input rs-lauth__input--password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="rs-lauth__eye"
                      >
                        {showPassword ? (
                          <EyeOff className="rs-lauth__eye-icon" />
                        ) : (
                          <Eye className="rs-lauth__eye-icon" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {mode !== 'reset' && (
                  <div className="rs-lauth__meta-row">
                    <label className="rs-lauth__check">
                      <input
                        type="checkbox"
                        checked={keepSignedIn}
                        onChange={(e) => setKeepSignedIn(e.target.checked)}
                        className="rs-lauth__checkbox"
                      />
                      <span>Keep me signed in</span>
                    </label>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy || !isOnline || firebaseLoading}
                  className="rs-lauth__submit"
                >
                  {mode === 'reset' ? <KeyRound className="rs-lauth__btn-icon" /> : null}
                  {firebaseLoading
                    ? 'Checking session...'
                    : busy
                      ? 'Please wait...'
                      : !isOnline
                        ? 'Internet Required'
                        : mode === 'login'
                          ? 'Sign In'
                          : 'Send Reset Link'}
                </button>
              </form>
            </>
          )}

          {cachedUser &&
            !isStaffAccountExpired(cachedUser) &&
            !isStaffAccountDeactivated(cachedUser) && (
              <button
                type="button"
                onClick={onContinueOffline}
                className="rs-lauth__offline-btn"
              >
                <WifiOff className="rs-lauth__btn-icon" />
                Continue Offline as {cachedUser.displayName}
              </button>
            )}

          <p className="rs-lauth__switch">
            {mode === 'login' ? (
              <>
                Need an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('access')}
                  className="rs-lauth__text-btn"
                >
                  Contact &amp; Plans
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="rs-lauth__text-btn"
                >
                  Sign In
                </button>
              </>
            )}
          </p>
        </section>
      </div>

      {showPackageModal && (
        <div
          className="rs-lauth__modal-backdrop"
          onClick={() => setShowPackageModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="rs-lauth-plans-title"
        >
          <div
            className="rs-lauth__modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="rs-lauth__modal-head">
              <div>
                <h2 id="rs-lauth-plans-title" className="rs-lauth__modal-title">
                  Membership Plans
                </h2>
                <p className="rs-lauth__modal-sub">
                  3-day free trial · Starter, Term Pro &amp; Premium
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPackageModal(false)}
                aria-label="Close plans"
                className="rs-lauth__modal-close"
              >
                <X className="rs-lauth__btn-icon" />
              </button>
            </div>

            <div className="rs-lauth__modal-body">
              <img
                src={PRICING_POSTER_IMAGE}
                alt="Result Studio pricing plans poster"
                width={520}
                height={693}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="rs-lauth__poster"
              />
              <div className="rs-lauth__contact-card">
                <p className="rs-lauth__contact-label">{ACTIVATION_CONTACT_NAME}</p>
                <p className="rs-lauth__contact-number">{ACTIVATION_CONTACT_NUMBER}</p>
                <div className="rs-lauth__contact-actions">
                  <a
                    href={ACTIVATION_PHONE_HREF}
                    className="rs-lauth__action-link rs-lauth__action-link--primary"
                  >
                    <Phone className="rs-lauth__btn-icon" />
                    Call
                  </a>
                  <a
                    href={ACTIVATION_WHATSAPP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rs-lauth__action-link rs-lauth__action-link--secondary"
                  >
                    <MessageCircle className="rs-lauth__btn-icon" />
                    WhatsApp
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <footer className="rs-lauth__footer">
        © 2026{' '}
        <a href="/home" className="rs-lauth__footer-link">
          Result Studio
        </a>{' '}
        · Husnain Butt
      </footer>
    </main>
  );
}
