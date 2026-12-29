import {
  AlertTriangle,
  BarChart3,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  FilePenLine,
  FileText,
  PieChart,
  Settings,
  ShieldCheck,
  TrendingUp,
  Users,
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
      {/* Crisp white canvas header with sharp black text */}
      <div className="dashboard__box--2">
        <div>
          <h1 className="dashboard__title">
            Result Studio
          </h1>
          <p className="dashboard__text">
            {schoolConfig.schoolName} ·{' '}
            {isPrincipal ? 'Principal Control Panel' : 'Class Teacher Panel'}
          </p>
        </div>
      </div>

      {/* Vibrant Colorful Account Validity Date Banner on White Background */}
      <div
        className={`rs-relative rs-overflow-hidden rs-rounded-2xl rs-p-4 rs-sm-p-5 rs-mb-5 rs-text-white rs-transition-all rs-duration-200 ${validityTheme.classes}`}
      >
        <div
          aria-hidden="true"
          className="dashboard__box--3"
        />
        <div className="dashboard__box--4">
          <div className="dashboard__box--5">
            <div className="dashboard__box--6">
              <StatusIcon className="dashboard__icon" strokeWidth={2.2} />
            </div>
            <div className="dashboard__box--7">
              <p className="dashboard__text--2">
                Account Validity Date
              </p>
              <h2 className="dashboard__heading">
                {validityTheme.title}
              </h2>
              <p className="dashboard__text--3">{validityTheme.subtitle}</p>
            </div>
          </div>

          <div className="dashboard__box--8">
            <p className="dashboard__text--4 font-mono-num">
              {isUnlimited ? '∞' : isExpired ? 0 : remainingDays}
            </p>
            <p className="dashboard__text--5">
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
          <div className="dashboard__box--9">
            <div className="dashboard__box--10">
              <span>Plan Duration: {totalPlanDays} Days</span>
              <span className="font-mono-num">{progressPct}% remaining</span>
            </div>
            <div className="dashboard__box--11">
              <div
                className="dashboard__box--12"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      <div className="dashboard__box--13">
        {/* Card 1: Generate Result — Method 1 (Bright Blue-Indigo) */}
        <button
          type="button"
          onClick={() => onNavigate('method1')}
          className="dashboard__btn rs-group grad-method1"
        >
          <div
            aria-hidden="true"
            className="dashboard__box--14"
          />
          <div className="dashboard__box--15">
            <FileText className="dashboard__icon" strokeWidth={2.2} />
          </div>
          <div className="dashboard__box--16">
            <h2 className="dashboard__heading--2">
              Generate Result
            </h2>
            <p className="dashboard__text--6">Method 1</p>
          </div>
        </button>

        {/* Card 2: Generate Result — Method 2 (Vibrant Green) */}
        <button
          type="button"
          onClick={() => onNavigate('method2')}
          className="dashboard__btn--2 rs-group grad-method2"
        >
          <div
            aria-hidden="true"
            className="dashboard__box--17"
          />
          <div className="dashboard__box--15">
            <FileText className="dashboard__icon" strokeWidth={2.2} />
          </div>
          <div className="dashboard__box--16">
            <h2 className="dashboard__heading--2">
              Generate Result
            </h2>
            <p className="dashboard__text--6">
              Method 2 (AI Register Scanner)
            </p>
          </div>
        </button>

        {/* Card 3: Method 3 — Generate / Edit Result Card (Vibrant Pink-Violet-Indigo) */}
        <button
          type="button"
          onClick={() => onNavigate('method3')}
          className="dashboard__btn--3 rs-group grad-method3"
        >
          <div
            aria-hidden="true"
            className="dashboard__box--17"
          />
          <div className="dashboard__box--15">
            <FilePenLine className="dashboard__icon" strokeWidth={2.2} />
          </div>
          <div className="dashboard__box--16">
            <h2 className="dashboard__heading--2">
              Method 3
            </h2>
            <p className="dashboard__text--6">
              Generate / Edit Result Card
            </p>
          </div>
        </button>
      </div>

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

      {/* Charts & Analytics Hub Card (Bar, Pie/Donut, Line Progress) */}
      <button
        type="button"
        onClick={() => onNavigate('charts')}
        className="dashboard__btn--8 rs-group"
      >
        <div
          aria-hidden="true"
          className="dashboard__box--24"
        />
        <div className="dashboard__box--25">
          <div className="dashboard__box--26">
            <BarChart3 className="dashboard__icon" strokeWidth={2.2} />
          </div>
          <div>
            <h2 className="dashboard__heading--4">
              Charts &amp; Analytics
            </h2>
            <p className="dashboard__text--8">
              Bar Chart, Pie Chart &amp; Line Trend — Class select karke live result graphs dekhein
            </p>
          </div>
        </div>
        <div className="dashboard__box--27">
          <span className="dashboard__label--2">
            <BarChart3 className="dashboard__icon--2" aria-hidden="true" />
            Bar
          </span>
          <span className="dashboard__label--2">
            <PieChart className="dashboard__icon--2" aria-hidden="true" />
            Pie
          </span>
          <span className="dashboard__label--2">
            <TrendingUp className="dashboard__icon--2" aria-hidden="true" />
            Line
          </span>
        </div>
      </button>

      <section
        aria-labelledby="about-result-studio-dashboard"
        className="about-studio"
      >
        <div className="about-studio__inner">
          <header className="about-studio__aside">
            <span className="about-studio__eyebrow">About the tool</span>
            <h2
              id="about-result-studio-dashboard"
              className="about-studio__title"
            >
              Result Studio
            </h2>
            <p className="about-studio__meta">
              Built for schools &amp; academies
            </p>
          </header>

          <div className="about-studio__body">
            <p className="about-studio__copy">
              We built Result Studio to save teachers from the headache of making manual result sheets every month. Instead of spending hours calculating percentages and positions by hand, you can simply enter marks or scan your handwritten register directly. Once the data is in, the system works out grades and class positions on its own, letting you print neat A4 report cards or save them as PDFs right away.
            </p>

            <ol className="about-studio__steps">
              <li className="about-studio__step">
                <span className="about-studio__step-num">01</span>
                <div className="about-studio__step-content">
                  <strong className="about-studio__step-title">Enter or scan</strong>
                  <span className="about-studio__step-desc">Type marks or scan your paper register</span>
                </div>
              </li>
              <li className="about-studio__step">
                <span className="about-studio__step-num">02</span>
                <div className="about-studio__step-content">
                  <strong className="about-studio__step-title">Auto calculation</strong>
                  <span className="about-studio__step-desc">Totals, grades, and positions handled</span>
                </div>
              </li>
              <li className="about-studio__step">
                <span className="about-studio__step-num">03</span>
                <div className="about-studio__step-content">
                  <strong className="about-studio__step-title">Print or export</strong>
                  <span className="about-studio__step-desc">Clean A4 report cards and PDFs</span>
                </div>
              </li>
            </ol>
          </div>
        </div>
      </section>
    </div>
  );
}
