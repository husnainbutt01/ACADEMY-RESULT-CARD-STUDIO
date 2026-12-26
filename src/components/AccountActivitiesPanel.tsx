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
} from 'lucide-react';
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
  marks: { label: 'Marks', colorClass: 'bg-blue-50 text-blue-700', Icon: FileSpreadsheet },
  result: { label: 'Result / Print', colorClass: 'bg-amber-50 text-amber-700', Icon: Printer },
  class: { label: 'Classes', colorClass: 'bg-emerald-50 text-emerald-700', Icon: BookOpen },
  user: { label: 'Sub Users', colorClass: 'bg-purple-50 text-purple-700', Icon: UserCog },
  settings: { label: 'Settings', colorClass: 'bg-rose-50 text-rose-700', Icon: Settings },
  offline: { label: 'Offline / Sync', colorClass: 'bg-cyan-50 text-cyan-800', Icon: WifiOff },
};

const TRASH_BADGE: Record<DeletedBackupEntityType, { label: string; cls: string }> = {
  student: { label: 'Student', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  class: { label: 'Class', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  invite: { label: 'Teacher Invite', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  user: { label: 'Account', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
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
              Account Activities &amp; Trash Bin
            </h2>
            <p className="text-xs sm:text-sm text-white/90">
              Activity history dekhein ya ghalti se delete hua data {SCHOOL_TRASH_RETENTION_DAYS} din ke andar wapas restore karein.
            </p>
          </div>
        </div>

        {section === 'log' && !usingCloudAudit && activities.length > 0 && (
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

      {/* Main Switcher: Activity Log | Trash Bin (7-Day Recycle Bin) */}
      <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-2xl p-1.5 w-fit shadow-xs">
        <button
          type="button"
          onClick={() => setSection('log')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-xl transition-colors ${
            section === 'log'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <ClipboardCheck className="w-4 h-4" />
          Activity Log ({displayItems.length})
        </button>
        <button
          type="button"
          onClick={() => setSection('trash')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-xl transition-colors ${
            section === 'trash'
              ? 'bg-rose-600 text-white shadow-sm'
              : 'text-slate-700 hover:bg-rose-50 hover:text-rose-700'
          }`}
        >
          <ArchiveRestore className="w-4 h-4" />
          Trash Bin ({trashItems.length})
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-mono-num ${
              section === 'trash' ? 'bg-white/20 text-white' : 'bg-rose-100 text-rose-700'
            }`}
          >
            {SCHOOL_TRASH_RETENTION_DAYS}d
          </span>
        </button>
      </div>

      {section === 'log' ? (
        <>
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

          {/* Cloud Audit Log Info Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="inline-flex items-center gap-2 text-slate-600">
              <Cloud className={`w-4 h-4 ${usingCloudAudit ? 'text-emerald-600' : 'text-slate-400'}`} />
              <span>
                {usingCloudAudit
                  ? staffUser?.role === 'principal'
                    ? 'Cloud Audit Log active — tamām teachers aur principal ki tabdeeliyan (delete nahi ki ja saktin).'
                    : 'Cloud Audit Log active — aap ki apni tabdeeliyan yahan mehfooz hain.'
                  : 'Device Activity Log — cloud sync online hone par tamam users ka record show hoga.'}
              </span>
            </div>
            {cloudLogError && (
              <span className="text-[11px] font-semibold text-amber-700">{cloudLogError}</span>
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
                const roleLabel =
                  item.actorRole === 'principal'
                    ? 'Principal'
                    : item.actorRole === 'teacher'
                      ? 'Teacher'
                      : null;
                return (
                  <div
                    key={item.id}
                    className="p-4 sm:px-6 flex items-start justify-between gap-4 hover:bg-slate-50/60"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${meta.colorClass}`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-slate-900">{item.title}</p>
                          {roleLabel && (
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${
                                item.actorRole === 'principal'
                                  ? 'bg-slate-900 text-white'
                                  : 'bg-blue-50 text-blue-700 border border-blue-200'
                              }`}
                            >
                              {roleLabel}
                            </span>
                          )}
                          {item.offline && (
                            <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-amber-100 text-amber-800">
                              Offline
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-700 mt-0.5 break-words">{item.detail}</p>
                        <p className="text-[11px] text-slate-400 mt-1">By {item.actor}</p>
                      </div>
                    </div>
                    <span className="text-[11px] font-mono-num text-slate-500 whitespace-nowrap shrink-0">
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
        <div className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-950 flex items-start gap-3">
            <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold">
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
              className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700"
            >
              {trashError}
            </div>
          )}

          {trashMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-700 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              {trashMsg}
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            {trashItems.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <ArchiveRestore className="w-10 h-10 text-slate-300 mx-auto" />
                <p className="text-sm font-bold text-slate-800">Trash Bin khaali hai</p>
                <p className="text-xs text-slate-500">
                  Agar ghalti se koi student ya poori class delete ho jaye, to woh {SCHOOL_TRASH_RETENTION_DAYS} din tak yahan restore ke liye show hogi.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                      <th className="py-3 px-4">Deleted Item</th>
                      <th className="py-3 px-3">Deleted By</th>
                      <th className="py-3 px-3">Trash Timer ({SCHOOL_TRASH_RETENTION_DAYS}d)</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {trashItems.map((rec) => {
                      const badge = TRASH_BADGE[rec.entityType] || TRASH_BADGE.student;
                      const status = getSchoolTrashStatus(rec);
                      const isBusy = restoringId === rec.id;
                      return (
                        <tr key={rec.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-md border shrink-0 ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                              <span className="font-bold text-slate-900">{rec.label}</span>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-[11px] font-mono-num text-slate-600">
                            {rec.deletedByEmail}
                          </td>
                          <td className="py-3 px-3">
                            <span className="inline-flex items-center gap-1 text-[11px] font-mono-num font-bold text-emerald-700">
                              <Clock className="w-3 h-3" />
                              {status.schoolLabel}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRestoreItem(rec)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-xl transition-colors disabled:opacity-50"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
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
