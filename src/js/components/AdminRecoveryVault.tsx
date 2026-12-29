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
} from './Icons';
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
  student: { label: 'Student', cls: 'rs-bg-blue-50 rs-text-blue-700 rs-border-blue-200' },
  class: { label: 'Class', cls: 'rs-bg-indigo-50 rs-text-indigo-700 rs-border-indigo-200' },
  invite: { label: 'Invite', cls: 'rs-bg-amber-50 rs-text-amber-800 rs-border-amber-200' },
  user: { label: 'Account', cls: 'rs-bg-purple-50 rs-text-purple-700 rs-border-purple-200' },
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
    <div className="recovery-vault__box">
      {/* Header */}
      <div className="recovery-vault__box--2">
        <div className="recovery-vault__box--3">
          <div className="recovery-vault__box--4">
            <ArchiveRestore className="recovery-vault__icon" />
          </div>
          <div>
            <h2 className="recovery-vault__heading">
              All Academies Backup &amp; {DELETED_BACKUP_RETENTION_DAYS}-Day Recovery Vault
            </h2>
            <p className="recovery-vault__text">
              Deleted data pehle {SCHOOL_TRASH_RETENTION_DAYS} days school Trash Bin mein aur uske baad {ADMIN_VAULT_EXTRA_DAYS} days yahan Admin Panel mein mehfooz rehta hai (kul {DELETED_BACKUP_RETENTION_DAYS} days).
            </p>
          </div>
        </div>

        <div className="recovery-vault__box--5">
          <button
            type="button"
            onClick={() => setTab('trash')}
            className={`rs-px-3 rs-py-1_5 rs-rounded-lg rs-transition-colors ${
              tab === 'trash' ? 'rs-bg-white rs-text-slate-900 rs-shadow-sm' : 'rs-text-slate-600'
            }`}
          >
            {DELETED_BACKUP_RETENTION_DAYS}-Day Recycle Bin ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('master')}
            className={`rs-px-3 rs-py-1_5 rs-rounded-lg rs-transition-colors ${
              tab === 'master' ? 'rs-bg-white rs-text-slate-900 rs-shadow-sm' : 'rs-text-slate-600'
            }`}
          >
            All Academies Backup
          </button>
        </div>
      </div>

      {/* Feedback */}
      {err && (
        <div className="recovery-vault__box--6">
          {err}
        </div>
      )}
      {msg && (
        <div className="recovery-vault__box--7">
          <Check className="recovery-vault__icon--2" />
          {msg}
        </div>
      )}

      {/* Tab 1: 15-Day Deleted Data Vault */}
      {tab === 'trash' && (
        <div className="recovery-vault__box--8">
          <div className="recovery-vault__box--9">
            <div className="recovery-vault__box--10">
              <div className="recovery-vault__box--11">
                <Search className="recovery-vault__icon--3" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search academy, roll no, name..."
                  className="recovery-vault__input"
                />
              </div>
              <div className="recovery-vault__box--12">
                {(['all', 'student', 'class', 'invite', 'user'] as EntityFilter[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setEntityFilter(f)}
                    className={`rs-px-2_5 rs-py-1 rs-text-11px rs-font-bold rs-rounded-lg rs-capitalize rs-transition-colors ${
                      entityFilter === f
                        ? 'rs-bg-slate-900 rs-text-white'
                        : 'rs-bg-slate-100 rs-text-slate-600 rs-h-bg-slate-200'
                    }`}
                  >
                    {f === 'all' ? 'All' : f}
                  </button>
                ))}
              </div>
            </div>

            <div className="recovery-vault__box--13">
              {expiredCount > 0 && (
                <button
                  type="button"
                  disabled={purgingExpired}
                  onClick={handlePurgeExpired}
                  className="recovery-vault__btn"
                >
                  <Trash2 className="recovery-vault__icon--4" />
                  {purgingExpired ? 'Cleaning...' : `Purge Expired (${expiredCount})`}
                </button>
              )}
              <button
                type="button"
                disabled={loading}
                onClick={loadVault}
                className="recovery-vault__btn--2"
              >
                <RefreshCw className={`rs-w-3_5 rs-h-3_5 ${loading ? 'rs-animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
          </div>

          {loading ? (
            <div className="recovery-vault__box--14">
              Loading {DELETED_BACKUP_RETENTION_DAYS}-day deleted backups...
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="recovery-vault__box--15">
              <ArchiveRestore className="recovery-vault__icon--5" />
              <p className="recovery-vault__text--2">No deleted backups found</p>
              <p className="recovery-vault__text--3">
                Jab koi school student, class, invite, ya account delete karega, wo {SCHOOL_TRASH_RETENTION_DAYS} days school Trash Bin + {ADMIN_VAULT_EXTRA_DAYS} days Admin Vault ({DELETED_BACKUP_RETENTION_DAYS} days total) ke liye yahan show hoga.
              </p>
            </div>
          ) : (
            <div className="recovery-vault__box--16">
              <table className="recovery-vault__table">
                <thead>
                  <tr className="recovery-vault__row">
                    <th className="recovery-vault__th">Type &amp; Deleted Item</th>
                    <th className="recovery-vault__th--2">Academy / Shard</th>
                    <th className="recovery-vault__th--2">Deleted By</th>
                    <th className="recovery-vault__th--2">Stage &amp; {DELETED_BACKUP_RETENTION_DAYS}-Day Timer</th>
                    <th className="recovery-vault__th--3">Actions</th>
                  </tr>
                </thead>
                <tbody className="recovery-vault__tbody">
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
                      <tr key={rec.id} className="recovery-vault__row--2">
                        <td className="recovery-vault__td">
                          <div className="recovery-vault__box--13">
                            <span
                              className={`rs-text-10px rs-font-bold rs-px-2 rs-py-0_5 rs-rounded-md rs-border rs-shrink-0 ${badge.cls}`}
                            >
                              {badge.label}
                            </span>
                            <span className="recovery-vault__label">{rec.label}</span>
                          </div>
                        </td>
                        <td className="recovery-vault__td--2">
                          <p className="recovery-vault__text--4">
                            {rec.academyName || 'Academy'}
                          </p>
                          <p className="recovery-vault__text--5 font-mono-num">{shardLabel}</p>
                        </td>
                        <td className="recovery-vault__td--2">
                          <p className="recovery-vault__text--6 font-mono-num">
                            {rec.deletedByEmail}
                          </p>
                        </td>
                        <td className="recovery-vault__td--3">
                          <div>
                            {trashStatus.stage === 'restored' ? (
                              <span className="recovery-vault__label--2">
                                Restored by School
                              </span>
                            ) : trashStatus.stage === 'school-trash' ? (
                              <span className="recovery-vault__label--3">
                                School Trash ({trashStatus.schoolLabel})
                              </span>
                            ) : trashStatus.stage === 'admin-vault' ? (
                              <span className="recovery-vault__label--4">
                                Admin Vault Only
                              </span>
                            ) : (
                              <span className="recovery-vault__label--5">
                                Expired
                              </span>
                            )}
                          </div>
                          <span
                            className={`rs-inline-flex rs-items-center rs-gap-1 rs-text-11px font-mono-num rs-font-bold ${
                              rem.expired ? 'rs-text-red-700' : 'rs-text-slate-600'
                            }`}
                          >
                            <Clock className="recovery-vault__icon--6" />
                            Admin: {rem.label}
                          </span>
                        </td>
                        <td className="recovery-vault__td--4">
                          <div className="recovery-vault__box--17">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRestore(rec)}
                              className="recovery-vault__btn--3"
                            >
                              <RotateCcw className="recovery-vault__icon--6" />
                              {isBusy ? '...' : 'Restore'}
                            </button>
                            {confirmPurgeId === rec.id ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handlePermanentDelete(rec.id)}
                                className="recovery-vault__btn--4"
                              >
                                Confirm
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmPurgeId(rec.id)}
                                title="Delete permanently"
                                className="recovery-vault__btn--5"
                              >
                                <Trash2 className="recovery-vault__icon--4" />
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
        <div className="recovery-vault__box--8">
          <div className="recovery-vault__box--18">
            <div className="recovery-vault__box--19">
              <ShieldCheck className="recovery-vault__icon--7" />
              <div className="recovery-vault__box--20">
                <p className="recovery-vault__text--7">
                  Full Multi-Academy Encrypted Snapshot ({Math.max(1, principalCount)} Academies)
                </p>
                <p className="recovery-vault__text--8">
                  Tamam schools ke configs, classes, students, aur teacher invites ko ek single{' '}
                  <strong>AES-256-GCM encrypted JSON</strong> file mein download ya restore karein. Passphrase safe rakhein.
                </p>
              </div>
            </div>

            <div className="recovery-vault__box--21">
              <div>
                <label className="recovery-vault__field-label">
                  Encryption Passphrase (min 6 chars)
                </label>
                <input
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="Enter strong backup password"
                  className="recovery-vault__input--2"
                />
              </div>

              <button
                type="button"
                disabled={exportingAll || restoringAll}
                onClick={handleExportAllAcademies}
                className="recovery-vault__btn--6"
              >
                <Download className="recovery-vault__icon--4" />
                {exportingAll ? 'Exporting...' : 'Download All Academies'}
              </button>

              <button
                type="button"
                disabled={exportingAll || restoringAll}
                onClick={() => restoreFileRef.current?.click()}
                className="recovery-vault__btn--7"
              >
                <Upload className="recovery-vault__icon--4" />
                {restoringAll ? 'Restoring...' : 'Restore All (.json)'}
              </button>
              <input
                ref={restoreFileRef}
                type="file"
                accept=".json,application/json"
                className="recovery-vault__input--3"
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
