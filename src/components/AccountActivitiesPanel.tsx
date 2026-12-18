import {
  ArrowLeft,
  BookOpen,
  ClipboardCheck,
  FileSpreadsheet,
  Printer,
  Settings,
  Trash2,
  UserCog,
  WifiOff,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ActivityCategory, ActivityItem } from '../types/school';

interface AccountActivitiesPanelProps {
  activities: ActivityItem[];
  onBackToDashboard: () => void;
  onClearActivities: () => void;
}

const CATEGORY_META: Record<
  ActivityCategory,
  { label: string; colorClass: string; Icon: typeof ClipboardCheck }
> = {
  marks: { label: 'Marks', colorClass: 'bg-blue-50 text-blue-700', Icon: FileSpreadsheet },
  result: { label: 'Result / Print', colorClass: 'bg-amber-50 text-amber-700', Icon: Printer },
  class: { label: 'Classes', colorClass: 'bg-emerald-50 text-emerald-700', Icon: BookOpen },
  user: { label: 'Sub Users', colorClass: 'bg-purple-50 text-purple-700', Icon: UserCog },
  settings: { label: 'Settings', colorClass: 'bg-rose-50 text-rose-700', Icon: Settings },
  offline: { label: 'Offline / Sync', colorClass: 'bg-cyan-50 text-cyan-800', Icon: WifiOff },
};

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function AccountActivitiesPanel({
  activities,
  onBackToDashboard,
  onClearActivities,
}: AccountActivitiesPanelProps) {
  const [filter, setFilter] = useState<'all' | ActivityCategory>('all');

  const filtered = useMemo(() => {
    if (filter === 'all') return activities;
    return activities.filter((a) => a.category === filter);
  }, [activities, filter]);

  return (
    <div className="space-y-6">
      {/* Vibrant Teal-Blue Header Banner matching Dashboard Card 5 */}
      <div className="grad-activities relative overflow-hidden rounded-2xl p-6 text-white shadow-[0_12px_30px_-12px_rgba(0,168,150,0.55)] flex flex-wrap items-center justify-between gap-4">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 w-52 h-52 rounded-full bg-white/12"
        />
        <div className="relative z-10 flex items-center gap-3.5">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-white/25 hover:bg-white/35 rounded-xl transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Dashboard
          </button>
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              Account Activities ({activities.length})
            </h2>
            <p className="text-xs sm:text-sm text-white/90">
              Har class update, marks save, print/PDF export, aur offline sync ki complete history.
            </p>
          </div>
        </div>

        {activities.length > 0 && (
          <button
            type="button"
            onClick={onClearActivities}
            className="relative z-10 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-white/20 hover:bg-white/30 rounded-xl transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Log
          </button>
        )}
      </div>

      {/* Category Filters */}
      <div className="flex flex-wrap items-center gap-2">
        {(['all', 'marks', 'result', 'class', 'user', 'settings', 'offline'] as const).map(
          (cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                filter === cat
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              {cat === 'all' ? 'All Activities' : CATEGORY_META[cat].label}
            </button>
          )
        )}
      </div>

      {/* Activity Timeline */}
      <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <ClipboardCheck className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <p className="text-sm font-semibold text-slate-800">Abhi koi activity record nahi</p>
            <p className="text-xs text-slate-500 mt-1">
              Jab aap marks save, print, PDF export, ya class add karenge to woh yahan record ho jayega.
            </p>
          </div>
        ) : (
          filtered.map((item) => {
            const meta = CATEGORY_META[item.category] || CATEGORY_META.marks;
            const Icon = meta.Icon;
            return (
              <div
                key={item.id}
                className="p-4 sm:px-6 flex items-start justify-between gap-4 hover:bg-slate-50/60"
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${meta.colorClass}`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-slate-900">{item.title}</p>
                      {item.offline && (
                        <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-amber-100 text-amber-800">
                          Offline
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5">{item.detail}</p>
                    <p className="text-[11px] text-slate-400 mt-1">By {item.actor}</p>
                  </div>
                </div>
                <span className="text-[11px] font-mono-num text-slate-500 whitespace-nowrap shrink-0">
                  {formatTime(item.timestamp)}
                </span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
