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
} from 'lucide-react';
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
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`${academyLabel} Records and Results Backup`}
    >
      <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="bg-slate-950 text-white px-5 sm:px-6 py-5 flex flex-wrap items-start justify-between gap-4 shrink-0">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-white/10 flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              {editingAcademy ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={draftAcademy}
                    onChange={(e) => setDraftAcademy(e.target.value)}
                    maxLength={120}
                    autoFocus
                    placeholder="Academy / School Name"
                    className="px-3 py-1.5 text-sm font-bold text-slate-900 bg-white rounded-xl focus:outline-none w-64 max-w-full"
                  />
                  <button
                    type="button"
                    disabled={savingAcademy}
                    onClick={handleSaveName}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {savingAcademy ? 'Saving...' : 'Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftAcademy(academyLabel);
                      setEditingAcademy(false);
                    }}
                    className="px-2.5 py-1.5 text-xs font-bold text-slate-300 hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg sm:text-xl font-extrabold tracking-tight truncate">
                    {academyLabel}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftAcademy(academyLabel);
                      setEditingAcademy(true);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-white/10 hover:bg-white/20 rounded-lg text-slate-200"
                    title="Edit academy name"
                  >
                    <Pencil className="w-3 h-3" />
                    Edit
                  </button>
                </div>
              )}
              <p className="text-xs text-slate-300 mt-1">
                {user.displayName} · <span className="font-mono-num">{user.email}</span> ·{' '}
                <span className="capitalize">{user.role}</span> · {statusLabel} · {expiryLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadFullBackup}
              disabled={exportingAll}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-xl transition-colors disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              {exportingAll ? 'Preparing PDF...' : 'Backup All Records (PDF)'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 px-5 sm:px-6 py-4 bg-slate-50 border-b border-slate-200 shrink-0">
          <div className="bg-white border border-slate-200 rounded-xl px-3 py-2">
            <p className="text-[10px] font-semibold text-slate-500 uppercase">Classes</p>
            <p className="font-mono-num text-lg font-extrabold text-slate-900">
              {sections.length}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl px-3 py-2">
            <p className="text-[10px] font-semibold text-slate-500 uppercase">Students</p>
            <p className="font-mono-num text-lg font-extrabold text-slate-900">
              {totals.students}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl px-3 py-2">
            <p className="text-[10px] font-semibold text-emerald-700 uppercase">Passed</p>
            <p className="font-mono-num text-lg font-extrabold text-emerald-700">
              {totals.passed}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl px-3 py-2">
            <p className="text-[10px] font-semibold text-red-700 uppercase">Failed</p>
            <p className="font-mono-num text-lg font-extrabold text-red-700">
              {totals.failed}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl px-3 py-2 col-span-2 sm:col-span-1">
            <p className="text-[10px] font-semibold text-amber-700 uppercase">Absent</p>
            <p className="font-mono-num text-lg font-extrabold text-amber-700">
              {totals.absent}
            </p>
          </div>
        </div>

        {/* Full Academy Encrypted JSON Backup & Cross-Database Migration */}
        <div className="px-5 sm:px-6 py-4 bg-indigo-50/60 border-b border-indigo-100 space-y-3 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#3d5af1]" />
              <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-900">
                Full Academy Backup &amp; Database Migration
              </h3>
            </div>
            <span className="font-mono-num text-[11px] font-bold text-slate-700 bg-white border border-slate-200 px-2.5 py-0.5 rounded-lg">
              Current DB: {currentDbId === PRIMARY_DATABASE_ID ? 'Primary' : currentDbId}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
            <div className="md:col-span-4">
              <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                Backup Passphrase (AES-256)
              </label>
              <div className="relative">
                <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={backupPassphrase}
                  onChange={(e) => setBackupPassphrase(e.target.value)}
                  placeholder="Min 6 chars for encrypt/decrypt"
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#3d5af1]"
                />
              </div>
            </div>

            <div className="md:col-span-3">
              <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                Target Database (Move / Restore)
              </label>
              <select
                value={targetDbId}
                onChange={(e) => setTargetDbId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#3d5af1]"
              >
                {DATABASE_SHARDS.map((shard) => (
                  <option key={shard} value={shard}>
                    {shard === PRIMARY_DATABASE_ID ? `Primary (${shard.slice(0, 12)}...)` : shard}
                    {shard === currentDbId ? ' (Current)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-5 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={busyJsonExport}
                onClick={handleExportEncryptedJson}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                {busyJsonExport ? 'Encrypting...' : 'Encrypted JSON'}
              </button>
              <button
                type="button"
                disabled={busyJsonRestore}
                onClick={() => restoreInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-bold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                {busyJsonRestore ? 'Restoring...' : 'Restore JSON'}
              </button>
              <input
                ref={restoreInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => handleRestoreEncryptedJson(e.target.files?.[0] || null)}
              />
              {user.role === 'principal' && (
                <button
                  type="button"
                  disabled={busyMigration || targetDbId === currentDbId}
                  onClick={handleMigrateDatabase}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-bold text-white bg-[#3d5af1] hover:bg-[#324bd6] rounded-xl disabled:opacity-40"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  {busyMigration ? 'Moving...' : 'Move School'}
                </button>
              )}
            </div>
          </div>

          {toolErr && (
            <div className="text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {toolErr}
            </div>
          )}
          {toolMsg && (
            <div className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{toolMsg}</span>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-4 flex-1">
          {sections.length === 0 ? (
            <div className="py-12 text-center bg-slate-50 border border-slate-200 rounded-2xl">
              <Users className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-800">Koi class ya result record nahi mila</p>
              <p className="text-xs text-slate-500 mt-1">
                Is account ko abhi koi class assigned nahi hai ya koi results save nahi hue.
              </p>
            </div>
          ) : (
            <>
              {/* Class Tabs & Per-Class PDF Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  {sections.map((sec) => {
                    const active = sec.schoolClass.id === activeSection?.schoolClass.id;
                    return (
                      <button
                        key={sec.schoolClass.id}
                        type="button"
                        onClick={() => setSelectedClassId(sec.schoolClass.id)}
                        className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition-colors ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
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
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadClassBackup}
                      disabled={exportingClass}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl disabled:opacity-50"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      {exportingClass ? 'Exporting...' : 'Class Backup PDF'}
                    </button>
                    {activeSection.results.length > 0 && (
                      <button
                        type="button"
                        onClick={handleDownloadClassCards}
                        disabled={exportingCards}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#3d5af1] hover:bg-[#324bd6] rounded-xl disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {exportingCards ? 'Preparing...' : 'All Result Cards PDF'}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Active Class Results Table */}
              {activeSection && (
                <div className="border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-900">
                      Class {activeSection.schoolClass.name}
                      {activeSection.schoolClass.section
                        ? ` (${activeSection.schoolClass.section})`
                        : ''}{' '}
                      — {activeSection.schoolClass.examTitle}
                    </span>
                    <span className="text-slate-500">
                      {activeSection.schoolClass.subjects.length} subjects ·{' '}
                      {activeSection.schoolClass.rounds?.length || 1} round
                      {(activeSection.schoolClass.rounds?.length || 1) > 1 ? 's' : ''}
                    </span>
                  </div>

                  {activeSection.results.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-500">
                      Is class mein abhi koi student record save nahi hai.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-white border-b border-slate-200 text-slate-600 font-bold">
                            <th className="py-2.5 px-3">Roll #</th>
                            <th className="py-2.5 px-3">Student Name</th>
                            <th className="py-2.5 px-3">Father Name</th>
                            <th className="py-2.5 px-3 text-center">Marks</th>
                            <th className="py-2.5 px-3 text-center">%</th>
                            <th className="py-2.5 px-3 text-center">Grade</th>
                            <th className="py-2.5 px-3 text-center">Position</th>
                            <th className="py-2.5 px-3 text-center">Status</th>
                            <th className="py-2.5 px-3 text-right">Card PDF</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {activeSection.results.map((r) => (
                            <tr key={r.student.id} className="hover:bg-slate-50/70">
                              <td className="py-2.5 px-3 font-mono-num font-semibold text-slate-700">
                                {r.student.rollNo}
                              </td>
                              <td className="py-2.5 px-3 font-bold text-slate-900">
                                {r.student.name}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600">
                                {r.student.fatherName || '—'}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono-num font-semibold text-slate-900">
                                {r.statusLabel === 'ABSENT'
                                  ? 'ABS'
                                  : `${r.totalObtained}/${r.totalMax}`}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono-num">
                                {r.percentage}%
                              </td>
                              <td className="py-2.5 px-3 text-center font-bold">{r.grade}</td>
                              <td className="py-2.5 px-3 text-center text-slate-700">
                                {r.positionLabel}
                              </td>
                              <td className="py-2.5 px-3 text-center font-bold">
                                {r.statusLabel === 'PASS' ? (
                                  <span className="text-emerald-700">PASS</span>
                                ) : r.statusLabel === 'ABSENT' ? (
                                  <span className="text-amber-700">ABSENT</span>
                                ) : (
                                  <span className="text-red-700">FAIL</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right">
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
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                                  title="Download Student Result Card PDF"
                                >
                                  <Download className="w-3 h-3" />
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
