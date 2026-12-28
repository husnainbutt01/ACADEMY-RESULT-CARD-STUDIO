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
} from 'lucide-react';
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
    <div className="max-w-5xl mx-auto py-3 sm:py-6 px-1">
      {/* Crisp white canvas header with sharp black text */}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-black">
            Result Studio
          </h1>
          <p className="text-xs sm:text-sm text-slate-700 mt-0.5">
            {schoolConfig.schoolName} ·{' '}
            {isPrincipal ? 'Principal Control Panel' : 'Class Teacher Panel'}
          </p>
        </div>
      </div>

      {/* Vibrant Colorful Account Validity Date Banner on White Background */}
      <div
        className={`relative overflow-hidden rounded-2xl p-4 sm:p-5 mb-5 text-white transition-all duration-200 ${validityTheme.classes}`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 -right-12 w-40 h-40 rounded-full bg-white/15"
        />
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-white/25 backdrop-blur-sm flex items-center justify-center shrink-0">
              <StatusIcon className="w-6 h-6 text-white" strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-widest text-white/90">
                Account Validity Date
              </p>
              <h2 className="text-lg sm:text-xl font-extrabold tracking-tight leading-tight text-white mt-0.5">
                {validityTheme.title}
              </h2>
              <p className="text-xs text-white/90 mt-0.5">{validityTheme.subtitle}</p>
            </div>
          </div>

          <div className="bg-white/20 backdrop-blur-sm rounded-xl px-4 py-2 text-center shrink-0 min-w-[92px]">
            <p className="font-mono-num text-2xl sm:text-[28px] font-extrabold leading-none text-white">
              {isUnlimited ? '∞' : isExpired ? 0 : remainingDays}
            </p>
            <p className="text-[10px] font-bold uppercase tracking-wider text-white/90 mt-1">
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
          <div className="relative z-10 mt-3.5 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-white/90">
              <span>Plan Duration: {totalPlanDays} Days</span>
              <span className="font-mono-num">{progressPct}% remaining</span>
            </div>
            <div className="h-1.5 w-full bg-white/25 rounded-full overflow-hidden">
              <div
                className="h-full rounded-full bg-white transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Top 3-Column Result Generation Methods Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5 mb-4 sm:mb-5">
        {/* Card 1: Generate Result — Method 1 (Bright Blue-Indigo) */}
        <button
          type="button"
          onClick={() => onNavigate('method1')}
          className="grad-method1 group relative overflow-hidden rounded-2xl p-5 sm:p-6 text-left text-white shadow-[0_12px_28px_-10px_rgba(61,90,241,0.55)] hover:shadow-[0_16px_34px_-10px_rgba(61,90,241,0.72)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[164px] flex flex-col justify-between"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-14 -right-12 w-44 h-44 rounded-full bg-white/10"
          />
          <div className="relative z-10 w-12 h-12 rounded-2xl bg-white/25 backdrop-blur-sm flex items-center justify-center group-hover:scale-105 transition-transform duration-200">
            <FileText className="w-6 h-6 text-white" strokeWidth={2.2} />
          </div>
          <div className="relative z-10 mt-5">
            <h2 className="text-xl sm:text-[23px] font-extrabold tracking-tight leading-tight text-white">
              Generate Result
            </h2>
            <p className="text-xs sm:text-sm text-white/90 font-medium mt-1">Method 1</p>
          </div>
        </button>

        {/* Card 2: Generate Result — Method 2 (Vibrant Green) */}
        <button
          type="button"
          onClick={() => onNavigate('method2')}
          className="grad-method2 group relative overflow-hidden rounded-2xl p-5 sm:p-6 text-left text-white shadow-[0_12px_28px_-10px_rgba(44,203,70,0.52)] hover:shadow-[0_16px_34px_-10px_rgba(44,203,70,0.68)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[164px] flex flex-col justify-between"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-14 -right-12 w-44 h-44 rounded-full bg-white/12"
          />
          <div className="relative z-10 w-12 h-12 rounded-2xl bg-white/25 backdrop-blur-sm flex items-center justify-center group-hover:scale-105 transition-transform duration-200">
            <FileText className="w-6 h-6 text-white" strokeWidth={2.2} />
          </div>
          <div className="relative z-10 mt-5">
            <h2 className="text-xl sm:text-[23px] font-extrabold tracking-tight leading-tight text-white">
              Generate Result
            </h2>
            <p className="text-xs sm:text-sm text-white/90 font-medium mt-1">
              Method 2 (AI Register Scanner)
            </p>
          </div>
        </button>

        {/* Card 3: Method 3 — Generate / Edit Result Card (Vibrant Pink-Violet-Indigo) */}
        <button
          type="button"
          onClick={() => onNavigate('method3')}
          className="grad-method3 group relative overflow-hidden rounded-2xl p-5 sm:p-6 text-left text-white shadow-[0_12px_28px_-10px_rgba(168,85,247,0.52)] hover:shadow-[0_16px_34px_-10px_rgba(168,85,247,0.72)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[164px] flex flex-col justify-between"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-14 -right-12 w-44 h-44 rounded-full bg-white/12"
          />
          <div className="relative z-10 w-12 h-12 rounded-2xl bg-white/25 backdrop-blur-sm flex items-center justify-center group-hover:scale-105 transition-transform duration-200">
            <FilePenLine className="w-6 h-6 text-white" strokeWidth={2.2} />
          </div>
          <div className="relative z-10 mt-5">
            <h2 className="text-xl sm:text-[23px] font-extrabold tracking-tight leading-tight text-white">
              Method 3
            </h2>
            <p className="text-xs sm:text-sm text-white/90 font-medium mt-1">
              Generate / Edit Result Card
            </p>
          </div>
        </button>
      </div>

      {/* Bottom 2x2 Vibrant Management Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">

        {/* Card 3: Saved Results (Vibrant Amber-Orange) */}
        <button
          type="button"
          onClick={() => onNavigate('saved')}
          className="grad-saved group relative overflow-hidden rounded-2xl p-6 text-left text-white shadow-[0_12px_28px_-10px_rgba(255,152,0,0.55)] hover:shadow-[0_16px_34px_-10px_rgba(255,152,0,0.72)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[168px] flex flex-col justify-between"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-14 -right-12 w-48 h-48 rounded-full bg-white/14"
          />
          <div className="relative z-10 w-13 h-13 rounded-2xl bg-white/25 backdrop-blur-sm flex items-center justify-center group-hover:scale-105 transition-transform duration-200">
            <ClipboardList className="w-6 h-6 text-white" strokeWidth={2.2} />
          </div>
          <div className="relative z-10 mt-6 flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-tight text-white">
                Saved Results
              </h2>
              <p className="text-sm text-white/90 font-medium mt-1">
                Edit / Print Results
              </p>
            </div>
            <span className="font-mono-num text-5xl sm:text-[54px] font-extrabold leading-none tracking-tight text-white">
              {totalSavedResults}
            </span>
          </div>
        </button>

        {/* Card 4: Sub Users (Vibrant Electric Purple) */}
        <button
          type="button"
          onClick={() => onNavigate('subusers')}
          className="grad-subusers group relative overflow-hidden rounded-2xl p-6 text-left text-white shadow-[0_12px_28px_-10px_rgba(147,51,234,0.55)] hover:shadow-[0_16px_34px_-10px_rgba(147,51,234,0.72)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[168px] flex flex-col justify-between"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-14 -right-12 w-48 h-48 rounded-full bg-white/12"
          />
          <div className="relative z-10 w-13 h-13 rounded-2xl bg-white/25 backdrop-blur-sm flex items-center justify-center group-hover:scale-105 transition-transform duration-200">
            <Users className="w-6 h-6 text-white" strokeWidth={2.2} />
          </div>
          <div className="relative z-10 mt-6 flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-tight text-white">
                Sub Users
              </h2>
              <p className="text-sm text-white/90 font-medium mt-1">
                {isPrincipal ? 'Create Subusers Accounts' : 'View Staff Access'}
              </p>
            </div>
            <span className="font-mono-num text-5xl sm:text-[54px] font-extrabold leading-none tracking-tight text-white">
              {subUsersCount}
            </span>
          </div>
        </button>

        {/* Card 5: Account Activities (Vibrant Teal-Blue) */}
        <button
          type="button"
          onClick={() => onNavigate('activities')}
          className="grad-activities group relative overflow-hidden rounded-2xl p-6 text-left text-white shadow-[0_12px_28px_-10px_rgba(2,153,168,0.52)] hover:shadow-[0_16px_34px_-10px_rgba(2,153,168,0.68)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[168px] flex flex-col justify-between"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-14 -right-12 w-48 h-48 rounded-full bg-white/12"
          />
          <div className="relative z-10 w-13 h-13 rounded-2xl bg-white/25 backdrop-blur-sm flex items-center justify-center group-hover:scale-105 transition-transform duration-200">
            <ClipboardCheck className="w-6 h-6 text-white" strokeWidth={2.2} />
          </div>
          <div className="relative z-10 mt-6">
            <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-tight text-white">
              Account Activities
            </h2>
            <p className="text-sm text-white/90 font-medium mt-1">
              Check Account Activities
            </p>
          </div>
        </button>

        {/* Card 6: Account Settings (Vibrant Coral-Red) */}
        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="grad-settings group relative overflow-hidden rounded-2xl p-6 text-left text-white shadow-[0_12px_28px_-10px_rgba(255,46,76,0.55)] hover:shadow-[0_16px_34px_-10px_rgba(255,46,76,0.72)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[168px] flex flex-col justify-between"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-14 -right-12 w-48 h-48 rounded-full bg-white/12"
          />
          <div className="relative z-10 w-13 h-13 rounded-2xl bg-white/25 backdrop-blur-sm flex items-center justify-center group-hover:scale-105 transition-transform duration-200">
            <Settings className="w-6 h-6 text-white" strokeWidth={2.2} />
          </div>
          <div className="relative z-10 mt-6">
            <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-tight text-white">
              Account Settings
            </h2>
            <p className="text-sm text-white/90 font-medium mt-1">
              Update Account Settings
            </p>
          </div>
        </button>
      </div>

      {/* Charts & Analytics Hub Card (Bar, Pie/Donut, Line Progress) */}
      <button
        type="button"
        onClick={() => onNavigate('charts')}
        className="mt-4 sm:mt-5 w-full group relative overflow-hidden rounded-2xl p-5 sm:p-6 text-left text-white bg-gradient-to-r from-[#2563eb] via-[#3d5af1] to-[#0ea5e9] shadow-[0_12px_28px_-12px_rgba(37,99,235,0.52)] hover:shadow-[0_16px_34px_-12px_rgba(37,99,235,0.72)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 -right-12 w-52 h-52 rounded-full bg-white/12"
        />
        <div className="relative z-10 flex items-center gap-4">
          <div className="w-13 h-13 rounded-2xl bg-white/25 backdrop-blur-sm flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform duration-200">
            <BarChart3 className="w-6 h-6 text-white" strokeWidth={2.2} />
          </div>
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight leading-tight text-white">
              Charts &amp; Analytics
            </h2>
            <p className="text-xs sm:text-sm text-white/90 font-medium mt-0.5">
              Bar Chart, Pie Chart &amp; Line Trend — Class select karke live result graphs dekhein
            </p>
          </div>
        </div>
        <div className="relative z-10 flex flex-wrap items-center gap-2 shrink-0">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/20 backdrop-blur-xs text-xs font-bold text-white">
            <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
            Bar
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/20 backdrop-blur-xs text-xs font-bold text-white">
            <PieChart className="w-3.5 h-3.5" aria-hidden="true" />
            Pie
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/20 backdrop-blur-xs text-xs font-bold text-white">
            <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
            Line
          </span>
        </div>
      </button>

      {/* Clean White About Result Studio Section with Black Text */}
      <section
        aria-labelledby="about-result-studio-dashboard"
        className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 text-black shadow-xs"
      >
        <h2
          id="about-result-studio-dashboard"
          className="text-base sm:text-lg font-extrabold tracking-tight text-black mb-1.5"
        >
          About Result Studio
        </h2>
        <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
          <strong className="text-black">Result Studio</strong> is an{' '}
          <strong className="text-black">Online Result Maker Studio</strong> and{' '}
          <strong className="text-black">Result Card Management Portal</strong> helping schools, academies, and teachers create academic result cards and class marksheets fast. Manage subjects and monthly test rounds, scan handwritten registers directly into marksheets, calculate automatic grades and class positions, and print clean A4 landscape Monthly Student Personal Report cards or PDFs anytime.
        </p>
      </section>
    </div>
  );
}
