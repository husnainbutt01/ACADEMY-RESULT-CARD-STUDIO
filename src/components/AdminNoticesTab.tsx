import {
  Bell,
  CalendarClock,
  Globe,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Send,
  Trash2,
  User,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { timestampToMillis } from '../services/schoolService';
import type {
  AdminNoticeRecord,
  AdminNoticeSeverity,
  AdminNoticeTargetType,
  StaffUser,
} from '../types/school';

interface AdminNoticesTabProps {
  users: StaffUser[];
  notices: AdminNoticeRecord[];
  loading: boolean;
  preselectedTargetUid: string;
  onClearPreselectedTarget: () => void;
  onRefresh: () => void;
  onCreateNotice: (params: {
    targetType: AdminNoticeTargetType;
    targetUser?: StaffUser | null;
    title: string;
    message: string;
    severity: AdminNoticeSeverity;
    durationDays: number;
    allowDismiss: boolean;
  }) => Promise<void>;
  onToggleActive: (noticeId: string, active: boolean) => Promise<void>;
  onDelete: (noticeId: string) => Promise<void>;
}

const DURATION_PRESETS = [1, 3, 7, 15, 30];

export function AdminNoticesTab({
  users,
  notices,
  loading,
  preselectedTargetUid,
  onClearPreselectedTarget,
  onRefresh,
  onCreateNotice,
  onToggleActive,
  onDelete,
}: AdminNoticesTabProps) {
  const [targetType, setTargetType] = useState<AdminNoticeTargetType>(
    preselectedTargetUid ? 'user' : 'global'
  );
  const [targetUid, setTargetUid] = useState(preselectedTargetUid);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [severity, setSeverity] = useState<AdminNoticeSeverity>('info');
  const [durationDays, setDurationDays] = useState<number>(7);
  const [allowDismiss, setAllowDismiss] = useState(true);
  const [sending, setSending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (preselectedTargetUid) {
      setTargetType('user');
      setTargetUid(preselectedTargetUid);
    }
  }, [preselectedTargetUid]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!title.trim() || !message.trim()) {
      setFormError('Title aur message dono zaroori hain.');
      return;
    }
    const targetUser =
      targetType === 'user' ? users.find((u) => u.uid === targetUid) || null : null;
    if (targetType === 'user' && !targetUser) {
      setFormError('Specific user select karein.');
      return;
    }

    setSending(true);
    try {
      await onCreateNotice({
        targetType,
        targetUser,
        title: title.trim(),
        message: message.trim(),
        severity,
        durationDays: Math.max(1, Math.min(365, durationDays || 1)),
        allowDismiss,
      });
      setTitle('');
      setMessage('');
      onClearPreselectedTarget();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Notice send nahi ho saka.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Send Notice Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-sm space-y-5"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 text-[#3d5af1] flex items-center justify-center shrink-0">
            <Bell className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Send Live Notice (Global ya Specific User)
            </h2>
            <p className="text-xs text-slate-500">
              Puri website par ya kisi ek user ko din (days limit) set kar ke banner notice bhejein
            </p>
          </div>
        </div>

        {formError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700">
            {formError}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Target Scope */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700">Audience</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setTargetType('global');
                  onClearPreselectedTarget();
                }}
                className={`inline-flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-bold rounded-xl border transition-colors ${
                  targetType === 'global'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                Puri Website (Global)
              </button>
              <button
                type="button"
                onClick={() => setTargetType('user')}
                className={`inline-flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-bold rounded-xl border transition-colors ${
                  targetType === 'user'
                    ? 'bg-[#3d5af1] text-white border-[#3d5af1]'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <User className="w-3.5 h-3.5" />
                Specific User
              </button>
            </div>
          </div>

          {targetType === 'user' && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-2">
                Select User Account *
              </label>
              <select
                required
                value={targetUid}
                onChange={(e) => setTargetUid(e.target.value)}
                className="w-full px-3 py-2.5 text-xs font-semibold border border-slate-200 rounded-xl bg-white focus:outline-none focus:border-slate-900"
              >
                <option value="">-- User select karein --</option>
                {users.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.displayName || u.academyName || u.email} ({u.email}) — {u.role}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-slate-700 mb-1">Notice Title *</label>
            <input
              type="text"
              required
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Fee Reminder / System Maintenance Notice"
              className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Priority / Style</label>
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as AdminNoticeSeverity)}
              className="w-full px-3 py-2.5 text-xs font-bold border border-slate-200 rounded-xl bg-white focus:outline-none focus:border-slate-900"
            >
              <option value="info">Info (Blue Banner)</option>
              <option value="warning">Warning (Amber Banner)</option>
              <option value="urgent">Urgent (Red Alert Banner)</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">Notice Message *</label>
          <textarea
            required
            rows={3}
            maxLength={600}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Apna message yahan likhein jo users ko banner mein nazar aayega..."
            className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-slate-900"
          />
          <p className="text-[11px] text-slate-400 mt-1">{message.length} / 600 characters</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
              <CalendarClock className="w-3.5 h-3.5 text-[#3d5af1]" />
              Show for Days:
            </span>
            {DURATION_PRESETS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDurationDays(d)}
                className={`px-3 py-1.5 text-xs font-extrabold rounded-xl transition-all ${
                  durationDays === d
                    ? 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {d}d
              </button>
            ))}
            <input
              type="number"
              min={1}
              max={365}
              value={durationDays}
              onChange={(e) => setDurationDays(Math.max(1, Math.min(365, Number(e.target.value) || 1)))}
              className="w-20 px-2.5 py-1.5 text-xs font-mono-num font-bold border border-slate-200 rounded-lg"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={allowDismiss}
              onChange={(e) => setAllowDismiss(e.target.checked)}
              className="accent-violet-600"
            />
            User close/dismiss kar sake
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={sending}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-extrabold text-white bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 rounded-xl shadow-md transition-all whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {sending
              ? 'Sending...'
              : targetType === 'global'
                ? `Publish Global Notice (${durationDays}d)`
                : `Send User Notice (${durationDays}d)`}
          </button>
        </div>
      </form>

      {/* Active & Expired Notices History */}
      <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-sm">
        <div className="p-5 border-b border-slate-100 flex items-center justify-between gap-3">
          <h3 className="text-sm font-extrabold text-slate-900">
            Sent Notices History ({notices.length})
          </h3>
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-slate-100 hover:bg-slate-200 rounded-xl"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <div className="divide-y divide-slate-100 max-h-[480px] overflow-y-auto">
          {loading && notices.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">Loading notices...</div>
          ) : notices.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Abhi tak koi notice send nahi kiya gaya.
            </div>
          ) : (
            notices.map((n) => {
              const expMs = timestampToMillis(n.expiresAt);
              const isExpired = expMs !== null && expMs <= Date.now();
              const busy = busyId === n.id;
              return (
                <div
                  key={n.id}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-extrabold text-slate-900">{n.title}</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200">
                        {n.targetType === 'global'
                          ? 'Global Website'
                          : `User: ${n.targetName || n.targetEmail || 'User'}`}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
                          n.severity === 'urgent'
                            ? 'bg-red-100 text-red-800'
                            : n.severity === 'warning'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-blue-100 text-blue-800'
                        }`}
                      >
                        {n.severity}
                      </span>
                      {isExpired ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-600">
                          Expired
                        </span>
                      ) : !n.active ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                          Paused
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          Live
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 break-words">{n.message}</p>
                    <p className="text-[11px] text-slate-500">
                      Duration: <strong>{n.durationDays}d</strong> · Expires:{' '}
                      <span className="font-mono-num">
                        {expMs ? new Date(expMs).toLocaleDateString() : 'N/A'}
                      </span>{' '}
                      · {n.allowDismiss ? 'Dismissible' : 'Pinned'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isExpired && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusyId(n.id);
                          try {
                            await onToggleActive(n.id, !n.active);
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg disabled:opacity-50"
                      >
                        {n.active ? (
                          <>
                            <PauseCircle className="w-3.5 h-3.5" />
                            Pause
                          </>
                        ) : (
                          <>
                            <PlayCircle className="w-3.5 h-3.5" />
                            Resume
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusyId(n.id);
                        try {
                          await onDelete(n.id);
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="p-1.5 text-slate-400 hover:text-red-700 rounded-lg disabled:opacity-50"
                      title="Delete notice"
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
    </div>
  );
}
