import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CalendarClock,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  FilePenLine,
  FileText,
  ScanLine,
  Settings,
  ShieldCheck,
  Users,
  X,
} from './Icons';
import { isWebsiteOwnerEmail } from '../firebase';
import {
  getRemainingDays,
  isStaffAccountDeactivated,
  timestampToMillis,
} from '../services/schoolService';
import type { SchoolConfig, StaffUser } from '../types/school';

export type DashboardCardAction =
  | 'method1'
  | 'method2'
  | 'method3'
  | 'method4'
  | 'saved'
  | 'charts'
  | 'subusers'
  | 'activities'
  | 'settings';

interface DashboardHomeProps {
  schoolConfig: SchoolConfig;
  staffUser: StaffUser;
  totalSavedResults: number;
  subUsersCount: number;
  onNavigate: (action: DashboardCardAction) => void;
}

export function DashboardHome({
  schoolConfig,
  staffUser,
  totalSavedResults,
  subUsersCount,
  onNavigate,
}: DashboardHomeProps) {
  const [showMethodsModal, setShowMethodsModal] = useState(false);

  useEffect(() => {
    if (!showMethodsModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowMethodsModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showMethodsModal]);

  const isPrincipal = staffUser.role === 'principal';
  const isOwner = isWebsiteOwnerEmail(staffUser.email);
  const deactivated = isStaffAccountDeactivated(staffUser);
  const expMs = timestampToMillis(staffUser.expiresAt);
  const remainingDays = isOwner ? null : getRemainingDays(staffUser.expiresAt);
  const isUnlimited = isOwner || remainingDays === null;
  const isExpired = deactivated || (!isUnlimited && remainingDays <= 0);
  const isCritical = !isUnlimited && !isExpired && remainingDays <= 5;
  const isWarning = !isUnlimited && !isExpired && remainingDays > 5 && remainingDays <= 15;

  const formattedExpiryDate = expMs
    ? new Date(expMs).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '';

  const totalPlanDays =
    typeof staffUser.validityDays === 'number' && staffUser.validityDays > 0
      ? staffUser.validityDays
      : null;
  const progressPct =
    !isUnlimited && totalPlanDays && remainingDays !== null
      ? Math.max(0, Math.min(100, Math.round((remainingDays / totalPlanDays) * 100)))
      : 100;

  const validityTheme = isExpired
    ? {
        classes: 'grad-settings shadow-[0_12px_28px_-12px_rgba(230,0,23,0.5)]',
        title: deactivated ? 'Account Deactivated' : 'Account Expired',
        subtitle: deactivated
          ? 'Aapka account Admin ne temporarily band kar diya hai.'
          : 'Aapka account expire ho chuka hai — renew karne ke liye Admin se rabta karein.',
        Icon: AlertTriangle,
      }
    : isUnlimited
      ? {
          classes: 'grad-activities shadow-[0_12px_28px_-12px_rgba(2,153,168,0.45)]',
          title: 'Unlimited / Lifetime Access',
          subtitle: 'Aapke account par koi expiry date limit nahi hai.',
          Icon: ShieldCheck,
        }
      : isCritical
        ? {
            classes: 'grad-settings shadow-[0_12px_28px_-12px_rgba(230,0,23,0.5)]',
            title: `Valid Until ${formattedExpiryDate}`,
            subtitle: 'Aakhri din hain — service band hone se pehle Admin se renew karwayein.',
            Icon: AlertTriangle,
          }
        : isWarning
          ? {
              classes: 'grad-saved shadow-[0_12px_28px_-12px_rgba(245,124,0,0.48)]',
              title: `Valid Until ${formattedExpiryDate}`,
              subtitle: 'Aapka account jald expire hone wala hai — renew karwa lein.',
              Icon: CalendarClock,
            }
          : {
              classes: 'grad-method2 shadow-[0_12px_28px_-12px_rgba(18,176,53,0.42)]',
              title: `Valid Until ${formattedExpiryDate}`,
              subtitle: 'Aapka account is date tak mukammal active rahega.',
              Icon: CalendarClock,
            };

  const StatusIcon = validityTheme.Icon;

  return (
    <div className="dashboard__box">
      {/* Crisp dashboard header with compact Account Validity badge card */}
      <div className="dashboard__top">
        <div className="dashboard__top-brand">
          <h1 className="dashboard__title">
            Result Studio
          </h1>
          <p className="dashboard__text">
            {schoolConfig.schoolName} ·{' '}
            {isPrincipal ? 'Principal Control Panel' : 'Class Teacher Panel'}
          </p>
        </div>

        <div className={`dashboard__validity ${validityTheme.classes}`}>
          <div className="dashboard__validity-row">
            <div className="dashboard__validity-main">
              <div className="dashboard__validity-icon">
                <StatusIcon className="dashboard__validity-svg" strokeWidth={2.2} />
              </div>
              <div className="dashboard__validity-copy">
                <p className="dashboard__validity-kicker">Account Validity</p>
                <h2 className="dashboard__validity-title">{validityTheme.title}</h2>
              </div>
            </div>

            <div className="dashboard__validity-days">
              <p className="dashboard__validity-num font-mono-num">
                {isUnlimited ? '∞' : isExpired ? 0 : remainingDays}
              </p>
              <p className="dashboard__validity-unit">
                {isUnlimited
                  ? 'Lifetime'
                  : isExpired
                    ? 'Expired'
                    : remainingDays === 1
                      ? 'Day Left'
                      : 'Days Left'}
              </p>
            </div>
          </div>

          {!isUnlimited && totalPlanDays && (
            <div className="dashboard__validity-progress">
              <div className="dashboard__validity-track">
                <div
                  className="dashboard__validity-bar"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <span className="dashboard__validity-pct font-mono-num">{progressPct}%</span>
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => setShowMethodsModal(true)}
        className="dashboard__gen-card grad-method1"
      >
        <div className="dashboard__gen-main">
          <div className="dashboard__gen-icon">
            <FileText className="dashboard__icon" strokeWidth={2.2} />
          </div>
          <div className="dashboard__gen-copy">
            <h2 className="dashboard__gen-title">Generate Result</h2>
            <p className="dashboard__gen-sub">Choose Method 1, 2, 3, or 4 (Voice)</p>
          </div>
        </div>
        <span className="dashboard__gen-cta">
          <span>Choose Method</span>
          <ChevronRight className="dashboard__gen-chevron" />
        </span>
      </button>

      {showMethodsModal && (
        <div
          className="dashboard__methods-backdrop"
          onClick={() => setShowMethodsModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="dashboard-methods-title"
        >
          <div
            className="dashboard__methods-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dashboard__methods-head">
              <div>
                <h2 id="dashboard-methods-title" className="dashboard__methods-title">
                  Generate Result
                </h2>
                <p className="dashboard__methods-sub">Select a result generation method</p>
              </div>
              <button
                type="button"
                onClick={() => setShowMethodsModal(false)}
                aria-label="Close"
                className="dashboard__methods-close"
              >
                <X className="dashboard__validity-svg" />
              </button>
            </div>

            <div className="dashboard__methods-list">
              <button
                type="button"
                onClick={() => {
                  setShowMethodsModal(false);
                  onNavigate('method1');
                }}
                className="dashboard__method-option grad-method1"
              >
                <div className="dashboard__method-icon">
                  <FileText className="dashboard__icon" strokeWidth={2.2} />
                </div>
                <div className="dashboard__method-copy">
                  <h3 className="dashboard__method-name">Method 1</h3>
                  <p className="dashboard__method-desc">Standard Class Marksheet &amp; Result Cards</p>
                </div>
                <ChevronRight className="dashboard__gen-chevron" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowMethodsModal(false);
                  onNavigate('method2');
                }}
                className="dashboard__method-option grad-method2"
              >
                <div className="dashboard__method-icon">
                  <ScanLine className="dashboard__icon" strokeWidth={2.2} />
                </div>
                <div className="dashboard__method-copy">
                  <h3 className="dashboard__method-name">Method 2</h3>
                  <p className="dashboard__method-desc">AI Register Scanner</p>
                </div>
                <ChevronRight className="dashboard__gen-chevron" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowMethodsModal(false);
                  onNavigate('method3');
                }}
                className="dashboard__method-option grad-method3"
              >
                <div className="dashboard__method-icon">
                  <FilePenLine className="dashboard__icon" strokeWidth={2.2} />
                </div>
                <div className="dashboard__method-copy">
                  <h3 className="dashboard__method-name">Method 3</h3>
                  <p className="dashboard__method-desc">Generate / Edit Result Card</p>
                </div>
                <ChevronRight className="dashboard__gen-chevron" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowMethodsModal(false);
                  onNavigate('method4');
                }}
                className="dashboard__method-option grad-method4"
              >
                <div className="dashboard__method-icon">
                  <svg
                    className="dashboard__icon"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                    <line x1="12" x2="12" y1="19" y2="22" />
                  </svg>
                </div>
                <div className="dashboard__method-copy">
                  <h3 className="dashboard__method-name">Method 4</h3>
                  <p className="dashboard__method-desc">Smart Voice Entry (100% Offline)</p>
                </div>
                <ChevronRight className="dashboard__gen-chevron" />
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="dashboard__box--18">

        {/* Card 3: Saved Results (Vibrant Amber-Orange) */}
        <button
          type="button"
          onClick={() => onNavigate('saved')}
          className="dashboard__btn--4 rs-group grad-saved"
        >
          <div
            aria-hidden="true"
            className="dashboard__box--19"
          />
          <div className="dashboard__box--20">
            <ClipboardList className="dashboard__icon" strokeWidth={2.2} />
          </div>
          <div className="dashboard__box--21">
            <div>
              <h2 className="dashboard__heading--3">
                Saved Results
              </h2>
              <p className="dashboard__text--7">
                Edit / Print Results
              </p>
            </div>
            <span className="dashboard__label font-mono-num">
              {totalSavedResults}
            </span>
          </div>
        </button>

        {/* Card 4: Sub Users (Vibrant Electric Purple) */}
        <button
          type="button"
          onClick={() => onNavigate('subusers')}
          className="dashboard__btn--5 rs-group grad-subusers"
        >
          <div
            aria-hidden="true"
            className="dashboard__box--22"
          />
          <div className="dashboard__box--20">
            <Users className="dashboard__icon" strokeWidth={2.2} />
          </div>
          <div className="dashboard__box--21">
            <div>
              <h2 className="dashboard__heading--3">
                Sub Users
              </h2>
              <p className="dashboard__text--7">
                {isPrincipal ? 'Create Subusers Accounts' : 'View Staff Access'}
              </p>
            </div>
            <span className="dashboard__label font-mono-num">
              {subUsersCount}
            </span>
          </div>
        </button>

        {/* Card 5: Account Activities (Vibrant Teal-Blue) */}
        <button
          type="button"
          onClick={() => onNavigate('activities')}
          className="dashboard__btn--6 rs-group grad-activities"
        >
          <div
            aria-hidden="true"
            className="dashboard__box--22"
          />
          <div className="dashboard__box--20">
            <ClipboardCheck className="dashboard__icon" strokeWidth={2.2} />
          </div>
          <div className="dashboard__box--23">
            <h2 className="dashboard__heading--3">
              Account Activities
            </h2>
            <p className="dashboard__text--7">
              Check Account Activities
            </p>
          </div>
        </button>

        {/* Card 6: Account Settings (Vibrant Coral-Red) */}
        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="dashboard__btn--7 rs-group grad-settings"
        >
          <div
            aria-hidden="true"
            className="dashboard__box--22"
          />
          <div className="dashboard__box--20">
            <Settings className="dashboard__icon" strokeWidth={2.2} />
          </div>
          <div className="dashboard__box--23">
            <h2 className="dashboard__heading--3">
              Account Settings
            </h2>
            <p className="dashboard__text--7">
              Update Account Settings
            </p>
          </div>
        </button>
      </div>

      {/* Charts & Analytics Hub Card */}
      <button
        type="button"
        onClick={() => onNavigate('charts')}
        className="dashboard__gen-card dashboard__gen-card--charts"
      >
        <div className="dashboard__gen-main">
          <div className="dashboard__gen-icon">
            <BarChart3 className="dashboard__icon" strokeWidth={2.2} />
          </div>
          <div className="dashboard__gen-copy">
            <h2 className="dashboard__gen-title">Charts &amp; Analytics</h2>
            <p className="dashboard__gen-sub">Bar, Pie &amp; Line live result graphs</p>
          </div>
        </div>
        <span className="dashboard__gen-cta">
          <span>Open Charts</span>
          <ChevronRight className="dashboard__gen-chevron" />
        </span>
      </button>
    </div>
  );
}
