import {
  ClipboardCheck,
  ClipboardList,
  FileText,
  ScanLine,
  Settings,
  UserCog,
} from 'lucide-react';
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

  return (
    <div className="max-w-5xl mx-auto py-4 sm:py-8 px-1">
      {/* Subtle heading line matching clean bright dashboard */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
            Dashboard
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            {schoolConfig.schoolName} ·{' '}
            {isPrincipal ? 'Principal Control Panel' : 'Class Teacher Panel'}
          </p>
        </div>
      </div>

      {/* Exact 2x3 Vibrant Gradient Card Grid matching user's dashboard screenshot */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
        {/* Card 1: Generate Result — Method 1 (Blue -> Indigo) */}
        <button
          type="button"
          onClick={() => onNavigate('method1')}
          className="group relative overflow-hidden rounded-2xl p-6 sm:p-7 text-left text-white shadow-[0_10px_28px_-10px_rgba(61,90,241,0.55)] hover:shadow-[0_14px_34px_-10px_rgba(61,90,241,0.7)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[172px] sm:min-h-[188px] flex flex-col justify-between"
          style={{
            background: 'linear-gradient(135deg, #4b8bff 0%, #3d5af1 54%, #4a1dff 100%)',
          }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-12 w-48 h-48 rounded-full bg-white/10 group-hover:scale-110 transition-transform duration-300"
          />
          <div className="relative z-10 w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center shadow-inner">
            <FileText className="w-7 h-7 text-white" strokeWidth={2.2} />
          </div>
          <div className="relative z-10 mt-6">
            <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-tight">
              Generate Result
            </h2>
            <p className="text-sm sm:text-[15px] text-white/90 font-medium mt-1">
              Method 1
            </p>
          </div>
        </button>

        {/* Card 2: Generate Result - AI Register Scanner (Lime -> Green) */}
        <button
          type="button"
          onClick={() => onNavigate('method2')}
          className="group relative overflow-hidden rounded-2xl p-6 sm:p-7 text-left text-white shadow-[0_10px_28px_-10px_rgba(22,191,58,0.55)] hover:shadow-[0_14px_34px_-10px_rgba(22,191,58,0.7)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[172px] sm:min-h-[188px] flex flex-col justify-between"
          style={{
            background: 'linear-gradient(135deg, #7be84b 0%, #39d24a 52%, #08b93a 100%)',
          }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-12 w-48 h-48 rounded-full bg-white/10 group-hover:scale-110 transition-transform duration-300"
          />
          <div className="relative z-10 w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center shadow-inner">
            <ScanLine className="w-7 h-7 text-white" strokeWidth={2.2} />
          </div>
          <div className="relative z-10 mt-6">
            <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-tight">
              Generate Result - AI Register Scanner
            </h2>
            <p className="text-sm sm:text-[15px] text-white/90 font-medium mt-1">
              Scan Register Photo &amp; Auto-Extract Marks
            </p>
          </div>
        </button>

        {/* Card 3: Saved Results (Amber -> Orange) with large counter */}
        <button
          type="button"
          onClick={() => onNavigate('saved')}
          className="group relative overflow-hidden rounded-2xl p-6 sm:p-7 text-left text-white shadow-[0_10px_28px_-10px_rgba(255,140,0,0.55)] hover:shadow-[0_14px_34px_-10px_rgba(255,140,0,0.7)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[172px] sm:min-h-[188px] flex flex-col justify-between"
          style={{
            background: 'linear-gradient(135deg, #ffd100 0%, #ff9d00 56%, #ff7a00 100%)',
          }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-12 w-48 h-48 rounded-full bg-white/12 group-hover:scale-110 transition-transform duration-300"
          />
          <div className="relative z-10 w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center shadow-inner">
            <ClipboardList className="w-7 h-7 text-white" strokeWidth={2.2} />
          </div>
          <div className="relative z-10 mt-6 flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-tight">
                Saved Results
              </h2>
              <p className="text-sm sm:text-[15px] text-white/90 font-medium mt-1">
                Edit / Print Results
              </p>
            </div>
            <span className="font-mono-num text-5xl sm:text-[56px] font-extrabold leading-none tracking-tight">
              {totalSavedResults}
            </span>
          </div>
        </button>

        {/* Card 4: Sub Users (Purple -> Deep Violet) with large counter */}
        <button
          type="button"
          onClick={() => onNavigate('subusers')}
          className="group relative overflow-hidden rounded-2xl p-6 sm:p-7 text-left text-white shadow-[0_10px_28px_-10px_rgba(139,0,255,0.55)] hover:shadow-[0_14px_34px_-10px_rgba(139,0,255,0.7)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[172px] sm:min-h-[188px] flex flex-col justify-between"
          style={{
            background: 'linear-gradient(135deg, #b633ff 0%, #8b00ff 56%, #6500d6 100%)',
          }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-0 bottom-0 w-1/2 bg-gradient-to-bl from-white/15 to-transparent pointer-events-none"
          />
          <div className="relative z-10 w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center shadow-inner">
            <UserCog className="w-7 h-7 text-white" strokeWidth={2.2} />
          </div>
          <div className="relative z-10 mt-6 flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-tight">
                Sub Users
              </h2>
              <p className="text-sm sm:text-[15px] text-white/90 font-medium mt-1">
                {isPrincipal ? 'Create Subusers Accounts' : 'View Staff Access'}
              </p>
            </div>
            <span className="font-mono-num text-5xl sm:text-[56px] font-extrabold leading-none tracking-tight">
              {subUsersCount}
            </span>
          </div>
        </button>

        {/* Card 5: Account Activities (Mint Teal -> Deep Blue) */}
        <button
          type="button"
          onClick={() => onNavigate('activities')}
          className="group relative overflow-hidden rounded-2xl p-6 sm:p-7 text-left text-white shadow-[0_10px_28px_-10px_rgba(0,168,150,0.55)] hover:shadow-[0_14px_34px_-10px_rgba(0,168,150,0.7)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[172px] sm:min-h-[188px] flex flex-col justify-between"
          style={{
            background: 'linear-gradient(135deg, #00e0a4 0%, #00a896 48%, #10499c 100%)',
          }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-12 w-48 h-48 rounded-full bg-white/10 group-hover:scale-110 transition-transform duration-300"
          />
          <div className="relative z-10 w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center shadow-inner">
            <ClipboardCheck className="w-7 h-7 text-white" strokeWidth={2.2} />
          </div>
          <div className="relative z-10 mt-6">
            <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-tight">
              Account Activities
            </h2>
            <p className="text-sm sm:text-[15px] text-white/90 font-medium mt-1">
              Check Account Activities
            </p>
          </div>
        </button>

        {/* Card 6: Account Settings (Coral -> Red) */}
        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="group relative overflow-hidden rounded-2xl p-6 sm:p-7 text-left text-white shadow-[0_10px_28px_-10px_rgba(235,30,30,0.55)] hover:shadow-[0_14px_34px_-10px_rgba(235,30,30,0.7)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 min-h-[172px] sm:min-h-[188px] flex flex-col justify-between"
          style={{
            background: 'linear-gradient(135deg, #ff6b6b 0%, #ff2e2e 56%, #e60000 100%)',
          }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-0 bottom-0 w-1/2 bg-gradient-to-bl from-white/15 to-transparent"
          />
          <div className="relative z-10 w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center shadow-inner">
            <Settings className="w-7 h-7 text-white" strokeWidth={2.2} />
          </div>
          <div className="relative z-10 mt-6">
            <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-tight">
              Account Settings
            </h2>
            <p className="text-sm sm:text-[15px] text-white/90 font-medium mt-1">
              Update Account Settings
            </p>
          </div>
        </button>
      </div>
    </div>
  );
}
