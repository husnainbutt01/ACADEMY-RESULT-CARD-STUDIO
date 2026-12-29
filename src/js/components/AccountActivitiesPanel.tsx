import {
  ArchiveRestore,
  ArrowLeft,
  BookOpen,
  Check,
  ClipboardCheck,
  Clock,
  Cloud,
  FileSpreadsheet,
  Printer,
  RotateCcw,
  Settings,
  Trash2,
  UserCog,
  WifiOff,
} from './Icons';
import { useEffect, useMemo, useState } from 'react';
import {
  ADMIN_VAULT_EXTRA_DAYS,
  DELETED_BACKUP_RETENTION_DAYS,
  SCHOOL_TRASH_RETENTION_DAYS,
  getSchoolTrashStatus,
  restoreDeletedBackup,
  subscribeAuditLogs,
  subscribeSchoolTrashBin,
  timestampToMillis,
} from '../services/schoolService';
import type {
  ActivityCategory,
  ActivityItem,
  AuditLogEntry,
  DeletedBackupEntityType,
  DeletedBackupRecord,
  StaffUser,
} from '../types/school';

interface AccountActivitiesPanelProps {
  activities: ActivityItem[];
  staffUser?: StaffUser;
  canUseFirestore?: boolean;
  onBackToDashboard: () => void;
  onClearActivities: () => void;
  onTrashRestored?: (message: string) => void;
}

const CATEGORY_META: Record<
  ActivityCategory,
  { label: string; colorClass: string; Icon: typeof ClipboardCheck }
> = {
  marks: { label: 'Marks', colorClass: 'rs-bg-blue-50 rs-text-blue-700', Icon: FileSpreadsheet },
  result: { label: 'Result / Print', colorClass: 'rs-bg-amber-50 rs-text-amber-700', Icon: Printer },
  class: { label: 'Classes', colorClass: 'rs-bg-emerald-50 rs-text-emerald-700', Icon: BookOpen },
  user: { label: 'Sub Users', colorClass: 'rs-bg-purple-50 rs-text-purple-700', Icon: UserCog },
  settings: { label: 'Settings', colorClass: 'rs-bg-rose-50 rs-text-rose-700', Icon: Settings },
  offline: { label: 'Offline / Sync', colorClass: 'rs-bg-cyan-50 rs-text-cyan-800', Icon: WifiOff },
};

const TRASH_BADGE: Record<DeletedBackupEntityType, { label: string; cls: string }> = {
  student: { label: 'Student', cls: 'rs-bg-blue-50 rs-text-blue-700 rs-border-blue-200' },
  class: { label: 'Class', cls: 'rs-bg-indigo-50 rs-text-indigo-700 rs-border-indigo-200' },
  invite: { label: 'Teacher Invite', cls: 'rs-bg-amber-50 rs-text-amber-800 rs-border-amber-200' },
  user: { label: 'Account', cls: 'rs-bg-purple-50 rs-text-purple-700 rs-border-purple-200' },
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
  staffUser,
  canUseFirestore = true,
  onBackToDashboard,
  onClearActivities,
  onTrashRestored,
}: AccountActivitiesPanelProps) {
  const [section, setSection] = useState<'log' | 'trash'>('log');
  const [filter, setFilter] = useState<'all' | ActivityCategory>('all');
  const [cloudLogs, setCloudLogs] = useState<AuditLogEntry[]>([]);
  const [cloudLogError, setCloudLogError] = useState<string | null>(null);
  const [trashItems, setTrashItems] = useState<DeletedBackupRecord[]>([]);
  const [trashError, setTrashError] = useState<string | null>(null);
  const [trashMsg, setTrashMsg] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  useEffect(() => {
    if (!staffUser?.uid || !canUseFirestore) {
      setCloudLogs([]);
      return;
    }
    const unsub = subscribeAuditLogs(
      staffUser,
      (logs) => {
        setCloudLogs(logs);
        setCloudLogError(null);
      },
      (err) => {
        setCloudLogError(err instanceof Error ? err.message : 'Cloud audit log load nahi ho saka.');
      }
    );
    return () => {
      unsub();
    };
  }, [staffUser, canUseFirestore]);

  useEffect(() => {
    if (!staffUser?.uid) return;
    const unsub = subscribeSchoolTrashBin(
      staffUser,
      (records) => {
        setTrashItems(records);
        setTrashError(null);
      },
      (err) => {
        setTrashError(
          err instanceof Error ? err.message : 'Trash bin load nahi ho saka.'
        );
      }
    );
    return () => {
      unsub();
    };
  }, [staffUser]);

  const usingCloudAudit = cloudLogs.length > 0 && canUseFirestore;

  const displayItems = useMemo(() => {
    if (usingCloudAudit) {
      return cloudLogs.map((log) => {
        const ms = timestampToMillis(log.createdAt);
        return {
          id: log.id,
          category: log.category,
          title: log.action,
          detail: log.detail,
          actor: log.actorName || log.actorEmail || 'Staff',
          actorRole: log.actorRole,
          timestamp: ms ? new Date(ms).toISOString() : '',
          offline: false,
          isCloud: true,
        };
      });
    }
    return activities.map((a) => ({
      ...a,
      actorRole: undefined as undefined | 'principal' | 'teacher' | 'pending',
      isCloud: false,
    }));
  }, [usingCloudAudit, cloudLogs, activities]);

  const filtered = useMemo(() => {
    if (filter === 'all') return displayItems;
    return displayItems.filter((a) => a.category === filter);
  }, [displayItems, filter]);

  const handleRestoreItem = async (record: DeletedBackupRecord) => {
    if (!staffUser?.uid || restoringId) return;
    setTrashError(null);
    setTrashMsg(null);
    setRestoringId(record.id);
    try {
      const res = await restoreDeletedBackup(record, {
        keepInAdminVault: true,
        restoredByUid: staffUser.uid,
      });
      setTrashItems((prev) => prev.filter((item) => item.id !== record.id));
      setTrashMsg(res.message);
      if (onTrashRestored) onTrashRestored(res.message);
    } catch (err) {
      setTrashError(err instanceof Error ? err.message : 'Restore fail ho gaya.');
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <div className="activity-panel__box">
      {/* Vibrant Teal-Blue Header Banner matching Dashboard Card 5 */}
      <div className="activity-panel__box--2 grad-activities">
        <div
          aria-hidden="true"
          className="activity-panel__box--3"
        />
        <div className="activity-panel__box--4">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="activity-panel__btn"
          >
            <ArrowLeft className="activity-panel__icon" />
            Dashboard
          </button>
          <div>
            <h2 className="activity-panel__heading">
              Account Activities &amp; Trash Bin
            </h2>
            <p className="activity-panel__text">
              Activity history dekhein ya ghalti se delete hua data {SCHOOL_TRASH_RETENTION_DAYS} din ke andar wapas restore karein.
            </p>
          </div>
        </div>

        {section === 'log' && !usingCloudAudit && activities.length > 0 && (
          <button
            type="button"
            onClick={onClearActivities}
            className="activity-panel__btn--2"
          >
            <Trash2 className="activity-panel__icon--2" />
            Clear Log
          </button>
        )}
      </div>

      {/* Main Switcher: Activity Log | Trash Bin (7-Day Recycle Bin) */}
      <div className="activity-panel__box--5">
        <button
          type="button"
          onClick={() => setSection('log')}
          className={`rs-inline-flex rs-items-center rs-gap-2 rs-px-4 rs-py-2 rs-text-xs rs-font-bold rs-rounded-xl rs-transition-colors ${
            section === 'log'
              ? 'rs-bg-slate-900 rs-text-white rs-shadow-sm'
              : 'rs-text-slate-600 rs-h-bg-slate-100'
          }`}
        >
          <ClipboardCheck className="activity-panel__icon" />
          Activity Log ({displayItems.length})
        </button>
        <button
          type="button"
          onClick={() => setSection('trash')}
          className={`rs-inline-flex rs-items-center rs-gap-2 rs-px-4 rs-py-2 rs-text-xs rs-font-bold rs-rounded-xl rs-transition-colors ${
            section === 'trash'
              ? 'rs-bg-rose-600 rs-text-white rs-shadow-sm'
              : 'rs-text-slate-700 rs-h-bg-rose-50 rs-h-text-rose-700'
          }`}
        >
          <ArchiveRestore className="activity-panel__icon" />
          Trash Bin ({trashItems.length})
          <span
            className={`rs-px-1_5 rs-py-0_5 rs-rounded rs-text-10px font-mono-num ${
              section === 'trash' ? 'rs-bg-white-20 rs-text-white' : 'rs-bg-rose-100 rs-text-rose-700'
            }`}
          >
            {SCHOOL_TRASH_RETENTION_DAYS}d
          </span>
        </button>
      </div>

      {section === 'log' ? (
        <>
          {/* Category Filters */}
          <div className="activity-panel__box--6">
            {(['all', 'marks', 'result', 'class', 'user', 'settings', 'offline'] as const).map(
              (cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFilter(cat)}
                  className={`rs-px-3 rs-py-1_5 rs-rounded-lg rs-text-xs rs-font-semibold rs-transition-colors ${
                    filter === cat
                      ? 'rs-bg-slate-900 rs-text-white'
                      : 'rs-bg-white rs-text-slate-600 rs-border rs-border-slate-200 rs-h-bg-slate-50'
                  }`}
                >
                  {cat === 'all' ? 'All Activities' : CATEGORY_META[cat].label}
                </button>
              )
            )}
          </div>

          <div className="activity-panel__box--7">
            <div className="activity-panel__box--8">
              <Cloud className={`rs-w-4 rs-h-4 ${usingCloudAudit ? 'rs-text-emerald-600' : 'rs-text-slate-400'}`} />
              <span>
                {usingCloudAudit
                  ? staffUser?.role === 'principal'
                    ? 'Cloud Audit Log active — tamām teachers aur principal ki tabdeeliyan (delete nahi ki ja saktin).'
                    : 'Cloud Audit Log active — aap ki apni tabdeeliyan yahan mehfooz hain.'
                  : 'Device Activity Log — cloud sync online hone par tamam users ka record show hoga.'}
              </span>
            </div>
            {cloudLogError && (
              <span className="activity-panel__label">{cloudLogError}</span>
            )}
          </div>

          {/* Activity Timeline */}
          <div className="activity-panel__box--9">
            {filtered.length === 0 ? (
              <div className="activity-panel__box--10">
                <ClipboardCheck className="activity-panel__icon--3" />
                <p className="activity-panel__text--2">Abhi koi activity record nahi</p>
                <p className="activity-panel__text--3">
                  Jab aap marks save, print, PDF export, ya class add karenge to woh yahan record ho jayega.
                </p>
              </div>
            ) : (
              filtered.map((item) => {
                const meta = CATEGORY_META[item.category] || CATEGORY_META.marks;
                const Icon = meta.Icon;
                const roleLabel =
                  item.actorRole === 'principal'
                    ? 'Principal'
                    : item.actorRole === 'teacher'
                      ? 'Teacher'
                      : null;
                return (
                  <div
                    key={item.id}
                    className="activity-panel__box--11"
                  >
                    <div className="activity-panel__box--12">
                      <div
                        className={`rs-w-10 rs-h-10 rs-rounded-xl rs-flex rs-items-center rs-justify-center rs-shrink-0 ${meta.colorClass}`}
                      >
                        <Icon className="activity-panel__icon--4" />
                      </div>
                      <div className="activity-panel__box--13">
                        <div className="activity-panel__box--6">
                          <p className="activity-panel__text--4">{item.title}</p>
                          {roleLabel && (
                            <span
                              className={`rs-px-1_5 rs-py-0_5 rs-text-10px rs-font-bold rs-rounded ${
                                item.actorRole === 'principal'
                                  ? 'rs-bg-slate-900 rs-text-white'
                                  : 'rs-bg-blue-50 rs-text-blue-700 rs-border rs-border-blue-200'
                              }`}
                            >
                              {roleLabel}
                            </span>
                          )}
                          {item.offline && (
                            <span className="activity-panel__label--2">
                              Offline
                            </span>
                          )}
                        </div>
                        <p className="activity-panel__text--5">{item.detail}</p>
                        <p className="activity-panel__text--6">By {item.actor}</p>
                      </div>
                    </div>
                    <span className="activity-panel__label--3 font-mono-num">
                      {item.timestamp ? formatTime(item.timestamp) : 'Just now'}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </>
      ) : (
        /* 7-Day School Trash Bin / Recycle Bin */
        <div className="activity-panel__box--14">
          <div className="activity-panel__box--15">
            <Clock className="activity-panel__icon--5" />
            <div className="activity-panel__box--16">
              <p className="activity-panel__text--7">
                {SCHOOL_TRASH_RETENTION_DAYS}-Day Recycle Bin (Total {DELETED_BACKUP_RETENTION_DAYS}-Day Protection)
              </p>
              <p>
                Delete kiya gaya data yahan <strong>{SCHOOL_TRASH_RETENTION_DAYS} din</strong> tak
                restore ho sakta hai. {SCHOOL_TRASH_RETENTION_DAYS} din ke baad woh yahan se hat
                kar mazeed <strong>{ADMIN_VAULT_EXTRA_DAYS} din</strong> Website Owner Admin Panel
                mein mehfooz rehta hai (kul <strong>{DELETED_BACKUP_RETENTION_DAYS} din</strong>).
              </p>
            </div>
          </div>

          {trashError && (
            <div
              role="alert"
              className="activity-panel__box--17"
            >
              {trashError}
            </div>
          )}

          {trashMsg && (
            <div className="activity-panel__box--18">
              <Check className="activity-panel__icon--6" />
              {trashMsg}
            </div>
          )}

          <div className="activity-panel__box--19">
            {trashItems.length === 0 ? (
              <div className="activity-panel__box--20">
                <ArchiveRestore className="activity-panel__icon--7" />
                <p className="activity-panel__text--8">Trash Bin khaali hai</p>
                <p className="activity-panel__text--9">
                  Agar ghalti se koi student ya poori class delete ho jaye, to woh {SCHOOL_TRASH_RETENTION_DAYS} din tak yahan restore ke liye show hogi.
                </p>
              </div>
            ) : (
              <div className="activity-panel__box--21">
                <table className="activity-panel__table">
                  <thead>
                    <tr className="activity-panel__row">
                      <th className="activity-panel__th">Deleted Item</th>
                      <th className="activity-panel__th--2">Deleted By</th>
                      <th className="activity-panel__th--2">Trash Timer ({SCHOOL_TRASH_RETENTION_DAYS}d)</th>
                      <th className="activity-panel__th--3">Action</th>
                    </tr>
                  </thead>
                  <tbody className="activity-panel__tbody">
                    {trashItems.map((rec) => {
                      const badge = TRASH_BADGE[rec.entityType] || TRASH_BADGE.student;
                      const status = getSchoolTrashStatus(rec);
                      const isBusy = restoringId === rec.id;
                      return (
                        <tr key={rec.id} className="activity-panel__row--2">
                          <td className="activity-panel__th">
                            <div className="activity-panel__box--6">
                              <span
                                className={`rs-text-10px rs-font-bold rs-px-2 rs-py-0_5 rs-rounded-md rs-border rs-shrink-0 ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                              <span className="activity-panel__label--4">{rec.label}</span>
                            </div>
                          </td>
                          <td className="activity-panel__td font-mono-num">
                            {rec.deletedByEmail}
                          </td>
                          <td className="activity-panel__th--2">
                            <span className="activity-panel__label--5 font-mono-num">
                              <Clock className="activity-panel__icon--8" />
                              {status.schoolLabel}
                            </span>
                          </td>
                          <td className="activity-panel__th--3">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRestoreItem(rec)}
                              className="activity-panel__btn--3"
                            >
                              <RotateCcw className="activity-panel__icon--2" />
                              {isBusy ? 'Restoring...' : 'Restore'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
