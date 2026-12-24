import { Download, RefreshCw, WifiOff, X } from 'lucide-react';
import { useState } from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'default' | 'light' | 'settings';
}

export function PWAInstallButton({ variant = 'default' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    if (variant === 'settings') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-700">
          App Installed (Offline Ready)
        </span>
      );
    }
    return null;
  }

  const buttonClasses =
    variant === 'light'
      ? 'inline-flex items-center gap-1.5 rounded-lg border border-white/30 bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25 transition-colors whitespace-nowrap shrink-0'
      : variant === 'settings'
        ? 'inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#4b8bff] via-[#3d5af1] to-[#4a1dff] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap shrink-0'
        : 'inline-flex items-center gap-1.5 rounded-lg bg-[#3d5af1] px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-[#324ad1] transition-colors whitespace-nowrap shrink-0';

  if (isInstallable) {
    return (
      <button type="button" onClick={install} className={buttonClasses}>
        <Download className="w-3.5 h-3.5" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button type="button" onClick={() => setShowIOSGuide(true)} className={buttonClasses}>
          <Download className="w-3.5 h-3.5" />
          Install App
        </button>

        {showIOSGuide && (
          <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl border border-slate-200">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-bold text-slate-900">Install on iPhone / iPad</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                1. Safari ke toolbar mein <strong>Share</strong> button dabayein.
                <br />
                2. Neeche scroll kar ke <strong>Add to Home Screen</strong> select karein.
                <br />
                3. Offline use karne ke liye app home screen se kholein.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-lg bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  if (variant === 'settings') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600">
        Browser Menu → &quot;Add to Home Screen / Install&quot; se offline install karein
      </span>
    );
  }

  return null;
}

interface OfflineIndicatorProps {
  pendingCount: number;
  syncing?: boolean;
  onSyncNow?: () => void;
}

export function OfflineIndicator({
  pendingCount,
  syncing = false,
  onSyncNow,
}: OfflineIndicatorProps) {
  const isOnline = useOnlineStatus();

  if (isOnline && pendingCount === 0) return null;

  return (
    <div
      className={`no-print fixed bottom-4 left-4 z-40 flex items-center gap-2.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white shadow-lg ${
        !isOnline ? 'bg-amber-600' : 'bg-[#3d5af1]'
      }`}
    >
      {!isOnline ? (
        <>
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>
            Offline — Changes saved locally &amp; will sync automatically
            {pendingCount > 0 ? ` (${pendingCount} queued)` : ''}
          </span>
        </>
      ) : (
        <>
          <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${syncing ? 'animate-spin' : ''}`} />
          <span>
            {syncing
              ? 'Syncing offline changes...'
              : `${pendingCount} offline change${pendingCount > 1 ? 's' : ''} ready to sync`}
          </span>
          {onSyncNow && !syncing && (
            <button
              type="button"
              onClick={onSyncNow}
              className="ml-1 rounded-md bg-white/20 px-2 py-0.5 hover:bg-white/30 transition-colors"
            >
              Sync Now
            </button>
          )}
        </>
      )}
    </div>
  );
}
