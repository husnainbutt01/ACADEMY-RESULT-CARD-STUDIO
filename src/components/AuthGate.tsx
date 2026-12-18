import { signInWithPopup, signOut } from 'firebase/auth';
import { LogIn, LogOut, RefreshCw, ShieldCheck, UserCheck } from 'lucide-react';
import { useState } from 'react';
import { DEFAULT_CREST_PATH, auth, googleProvider } from '../firebase';
import type { StaffUser } from '../types/school';

interface AuthGateProps {
  firebaseLoading: boolean;
  staffUser: StaffUser | null;
  onRefreshAccess: () => Promise<void>;
}

export function AuthGate({ firebaseLoading, staffUser, onRefreshAccess }: AuthGateProps) {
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
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8 text-center">
          <div className="w-12 h-12 rounded-lg bg-slate-100 mx-auto mb-4 animate-pulse" />
          <div className="h-5 w-48 bg-slate-100 rounded mx-auto mb-2 animate-pulse" />
          <div className="h-4 w-64 bg-slate-100 rounded mx-auto animate-pulse" />
        </div>
      </div>
    );
  }

  // Logged in, but waiting for Principal to assign class(es)
  if (staffUser && staffUser.role === 'pending') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-8">
          <div className="flex items-center gap-4 mb-6">
            <img
              src={DEFAULT_CREST_PATH}
              alt="School Crest"
              referrerPolicy="no-referrer"
              className="w-14 h-14 object-contain rounded-lg border border-slate-200 bg-white p-1"
            />
            <div>
              <h1 className="text-xl font-bold text-slate-900">Class Assignment Pending</h1>
              <p className="text-sm text-slate-500">
                Signed in as <span className="font-medium text-slate-800">{staffUser.email}</span>
              </p>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 mb-6 text-sm text-slate-700 leading-relaxed">
            Your Google account is verified, but the Principal has not assigned a class to your email yet.
            Please share your email (<span className="font-mono-num font-semibold">{staffUser.email}</span>)
            with the Principal so they can grant access to your class in the Teachers panel.
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? 'Checking Access...' : 'Refresh Class Access'}
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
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
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-12 items-stretch">
        <div className="md:col-span-5 bg-slate-900 text-white p-8 flex flex-col justify-between">
          <div>
            <div className="w-16 h-16 bg-white rounded-xl p-1.5 mb-6">
              <img
                src={DEFAULT_CREST_PATH}
                alt="School Crest"
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-balance mb-3">
              Academic Result Card Studio
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Prepare complete class marksheets, auto-calculate totals, percentages, grades, positions, and export clean A4 result cards for print or PDF.
            </p>
          </div>

          <div className="pt-8 border-t border-slate-800 space-y-3 text-xs text-slate-300">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>Principal controls school branding, class subjects, teacher access, and result lock switches.</span>
            </div>
            <div className="flex items-start gap-2.5">
              <UserCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>Class Teachers sign in separately and only view and edit their assigned classes.</span>
            </div>
          </div>
        </div>

        <div className="md:col-span-7 p-8 md:p-10 flex flex-col justify-center">
          <div className="mb-8">
            <p className="text-xs font-medium text-slate-500 mb-2">
              Internal School Portal · Print & PDF Export Only
            </p>
            <h2 className="text-2xl font-bold text-slate-900 mb-2">Staff Sign In</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Sign in with your authorized Principal or Class Teacher Google account. All student marks, remarks, and attendance remain saved securely across sessions and devices.
            </p>
          </div>

          {authError && (
            <div className="mb-5 p-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              {authError}
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={signingIn}
            className="w-full inline-flex items-center justify-center gap-3 px-5 py-3 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:opacity-60"
          >
            <LogIn className="w-4 h-4" />
            {signingIn ? 'Signing in...' : 'Sign in with Google'}
          </button>

          <p className="mt-6 text-xs text-slate-500 leading-relaxed">
            Results are never published publicly online. Only authorized school staff can view marksheets and download A4 PDF result cards.
          </p>
        </div>
      </div>
    </div>
  );
}
