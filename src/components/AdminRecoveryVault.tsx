import {
  ArchiveRestore,
  Check,
  Clock,
  Download,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PRIMARY_DATABASE_ID, normalizeDatabaseId } from '../firebase';
import {
  ADMIN_VAULT_EXTRA_DAYS,
  DELETED_BACKUP_RETENTION_DAYS,
  SCHOOL_TRASH_RETENTION_DAYS,
  buildAllAcademiesBackupPayload,
  fetchDeletedBackups,
  getBackupRemainingText,
  getSchoolTrashStatus,
  permanentlyDeleteBackup,
  purgeExpiredDeletedBackups,
  restoreAllAcademiesFromBackup,
  restoreDeletedBackup,
} from '../services/schoolService';
import type {
  DeletedBackupEntityType,
  DeletedBackupRecord,
  SchoolClass,
  SchoolConfig,
  StaffUser,
  StudentRecord,
} from '../types/school';
import {
  decryptAllAcademiesBackup,
  encryptAllAcademiesBackup,
  triggerJsonDownload,
} from '../utils/backupCrypto';

interface AdminRecoveryVaultProps {
  currentUser: StaffUser;
  allUsers: StaffUser[];
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  onDataRestored?: () => Promise<void>;
}

type VaultTab = 'trash' | 'master';
type EntityFilter = 'all' | DeletedBackupEntityType;

const ENTITY_BADGE: Record<DeletedBackupEntityType, { label: string; cls: string }> = {
  student: { label: 'Student', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  class: { label: 'Class', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  invite: { label: 'Invite', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  user: { label: 'Account', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
};

export function AdminRecoveryVault({
  currentUser,
  allUsers,
  schoolConfig,
  classes,
  studentsByClass,
  onDataRestored,
}: AdminRecoveryVaultProps) {
  const [tab, setTab] = useState<VaultTab>('trash');
  const [items, setItems] = useState<DeletedBackupRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState<EntityFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmPurgeId, setConfirmPurgeId] = useState<string | null>(null);
  const [purgingExpired, setPurgingExpired] = useState(false);

  // Master all-academies AES-256 backup state
  const [passphrase, setPassphrase] = useState('');
  const [exportingAll, setExportingAll] = useState(false);
  const [restoringAll, setRestoringAll] = useState(false);
  const restoreFileRef = useRef<HTMLInputElement | null>(null);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const flash = (text: string) => {
    setErr(null);
    setMsg(text);
    window.setTimeout(() => setMsg(null), 5000);
  };

  const loadVault = async () => {
    setLoading(true);
    setErr(null);
    try {
      const list = await fetchDeletedBackups();
      setItems(list);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Deleted backup vault load nahi ho saka.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadVault();
  }, []);

  const expiredCount = useMemo(
    () => items.filter((r) => getBackupRemainingText(r.expiresAt).expired).length,
    [items]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (entityFilter !== 'all' && item.entityType !== entityFilter) return false;
      if (!q) return true;
      return (
        (item.academyName || '').toLowerCase().includes(q) ||
        item.label.toLowerCase().includes(q) ||
        item.deletedByEmail.toLowerCase().includes(q) ||
        item.principalId.toLowerCase().includes(q)
      );
    });
  }, [entityFilter, items, search]);

  const handleRestore = async (record: DeletedBackupRecord) => {
    setErr(null);
    setBusyId(record.id);
    try {
      const res = await restoreDeletedBackup(record);
      setItems((prev) => prev.filter((x) => x.id !== record.id));
      flash(res.message);
      if (onDataRestored) await onDataRestored();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Restore fail ho gaya.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePermanentDelete = async (id: string) => {
    setErr(null);
    setBusyId(id);
    try {
      await permanentlyDeleteBackup(id);
      setConfirmPurgeId(null);
      setItems((prev) => prev.filter((x) => x.id !== id));
      flash('Item permanently delete ho gaya.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Delete fail ho gaya.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePurgeExpired = async () => {
    setErr(null);
    setPurgingExpired(true);
    try {
      const count = await purgeExpiredDeletedBackups(items);
      await loadVault();
      flash(`${count} expired (>${DELETED_BACKUP_RETENTION_DAYS} days) backup record(s) clean ho gaye.`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Cleanup fail ho gaya.');
    } finally {
      setPurgingExpired(false);
    }
  };

  const handleExportAllAcademies = async () => {
    setErr(null);
    if (passphrase.trim().length < 6) {
      setErr('Pehle kam az kam 6 characters ka backup passphrase likhein.');
      return;
    }
    setExportingAll(true);
    try {
      const payload = await buildAllAcademiesBackupPayload(allUsers, {
        uid: currentUser.uid,
        schoolConfig,
        classes,
        studentsByClass,
      });
      const encrypted = await encryptAllAcademiesBackup(payload, passphrase);
      const dateTag = new Date().toISOString().slice(0, 10);
      triggerJsonDownload(encrypted, `all_academies_encrypted_backup_${dateTag}.json`);
      flash(
        `${payload.academyCount} academies ka AES-256 encrypted backup file download ho gaya!`
      );
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Master backup export fail ho gaya.');
    } finally {
      setExportingAll(false);
    }
  };

  const handleRestoreAllFile = async (file: File) => {
    setErr(null);
    if (passphrase.trim().length < 6) {
      setErr('Restore karne se pehle wahi backup passphrase darj karein (min 6 chars).');
      return;
    }
    setRestoringAll(true);
    try {
      const raw = await file.text();
      const decrypted = await decryptAllAcademiesBackup(raw, passphrase);
      const res = await restoreAllAcademiesFromBackup(decrypted);
      flash(
        `Restore complete: ${res.academiesRestored} academies, ${res.classesRestored} classes, ${res.studentsRestored} students, ${res.invitesRestored} invites.`
      );
      if (onDataRestored) await onDataRestored();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Master backup restore fail ho gaya.');
    } finally {
      setRestoringAll(false);
      if (restoreFileRef.current) restoreFileRef.current.value = '';
    }
  };

  const principalCount = useMemo(
    () => allUsers.filter((u) => u.role === 'principal').length,
    [allUsers]
  );

  return (
    <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-sm">
      {/* Header */}
      <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
            <ArchiveRestore className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
              All Academies Backup &amp; {DELETED_BACKUP_RETENTION_DAYS}-Day Recovery Vault
            </h2>
            <p className="text-xs text-slate-500">
              Deleted data pehle {SCHOOL_TRASH_RETENTION_DAYS} days school Trash Bin mein aur uske baad {ADMIN_VAULT_EXTRA_DAYS} days yahan Admin Panel mein mehfooz rehta hai (kul {DELETED_BACKUP_RETENTION_DAYS} days).
            </p>
          </div>
        </div>

        <div className="inline-flex p-1 bg-slate-100 rounded-xl text-xs font-bold">
          <button
            type="button"
            onClick={() => setTab('trash')}
            className={`px-3 py-1.5 rounded-lg transition-colors ${
              tab === 'trash' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            {DELETED_BACKUP_RETENTION_DAYS}-Day Recycle Bin ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('master')}
            className={`px-3 py-1.5 rounded-lg transition-colors ${
              tab === 'master' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            All Academies Backup
          </button>
        </div>
      </div>

      {/* Feedback */}
      {err && (
        <div className="mx-6 mt-4 p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700">
          {err}
        </div>
      )}
      {msg && (
        <div className="mx-6 mt-4 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-700 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          {msg}
        </div>
      )}

      {/* Tab 1: 15-Day Deleted Data Vault */}
      {tab === 'trash' && (
        <div className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search academy, roll no, name..."
                  className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-slate-900 w-56"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {(['all', 'student', 'class', 'invite', 'user'] as EntityFilter[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setEntityFilter(f)}
                    className={`px-2.5 py-1 text-[11px] font-bold rounded-lg capitalize transition-colors ${
                      entityFilter === f
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {f === 'all' ? 'All' : f}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {expiredCount > 0 && (
                <button
                  type="button"
                  disabled={purgingExpired}
                  onClick={handlePurgeExpired}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-xl disabled:opacity-60"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {purgingExpired ? 'Cleaning...' : `Purge Expired (${expiredCount})`}
                </button>
              )}
              <button
                type="button"
                disabled={loading}
                onClick={loadVault}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
          </div>

          {loading ? (
            <div className="py-10 text-center text-xs font-semibold text-slate-500">
              Loading {DELETED_BACKUP_RETENTION_DAYS}-day deleted backups...
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-10 text-center border border-dashed border-slate-200 rounded-2xl space-y-1">
              <ArchiveRestore className="w-7 h-7 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-slate-700">No deleted backups found</p>
              <p className="text-[11px] text-slate-500">
                Jab koi school student, class, invite, ya account delete karega, wo {SCHOOL_TRASH_RETENTION_DAYS} days school Trash Bin + {ADMIN_VAULT_EXTRA_DAYS} days Admin Vault ({DELETED_BACKUP_RETENTION_DAYS} days total) ke liye yahan show hoga.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                    <th className="py-2.5 px-4">Type &amp; Deleted Item</th>
                    <th className="py-2.5 px-3">Academy / Shard</th>
                    <th className="py-2.5 px-3">Deleted By</th>
                    <th className="py-2.5 px-3">Stage &amp; {DELETED_BACKUP_RETENTION_DAYS}-Day Timer</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredItems.map((rec) => {
                    const badge = ENTITY_BADGE[rec.entityType];
                    const rem = getBackupRemainingText(rec.expiresAt);
                    const trashStatus = getSchoolTrashStatus(rec);
                    const isBusy = busyId === rec.id;
                    const shardLabel =
                      normalizeDatabaseId(rec.databaseId) === PRIMARY_DATABASE_ID
                        ? 'Primary DB'
                        : normalizeDatabaseId(rec.databaseId);

                    return (
                      <tr key={rec.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md border shrink-0 ${badge.cls}`}
                            >
                              {badge.label}
                            </span>
                            <span className="font-bold text-slate-900">{rec.label}</span>
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <p className="font-semibold text-slate-800">
                            {rec.academyName || 'Academy'}
                          </p>
                          <p className="text-[10px] font-mono-num text-slate-500">{shardLabel}</p>
                        </td>
                        <td className="py-3 px-3">
                          <p className="text-[11px] font-mono-num text-slate-600">
                            {rec.deletedByEmail}
                          </p>
                        </td>
                        <td className="py-3 px-3 space-y-1">
                          <div>
                            {trashStatus.stage === 'restored' ? (
                              <span className="inline-block px-2 py-0.5 text-[10px] font-bold rounded-md bg-blue-50 text-blue-700 border border-blue-200">
                                Restored by School
                              </span>
                            ) : trashStatus.stage === 'school-trash' ? (
                              <span className="inline-block px-2 py-0.5 text-[10px] font-bold rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                                School Trash ({trashStatus.schoolLabel})
                              </span>
                            ) : trashStatus.stage === 'admin-vault' ? (
                              <span className="inline-block px-2 py-0.5 text-[10px] font-bold rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                                Admin Vault Only
                              </span>
                            ) : (
                              <span className="inline-block px-2 py-0.5 text-[10px] font-bold rounded-md bg-red-50 text-red-700 border border-red-200">
                                Expired
                              </span>
                            )}
                          </div>
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-mono-num font-bold ${
                              rem.expired ? 'text-red-700' : 'text-slate-600'
                            }`}
                          >
                            <Clock className="w-3 h-3" />
                            Admin: {rem.label}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRestore(rec)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg disabled:opacity-50"
                            >
                              <RotateCcw className="w-3 h-3" />
                              {isBusy ? '...' : 'Restore'}
                            </button>
                            {confirmPurgeId === rec.id ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handlePermanentDelete(rec.id)}
                                className="px-2 py-1 text-[11px] font-bold text-white bg-red-600 rounded-lg disabled:opacity-50"
                              >
                                Confirm
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmPurgeId(rec.id)}
                                title="Delete permanently"
                                className="p-1.5 text-slate-400 hover:text-red-700 rounded-lg disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: All Academies Master Encrypted Backup */}
      {tab === 'master' && (
        <div className="p-6 space-y-4">
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-700 leading-relaxed">
                <p className="font-extrabold text-slate-900">
                  Full Multi-Academy Encrypted Snapshot ({Math.max(1, principalCount)} Academies)
                </p>
                <p className="mt-0.5">
                  Tamam schools ke configs, classes, students, aur teacher invites ko ek single{' '}
                  <strong>AES-256-GCM encrypted JSON</strong> file mein download ya restore karein. Passphrase safe rakhein.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_auto] gap-2.5 items-end pt-1">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Encryption Passphrase (min 6 chars)
                </label>
                <input
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="Enter strong backup password"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-slate-900"
                />
              </div>

              <button
                type="button"
                disabled={exportingAll || restoringAll}
                onClick={handleExportAllAcademies}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5" />
                {exportingAll ? 'Exporting...' : 'Download All Academies'}
              </button>

              <button
                type="button"
                disabled={exportingAll || restoringAll}
                onClick={() => restoreFileRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5" />
                {restoringAll ? 'Restoring...' : 'Restore All (.json)'}
              </button>
              <input
                ref={restoreFileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleRestoreAllFile(file);
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
