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
} from './Icons';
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
    <div className="admin-notices__box">
      <form
        onSubmit={handleSubmit}
        className="admin-notices__form"
      >
        <div className="admin-notices__box--2">
          <div className="admin-notices__box--3">
            <Bell className="admin-notices__icon" />
          </div>
          <div>
            <h2 className="admin-notices__heading">
              Send Live Notice (Global ya Specific User)
            </h2>
            <p className="admin-notices__text">
              Puri website par ya kisi ek user ko din (days limit) set kar ke banner notice bhejein
            </p>
          </div>
        </div>

        {formError && (
          <div className="admin-notices__box--4">
            {formError}
          </div>
        )}

        <div className="admin-notices__box--5">
          {/* Target Scope */}
          <div className="admin-notices__box--6">
            <label className="admin-notices__field-label">Audience</label>
            <div className="admin-notices__box--7">
              <button
                type="button"
                onClick={() => {
                  setTargetType('global');
                  onClearPreselectedTarget();
                }}
                className={`rs-inline-flex rs-items-center rs-justify-center rs-gap-2 rs-px-3 rs-py-2_5 rs-text-xs rs-font-bold rs-rounded-xl rs-border rs-transition-colors ${
                  targetType === 'global'
                    ? 'rs-bg-slate-900 rs-text-white rs-border-slate-900'
                    : 'rs-bg-slate-50 rs-text-slate-700 rs-border-slate-200 rs-h-bg-slate-100'
                }`}
              >
                <Globe className="admin-notices__icon--2" />
                Puri Website (Global)
              </button>
              <button
                type="button"
                onClick={() => setTargetType('user')}
                className={`rs-inline-flex rs-items-center rs-justify-center rs-gap-2 rs-px-3 rs-py-2_5 rs-text-xs rs-font-bold rs-rounded-xl rs-border rs-transition-colors ${
                  targetType === 'user'
                    ? 'rs-bg-3d5af1 rs-text-white rs-border-3d5af1'
                    : 'rs-bg-slate-50 rs-text-slate-700 rs-border-slate-200 rs-h-bg-slate-100'
                }`}
              >
                <User className="admin-notices__icon--2" />
                Specific User
              </button>
            </div>
          </div>

          {targetType === 'user' && (
            <div>
              <label className="admin-notices__field-label--2">
                Select User Account *
              </label>
              <select
                required
                value={targetUid}
                onChange={(e) => setTargetUid(e.target.value)}
                className="admin-notices__select"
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

        <div className="admin-notices__box--8">
          <div className="admin-notices__box--9">
            <label className="admin-notices__field-label--3">Notice Title *</label>
            <input
              type="text"
              required
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Fee Reminder / System Maintenance Notice"
              className="admin-notices__input"
            />
          </div>
          <div>
            <label className="admin-notices__field-label--3">Priority / Style</label>
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as AdminNoticeSeverity)}
              className="admin-notices__select--2"
            >
              <option value="info">Info (Blue Banner)</option>
              <option value="warning">Warning (Amber Banner)</option>
              <option value="urgent">Urgent (Red Alert Banner)</option>
            </select>
          </div>
        </div>

        <div>
          <label className="admin-notices__field-label--3">Notice Message *</label>
          <textarea
            required
            rows={3}
            maxLength={600}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Apna message yahan likhein jo users ko banner mein nazar aayega..."
            className="admin-notices__input"
          />
          <p className="admin-notices__text--2">{message.length} / 600 characters</p>
        </div>

        <div className="admin-notices__box--10">
          <div className="admin-notices__box--11">
            <span className="admin-notices__label">
              <CalendarClock className="admin-notices__icon--3" />
              Show for Days:
            </span>
            {DURATION_PRESETS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDurationDays(d)}
                className={`rs-px-3 rs-py-1_5 rs-text-xs rs-font-extrabold rs-rounded-xl rs-transition-all ${
                  durationDays === d
                    ? 'rs-bg-gradient-to-r rs-from-violet-600 rs-to-fuchsia-600 rs-text-white rs-shadow-sm'
                    : 'rs-bg-slate-100 rs-text-slate-700 rs-h-bg-slate-200'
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
              className="admin-notices__input--2 font-mono-num"
            />
          </div>

          <label className="admin-notices__field-label--4">
            <input
              type="checkbox"
              checked={allowDismiss}
              onChange={(e) => setAllowDismiss(e.target.checked)}
              className="admin-notices__input--3"
            />
            User close/dismiss kar sake
          </label>
        </div>

        <div className="admin-notices__box--12">
          <button
            type="submit"
            disabled={sending}
            className="admin-notices__btn"
          >
            <Send className="admin-notices__icon--2" />
            {sending
              ? 'Sending...'
              : targetType === 'global'
                ? `Publish Global Notice (${durationDays}d)`
                : `Send User Notice (${durationDays}d)`}
          </button>
        </div>
      </form>

      {/* Active & Expired Notices History */}
      <div className="admin-notices__box--13">
        <div className="admin-notices__box--14">
          <h3 className="admin-notices__subheading">
            Sent Notices History ({notices.length})
          </h3>
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="admin-notices__btn--2"
          >
            <RefreshCw className={`rs-w-3_5 rs-h-3_5 ${loading ? 'rs-animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <div className="admin-notices__box--15">
          {loading && notices.length === 0 ? (
            <div className="admin-notices__box--16">Loading notices...</div>
          ) : notices.length === 0 ? (
            <div className="admin-notices__box--16">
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
                  className="admin-notices__box--17"
                >
                  <div className="admin-notices__box--18">
                    <div className="admin-notices__box--11">
                      <span className="admin-notices__label--2">{n.title}</span>
                      <span className="admin-notices__label--3">
                        {n.targetType === 'global'
                          ? 'Global Website'
                          : `User: ${n.targetName || n.targetEmail || 'User'}`}
                      </span>
                      <span
                        className={`rs-text-10px rs-font-bold rs-px-2 rs-py-0_5 rs-rounded rs-uppercase ${
                          n.severity === 'urgent'
                            ? 'rs-bg-red-100 rs-text-red-800'
                            : n.severity === 'warning'
                              ? 'rs-bg-amber-100 rs-text-amber-800'
                              : 'rs-bg-blue-100 rs-text-blue-800'
                        }`}
                      >
                        {n.severity}
                      </span>
                      {isExpired ? (
                        <span className="admin-notices__label--4">
                          Expired
                        </span>
                      ) : !n.active ? (
                        <span className="admin-notices__label--5">
                          Paused
                        </span>
                      ) : (
                        <span className="admin-notices__label--6">
                          Live
                        </span>
                      )}
                    </div>
                    <p className="admin-notices__text--3">{n.message}</p>
                    <p className="admin-notices__text--4">
                      Duration: <strong>{n.durationDays}d</strong> · Expires:{' '}
                      <span className="font-mono-num">
                        {expMs ? new Date(expMs).toLocaleDateString() : 'N/A'}
                      </span>{' '}
                      · {n.allowDismiss ? 'Dismissible' : 'Pinned'}
                    </p>
                  </div>

                  <div className="admin-notices__box--19">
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
                        className="admin-notices__box--20"
                      >
                        {n.active ? (
                          <>
                            <PauseCircle className="admin-notices__icon--2" />
                            Pause
                          </>
                        ) : (
                          <>
                            <PlayCircle className="admin-notices__icon--2" />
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
                      className="admin-notices__btn--3"
                      title="Delete notice"
                    >
                      <Trash2 className="admin-notices__icon--2" />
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
