import {
  AlertTriangle,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  FileText,
  Settings,
  ShieldCheck,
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
  | 'saved'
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
        classes:
          'border-rose-500/80 bg-gradient-to-r from-[#4a101d] via-[#2b0912] to-[#17060a] shadow-[0_0_26px_-6px_rgba(244,63,94,0.6)]',
        iconBox: 'border-rose-400/35 bg-rose-500/20 text-rose-200 shadow-[0_0_18px_-4px_rgba(244,63,94,0.65)]',
        badge: 'border-rose-400/40 bg-rose-500/15 text-rose-100',
        bar: 'bg-gradient-to-r from-rose-500 to-red-400',
        label: 'text-rose-300',
        title: deactivated ? 'Account Deactivated' : 'Account Expired',
        subtitle: deactivated
          ? 'Aapka account Admin ne temporarily band kar diya hai.'
          : 'Aapka account expire ho chuka hai — renew karne ke liye Admin se rabta karein.',
        Icon: AlertTriangle,
      }
    : isUnlimited
      ? {
          classes:
            'border-teal-400/75 bg-gradient-to-r from-[#0a363f] via-[#07242c] to-[#081720] shadow-[0_0_26px_-6px_rgba(45,212,191,0.48)]',
          iconBox: 'border-teal-300/35 bg-teal-400/15 text-teal-100 shadow-[0_0_18px_-4px_rgba(45,212,191,0.6)]',
          badge: 'border-teal-300/35 bg-teal-400/15 text-teal-50',
          bar: 'bg-gradient-to-r from-emerald-400 to-cyan-400',
          label: 'text-teal-300',
          title: 'Unlimited / Lifetime Access',
          subtitle: 'Aapke account par koi expiry date limit nahi hai.',
          Icon: ShieldCheck,
        }
      : isCritical
        ? {
            classes:
              'border-red-400/80 bg-gradient-to-r from-[#4b1218] via-[#2b0b10] to-[#1a0709] shadow-[0_0_26px_-6px_rgba(248,113,113,0.58)]',
            iconBox: 'border-red-300/35 bg-red-500/20 text-red-100 shadow-[0_0_18px_-4px_rgba(248,113,113,0.65)]',
            badge: 'border-red-300/40 bg-red-500/15 text-red-50',
            bar: 'bg-gradient-to-r from-red-500 to-orange-400',
            label: 'text-red-300',
            title: `Valid Until ${formattedExpiryDate}`,
            subtitle: 'Aakhri din hain — service band hone se pehle Admin se renew karwayein.',
            Icon: AlertTriangle,
          }
        : isWarning
          ? {
              classes:
                'border-amber-400/80 bg-gradient-to-r from-[#4c2e0c] via-[#2b1a07] to-[#191005] shadow-[0_0_26px_-6px_rgba(251,191,36,0.52)]',
              iconBox: 'border-amber-300/35 bg-amber-400/20 text-amber-100 shadow-[0_0_18px_-4px_rgba(251,191,36,0.6)]',
              badge: 'border-amber-300/40 bg-amber-400/15 text-amber-50',
              bar: 'bg-gradient-to-r from-amber-400 to-orange-400',
              label: 'text-amber-300',
              title: `Valid Until ${formattedExpiryDate}`,
              subtitle: 'Aapka account jald expire hone wala hai — renew karwa lein.',
              Icon: CalendarClock,
            }
          : {
              classes:
                'border-emerald-400/75 bg-gradient-to-r from-[#0d3c25] via-[#09271a] to-[#081918] shadow-[0_0_26px_-6px_rgba(52,211,153,0.5)]',
              iconBox: 'border-emerald-300/35 bg-emerald-400/15 text-emerald-100 shadow-[0_0_18px_-4px_rgba(52,211,153,0.6)]',
              badge: 'border-emerald-300/35 bg-emerald-400/15 text-emerald-50',
              bar: 'bg-gradient-to-r from-emerald-400 to-teal-300',
              label: 'text-emerald-300',
              title: `Valid Until ${formattedExpiryDate}`,
              subtitle: 'Aapka account is date tak mukammal active rahega.',
              Icon: CalendarClock,
            };

  const StatusIcon = validityTheme.Icon;

  return (
    <div className="max-w-5xl mx-auto py-3 sm:py-6 px-1">
      {/* Subtle dark header matching neon theme */}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
            Result Studio
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
            {schoolConfig.schoolName} ·{' '}
            {isPrincipal ? 'Principal Control Panel' : 'Class Teacher Panel'}
          </p>
        </div>
      </div>

      {/* Dark Neon-Bordered Account Validity Date Box */}
      <div
        className={`relative overflow-hidden rounded-2xl border p-4 sm:p-5 mb-5 text-white transition-all duration-200 ${validityTheme.classes}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`w-12 h-12 rounded-2xl border backdrop-blur-sm flex items-center justify-center shrink-0 ${validityTheme.iconBox}`}
            >
              <StatusIcon className="w-6 h-6" strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <p className={`text-[10px] font-bold uppercase tracking-widest ${validityTheme.label}`}>
                Account Validity Date
              </p>
              <h2 className="text-lg sm:text-xl font-extrabold tracking-tight leading-tight text-white mt-0.5">
                {validityTheme.title}
              </h2>
              <p className="text-xs text-white/65 mt-0.5">{validityTheme.subtitle}</p>
            </div>
          </div>

          <div
            className={`border rounded-xl px-4 py-2 text-center shrink-0 min-w-[92px] ${validityTheme.badge}`}
          >
            <p className="font-mono-num text-2xl sm:text-[28px] font-extrabold leading-none text-white">
              {isUnlimited ? '∞' : isExpired ? 0 : remainingDays}
            </p>
            <p className="text-[10px] font-bold uppercase tracking-wider text-white/75 mt-1">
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
          <div className="mt-3.5 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-medium text-white/70">
              <span>Plan Duration: {totalPlanDays} Days</span>
              <span className="font-mono-num">{progressPct}% remaining</span>
            </div>
            <div className="h-1.5 w-full bg-white/10 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${validityTheme.bar}`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Exact 2x3 Dark Neon-Bordered Glass Card Grid matching reference image */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
        {/* Card 1: Generate Result — Method 1 (Electric Blue) */}
        <button
          type="button"
          onClick={() => onNavigate('method1')}
          className="group relative overflow-hidden rounded-2xl border border-[#4f8cff]/85 bg-gradient-to-br from-[#17284f] via-[#0e1a36] to-[#0a1224] p-6 text-left text-white shadow-[0_0_24px_-6px_rgba(79,140,255,0.55)] hover:shadow-[0_0_34px_-4px_rgba(79,140,255,0.8)] hover:border-[#6da1ff] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[168px] flex flex-col justify-between"
        >
          <div className="w-13 h-13 rounded-2xl border border-blue-300/25 bg-blue-400/15 backdrop-blur-sm flex items-center justify-center shadow-[0_0_20px_-4px_rgba(79,140,255,0.55)] group-hover:scale-105 transition-transform duration-200">
            <FileText className="w-6 h-6 text-white" strokeWidth={2.2} />
          </div>
          <div className="mt-6">
            <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-tight text-white">
              Generate Result
            </h2>
            <p className="text-sm text-white/65 font-medium mt-1">Method 1</p>
          </div>
        </button>

        {/* Card 2: Generate Result — AI Register Scanner (Neon Emerald Green) */}
        <button
          type="button"
          onClick={() => onNavigate('method2')}
          className="group relative overflow-hidden rounded-2xl border border-[#22ee7a]/85 bg-gradient-to-br from-[#0e3f27] via-[#092718] to-[#061810] p-6 text-left text-white shadow-[0_0_24px_-6px_rgba(34,238,122,0.5)] hover:shadow-[0_0_34px_-4px_rgba(34,238,122,0.78)] hover:border-[#4dff99] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[168px] flex flex-col justify-between"
        >
          <div className="w-13 h-13 rounded-2xl border border-emerald-300/25 bg-emerald-400/15 backdrop-blur-sm flex items-center justify-center shadow-[0_0_20px_-4px_rgba(34,238,122,0.55)] group-hover:scale-105 transition-transform duration-200">
            <FileText className="w-6 h-6 text-white" strokeWidth={2.2} />
          </div>
          <div className="mt-6">
            <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-tight text-white">
              Generate Result
            </h2>
            <p className="text-sm text-white/65 font-medium mt-1">
              Method 2 (AI Register Scanner)
            </p>
          </div>
        </button>

        {/* Card 3: Saved Results (Warm Amber / Gold) */}
        <button
          type="button"
          onClick={() => onNavigate('saved')}
          className="group relative overflow-hidden rounded-2xl border border-[#f5a623]/85 bg-gradient-to-br from-[#4f2f0d] via-[#311c08] to-[#190f04] p-6 text-left text-white shadow-[0_0_24px_-6px_rgba(245,166,35,0.52)] hover:shadow-[0_0_34px_-4px_rgba(245,166,35,0.78)] hover:border-[#ffc157] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[168px] flex flex-col justify-between"
        >
          <div className="w-13 h-13 rounded-2xl border border-amber-300/25 bg-amber-400/15 backdrop-blur-sm flex items-center justify-center shadow-[0_0_20px_-4px_rgba(245,166,35,0.55)] group-hover:scale-105 transition-transform duration-200">
            <ClipboardList className="w-6 h-6 text-white" strokeWidth={2.2} />
          </div>
          <div className="mt-6 flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-tight text-white">
                Saved Results
              </h2>
              <p className="text-sm text-white/65 font-medium mt-1">
                Edit / Print Results
              </p>
            </div>
            <span className="font-mono-num text-5xl sm:text-[54px] font-extrabold leading-none tracking-tight text-white">
              {totalSavedResults}
            </span>
          </div>
        </button>

        {/* Card 4: Sub Users (Electric Purple / Violet) */}
        <button
          type="button"
          onClick={() => onNavigate('subusers')}
          className="group relative overflow-hidden rounded-2xl border border-[#a855f7]/85 bg-gradient-to-br from-[#34165e] via-[#1f0d3b] to-[#110722] p-6 text-left text-white shadow-[0_0_24px_-6px_rgba(168,85,247,0.55)] hover:shadow-[0_0_34px_-4px_rgba(168,85,247,0.82)] hover:border-[#c084fc] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[168px] flex flex-col justify-between"
        >
          <div className="w-13 h-13 rounded-2xl border border-purple-300/25 bg-purple-400/15 backdrop-blur-sm flex items-center justify-center shadow-[0_0_20px_-4px_rgba(168,85,247,0.6)] group-hover:scale-105 transition-transform duration-200">
            <Users className="w-6 h-6 text-white" strokeWidth={2.2} />
          </div>
          <div className="mt-6 flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-tight text-white">
                Sub Users
              </h2>
              <p className="text-sm text-white/65 font-medium mt-1">
                {isPrincipal ? 'Create Subusers Accounts' : 'View Staff Access'}
              </p>
            </div>
            <span className="font-mono-num text-5xl sm:text-[54px] font-extrabold leading-none tracking-tight text-white">
              {subUsersCount}
            </span>
          </div>
        </button>

        {/* Card 5: Account Activities (Neon Cyan / Teal) */}
        <button
          type="button"
          onClick={() => onNavigate('activities')}
          className="group relative overflow-hidden rounded-2xl border border-[#22d3ee]/85 bg-gradient-to-br from-[#0d3f4a] via-[#08262e] to-[#05151a] p-6 text-left text-white shadow-[0_0_24px_-6px_rgba(34,211,238,0.5)] hover:shadow-[0_0_34px_-4px_rgba(34,211,238,0.78)] hover:border-[#67e8f9] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[168px] flex flex-col justify-between"
        >
          <div className="w-13 h-13 rounded-2xl border border-cyan-300/25 bg-cyan-400/15 backdrop-blur-sm flex items-center justify-center shadow-[0_0_20px_-4px_rgba(34,211,238,0.55)] group-hover:scale-105 transition-transform duration-200">
            <ClipboardCheck className="w-6 h-6 text-white" strokeWidth={2.2} />
          </div>
          <div className="mt-6">
            <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-tight text-white">
              Account Activities
            </h2>
            <p className="text-sm text-white/65 font-medium mt-1">
              Check Account Activities
            </p>
          </div>
        </button>

        {/* Card 6: Account Settings (Neon Coral / Crimson Red) */}
        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="group relative overflow-hidden rounded-2xl border border-[#ff4d6d]/85 bg-gradient-to-br from-[#4d1320] via-[#2f0c14] to-[#1a060a] p-6 text-left text-white shadow-[0_0_24px_-6px_rgba(255,77,109,0.55)] hover:shadow-[0_0_34px_-4px_rgba(255,77,109,0.82)] hover:border-[#ff758f] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[168px] flex flex-col justify-between"
        >
          <div className="w-13 h-13 rounded-2xl border border-rose-300/25 bg-rose-400/15 backdrop-blur-sm flex items-center justify-center shadow-[0_0_20px_-4px_rgba(255,77,109,0.55)] group-hover:scale-105 transition-transform duration-200">
            <Settings className="w-6 h-6 text-white" strokeWidth={2.2} />
          </div>
          <div className="mt-6">
            <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-tight text-white">
              Account Settings
            </h2>
            <p className="text-sm text-white/65 font-medium mt-1">
              Update Account Settings
            </p>
          </div>
        </button>
      </div>

      {/* About Result Studio SEO & Overview Section */}
      <section
        aria-labelledby="about-result-studio-dashboard"
        className="mt-6 rounded-2xl border border-slate-700/60 bg-slate-900/70 p-5 sm:p-6 text-slate-300"
      >
        <h2
          id="about-result-studio-dashboard"
          className="text-base sm:text-lg font-extrabold tracking-tight text-white mb-1.5"
        >
          About Result Studio
        </h2>
        <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
          <strong className="text-white">Result Studio</strong> helps schools, academies, and teachers create academic result cards and class marksheets fast. Manage subjects and monthly test rounds, scan handwritten registers directly into marksheets, calculate automatic grades and class positions, and print clean A4 landscape Monthly Student Personal Report cards or PDFs anytime.
        </p>
      </section>
    </div>
  );
}
