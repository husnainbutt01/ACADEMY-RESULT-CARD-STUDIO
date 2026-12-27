import { AlertTriangle, Bell, Info, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { timestampToMillis } from '../services/schoolService';
import type { AdminNoticeRecord } from '../types/school';

interface AdminNoticesBannerProps {
  uid: string;
  notices: AdminNoticeRecord[];
}

function getDismissStorageKey(uid: string) {
  return `rs_dismissed_notices_${uid}`;
}

function loadDismissedIds(uid: string): string[] {
  try {
    const raw = localStorage.getItem(getDismissStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function formatRemainingDays(expiresAtMs: number | null): string | null {
  if (!expiresAtMs) return null;
  const diffMs = expiresAtMs - Date.now();
  if (diffMs <= 0) return 'Expiring soon';
  const hours = Math.ceil(diffMs / (1000 * 60 * 60));
  if (hours < 24) return `${hours}h remaining`;
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  return `${days}d remaining`;
}

export function AdminNoticesBanner({ uid, notices }: AdminNoticesBannerProps) {
  const [dismissedIds, setDismissedIds] = useState<string[]>(() => loadDismissedIds(uid));

  useEffect(() => {
    setDismissedIds(loadDismissedIds(uid));
  }, [uid]);

  const visibleNotices = useMemo(
    () =>
      notices.filter((n) => {
        if (!n.allowDismiss) return true;
        return !dismissedIds.includes(n.id);
      }),
    [dismissedIds, notices]
  );

  if (visibleNotices.length === 0) return null;

  const handleDismiss = (noticeId: string) => {
    setDismissedIds((prev) => {
      if (prev.includes(noticeId)) return prev;
      const next = [...prev, noticeId].slice(-100);
      try {
        localStorage.setItem(getDismissStorageKey(uid), JSON.stringify(next));
      } catch {
        // Ignore storage quota issues
      }
      return next;
    });
  };

  return (
    <div className="no-print max-w-7xl mx-auto px-4 sm:px-6 pt-3 space-y-2">
      {visibleNotices.map((notice) => {
        const isUrgent = notice.severity === 'urgent';
        const isWarning = notice.severity === 'warning';
        const styles = isUrgent
          ? 'bg-rose-50 border-rose-200 text-rose-950'
          : isWarning
            ? 'bg-amber-50 border-amber-200 text-amber-950'
            : 'bg-indigo-50 border-indigo-200 text-indigo-950';
        const iconStyle = isUrgent
          ? 'bg-rose-600 text-white'
          : isWarning
            ? 'bg-amber-500 text-white'
            : 'bg-[#3d5af1] text-white';
        const badgeStyle = isUrgent
          ? 'bg-rose-100 text-rose-800 border-rose-200'
          : isWarning
            ? 'bg-amber-100 text-amber-800 border-amber-200'
            : 'bg-indigo-100 text-indigo-800 border-indigo-200';
        const remainingLabel = formatRemainingDays(timestampToMillis(notice.expiresAt));

        return (
          <div
            key={notice.id}
            role="alert"
            className={`border rounded-2xl px-4 py-3 flex items-start justify-between gap-3 shadow-xs ${styles}`}
          >
            <div className="flex items-start gap-3 min-w-0">
              <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${iconStyle}`}>
                {isUrgent || isWarning ? (
                  <AlertTriangle className="w-4 h-4" />
                ) : notice.targetType === 'user' ? (
                  <Bell className="w-4 h-4" />
                ) : (
                  <Info className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-xs sm:text-sm font-extrabold">{notice.title}</h3>
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${badgeStyle}`}>
                    {notice.targetType === 'global' ? 'Announcement' : 'Direct Notice'}
                  </span>
                  {remainingLabel && (
                    <span className="text-[10px] font-medium opacity-75">
                      {remainingLabel}
                    </span>
                  )}
                </div>
                <p className="text-xs leading-relaxed opacity-90 whitespace-pre-wrap break-words">
                  {notice.message}
                </p>
              </div>
            </div>

            {notice.allowDismiss && (
              <button
                type="button"
                onClick={() => handleDismiss(notice.id)}
                className="p-1.5 rounded-lg opacity-60 hover:opacity-100 hover:bg-black/5 transition-colors shrink-0"
                aria-label="Dismiss notice"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
