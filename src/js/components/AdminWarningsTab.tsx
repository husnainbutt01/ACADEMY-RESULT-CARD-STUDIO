import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from './Icons';
import { useMemo, useState } from 'react';
import { timestampToMillis } from '../services/schoolService';
import type { AdminWarningRecord, AdminWarningSeverity } from '../types/school';

interface AdminWarningsTabProps {
  warnings: AdminWarningRecord[];
  loading: boolean;
  onRefresh: () => void;
  onResolve: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const TYPE_LABELS: Record<string, string> = {
  password_change: 'Password Change',
  blocked_access: 'Blocked Login',
  delete_alert: 'Delete Alert',
  security_warning: 'Security',
  unauthorized_admin: 'Admin Access Try',
  system_warning: 'System',
};

function severityStyle(severity: AdminWarningSeverity): string {
  switch (severity) {
    case 'critical':
      return 'rs-bg-red-50 rs-text-red-800 rs-border-red-200';
    case 'warning':
      return 'rs-bg-amber-50 rs-text-amber-800 rs-border-amber-200';
    default:
      return 'rs-bg-blue-50 rs-text-blue-800 rs-border-blue-200';
  }
}

export function AdminWarningsTab({
  warnings,
  loading,
  onRefresh,
  onResolve,
  onDelete,
}: AdminWarningsTabProps) {
  const [onlyUnresolved, setOnlyUnresolved] = useState(false);
  const [severityFilter, setSeverityFilter] = useState<'all' | AdminWarningSeverity>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const unresolvedCount = useMemo(
    () => warnings.filter((w) => !w.resolved).length,
    [warnings]
  );

  const filtered = useMemo(() => {
    return warnings.filter((w) => {
      if (onlyUnresolved && w.resolved) return false;
      if (severityFilter !== 'all' && w.severity !== severityFilter) return false;
      return true;
    });
  }, [onlyUnresolved, severityFilter, warnings]);

  return (
    <div className="admin-warnings__box">
      <div className="admin-warnings__box--2">
        <div className="admin-warnings__box--3">
          <div className="admin-warnings__box--4">
            <div className="admin-warnings__box--5">
              <ShieldAlert className="admin-warnings__icon" />
            </div>
            <div>
              <h2 className="admin-warnings__heading">
                Security &amp; Suspicious Activity Warnings ({unresolvedCount} active)
              </h2>
              <p className="admin-warnings__text">
                Password change, class/account delete, blocked login attempt, aur unauthorized admin koshishon ke alerts
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="admin-warnings__btn"
          >
            <RefreshCw className={`rs-w-3_5 rs-h-3_5 ${loading ? 'rs-animate-spin' : ''}`} />
            {loading ? 'Loading...' : 'Refresh Warnings'}
          </button>
        </div>

        <div className="admin-warnings__box--6">
          <div className="admin-warnings__box--7">
            {([
              { id: 'all', label: 'All Severities', activeCls: 'rs-bg-indigo-600 rs-text-white rs-shadow-sm' },
              { id: 'critical', label: 'Critical', activeCls: 'rs-bg-red-600 rs-text-white rs-shadow-sm' },
              { id: 'warning', label: 'Warning', activeCls: 'rs-bg-amber-500 rs-text-white rs-shadow-sm' },
              { id: 'info', label: 'Info', activeCls: 'rs-bg-sky-600 rs-text-white rs-shadow-sm' },
            ] as const).map((sev) => (
              <button
                key={sev.id}
                type="button"
                onClick={() => setSeverityFilter(sev.id)}
                className={`rs-px-3 rs-py-1_5 rs-text-xs rs-font-extrabold rs-rounded-xl rs-transition-all rs-whitespace-nowrap rs-shrink-0 ${
                  severityFilter === sev.id
                    ? sev.activeCls
                    : 'rs-bg-slate-100 rs-text-slate-700 rs-h-bg-slate-200'
                }`}
              >
                {sev.label}
              </button>
            ))}
          </div>

          <label className="admin-warnings__field-label">
            <input
              type="checkbox"
              checked={onlyUnresolved}
              onChange={(e) => setOnlyUnresolved(e.target.checked)}
              className="admin-warnings__input"
            />
            Sirf Unresolved dikhayein
          </label>
        </div>
      </div>

      <div className="admin-warnings__box--8">
        {loading && warnings.length === 0 ? (
          <div className="admin-warnings__box--9">
            Warnings load ho rahi hain...
          </div>
        ) : filtered.length === 0 ? (
          <div className="admin-warnings__box--10">
            <CheckCircle2 className="admin-warnings__icon--2" />
            <p className="admin-warnings__text--2">
              Koi active warning nahi mili. Sab safe hai!
            </p>
          </div>
        ) : (
          filtered.map((w) => {
            const ms = timestampToMillis(w.createdAt);
            const busy = busyId === w.id;
            return (
              <div
                key={w.id}
                className={`rs-px-5 rs-py-4 rs-flex rs-flex-col rs-sm-flex-row rs-sm-items-start rs-justify-between rs-gap-3 rs-transition-colors ${
                  w.resolved ? 'rs-bg-slate-50-50 rs-opacity-75' : 'rs-bg-white'
                }`}
              >
                <div className="admin-warnings__box--11">
                  <div
                    className={`rs-w-8 rs-h-8 rs-rounded-xl rs-flex rs-items-center rs-justify-center rs-shrink-0 rs-mt-0_5 rs-border ${severityStyle(
                      w.severity
                    )}`}
                  >
                    {w.type === 'password_change' ? (
                      <KeyRound className="admin-warnings__icon" />
                    ) : (
                      <AlertTriangle className="admin-warnings__icon" />
                    )}
                  </div>
                  <div className="admin-warnings__box--12">
                    <div className="admin-warnings__box--13">
                      <span className="admin-warnings__label">{w.title}</span>
                      <span
                        className={`rs-text-10px rs-font-bold rs-px-2 rs-py-0_5 rs-rounded rs-border rs-uppercase ${severityStyle(
                          w.severity
                        )}`}
                      >
                        {w.severity}
                      </span>
                      <span className="admin-warnings__label--2">
                        {TYPE_LABELS[w.type] || w.type}
                      </span>
                      {w.resolved && (
                        <span className="admin-warnings__label--3">
                          Resolved
                        </span>
                      )}
                    </div>
                    <p className="admin-warnings__text--3">{w.detail}</p>
                    <p className="admin-warnings__text--4">
                      User: <strong className="admin-warnings__strong">{w.actorName || w.actorEmail}</strong>{' '}
                      ({w.actorEmail}){w.academyName ? ` · ${w.academyName}` : ''} ·{' '}
                      <span className="font-mono-num">
                        {ms ? new Date(ms).toLocaleString() : 'Just now'}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="admin-warnings__box--14">
                  {!w.resolved && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusyId(w.id);
                        try {
                          await onResolve(w.id);
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="admin-warnings__btn--2"
                    >
                      <CheckCircle2 className="admin-warnings__icon--3" />
                      Resolve
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusyId(w.id);
                      try {
                        await onDelete(w.id);
                      } finally {
                        setBusyId(null);
                      }
                    }}
                    className="admin-warnings__btn--3"
                    title="Delete warning"
                  >
                    <Trash2 className="admin-warnings__icon--3" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
