import { Download, RefreshCw, WifiOff, X } from './Icons';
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
        <span className="pwa-status__label">
          App Installed (Offline Ready)
        </span>
      );
    }
    return null;
  }

  const buttonClasses =
    variant === 'light'
      ? 'rs-inline-flex rs-items-center rs-gap-1_5 rs-rounded-lg rs-border rs-border-white-30 rs-bg-white-15 rs-px-3 rs-py-1_5 rs-text-xs rs-font-semibold rs-text-white rs-h-bg-white-25 rs-transition-colors rs-whitespace-nowrap rs-shrink-0'
      : variant === 'settings'
        ? 'rs-inline-flex rs-items-center rs-gap-2 rs-rounded-lg rs-bg-gradient-to-r rs-from-4b8bff rs-via-3d5af1 rs-to-4a1dff rs-px-4 rs-py-2 rs-text-xs rs-font-semibold rs-text-white rs-shadow-sm rs-h-opacity-95 rs-transition-opacity rs-whitespace-nowrap rs-shrink-0'
        : 'rs-inline-flex rs-items-center rs-gap-1_5 rs-rounded-lg rs-bg-3d5af1 rs-px-3 rs-py-1_5 rs-text-xs rs-font-semibold rs-text-white rs-shadow-sm rs-h-bg-324ad1 rs-transition-colors rs-whitespace-nowrap rs-shrink-0';

  if (isInstallable) {
    return (
      <button type="button" onClick={install} className={buttonClasses}>
        <Download className="pwa-status__icon" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button type="button" onClick={() => setShowIOSGuide(true)} className={buttonClasses}>
          <Download className="pwa-status__icon" />
          Install App
        </button>

        {showIOSGuide && (
          <div className="pwa-status__box no-print">
            <div className="pwa-status__box--2">
              <div className="pwa-status__box--3">
                <h3 className="pwa-status__subheading">Install on iPhone / iPad</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="pwa-status__btn"
                >
                  <X className="pwa-status__icon--2" />
                </button>
              </div>
              <p className="pwa-status__text">
                1. Safari ke toolbar mein <strong>Share</strong> button dabayein.
                <br />
                2. Neeche scroll kar ke <strong>Add to Home Screen</strong> select karein.
                <br />
                3. Offline use karne ke liye app home screen se kholein.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="pwa-status__btn--2"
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
      <span className="pwa-status__label--2">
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
      className={`no-print rs-fixed rs-bottom-4 rs-left-4 rs-z-40 rs-flex rs-items-center rs-gap-2_5 rs-rounded-xl rs-px-3_5 rs-py-2 rs-text-xs rs-font-semibold rs-text-white rs-shadow-lg ${
        !isOnline ? 'rs-bg-amber-600' : 'rs-bg-3d5af1'
      }`}
    >
      {!isOnline ? (
        <>
          <WifiOff className="pwa-status__icon--3" />
          <span>
            Offline — Changes saved locally &amp; will sync automatically
            {pendingCount > 0 ? ` (${pendingCount} queued)` : ''}
          </span>
        </>
      ) : (
        <>
          <RefreshCw className={`rs-w-3_5 rs-h-3_5 rs-shrink-0 ${syncing ? 'rs-animate-spin' : ''}`} />
          <span>
            {syncing
              ? 'Syncing offline changes...'
              : `${pendingCount} offline change${pendingCount > 1 ? 's' : ''} ready to sync`}
          </span>
          {onSyncNow && !syncing && (
            <button
              type="button"
              onClick={onSyncNow}
              className="pwa-status__btn--3"
            >
              Sync Now
            </button>
          )}
        </>
      )}
    </div>
  );
}
