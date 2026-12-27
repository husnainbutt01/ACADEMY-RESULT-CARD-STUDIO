import { Activity, Filter, RefreshCw, Search, UserCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  timestampToMillis,
  type CrossAcademyAuditLogItem,
} from '../services/schoolService';
import type { ActivityCategory, StaffUser } from '../types/school';

interface AdminActivityTabProps {
  logs: CrossAcademyAuditLogItem[];
  users: StaffUser[];
  loading: boolean;
  failedShardCount: number;
  initialUserFilter: string;
  onClearInitialFilter: () => void;
  onRefresh: () => void;
}

const CATEGORY_OPTIONS: Array<{ value: 'all' | ActivityCategory; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'marks', label: 'Marks' },
  { value: 'result', label: 'Results' },
  { value: 'class', label: 'Classes' },
  { value: 'user', label: 'Users / Password' },
  { value: 'settings', label: 'Settings' },
  { value: 'offline', label: 'Offline' },
];

function categoryBadgeClass(cat: ActivityCategory): string {
  switch (cat) {
    case 'user':
      return 'bg-purple-50 text-purple-800 border-purple-200';
    case 'class':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'marks':
      return 'bg-blue-50 text-blue-800 border-blue-200';
    case 'result':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'settings':
      return 'bg-slate-100 text-slate-800 border-slate-200';
    default:
      return 'bg-orange-50 text-orange-800 border-orange-200';
  }
}

export function AdminActivityTab({
  logs,
  users,
  loading,
  failedShardCount,
  initialUserFilter,
  onClearInitialFilter,
  onRefresh,
}: AdminActivityTabProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'all' | ActivityCategory>('all');
  const [selectedUserEmail, setSelectedUserEmail] = useState(initialUserFilter);

  const activeFilterEmail = initialUserFilter || selectedUserEmail;

  const userOptions = useMemo(() => {
    const map = new Map<string, string>();
    users.forEach((u) => {
      if (u.email) {
        map.set(
          u.email.toLowerCase(),
          `${u.displayName || u.academyName || u.email} (${u.email})`
        );
      }
    });
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [users]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (category !== 'all' && log.category !== category) return false;
      if (activeFilterEmail && log.actorEmail.toLowerCase() !== activeFilterEmail.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        log.detail.toLowerCase().includes(q) ||
        log.actorName.toLowerCase().includes(q) ||
        log.actorEmail.toLowerCase().includes(q) ||
        log.academyName.toLowerCase().includes(q)
      );
    });
  }, [activeFilterEmail, category, logs, search]);

  return (
    <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-sm">
      <div className="p-5 border-b border-slate-100 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                All Users Activity Monitor ({filteredLogs.length})
              </h2>
              <p className="text-xs text-slate-500">
                Har academy aur har user ki cloud activity — marks, classes, settings aur password changes
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 rounded-xl shadow-sm transition-all whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Loading...' : 'Refresh Activity'}
          </button>
        </div>

        {failedShardCount > 0 && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs font-semibold text-amber-800">
            {failedShardCount} academy shard(s) load nahi ho sake. Dobara refresh try karein.
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search action, detail, academy, email..."
              className="w-full pl-8 pr-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-slate-900"
            />
          </div>

          <div className="relative">
            <UserCheck className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <select
              value={activeFilterEmail}
              onChange={(e) => {
                onClearInitialFilter();
                setSelectedUserEmail(e.target.value);
              }}
              className="w-full pl-8 pr-3 py-2 text-xs font-medium border border-slate-200 rounded-xl bg-white focus:outline-none focus:border-slate-900"
            >
              <option value="">All Users &amp; Academies</option>
              {userOptions.map(([email, label]) => (
                <option key={email} value={email}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            {CATEGORY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setCategory(opt.value)}
                className={`px-2.5 py-1.5 text-[11px] font-bold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                  category === opt.value
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
        {loading && logs.length === 0 ? (
          <div className="p-10 text-center text-xs font-semibold text-slate-500">
            Tamam academies ki activities load ho rahi hain...
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Is filter par koi activity record nahi mila.
          </div>
        ) : (
          filteredLogs.map((log) => {
            const ms = timestampToMillis(log.createdAt);
            return (
              <div
                key={log.id}
                className="px-5 py-3.5 hover:bg-slate-50/70 transition-colors flex flex-col sm:flex-row sm:items-start justify-between gap-2"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded border uppercase ${categoryBadgeClass(
                        log.category
                      )}`}
                    >
                      {log.category}
                    </span>
                    <span className="text-xs font-extrabold text-slate-900">{log.action}</span>
                    <span className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                      {log.academyName}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 break-words">{log.detail}</p>
                  <p className="text-[11px] text-slate-500">
                    By <strong className="text-slate-700">{log.actorName || log.actorEmail}</strong>{' '}
                    ({log.actorEmail}) · <span className="capitalize">{log.actorRole}</span>
                  </p>
                </div>

                <div className="text-[11px] font-mono-num text-slate-400 whitespace-nowrap shrink-0">
                  {ms ? new Date(ms).toLocaleString() : 'Just now'}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
