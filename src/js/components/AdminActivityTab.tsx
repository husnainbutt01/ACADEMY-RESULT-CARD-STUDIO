import { Activity, Filter, RefreshCw, Search, UserCheck } from './Icons';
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
      return 'rs-bg-purple-50 rs-text-purple-800 rs-border-purple-200';
    case 'class':
      return 'rs-bg-amber-50 rs-text-amber-800 rs-border-amber-200';
    case 'marks':
      return 'rs-bg-blue-50 rs-text-blue-800 rs-border-blue-200';
    case 'result':
      return 'rs-bg-emerald-50 rs-text-emerald-800 rs-border-emerald-200';
    case 'settings':
      return 'rs-bg-slate-100 rs-text-slate-800 rs-border-slate-200';
    default:
      return 'rs-bg-orange-50 rs-text-orange-800 rs-border-orange-200';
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
    <div className="admin-activity__box">
      <div className="admin-activity__box--2">
        <div className="admin-activity__box--3">
          <div className="admin-activity__box--4">
            <div className="admin-activity__box--5">
              <Activity className="admin-activity__icon" />
            </div>
            <div>
              <h2 className="admin-activity__heading">
                All Users Activity Monitor ({filteredLogs.length})
              </h2>
              <p className="admin-activity__text">
                Har academy aur har user ki cloud activity — marks, classes, settings aur password changes
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="admin-activity__btn"
          >
            <RefreshCw className={`rs-w-3_5 rs-h-3_5 ${loading ? 'rs-animate-spin' : ''}`} />
            {loading ? 'Loading...' : 'Refresh Activity'}
          </button>
        </div>

        {failedShardCount > 0 && (
          <div className="admin-activity__box--6">
            {failedShardCount} academy shard(s) load nahi ho sake. Dobara refresh try karein.
          </div>
        )}

        <div className="admin-activity__box--7">
          <div className="admin-activity__box--8">
            <Search className="admin-activity__icon--2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search action, detail, academy, email..."
              className="admin-activity__input"
            />
          </div>

          <div className="admin-activity__box--8">
            <UserCheck className="admin-activity__icon--2" />
            <select
              value={activeFilterEmail}
              onChange={(e) => {
                onClearInitialFilter();
                setSelectedUserEmail(e.target.value);
              }}
              className="admin-activity__select"
            >
              <option value="">All Users &amp; Academies</option>
              {userOptions.map(([email, label]) => (
                <option key={email} value={email}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="admin-activity__box--9">
            <Filter className="admin-activity__icon--3" />
            {CATEGORY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setCategory(opt.value)}
                className={`rs-px-2_5 rs-py-1_5 rs-text-11px rs-font-bold rs-rounded-lg rs-whitespace-nowrap rs-shrink-0 rs-transition-colors ${
                  category === opt.value
                    ? 'rs-bg-slate-900 rs-text-white'
                    : 'rs-bg-slate-100 rs-text-slate-600 rs-h-bg-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="admin-activity__box--10">
        {loading && logs.length === 0 ? (
          <div className="admin-activity__box--11">
            Tamam academies ki activities load ho rahi hain...
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="admin-activity__box--12">
            Is filter par koi activity record nahi mila.
          </div>
        ) : (
          filteredLogs.map((log) => {
            const ms = timestampToMillis(log.createdAt);
            return (
              <div
                key={log.id}
                className="admin-activity__box--13"
              >
                <div className="admin-activity__box--14">
                  <div className="admin-activity__box--15">
                    <span
                      className={`rs-text-10px rs-font-bold rs-px-2 rs-py-0_5 rs-rounded rs-border rs-uppercase ${categoryBadgeClass(
                        log.category
                      )}`}
                    >
                      {log.category}
                    </span>
                    <span className="admin-activity__label">{log.action}</span>
                    <span className="admin-activity__label--2">
                      {log.academyName}
                    </span>
                  </div>
                  <p className="admin-activity__text--2">{log.detail}</p>
                  <p className="admin-activity__text--3">
                    By <strong className="admin-activity__strong">{log.actorName || log.actorEmail}</strong>{' '}
                    ({log.actorEmail}) · <span className="admin-activity__label--3">{log.actorRole}</span>
                  </p>
                </div>

                <div className="admin-activity__box--16 font-mono-num">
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
