import { signInWithPopup, signOut } from 'firebase/auth';
import {
  FileText,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useState } from 'react';
import { DEFAULT_CREST_PATH, auth, googleProvider } from '../firebase';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { StaffUser } from '../types/school';
import { PWAInstallButton } from './PWAStatus';

interface AuthGateProps {
  firebaseLoading: boolean;
  staffUser: StaffUser | null;
  cachedUser: StaffUser | null;
  onRefreshAccess: () => Promise<void>;
  onContinueOffline: () => void;
}

export function AuthGate({
  firebaseLoading,
  staffUser,
  cachedUser,
  onRefreshAccess,
  onContinueOffline,
}: AuthGateProps) {
  const isOnline = useOnlineStatus();
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in failed. Please try again.';
      setAuthError(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshAccess();
    } finally {
      setRefreshing(false);
    }
  };

  if (firebaseLoading) {
    return (
      <div className="min-h-screen bg-[#f4f6fa] flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-3xl p-8 text-center shadow-sm">
          <div
            className="w-14 h-14 rounded-2xl mx-auto mb-4 animate-pulse"
            style={{ background: 'linear-gradient(135deg, #4b8bff 0%, #3d5af1 54%, #4a1dff 100%)' }}
          />
          <div className="h-5 w-48 bg-slate-100 rounded-lg mx-auto mb-2 animate-pulse" />
          <div className="h-4 w-64 bg-slate-100 rounded-lg mx-auto animate-pulse" />
        </div>
      </div>
    );
  }

  // Logged in, but waiting for Principal to assign class(es)
  if (staffUser && staffUser.role === 'pending') {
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
              <h1 className="text-xl font-extrabold text-slate-900">Class Assignment Pending</h1>
              <p className="text-sm text-slate-500">
                Signed in as <span className="font-semibold text-slate-800">{staffUser.email}</span>
              </p>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 mb-6 text-sm text-slate-700 leading-relaxed">
            Aapka Google account verify ho chuka hai, lekin Principal ne abhi koi class assign nahi ki.
            Apna email (<span className="font-mono-num font-semibold">{staffUser.email}</span>)
            Principal ko dein taake woh <strong>Sub Users</strong> section se aapko class assign kar sakein.
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white rounded-xl hover:opacity-95 transition-opacity disabled:opacity-60"
              style={{
                background: 'linear-gradient(135deg, #4b8bff 0%, #3d5af1 54%, #4a1dff 100%)',
              }}
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? 'Checking Access...' : 'Refresh Class Access'}
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors"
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
    <div className="min-h-screen bg-[#f4f6fa] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-5xl bg-white border border-slate-200/80 rounded-3xl overflow-hidden shadow-[0_24px_60px_-20px_rgba(30,41,59,0.16)] grid grid-cols-1 md:grid-cols-12 items-stretch">
        {/* Left Vibrant Hero Panel matching Dashboard palette */}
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

            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight mb-3">
              Academic Result Card Studio
            </h1>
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
                <p className="font-bold">Vibrant 6-Tile Dashboard</p>
                <p className="text-white/80">Generate Result, Saved Results, Sub Users, Activities &amp; Settings</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <p className="font-bold">Principal &amp; Teacher RBAC</p>
                <p className="text-white/80">Separate logins — teacher sirf apni assigned class dekh sakta hai</p>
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

        {/* Right Crisp White Login Form Panel */}
        <div className="md:col-span-7 p-8 sm:p-12 flex flex-col justify-center">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold ${
                isOnline
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {isOnline ? 'Online · Cloud Sync Ready' : 'Offline · Device Cache Ready'}
            </span>
            <PWAInstallButton />
          </div>

          <div className="mb-7">
            <p className="text-xs font-semibold text-[#3d5af1] uppercase tracking-wider mb-1.5">
              Internal School Portal · Print &amp; PDF Only
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mb-2">
              Staff Sign In
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Apne authorized Principal ya Class Teacher Google account se login karein. Tamam results securely cloud aur device cache mein save rehte hain.
            </p>
          </div>

          {authError && (
            <div className="mb-5 p-3.5 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
              {authError}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={signingIn || !isOnline}
              className="w-full inline-flex items-center justify-center gap-3 px-6 py-3.5 text-sm font-bold text-white rounded-xl shadow-[0_10px_24px_-8px_rgba(61,90,241,0.55)] hover:opacity-95 transition-all disabled:opacity-50"
              style={{
                background: 'linear-gradient(135deg, #4b8bff 0%, #3d5af1 54%, #4a1dff 100%)',
              }}
            >
              <LogIn className="w-4 h-4" />
              {signingIn
                ? 'Signing in...'
                : !isOnline
                  ? 'Internet Required for First Google Sign-In'
                  : 'Sign in with Google'}
            </button>

            {(cachedUser || !isOnline) && (
              <button
                type="button"
                onClick={onContinueOffline}
                className="w-full inline-flex items-center justify-center gap-2.5 px-6 py-3 text-sm font-bold text-slate-800 bg-amber-50 border border-amber-200 rounded-xl hover:bg-amber-100 transition-colors"
              >
                <WifiOff className="w-4 h-4 text-amber-700" />
                {cachedUser
                  ? `Continue Offline as ${cachedUser.displayName}`
                  : 'Open Offline Mode'}
              </button>
            )}
          </div>

          {/* Mini 6-color dashboard preview strip */}
          <div className="mt-8 pt-6 border-t border-slate-100">
            <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-3">
              Included Inside Portal
            </p>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {[
                { label: 'Method 1', bg: 'linear-gradient(135deg,#4b8bff,#4a1dff)' },
                { label: 'Method 2', bg: 'linear-gradient(135deg,#7be84b,#08b93a)' },
                { label: 'Saved', bg: 'linear-gradient(135deg,#ffd100,#ff7a00)' },
                { label: 'Sub Users', bg: 'linear-gradient(135deg,#b633ff,#6500d6)' },
                { label: 'Activity', bg: 'linear-gradient(135deg,#00e0a4,#10499c)' },
                { label: 'Settings', bg: 'linear-gradient(135deg,#ff6b6b,#e60000)' },
              ].map((t) => (
                <div
                  key={t.label}
                  className="rounded-xl py-2 px-1 text-center text-[10px] font-bold text-white shadow-sm"
                  style={{ background: t.bg }}
                >
                  {t.label}
                </div>
              ))}
            </div>
          </div>

          <p className="mt-5 text-xs text-slate-500 leading-relaxed">
            Results online public upload nahi hote — sirf authorized staff hi marks edit aur A4 Print / PDF export kar sakte hain.
          </p>
        </div>
      </div>
    </div>
  );
}
