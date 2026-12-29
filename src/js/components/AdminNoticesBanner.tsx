import { AlertTriangle, Bell, Info, X } from './Icons';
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
    <div className="notice-banner__box no-print">
      {visibleNotices.map((notice) => {
        const isUrgent = notice.severity === 'urgent';
        const isWarning = notice.severity === 'warning';
        const styles = isUrgent
          ? 'rs-bg-rose-50 rs-border-rose-200 rs-text-rose-950'
          : isWarning
            ? 'rs-bg-amber-50 rs-border-amber-200 rs-text-amber-950'
            : 'rs-bg-indigo-50 rs-border-indigo-200 rs-text-indigo-950';
        const iconStyle = isUrgent
          ? 'rs-bg-rose-600 rs-text-white'
          : isWarning
            ? 'rs-bg-amber-500 rs-text-white'
            : 'rs-bg-3d5af1 rs-text-white';
        const badgeStyle = isUrgent
          ? 'rs-bg-rose-100 rs-text-rose-800 rs-border-rose-200'
          : isWarning
            ? 'rs-bg-amber-100 rs-text-amber-800 rs-border-amber-200'
            : 'rs-bg-indigo-100 rs-text-indigo-800 rs-border-indigo-200';
        const remainingLabel = formatRemainingDays(timestampToMillis(notice.expiresAt));

        return (
          <div
            key={notice.id}
            role="alert"
            className={`rs-border rs-rounded-2xl rs-px-4 rs-py-3 rs-flex rs-items-start rs-justify-between rs-gap-3 rs-shadow-xs ${styles}`}
          >
            <div className="notice-banner__box--2">
              <div className={`rs-w-8 rs-h-8 rs-rounded-xl rs-flex rs-items-center rs-justify-center rs-shrink-0 rs-mt-0_5 ${iconStyle}`}>
                {isUrgent || isWarning ? (
                  <AlertTriangle className="notice-banner__icon" />
                ) : notice.targetType === 'user' ? (
                  <Bell className="notice-banner__icon" />
                ) : (
                  <Info className="notice-banner__icon" />
                )}
              </div>
              <div className="notice-banner__box--3">
                <div className="notice-banner__box--4">
                  <h3 className="notice-banner__subheading">{notice.title}</h3>
                  <span className={`rs-text-10px rs-font-bold rs-px-1_5 rs-py-0_5 rs-rounded rs-border ${badgeStyle}`}>
                    {notice.targetType === 'global' ? 'Announcement' : 'Direct Notice'}
                  </span>
                  {remainingLabel && (
                    <span className="notice-banner__label">
                      {remainingLabel}
                    </span>
                  )}
                </div>
                <p className="notice-banner__text">
                  {notice.message}
                </p>
              </div>
            </div>

            {notice.allowDismiss && (
              <button
                type="button"
                onClick={() => handleDismiss(notice.id)}
                className="notice-banner__btn"
                aria-label="Dismiss notice"
              >
                <X className="notice-banner__icon" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
