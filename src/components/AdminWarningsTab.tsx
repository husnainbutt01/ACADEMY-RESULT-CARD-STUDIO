import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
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
      return 'bg-red-50 text-red-800 border-red-200';
    case 'warning':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    default:
      return 'bg-blue-50 text-blue-800 border-blue-200';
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
    <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-sm">
      <div className="p-5 border-b border-slate-100 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Security &amp; Suspicious Activity Warnings ({unresolvedCount} active)
              </h2>
              <p className="text-xs text-slate-500">
                Password change, class/account delete, blocked login attempt, aur unauthorized admin koshishon ke alerts
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-amber-500 to-rose-600 hover:from-amber-400 hover:to-rose-500 rounded-xl shadow-sm transition-all whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Loading...' : 'Refresh Warnings'}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: 'all', label: 'All Severities', activeCls: 'bg-indigo-600 text-white shadow-sm' },
              { id: 'critical', label: 'Critical', activeCls: 'bg-red-600 text-white shadow-sm' },
              { id: 'warning', label: 'Warning', activeCls: 'bg-amber-500 text-white shadow-sm' },
              { id: 'info', label: 'Info', activeCls: 'bg-sky-600 text-white shadow-sm' },
            ] as const).map((sev) => (
              <button
                key={sev.id}
                type="button"
                onClick={() => setSeverityFilter(sev.id)}
                className={`px-3 py-1.5 text-xs font-extrabold rounded-xl transition-all whitespace-nowrap shrink-0 ${
                  severityFilter === sev.id
                    ? sev.activeCls
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {sev.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyUnresolved}
              onChange={(e) => setOnlyUnresolved(e.target.checked)}
              className="accent-slate-900"
            />
            Sirf Unresolved dikhayein
          </label>
        </div>
      </div>

      <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
        {loading && warnings.length === 0 ? (
          <div className="p-10 text-center text-xs font-semibold text-slate-500">
            Warnings load ho rahi hain...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
            <p className="text-xs font-semibold text-slate-600">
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
                className={`px-5 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 transition-colors ${
                  w.resolved ? 'bg-slate-50/50 opacity-75' : 'bg-white'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 border ${severityStyle(
                      w.severity
                    )}`}
                  >
                    {w.type === 'password_change' ? (
                      <KeyRound className="w-4 h-4" />
                    ) : (
                      <AlertTriangle className="w-4 h-4" />
                    )}
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-extrabold text-slate-900">{w.title}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded border uppercase ${severityStyle(
                          w.severity
                        )}`}
                      >
                        {w.severity}
                      </span>
                      <span className="text-[10px] font-semibold bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded">
                        {TYPE_LABELS[w.type] || w.type}
                      </span>
                      {w.resolved && (
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                          Resolved
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-700 break-words">{w.detail}</p>
                    <p className="text-[11px] text-slate-500">
                      User: <strong className="text-slate-700">{w.actorName || w.actorEmail}</strong>{' '}
                      ({w.actorEmail}){w.academyName ? ` · ${w.academyName}` : ''} ·{' '}
                      <span className="font-mono-num">
                        {ms ? new Date(ms).toLocaleString() : 'Just now'}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-start">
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
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 rounded-lg disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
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
                    className="p-1.5 text-slate-400 hover:text-red-700 rounded-lg disabled:opacity-50"
                    title="Delete warning"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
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
