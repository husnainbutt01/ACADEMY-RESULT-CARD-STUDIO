import {
  ArrowRightLeft,
  Building2,
  Check,
  Database,
  Download,
  FileDown,
  Lock,
  Pencil,
  Upload,
  Users,
  X,
} from './Icons';
import { useMemo, useRef, useState } from 'react';
import {
  BOOTSTRAPPED_PRINCIPAL_EMAIL,
  DATABASE_SHARDS,
  PRIMARY_DATABASE_ID,
  normalizeDatabaseId,
} from '../firebase';
import {
  buildAcademyBackupPayload,
  getRemainingDays,
  isStaffAccountDeactivated,
  isStaffAccountExpired,
  migrateAcademyBetweenDatabases,
  restoreAcademyFromBackup,
  timestampToMillis,
} from '../services/schoolService';
import type { SchoolClass, SchoolConfig, StaffUser, StudentRecord } from '../types/school';
import {
  decryptAcademyBackup,
  encryptAcademyBackup,
  triggerJsonDownload,
} from '../utils/backupCrypto';
import { computeClassResults } from '../utils/calculations';
import {
  downloadAcademyBackupPdf,
  downloadClassBulkPdf,
  downloadSingleStudentPdf,
} from '../utils/pdfExport';

interface AcademyBackupModalProps {
  user: StaffUser;
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  onClose: () => void;
  onSaveAcademyName: (uid: string, academyName: string) => Promise<void>;
  onDatabaseChanged?: (principalId: string, nextDatabaseId: string) => Promise<void>;
}

export function AcademyBackupModal({
  user,
  schoolConfig,
  classes,
  studentsByClass,
  onClose,
  onSaveAcademyName,
  onDatabaseChanged,
}: AcademyBackupModalProps) {
  const academyLabel = (user.academyName || '').trim() || schoolConfig.schoolName;
  const principalOwnerId = user.role === 'principal' ? user.uid : user.principalId || user.uid;
  const currentDbId = normalizeDatabaseId(user.databaseId || PRIMARY_DATABASE_ID);
  const accessibleClasses = useMemo(() => {
    if (user.role === 'principal') return classes;
    const assigned = new Set(user.assignedClassIds || []);
    return classes.filter((c) => assigned.has(c.id));
  }, [classes, user.assignedClassIds, user.role]);

  const [selectedClassId, setSelectedClassId] = useState<string>(
    () => accessibleClasses[0]?.id || ''
  );
  const [exportingAll, setExportingAll] = useState(false);
  const [exportingClass, setExportingClass] = useState(false);
  const [exportingCards, setExportingCards] = useState(false);

  const [editingAcademy, setEditingAcademy] = useState(false);
  const [draftAcademy, setDraftAcademy] = useState(academyLabel);
  const [savingAcademy, setSavingAcademy] = useState(false);

  // Encrypted JSON Backup, Restore & Cross-DB Migration
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [targetDbId, setTargetDbId] = useState<string>(
    () => DATABASE_SHARDS.find((s) => s !== currentDbId) || currentDbId
  );
  const [busyMigration, setBusyMigration] = useState(false);
  const [busyJsonExport, setBusyJsonExport] = useState(false);
  const [busyJsonRestore, setBusyJsonRestore] = useState(false);
  const [toolMsg, setToolMsg] = useState<string | null>(null);
  const [toolErr, setToolErr] = useState<string | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const isRoot = user.email.toLowerCase() === BOOTSTRAPPED_PRINCIPAL_EMAIL.toLowerCase();
  const deactivated = isStaffAccountDeactivated(user);
  const expired = isStaffAccountExpired(user);
  const remaining = getRemainingDays(user.expiresAt);
  const expMs = timestampToMillis(user.expiresAt);

  const statusLabel = deactivated ? 'Deactivated' : expired ? 'Expired' : 'Active';
  const expiryLabel =
    isRoot || remaining === null
      ? 'Unlimited'
      : remaining <= 0
        ? '0 days left'
        : `${remaining} days left${expMs ? ` (${new Date(expMs).toLocaleDateString()})` : ''}`;

  const sections = useMemo(
    () =>
      accessibleClasses.map((cls) => {
        const list = studentsByClass[cls.id] || [];
        return {
          schoolClass: cls,
          results: computeClassResults(cls, list, schoolConfig.passingPercentage),
        };
      }),
    [accessibleClasses, schoolConfig.passingPercentage, studentsByClass]
  );

  const totals = useMemo(() => {
    let students = 0;
    let passed = 0;
    let failed = 0;
    let absent = 0;
    for (const sec of sections) {
      students += sec.results.length;
      passed += sec.results.filter((r) => r.statusLabel === 'PASS').length;
      failed += sec.results.filter((r) => r.statusLabel === 'FAIL').length;
      absent += sec.results.filter((r) => r.statusLabel === 'ABSENT').length;
    }
    return { students, passed, failed, absent };
  }, [sections]);

  const activeSection =
    sections.find((s) => s.schoolClass.id === selectedClassId) || sections[0] || null;

  const handleSaveName = async () => {
    const clean = draftAcademy.trim();
    if (!clean) return;
    setSavingAcademy(true);
    try {
      await onSaveAcademyName(user.uid, clean);
      setEditingAcademy(false);
    } finally {
      setSavingAcademy(false);
    }
  };

  const handleDownloadFullBackup = async () => {
    setExportingAll(true);
    try {
      await downloadAcademyBackupPdf({
        academyName: academyLabel,
        schoolConfig,
        ownerName: user.displayName,
        ownerEmail: user.email,
        roleLabel: user.role === 'principal' ? (isRoot ? 'Principal (Owner)' : 'Principal') : 'Teacher',
        statusLabel,
        expiryLabel,
        sections,
      });
    } finally {
      setExportingAll(false);
    }
  };

  const handleDownloadClassBackup = async () => {
    if (!activeSection) return;
    setExportingClass(true);
    try {
      await downloadAcademyBackupPdf({
        academyName: `${academyLabel} — Class ${activeSection.schoolClass.name}`,
        schoolConfig,
        ownerName: user.displayName,
        ownerEmail: user.email,
        roleLabel: user.role === 'principal' ? 'Principal' : 'Teacher',
        statusLabel,
        expiryLabel,
        sections: [activeSection],
      });
    } finally {
      setExportingClass(false);
    }
  };

  const handleDownloadClassCards = async () => {
    if (!activeSection || activeSection.results.length === 0) return;
    setExportingCards(true);
    try {
      await downloadClassBulkPdf(
        { ...schoolConfig, schoolName: academyLabel },
        activeSection.schoolClass,
        activeSection.results,
        false
      );
    } finally {
      setExportingCards(false);
    }
  };

  const handleExportEncryptedJson = async () => {
    setToolErr(null);
    setToolMsg(null);
    if (backupPassphrase.trim().length < 6) {
      setToolErr('Encrypted backup ke liye kam az kam 6 characters ka passphrase likhein.');
      return;
    }
    setBusyJsonExport(true);
    try {
      const payload = await buildAcademyBackupPayload(principalOwnerId, academyLabel, currentDbId);
      const envelope = await encryptAcademyBackup(payload, backupPassphrase);
      const safeName = academyLabel.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
      const dateStamp = new Date().toISOString().slice(0, 10);
      triggerJsonDownload(envelope, `${safeName}_EncryptedBackup_${dateStamp}.json`);
      setToolMsg(
        `AES-256 encrypted backup download ho gaya (${payload.classes.length} classes). Passphrase mehfooz rakhein!`
      );
    } catch (err) {
      setToolErr(err instanceof Error ? err.message : 'Encrypted backup export failed.');
    } finally {
      setBusyJsonExport(false);
    }
  };

  const handleRestoreEncryptedJson = async (file: File | null) => {
    if (!file) return;
    setToolErr(null);
    setToolMsg(null);
    if (backupPassphrase.trim().length < 6) {
      setToolErr('File decrypt karne ke liye pehle backup passphrase darj karein (min 6 chars).');
      return;
    }
    setBusyJsonRestore(true);
    try {
      const rawText = await file.text();
      const payload = await decryptAcademyBackup(rawText, backupPassphrase);
      const res = await restoreAcademyFromBackup(payload, principalOwnerId, targetDbId);
      if (onDatabaseChanged) {
        await onDatabaseChanged(principalOwnerId, res.databaseId);
      }
      setToolMsg(
        `Restore complete on "${res.databaseId}" — ${res.classesRestored} classes, ${res.studentsRestored} students, ${res.invitesRestored} invites restored.`
      );
    } catch (err) {
      setToolErr(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setBusyJsonRestore(false);
      if (restoreInputRef.current) restoreInputRef.current.value = '';
    }
  };

  const handleMigrateDatabase = async () => {
    setToolErr(null);
    setToolMsg(null);
    if (targetDbId === currentDbId) {
      setToolErr('Pehle current database se mukhtalif target database select karein.');
      return;
    }
    setBusyMigration(true);
    try {
      const res = await migrateAcademyBetweenDatabases(principalOwnerId, targetDbId, currentDbId);
      if (onDatabaseChanged) {
        await onDatabaseChanged(principalOwnerId, res.toDatabaseId);
      }
      setToolMsg(
        `Migration complete: ${res.fromDatabaseId} → ${res.toDatabaseId} (${res.classesMoved} classes, ${res.studentsMoved} students moved).`
      );
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (/not found|does not exist/i.test(raw)) {
        setToolErr(
          `Database "${targetDbId}" abhi Firebase Console mein create nahi hui. Pehle Firebase Console → Firestore → Create Database se "${targetDbId}" banayein aur same firestore.rules deploy karein.`
        );
      } else {
        setToolErr(raw);
      }
    } finally {
      setBusyMigration(false);
    }
  };

  return (
    <div
      className="backup-modal__box"
      role="dialog"
      aria-modal="true"
      aria-label={`${academyLabel} Records and Results Backup`}
    >
      <div className="backup-modal__box--2">
        {/* Header */}
        <div className="backup-modal__box--3">
          <div className="backup-modal__box--4">
            <div className="backup-modal__box--5">
              <Building2 className="backup-modal__icon" />
            </div>
            <div className="backup-modal__box--6">
              {editingAcademy ? (
                <div className="backup-modal__box--7">
                  <input
                    type="text"
                    value={draftAcademy}
                    onChange={(e) => setDraftAcademy(e.target.value)}
                    maxLength={120}
                    autoFocus
                    placeholder="Academy / School Name"
                    className="backup-modal__input"
                  />
                  <button
                    type="button"
                    disabled={savingAcademy}
                    onClick={handleSaveName}
                    className="backup-modal__btn"
                  >
                    <Check className="backup-modal__icon--2" />
                    {savingAcademy ? 'Saving...' : 'Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftAcademy(academyLabel);
                      setEditingAcademy(false);
                    }}
                    className="backup-modal__btn--2"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="backup-modal__box--7">
                  <h2 className="backup-modal__heading">
                    {academyLabel}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftAcademy(academyLabel);
                      setEditingAcademy(true);
                    }}
                    className="backup-modal__btn--3"
                    title="Edit academy name"
                  >
                    <Pencil className="backup-modal__icon--3" />
                    Edit
                  </button>
                </div>
              )}
              <p className="backup-modal__text">
                {user.displayName} · <span className="font-mono-num">{user.email}</span> ·{' '}
                <span className="backup-modal__label">{user.role}</span> · {statusLabel} · {expiryLabel}
              </p>
            </div>
          </div>

          <div className="backup-modal__box--8">
            <button
              type="button"
              onClick={handleDownloadFullBackup}
              disabled={exportingAll}
              className="backup-modal__btn--4"
            >
              <Download className="backup-modal__icon--4" />
              {exportingAll ? 'Preparing PDF...' : 'Backup All Records (PDF)'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="backup-modal__btn--5"
            >
              <X className="backup-modal__icon--4" />
            </button>
          </div>
        </div>

        <div className="backup-modal__box--9">
          <div className="backup-modal__box--10">
            <p className="backup-modal__text--2">Classes</p>
            <p className="backup-modal__text--3 font-mono-num">
              {sections.length}
            </p>
          </div>
          <div className="backup-modal__box--10">
            <p className="backup-modal__text--2">Students</p>
            <p className="backup-modal__text--3 font-mono-num">
              {totals.students}
            </p>
          </div>
          <div className="backup-modal__box--10">
            <p className="backup-modal__text--4">Passed</p>
            <p className="backup-modal__text--5 font-mono-num">
              {totals.passed}
            </p>
          </div>
          <div className="backup-modal__box--10">
            <p className="backup-modal__text--6">Failed</p>
            <p className="backup-modal__text--7 font-mono-num">
              {totals.failed}
            </p>
          </div>
          <div className="backup-modal__box--11">
            <p className="backup-modal__text--8">Absent</p>
            <p className="backup-modal__text--9 font-mono-num">
              {totals.absent}
            </p>
          </div>
        </div>

        {/* Full Academy Encrypted JSON Backup & Cross-Database Migration */}
        <div className="backup-modal__box--12">
          <div className="backup-modal__box--13">
            <div className="backup-modal__box--14">
              <Database className="backup-modal__icon--5" />
              <h3 className="backup-modal__subheading">
                Full Academy Backup &amp; Database Migration
              </h3>
            </div>
            <span className="backup-modal__label--2 font-mono-num">
              Current DB: {currentDbId === PRIMARY_DATABASE_ID ? 'Primary' : currentDbId}
            </span>
          </div>

          <div className="backup-modal__box--15">
            <div className="backup-modal__box--16">
              <label className="backup-modal__field-label">
                Backup Passphrase (AES-256)
              </label>
              <div className="backup-modal__box--17">
                <Lock className="backup-modal__icon--6" />
                <input
                  type="password"
                  value={backupPassphrase}
                  onChange={(e) => setBackupPassphrase(e.target.value)}
                  placeholder="Min 6 chars for encrypt/decrypt"
                  className="backup-modal__input--2"
                />
              </div>
            </div>

            <div className="backup-modal__box--18">
              <label className="backup-modal__field-label">
                Target Database (Move / Restore)
              </label>
              <select
                value={targetDbId}
                onChange={(e) => setTargetDbId(e.target.value)}
                className="backup-modal__select"
              >
                {DATABASE_SHARDS.map((shard) => (
                  <option key={shard} value={shard}>
                    {shard === PRIMARY_DATABASE_ID ? `Primary (${shard.slice(0, 12)}...)` : shard}
                    {shard === currentDbId ? ' (Current)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="backup-modal__box--19">
              <button
                type="button"
                disabled={busyJsonExport}
                onClick={handleExportEncryptedJson}
                className="backup-modal__btn--6"
              >
                <Download className="backup-modal__icon--2" />
                {busyJsonExport ? 'Encrypting...' : 'Encrypted JSON'}
              </button>
              <button
                type="button"
                disabled={busyJsonRestore}
                onClick={() => restoreInputRef.current?.click()}
                className="backup-modal__btn--7"
              >
                <Upload className="backup-modal__icon--2" />
                {busyJsonRestore ? 'Restoring...' : 'Restore JSON'}
              </button>
              <input
                ref={restoreInputRef}
                type="file"
                accept=".json,application/json"
                className="backup-modal__input--3"
                onChange={(e) => handleRestoreEncryptedJson(e.target.files?.[0] || null)}
              />
              {user.role === 'principal' && (
                <button
                  type="button"
                  disabled={busyMigration || targetDbId === currentDbId}
                  onClick={handleMigrateDatabase}
                  className="backup-modal__btn--8"
                >
                  <ArrowRightLeft className="backup-modal__icon--2" />
                  {busyMigration ? 'Moving...' : 'Move School'}
                </button>
              )}
            </div>
          </div>

          {toolErr && (
            <div className="backup-modal__box--20">
              {toolErr}
            </div>
          )}
          {toolMsg && (
            <div className="backup-modal__box--21">
              <Check className="backup-modal__icon--7" />
              <span>{toolMsg}</span>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="backup-modal__box--22">
          {sections.length === 0 ? (
            <div className="backup-modal__box--23">
              <Users className="backup-modal__icon--8" />
              <p className="backup-modal__text--10">Koi class ya result record nahi mila</p>
              <p className="backup-modal__text--11">
                Is account ko abhi koi class assigned nahi hai ya koi results save nahi hue.
              </p>
            </div>
          ) : (
            <>
              {/* Class Tabs & Per-Class PDF Actions */}
              <div className="backup-modal__box--24">
                <div className="backup-modal__box--25">
                  {sections.map((sec) => {
                    const active = sec.schoolClass.id === activeSection?.schoolClass.id;
                    return (
                      <button
                        key={sec.schoolClass.id}
                        type="button"
                        onClick={() => setSelectedClassId(sec.schoolClass.id)}
                        className={`rs-px-3 rs-py-1_5 rs-text-xs rs-font-bold rs-rounded-xl rs-border rs-transition-colors ${
                          active
                            ? 'rs-bg-slate-900 rs-text-white rs-border-slate-900'
                            : 'rs-bg-white rs-text-slate-700 rs-border-slate-200 rs-h-bg-slate-50'
                        }`}
                      >
                        Class {sec.schoolClass.name}
                        {sec.schoolClass.section ? ` (${sec.schoolClass.section})` : ''} ·{' '}
                        <span className="font-mono-num">{sec.results.length}</span>
                      </button>
                    );
                  })}
                </div>

                {activeSection && (
                  <div className="backup-modal__box--7">
                    <button
                      type="button"
                      onClick={handleDownloadClassBackup}
                      disabled={exportingClass}
                      className="backup-modal__btn--9"
                    >
                      <FileDown className="backup-modal__icon--2" />
                      {exportingClass ? 'Exporting...' : 'Class Backup PDF'}
                    </button>
                    {activeSection.results.length > 0 && (
                      <button
                        type="button"
                        onClick={handleDownloadClassCards}
                        disabled={exportingCards}
                        className="backup-modal__btn--10"
                      >
                        <Download className="backup-modal__icon--2" />
                        {exportingCards ? 'Preparing...' : 'All Result Cards PDF'}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {activeSection && (
                <div className="backup-modal__box--26">
                  <div className="backup-modal__box--27">
                    <span className="backup-modal__label--3">
                      Class {activeSection.schoolClass.name}
                      {activeSection.schoolClass.section
                        ? ` (${activeSection.schoolClass.section})`
                        : ''}{' '}
                      — {activeSection.schoolClass.examTitle}
                    </span>
                    <span className="backup-modal__label--4">
                      {activeSection.schoolClass.subjects.length} subjects ·{' '}
                      {activeSection.schoolClass.rounds?.length || 1} round
                      {(activeSection.schoolClass.rounds?.length || 1) > 1 ? 's' : ''}
                    </span>
                  </div>

                  {activeSection.results.length === 0 ? (
                    <p className="backup-modal__text--12">
                      Is class mein abhi koi student record save nahi hai.
                    </p>
                  ) : (
                    <div className="backup-modal__box--28">
                      <table className="backup-modal__table">
                        <thead>
                          <tr className="backup-modal__row">
                            <th className="backup-modal__th">Roll #</th>
                            <th className="backup-modal__th">Student Name</th>
                            <th className="backup-modal__th">Father Name</th>
                            <th className="backup-modal__th--2">Marks</th>
                            <th className="backup-modal__th--2">%</th>
                            <th className="backup-modal__th--2">Grade</th>
                            <th className="backup-modal__th--2">Position</th>
                            <th className="backup-modal__th--2">Status</th>
                            <th className="backup-modal__th--3">Card PDF</th>
                          </tr>
                        </thead>
                        <tbody className="backup-modal__tbody">
                          {activeSection.results.map((r) => (
                            <tr key={r.student.id} className="backup-modal__row--2">
                              <td className="backup-modal__td font-mono-num">
                                {r.student.rollNo}
                              </td>
                              <td className="backup-modal__td--2">
                                {r.student.name}
                              </td>
                              <td className="backup-modal__td--3">
                                {r.student.fatherName || '—'}
                              </td>
                              <td className="backup-modal__td--4 font-mono-num">
                                {r.statusLabel === 'ABSENT'
                                  ? 'ABS'
                                  : `${r.totalObtained}/${r.totalMax}`}
                              </td>
                              <td className="backup-modal__th--2 font-mono-num">
                                {r.percentage}%
                              </td>
                              <td className="backup-modal__td--5">{r.grade}</td>
                              <td className="backup-modal__td--6">
                                {r.positionLabel}
                              </td>
                              <td className="backup-modal__td--5">
                                {r.statusLabel === 'PASS' ? (
                                  <span className="backup-modal__label--5">PASS</span>
                                ) : r.statusLabel === 'ABSENT' ? (
                                  <span className="backup-modal__label--6">ABSENT</span>
                                ) : (
                                  <span className="backup-modal__label--7">FAIL</span>
                                )}
                              </td>
                              <td className="backup-modal__th--3">
                                <button
                                  type="button"
                                  onClick={() =>
                                    downloadSingleStudentPdf(
                                      { ...schoolConfig, schoolName: academyLabel },
                                      activeSection.schoolClass,
                                      r,
                                      false
                                    )
                                  }
                                  className="backup-modal__box--29"
                                  title="Download Student Result Card PDF"
                                >
                                  <Download className="backup-modal__icon--3" />
                                  PDF
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
