import {
  ArrowLeft,
  Building2,
  Check,
  ChevronRight,
  CloudUpload,
  Database,
  Download,
  FileSpreadsheet,
  History,
  KeyRound,
  Lock,
  LogOut,
  Palette,
  PenTool,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Stamp,
  Trash2,
  Upload,
  UserCheck,
  Wifi,
  WifiOff,
  Zap,
} from './Icons';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
} from 'firebase/auth';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { DEFAULT_CREST_PATH, auth } from '../firebase';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  DAILY_SNAPSHOT_KEEP_COUNT,
  createDailyCloudSnapshot,
  deleteDailySnapshot,
  getEffectivePrincipalId,
  recordPasswordChanged,
  restoreFromDailySnapshot,
  subscribeDailySnapshots,
} from '../services/schoolService';
import type {
  CardTheme,
  DailySnapshotRecord,
  GradeRule,
  SchoolClass,
  SchoolConfig,
  StaffUser,
  StudentRecord,
} from '../types/school';
import { formatSnapshotSizeKb } from '../utils/snapshotCompress';
import {
  FAIL_STATUS_PRESETS,
  GRADING_PRESETS,
  formatGradeScaleDisplay,
  getFailGradeLabel,
  getFailStatusLabel,
  normalizeGradingScale,
} from '../utils/calculations';
import {
  CARD_THEME_LIST,
  resolveCardTheme,
} from '../utils/cardThemes';
import {
  IMAGE_PRESETS,
  compressImageToCompactDataUrl,
  formatDataUrlSizeKb,
  getSchoolConfigBrandingStats,
} from '../utils/imageCompress';
import {
  buildOfflineBackup,
  clearOfflineCache,
  downloadJsonBackup,
  getOfflineStorageSummary,
  restoreBackupToLocalCache,
  type OfflineBackupPayload,
} from '../utils/offlineStore';
import { getEffectivePlan } from '../utils/plans';
import { PWAInstallButton } from './PWAStatus';
import { ExcelBulkPanel } from './ExcelBulkPanel';

interface AccountSettingsPanelProps {
  staffUser: StaffUser;
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  isPrincipal: boolean;
  onSaveSchoolConfig: (cfg: Omit<SchoolConfig, 'updatedAt'>) => Promise<void>;
  onApplyPassingToAllClasses?: (passingPercentage: number) => Promise<void>;
  onRefreshFromCloud?: () => Promise<void>;
  onBackToDashboard?: () => void;
  onBackupRestored?: () => void;
  onOpenAdminPanel?: () => void;
  onSignOut?: () => void;
  offlineModeActive?: boolean;
  onBulkImportStudents?: (
    classId: string,
    students: Array<Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>>
  ) => Promise<StudentRecord[] | void>;
}

export function AccountSettingsPanel({
  staffUser,
  schoolConfig,
  classes,
  studentsByClass,
  isPrincipal,
  onSaveSchoolConfig,
  onApplyPassingToAllClasses,
  onRefreshFromCloud,
  onBackToDashboard,
  onBackupRestored,
  onOpenAdminPanel,
  onSignOut,
  offlineModeActive = false,
  onBulkImportStudents,
}: AccountSettingsPanelProps) {
  const isOnline = useOnlineStatus();
  const [activeSection, setActiveSection] = useState<
    'hub' | 'school' | 'design' | 'signatures' | 'grading' | 'excel' | 'backup' | 'security'
  >('hub');
  const [offlineMsg, setOfflineMsg] = useState('');
  const [applyingPassAll, setApplyingPassAll] = useState(false);
  const [passAllMsg, setPassAllMsg] = useState('');
  const [refreshingCloud, setRefreshingCloud] = useState(false);
  const [optimizingImages, setOptimizingImages] = useState(false);
  const storageSummary = getOfflineStorageSummary();

  // Automated Daily Cloud Backup Snapshots state (Principal only)
  const [snapshots, setSnapshots] = useState<DailySnapshotRecord[]>([]);
  const [snapBusy, setSnapBusy] = useState(false);
  const [restoringSnapKey, setRestoringSnapKey] = useState<string | null>(null);
  const [confirmRestoreKey, setConfirmRestoreKey] = useState<string | null>(null);
  const [deletingSnapKey, setDeletingSnapKey] = useState<string | null>(null);
  const [snapMsg, setSnapMsg] = useState('');
  const [snapErr, setSnapErr] = useState('');

  const tenantPrincipalId = getEffectivePrincipalId(staffUser);
  const currentPlan = getEffectivePlan(staffUser);
  const hasCloudBackup = currentPlan.features.cloudBackupSnapshots;

  useEffect(() => {
    if (!isPrincipal || !tenantPrincipalId || !hasCloudBackup) return;
    const unsub = subscribeDailySnapshots(
      tenantPrincipalId,
      (list) => {
        setSnapshots(list);
        setSnapErr('');
      },
      (err) => {
        setSnapErr(err instanceof Error ? err.message : 'Cloud snapshots load nahi ho sake.');
      },
      staffUser.databaseId
    );
    return () => unsub();
  }, [isPrincipal, tenantPrincipalId, hasCloudBackup, staffUser.databaseId]);

  const handleManualSnapshot = async () => {
    if (!isPrincipal || !tenantPrincipalId || !hasCloudBackup || snapBusy) return;
    setSnapBusy(true);
    setSnapMsg('');
    setSnapErr('');
    try {
      const rec = await createDailyCloudSnapshot({
        principalId: tenantPrincipalId,
        staffUser,
        schoolConfig,
        classes,
        studentsByClass,
        trigger: 'manual',
      });
      setSnapMsg(
        `Cloud backup ${rec.dateKey} saved (${rec.classCount} classes, ${rec.studentCount} students, ${formatSnapshotSizeKb(rec.sizeBytes)}).`
      );
      setTimeout(() => setSnapMsg(''), 4500);
    } catch (err) {
      setSnapErr(err instanceof Error ? err.message : 'Cloud backup save nahi ho saka.');
    } finally {
      setSnapBusy(false);
    }
  };

  const handleRestoreSnapshot = async (rec: DailySnapshotRecord) => {
    if (!isPrincipal || !tenantPrincipalId || restoringSnapKey) return;
    setRestoringSnapKey(rec.dateKey);
    setConfirmRestoreKey(null);
    setSnapMsg('');
    setSnapErr('');
    try {
      const res = await restoreFromDailySnapshot(tenantPrincipalId, rec, staffUser);
      setSnapMsg(
        `${rec.dateKey} se ${res.classesRestored} classes aur ${res.studentsRestored} students restore ho gaye!`
      );
      if (onRefreshFromCloud) {
        await onRefreshFromCloud();
      }
      setTimeout(() => setSnapMsg(''), 5000);
    } catch (err) {
      setSnapErr(err instanceof Error ? err.message : 'Snapshot restore nahi ho saka.');
    } finally {
      setRestoringSnapKey(null);
    }
  };

  const handleDeleteSnapshot = async (dateKey: string) => {
    if (!isPrincipal || !tenantPrincipalId || deletingSnapKey) return;
    setDeletingSnapKey(dateKey);
    setSnapErr('');
    try {
      await deleteDailySnapshot(tenantPrincipalId, dateKey, staffUser.databaseId);
      setSnapMsg(`Snapshot ${dateKey} delete ho gaya.`);
      setTimeout(() => setSnapMsg(''), 3000);
    } catch (err) {
      setSnapErr(err instanceof Error ? err.message : 'Snapshot delete nahi ho saka.');
    } finally {
      setDeletingSnapKey(null);
    }
  };

  const [form, setForm] = useState<Omit<SchoolConfig, 'updatedAt'>>({
    schoolName: schoolConfig.schoolName,
    subtitle: schoolConfig.subtitle,
    address: schoolConfig.address,
    contact: schoolConfig.contact || '',
    reportTitle: schoolConfig.reportTitle,
    examSession: schoolConfig.examSession,
    logoDataUrl: schoolConfig.logoDataUrl,
    passingPercentage: schoolConfig.passingPercentage,
    failStatusLabel: getFailStatusLabel(schoolConfig.failStatusLabel),
    failGradeLabel: getFailGradeLabel(schoolConfig.failGradeLabel),
    gradingScale: normalizeGradingScale(schoolConfig.gradingScale),
    globalResultsLocked: schoolConfig.globalResultsLocked,
    principalSignatureLabel: schoolConfig.principalSignatureLabel,
    teacherSignatureLabel: schoolConfig.teacherSignatureLabel,
    principalSignatureDataUrl: schoolConfig.principalSignatureDataUrl || '',
    teacherSignatureDataUrl: schoolConfig.teacherSignatureDataUrl || '',
    schoolStampDataUrl: schoolConfig.schoolStampDataUrl || '',
    showPrincipalSignature: schoolConfig.showPrincipalSignature !== false,
    showSchoolStamp: schoolConfig.showSchoolStamp !== false,
    showQrCode: schoolConfig.showQrCode !== false,
    cardTheme: resolveCardTheme(schoolConfig.cardTheme).id,
    resultStyle: 'standard',
  });

  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    setForm({
      schoolName: schoolConfig.schoolName,
      subtitle: schoolConfig.subtitle,
      address: schoolConfig.address,
      contact: schoolConfig.contact || '',
      reportTitle: schoolConfig.reportTitle,
      examSession: schoolConfig.examSession,
      logoDataUrl: schoolConfig.logoDataUrl,
      passingPercentage: schoolConfig.passingPercentage,
      failStatusLabel: getFailStatusLabel(schoolConfig.failStatusLabel),
      failGradeLabel: getFailGradeLabel(schoolConfig.failGradeLabel),
      gradingScale: normalizeGradingScale(schoolConfig.gradingScale),
      globalResultsLocked: schoolConfig.globalResultsLocked,
      principalSignatureLabel: schoolConfig.principalSignatureLabel,
      teacherSignatureLabel: schoolConfig.teacherSignatureLabel,
      principalSignatureDataUrl: schoolConfig.principalSignatureDataUrl || '',
      teacherSignatureDataUrl: schoolConfig.teacherSignatureDataUrl || '',
      schoolStampDataUrl: schoolConfig.schoolStampDataUrl || '',
      showPrincipalSignature: schoolConfig.showPrincipalSignature !== false,
      showSchoolStamp: schoolConfig.showSchoolStamp !== false,
      showQrCode: schoolConfig.showQrCode !== false,
      cardTheme: resolveCardTheme(schoolConfig.cardTheme).id,
      resultStyle: 'standard',
    });
  }, [schoolConfig]);

  const handleLogoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    if (!isPrincipal) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const dataUrl = await compressImageToCompactDataUrl(file, IMAGE_PRESETS.logo);
    if (dataUrl) {
      setForm((prev) => ({ ...prev, logoDataUrl: dataUrl }));
      setOfflineMsg(`Logo compressed to ${formatDataUrlSizeKb(dataUrl)} (storage saver active).`);
      setTimeout(() => setOfflineMsg(''), 3500);
    } else {
      setOfflineMsg('Logo compress nahi ho saka — chhoti PNG/JPG upload karein.');
    }
  };

  const handleSignatureUpload =
    (field: 'teacherSignatureDataUrl' | 'principalSignatureDataUrl' | 'schoolStampDataUrl') =>
    async (e: ChangeEvent<HTMLInputElement>) => {
      if (!isPrincipal) return;
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const preset = field === 'schoolStampDataUrl' ? IMAGE_PRESETS.stamp : IMAGE_PRESETS.signature;
      const dataUrl = await compressImageToCompactDataUrl(file, preset);
      if (dataUrl) {
        setForm((prev) => ({ ...prev, [field]: dataUrl }));
        setOfflineMsg(`Image compressed to ${formatDataUrlSizeKb(dataUrl)} (storage saver active).`);
        setTimeout(() => setOfflineMsg(''), 3500);
      } else {
        setOfflineMsg('Image size bohot bara hai — chhoti PNG/JPG upload karein.');
      }
    };

  const handleOptimizeExistingImages = async () => {
    if (!isPrincipal) return;
    setOptimizingImages(true);
    try {
      const before = getSchoolConfigBrandingStats(form).totalKb;
      const [logo, tSig, pSig, stamp] = await Promise.all([
        form.logoDataUrl?.startsWith('data:')
          ? compressImageToCompactDataUrl(form.logoDataUrl, IMAGE_PRESETS.logo)
          : Promise.resolve(form.logoDataUrl || ''),
        form.teacherSignatureDataUrl?.startsWith('data:')
          ? compressImageToCompactDataUrl(form.teacherSignatureDataUrl, IMAGE_PRESETS.signature)
          : Promise.resolve(form.teacherSignatureDataUrl || ''),
        form.principalSignatureDataUrl?.startsWith('data:')
          ? compressImageToCompactDataUrl(form.principalSignatureDataUrl, IMAGE_PRESETS.signature)
          : Promise.resolve(form.principalSignatureDataUrl || ''),
        form.schoolStampDataUrl?.startsWith('data:')
          ? compressImageToCompactDataUrl(form.schoolStampDataUrl, IMAGE_PRESETS.stamp)
          : Promise.resolve(form.schoolStampDataUrl || ''),
      ]);
      const nextCfg: Omit<SchoolConfig, 'updatedAt'> = {
        ...form,
        logoDataUrl: logo || form.logoDataUrl,
        teacherSignatureDataUrl: tSig || form.teacherSignatureDataUrl,
        principalSignatureDataUrl: pSig || form.principalSignatureDataUrl,
        schoolStampDataUrl: stamp || form.schoolStampDataUrl,
      };
      const after = getSchoolConfigBrandingStats(nextCfg).totalKb;
      setForm(nextCfg);
      await onSaveSchoolConfig({
        ...nextCfg,
        passingPercentage: Math.min(90, Math.max(1, Math.round(Number(nextCfg.passingPercentage) || 33))),
        failStatusLabel: getFailStatusLabel(nextCfg.failStatusLabel),
        failGradeLabel: getFailGradeLabel(nextCfg.failGradeLabel),
        gradingScale: normalizeGradingScale(nextCfg.gradingScale),
      });
      setOfflineMsg(
        `Storage optimized! ${before.toFixed(1)} KB → ${after.toFixed(1)} KB saved.`
      );
      setTimeout(() => setOfflineMsg(''), 4500);
    } finally {
      setOptimizingImages(false);
    }
  };

  const handleRefreshCloud = async () => {
    if (!onRefreshFromCloud) return;
    setRefreshingCloud(true);
    try {
      await onRefreshFromCloud();
      setOfflineMsg('Cloud data refresh ho gaya.');
      setTimeout(() => setOfflineMsg(''), 3000);
    } finally {
      setRefreshingCloud(false);
    }
  };

  const handleSave = async () => {
    if (!isPrincipal) return;
    setSaving(true);
    setSavedMsg('');
    try {
      const cleanScale = normalizeGradingScale(form.gradingScale);
      await onSaveSchoolConfig({
        ...form,
        passingPercentage: Math.min(90, Math.max(1, Math.round(Number(form.passingPercentage) || 33))),
        failStatusLabel: getFailStatusLabel(form.failStatusLabel),
        failGradeLabel: getFailGradeLabel(form.failGradeLabel),
        gradingScale: cleanScale,
      });
      setSavedMsg('Saved to Cloud');
      setTimeout(() => setSavedMsg(''), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleGradeRowChange = (
    idx: number,
    patch: Partial<GradeRule>
  ) => {
    setForm((prev) => {
      const list = [...(prev.gradingScale || [])];
      if (!list[idx]) return prev;
      list[idx] = { ...list[idx], ...patch };
      return { ...prev, gradingScale: list };
    });
  };

  const handleAddGradeRow = () => {
    setForm((prev) => {
      const list = [...(prev.gradingScale || [])];
      if (list.length >= 10) return prev;
      list.push({ grade: 'G', minPercent: Math.max(1, Number(prev.passingPercentage) || 33) });
      return { ...prev, gradingScale: list };
    });
  };

  const handleRemoveGradeRow = (idx: number) => {
    setForm((prev) => {
      const list = [...(prev.gradingScale || [])];
      if (list.length <= 1) return prev;
      list.splice(idx, 1);
      return { ...prev, gradingScale: list };
    });
  };

  const handleApplyPassAll = async () => {
    if (!isPrincipal || !onApplyPassingToAllClasses) return;
    const pct = Math.min(90, Math.max(1, Math.round(Number(form.passingPercentage) || 33)));
    setApplyingPassAll(true);
    setPassAllMsg('');
    try {
      await onApplyPassingToAllClasses(pct);
      setPassAllMsg(`All ${classes.length} classes updated to ${pct}%`);
      setTimeout(() => setPassAllMsg(''), 3500);
    } finally {
      setApplyingPassAll(false);
    }
  };

  const handleDownloadBackup = () => {
    const payload = buildOfflineBackup(schoolConfig, classes, studentsByClass);
    downloadJsonBackup(payload);
    setOfflineMsg('Backup file download ho gayi.');
    setTimeout(() => setOfflineMsg(''), 3000);
  };

  const handleRestoreBackup = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as OfflineBackupPayload;
        if (!parsed || !parsed.schoolConfig || !Array.isArray(parsed.classes)) {
          setOfflineMsg('Invalid backup file format.');
          return;
        }
        restoreBackupToLocalCache(parsed);
        setOfflineMsg('Offline backup restore ho gaya.');
        onBackupRestored?.();
        setTimeout(() => setOfflineMsg(''), 3000);
      } catch {
        setOfflineMsg('Backup file read nahi ho saki.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleClearCache = () => {
    clearOfflineCache();
    setOfflineMsg('Local offline cache clear ho gaya.');
    setTimeout(() => setOfflineMsg(''), 3000);
  };

  const previewLogo = form.logoDataUrl || DEFAULT_CREST_PATH;

  const sectionCards = [
    {
      id: 'school' as const,
      title: 'Academy Profile & Logo',
      subtitle: 'School ka naam, logo, address, phone, report title aur session set karein.',
      badge: form.schoolName?.trim() || 'Setup School',
      icon: Building2,
      gradient: 'rs-bg-gradient-to-br rs-from-3b82f6 rs-to-1d4ed8',
      shadow: 'shadow-[0_14px_30px_-14px_rgba(37,99,235,0.55)]',
      activeChip: 'rs-bg-2563eb rs-text-white rs-border-2563eb',
    },
    {
      id: 'design' as const,
      title: 'Card Theme & Preview',
      subtitle: 'Result card ka color theme chunein aur live branding preview dekhein.',
      badge: resolveCardTheme(form.cardTheme).label,
      icon: Palette,
      gradient: 'rs-bg-gradient-to-br rs-from-9333ea rs-to-6d28d9',
      shadow: 'shadow-[0_14px_30px_-14px_rgba(124,58,237,0.55)]',
      activeChip: 'rs-bg-7c3aed rs-text-white rs-border-7c3aed',
    },
    {
      id: 'signatures' as const,
      title: 'Signatures & School Stamp',
      subtitle: 'Principal signature aur official school stamp upload ya hide/show karein.',
      badge:
        [form.principalSignatureDataUrl, form.teacherSignatureDataUrl, form.schoolStampDataUrl].filter(
          Boolean
        ).length + ' Uploaded',
      icon: PenTool,
      gradient: 'rs-bg-gradient-to-br rs-from-10b981 rs-to-047857',
      shadow: 'shadow-[0_14px_30px_-14px_rgba(5,150,105,0.55)]',
      activeChip: 'rs-bg-059669 rs-text-white rs-border-059669',
    },
    {
      id: 'grading' as const,
      title: 'Grading & Passing Rules',
      subtitle: 'Passing %, Fail / Supply label aur A+ to F grade scale customize karein.',
      badge: `${Math.min(90, Math.max(1, Math.round(Number(form.passingPercentage) || 33)))}% Pass`,
      icon: SlidersHorizontal,
      gradient: 'rs-bg-gradient-to-br rs-from-ff9800 rs-to-ea580c',
      shadow: 'shadow-[0_14px_30px_-14px_rgba(234,88,12,0.55)]',
      activeChip: 'rs-bg-ea580c rs-text-white rs-border-ea580c',
    },
    {
      id: 'backup' as const,
      title: 'Backup & Offline Sync',
      subtitle: 'App install, offline cache, device backup aur daily 24h cloud snapshots.',
      badge: isPrincipal
        ? `${snapshots.length} Snapshot${snapshots.length === 1 ? '' : 's'}`
        : isOnline
          ? 'Online Sync'
          : 'Offline',
      icon: Database,
      gradient: 'rs-bg-gradient-to-br rs-from-06b6d4 rs-to-0369a1',
      shadow: 'shadow-[0_14px_30px_-14px_rgba(2,132,199,0.55)]',
      activeChip: 'rs-bg-0284c7 rs-text-white rs-border-0284c7',
    },
    {
      id: 'excel' as const,
      title: 'Excel / CSV Import & Export',
      subtitle: 'Poori class ka Gazette / Award List Excel mein download karein ya Excel/CSV se bachay import karein.',
      badge: 'Gazette & Import',
      icon: FileSpreadsheet,
      gradient: 'rs-bg-gradient-to-br rs-from-10b981 rs-to-047857',
      shadow: 'shadow-[0_14px_30px_-14px_rgba(16,185,129,0.55)]',
      activeChip: 'rs-bg-059669 rs-text-white rs-border-059669',
    },
    {
      id: 'security' as const,
      title: 'Account & Password',
      subtitle: 'Apna role/profile dekhein, login password update karein aur console access.',
      badge: isPrincipal ? 'Principal' : 'Teacher',
      icon: KeyRound,
      gradient: 'rs-bg-gradient-to-br rs-from-f43f5e rs-to-be123c',
      shadow: 'shadow-[0_14px_30px_-14px_rgba(225,29,72,0.55)]',
      activeChip: 'rs-bg-e11d48 rs-text-white rs-border-e11d48',
    },
  ];

  const activeMeta = sectionCards.find((s) => s.id === activeSection) || null;
  const showSaveInHeader =
    isPrincipal &&
    (activeSection === 'school' ||
      activeSection === 'design' ||
      activeSection === 'signatures' ||
      activeSection === 'grading');

  return (
    <div className="settings-panel__box animate-view-in">
      {/* Vibrant Dynamic Header Banner */}
      <div
        className={`rs-relative rs-overflow-hidden rs-rounded-2xl rs-p-6 rs-text-white rs-flex rs-flex-wrap rs-items-center rs-justify-between rs-gap-4 rs-transition-all ${
          activeMeta
            ? `${activeMeta.gradient} ${activeMeta.shadow}`
            : 'grad-settings rs-shadow-0-12px-30px-12px-rgba-235-30-30-0-5'
        }`}
      >
        <div
          aria-hidden="true"
          className="settings-panel__box--2"
        />
        <div className="settings-panel__box--3">
          {activeSection !== 'hub' ? (
            <button
              type="button"
              onClick={() => setActiveSection('hub')}
              className="settings-panel__btn"
            >
              <ArrowLeft className="settings-panel__icon" />
              All Settings
            </button>
          ) : onBackToDashboard ? (
            <button
              type="button"
              onClick={onBackToDashboard}
              className="settings-panel__btn"
            >
              <ArrowLeft className="settings-panel__icon" />
              Dashboard
            </button>
          ) : null}
          <div>
            <h2 className="settings-panel__heading">
              {activeMeta ? activeMeta.title : 'Account Settings'}
            </h2>
            <p className="settings-panel__text">
              {activeMeta
                ? activeMeta.subtitle
                : 'Apni zaroorat ka section box select karein — har setting alag aur saaf tartib mein.'}
            </p>
          </div>
        </div>
        {showSaveInHeader && (
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="settings-panel__btn--2"
          >
            {savedMsg ? <Check className="settings-panel__icon--2" /> : <Save className="settings-panel__icon" />}
            {saving ? 'Saving...' : savedMsg || 'Save Settings'}
          </button>
        )}
      </div>

      {/* HUB VIEW: Colorful Section Boxes Grid */}
      {activeSection === 'hub' && (
        <div className="settings-panel__box--4">
          <div className="settings-panel__box--5">
            {sectionCards.map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setActiveSection(card.id)}
                  className={`rs-group rs-relative rs-overflow-hidden rs-rounded-3xl rs-p-6 rs-text-left rs-text-white rs-transition-all rs-duration-200 rs-h-translate-y-1 rs-act-translate-y-0 ${card.gradient} ${card.shadow}`}
                >
                  <div
                    aria-hidden="true"
                    className="settings-panel__box--6"
                  />
                  <div className="settings-panel__box--7">
                    <div className="settings-panel__box--8">
                      <div className="settings-panel__box--9">
                        <Icon className="settings-panel__icon--3" />
                      </div>
                      <span className="settings-panel__label">
                        {card.badge}
                      </span>
                    </div>

                    <div className="settings-panel__box--10">
                      <h3 className="settings-panel__subheading">
                        {card.title}
                      </h3>
                      <p className="settings-panel__text--2">
                        {card.subtitle}
                      </p>
                    </div>

                    <div className="settings-panel__box--11">
                      Open Section
                      <ChevronRight className="settings-panel__icon--4" />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {onOpenAdminPanel && (
            <div className="settings-panel__box--12">
              <div className="settings-panel__box--13">
                <div className="settings-panel__box--14">
                  <Lock className="settings-panel__icon--5" />
                </div>
                <div>
                  <p className="settings-panel__text--3">Website Owner Admin Console</p>
                  <p className="settings-panel__text--4">
                    Password-protected master panel — sirf website owner ke liye (Ctrl + Shift + A).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenAdminPanel}
                className="settings-panel__btn--3"
              >
                <Lock className="settings-panel__icon--6" />
                Open Console
              </button>
            </div>
          )}
          {onSignOut && (
            <div className="settings-panel__box--12">
              <div className="settings-panel__box--13">
                <div className="settings-panel__box--14">
                  <LogOut className="settings-panel__icon--5" />
                </div>
                <div>
                  <p className="settings-panel__text--3">
                    {offlineModeActive ? 'Exit Offline Session' : 'Sign Out (Logout)'}
                  </p>
                  <p className="settings-panel__text--4">
                    Signed in as {staffUser.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                className="settings-panel__btn--3"
              >
                <LogOut className="settings-panel__icon--6" />
                {offlineModeActive ? 'Exit Offline' : 'Sign Out'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Quick Colorful Section Switcher Strip (shown when inside any section) */}
      {activeSection !== 'hub' && (
        <div className="settings-panel__box--15">
          <div className="settings-panel__box--16">
            {sectionCards.map((card) => {
              const Icon = card.icon;
              const selected = activeSection === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setActiveSection(card.id)}
                  className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-3 rs-py-2 rs-text-xs rs-font-bold rs-rounded-xl rs-border rs-transition-colors rs-whitespace-nowrap rs-shrink-0 ${
                    selected
                      ? card.activeChip
                      : 'rs-bg-slate-50 rs-text-slate-600 rs-border-transparent rs-h-bg-slate-100 rs-h-text-slate-900'
                  }`}
                >
                  <Icon className="settings-panel__icon--6" />
                  {card.title.split(' ')[0]}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION: BACKUP & OFFLINE SYNC */}
      {activeSection === 'excel' && (
        <ExcelBulkPanel
          schoolConfig={schoolConfig}
          classes={classes}
          studentsByClass={studentsByClass}
          isPrincipal={isPrincipal}
          onBulkImportStudents={onBulkImportStudents}
        />
      )}

      {activeSection === 'backup' && (
      <div className="settings-panel__box--4">
      {/* Offline Support, App Install & Backup Card */}
      <div className="settings-panel__box--17">
        <div className="settings-panel__box--18">
          <div className="settings-panel__box--13">
            <div
              className={`rs-w-11 rs-h-11 rs-rounded-xl rs-flex rs-items-center rs-justify-center rs-shrink-0 ${
                isOnline ? 'rs-bg-emerald-50 rs-text-emerald-700' : 'rs-bg-amber-50 rs-text-amber-700'
              }`}
            >
              {isOnline ? <Wifi className="settings-panel__icon--7" /> : <WifiOff className="settings-panel__icon--7" />}
            </div>
            <div>
              <h3 className="settings-panel__subheading--2">
                Offline Support &amp; Device Backup
              </h3>
              <p className="settings-panel__text--5">
                {isOnline
                  ? 'Online — Tamam data cloud aur device dono par save ho raha hai.'
                  : 'Offline Mode — Kaam jaari rakhein, internet aate hi khud sync ho jayega.'}
              </p>
            </div>
          </div>
          <PWAInstallButton variant="settings" />
        </div>

        <div className="settings-panel__box--19">
          <div className="settings-panel__box--20">
            <p className="settings-panel__text--6 font-mono-num">
              {storageSummary.classCount}
            </p>
            <p className="settings-panel__text--7">Cached Classes</p>
          </div>
          <div className="settings-panel__box--20">
            <p className="settings-panel__text--6 font-mono-num">
              {storageSummary.studentCount}
            </p>
            <p className="settings-panel__text--7">Cached Students</p>
          </div>
          <div className="settings-panel__box--20">
            <p className="settings-panel__text--8 font-mono-num">
              {storageSummary.pendingCount}
            </p>
            <p className="settings-panel__text--7">Pending Sync</p>
          </div>
          <div className="settings-panel__box--20">
            <p className="settings-panel__text--9">
              {storageSummary.lastSyncedAt
                ? new Date(storageSummary.lastSyncedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'Ready'}
            </p>
            <p className="settings-panel__text--10">Last Sync</p>
          </div>
        </div>

        <div className="settings-panel__box--21">
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="settings-panel__btn--4"
          >
            <Download className="settings-panel__icon--6" />
            Download Offline Backup (JSON)
          </button>

          <label className="settings-panel__field-label">
            <Database className="settings-panel__icon--6" />
            Restore Backup
            <input
              type="file"
              accept="application/json"
              onChange={handleRestoreBackup}
              className="settings-panel__input"
            />
          </label>

          <button
            type="button"
            onClick={handleClearCache}
            className="settings-panel__btn--5"
          >
            <Trash2 className="settings-panel__icon--6" />
            Clear Local Cache
          </button>

          {onRefreshFromCloud && (
            <button
              type="button"
              disabled={refreshingCloud || !isOnline}
              onClick={handleRefreshCloud}
              className="settings-panel__btn--6"
            >
              <RefreshCw className={`rs-w-3_5 rs-h-3_5 ${refreshingCloud ? 'rs-animate-spin' : ''}`} />
              {refreshingCloud ? 'Syncing...' : 'Sync Cloud Now'}
            </button>
          )}

          {offlineMsg && (
            <span className="settings-panel__label--2">{offlineMsg}</span>
          )}
        </div>

        {(() => {
          const stats = getSchoolConfigBrandingStats(form);
          return (
            <div className="settings-panel__box--22">
              <div className="settings-panel__box--23">
                <span className="settings-panel__label--3">
                  <Zap className="settings-panel__icon--8" />
                  Storage Saver Active
                </span>
                <span>
                  Branding Images:{' '}
                  <strong className="settings-panel__strong font-mono-num">
                    {stats.totalKb.toFixed(1)} KB
                  </strong>
                </span>
                <span>
                  Cache-First Sync:{' '}
                  <strong className="settings-panel__strong">30 min</strong> (saves reads on refresh)
                </span>
              </div>
              {isPrincipal && stats.needsOptimization && (
                <button
                  type="button"
                  disabled={optimizingImages}
                  onClick={handleOptimizeExistingImages}
                  className="settings-panel__btn--7"
                >
                  <Zap className="settings-panel__icon--6" />
                  {optimizingImages ? 'Compressing...' : 'Compress Existing Images'}
                </button>
              )}
            </div>
          );
        })()}
      </div>

      {/* Automated Daily Cloud Backup Snapshots (Principal Only · Premium Feature) */}
      {isPrincipal && (
        <div className="settings-panel__box--17">
          <div className="settings-panel__box--18">
            <div className="settings-panel__box--13">
              <div className="settings-panel__box--24">
                <History className="settings-panel__icon--7" />
              </div>
              <div>
                <div className="settings-panel__box--25">
                  <h3 className="settings-panel__subheading--2">
                    Daily Cloud Backup Snapshots
                  </h3>
                  {hasCloudBackup ? (
                    <span className="settings-panel__label--4">
                      Auto-backup active · Every 24h
                    </span>
                  ) : (
                    <span className="settings-panel__label--5">
                      Premium Plan Feature
                    </span>
                  )}
                </div>
                <p className="settings-panel__text--11">
                  Har 24 ghante baad compressed cloud snapshot khud save hota hai (akhri {DAILY_SNAPSHOT_KEEP_COUNT} din mehfooz). Kisi bhi tareekh par 1 click se restore karein.
                </p>
              </div>
            </div>
            {hasCloudBackup && (
              <button
                type="button"
                disabled={snapBusy || !isOnline || classes.length === 0}
                onClick={handleManualSnapshot}
                className="settings-panel__btn--8"
              >
                <CloudUpload className="settings-panel__icon" />
                {snapBusy ? 'Backing up...' : 'Backup Now'}
              </button>
            )}
          </div>

          {!hasCloudBackup && (
            <div className="settings-panel__box--26">
              <div className="settings-panel__box--27">
                <Lock className="settings-panel__icon--9" />
                <div>
                  <p className="settings-panel__text--12">
                    Cloud Backup sirf Premium Plan mein available hai (Rs. 18,000 / 1 Year)
                  </p>
                  <p className="settings-panel__text--13">
                    Aap ka maujooda plan <strong>{currentPlan.name}</strong> hai. Automated daily cloud backup &amp; priority support unlock karne ke liye Admin se rabta karein: <strong>0323-8849928</strong>.
                  </p>
                </div>
              </div>
            </div>
          )}

          {hasCloudBackup && (
          <>
          {snapErr && (
            <div
              role="alert"
              className="settings-panel__box--28"
            >
              {snapErr}
            </div>
          )}

          {snapMsg && (
            <div className="settings-panel__box--29">
              <Check className="settings-panel__icon--10" />
              {snapMsg}
            </div>
          )}

          {snapshots.length === 0 ? (
            <div className="settings-panel__box--30">
              <History className="settings-panel__icon--11" />
              <p className="settings-panel__text--14">Abhi koi cloud snapshot save nahi hua</p>
              <p className="settings-panel__text--10">
                &ldquo;Backup Now&rdquo; dabayein ya app online khulne par rozana auto-backup khud ban jayega.
              </p>
            </div>
          ) : (
            <div className="settings-panel__box--31">
              <table className="settings-panel__table">
                <thead>
                  <tr className="settings-panel__row">
                    <th className="settings-panel__th">Date</th>
                    <th className="settings-panel__th--2">Contents</th>
                    <th className="settings-panel__th--2">Size</th>
                    <th className="settings-panel__th--2">Type</th>
                    <th className="settings-panel__th--3">Actions</th>
                  </tr>
                </thead>
                <tbody className="settings-panel__tbody">
                  {snapshots.map((rec) => {
                    const isRestoring = restoringSnapKey === rec.dateKey;
                    const isConfirming = confirmRestoreKey === rec.dateKey;
                    const isDeleting = deletingSnapKey === rec.dateKey;
                    return (
                      <tr key={rec.dateKey} className="settings-panel__row--2">
                        <td className="settings-panel__td font-mono-num">
                          {rec.dateKey}
                        </td>
                        <td className="settings-panel__td--2 font-mono-num">
                          {rec.classCount} classes · {rec.studentCount} students
                        </td>
                        <td className="settings-panel__td--2 font-mono-num">
                          {formatSnapshotSizeKb(rec.sizeBytes)}
                        </td>
                        <td className="settings-panel__th--2">
                          <span
                            className={`rs-px-2 rs-py-0_5 rs-text-10px rs-font-bold rs-rounded ${
                              rec.trigger === 'auto'
                                ? 'rs-bg-blue-50 rs-text-blue-700 rs-border rs-border-blue-200'
                                : 'rs-bg-slate-100 rs-text-slate-700 rs-border rs-border-slate-200'
                            }`}
                          >
                            {rec.trigger === 'auto' ? 'Auto' : 'Manual'}
                          </span>
                        </td>
                        <td className="settings-panel__th--3">
                          <div className="settings-panel__box--32">
                            {isConfirming ? (
                              <>
                                <button
                                  type="button"
                                  disabled={isRestoring}
                                  onClick={() => handleRestoreSnapshot(rec)}
                                  className="settings-panel__btn--9"
                                >
                                  <Check className="settings-panel__icon--12" />
                                  Confirm Restore
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRestoreKey(null)}
                                  className="settings-panel__btn--10"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={isRestoring || !isOnline}
                                  onClick={() => setConfirmRestoreKey(rec.dateKey)}
                                  className="settings-panel__btn--11"
                                >
                                  <RotateCcw className="settings-panel__icon--12" />
                                  {isRestoring ? 'Restoring...' : 'Restore'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isDeleting || !isOnline}
                                  onClick={() => handleDeleteSnapshot(rec.dateKey)}
                                  className="settings-panel__btn--12"
                                  title="Delete snapshot"
                                >
                                  <Trash2 className="settings-panel__icon--6" />
                                </button>
                              </>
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
          </>
          )}
        </div>
      )}
      </div>
      )}

      {/* SECTION: ACCOUNT & PASSWORD (Profile Card) */}
      {activeSection === 'security' && (
      <div className="settings-panel__box--4">
      <div className="settings-panel__box--33">
        <div className="settings-panel__box--34">
          <div className="settings-panel__box--35">
            {isPrincipal ? <ShieldCheck className="settings-panel__icon--13" /> : <UserCheck className="settings-panel__icon--13" />}
          </div>
          <div>
            <h2 className="settings-panel__text--6">{staffUser.displayName}</h2>
            <p className="settings-panel__text--5">
              {staffUser.email} ·{' '}
              <span className="settings-panel__label--6">
                {isPrincipal ? 'Principal Account (Full Control)' : 'Class Teacher Account'}
              </span>
            </p>
            <div className="settings-panel__box--36">
              <span className={`rs-inline-flex rs-items-center rs-px-2 rs-py-0_5 rs-rounded-md rs-border rs-text-10px rs-font-extrabold ${currentPlan.badgeClass}`}>
                {currentPlan.name} Plan ({currentPlan.priceLabel})
              </span>
              <span className="settings-panel__label--7 font-mono-num">
                AI Scan: {currentPlan.dailyScanLimit}/day default
              </span>
            </div>
          </div>
        </div>
        <div className="settings-panel__box--37">
          {isPrincipal ? (
            <span>Access: All {classes.length} Classes</span>
          ) : (
            <span>
              Assigned Classes:{' '}
              {classes.length > 0
                ? classes.map((c) => `Class ${c.name}`).join(', ')
                : 'None assigned'}
            </span>
          )}
        </div>
      </div>

      {/* Account Login Password Change (Updates Firebase Auth & alerts admin audit log) */}
      <ChangeAccountPasswordCard staffUser={staffUser} />

      {/* Discreet Website-Owner-only Admin Access Console Trigger (Password-Protected) */}
      {onOpenAdminPanel && (
        <div className="settings-panel__box--38">
          <div className="settings-panel__box--13">
            <div className="settings-panel__box--39">
              <Lock className="settings-panel__icon" />
            </div>
            <div>
              <p className="settings-panel__text--15">
                Website Owner Admin Console
              </p>
              <p className="settings-panel__text--7">
                Password-protected master console — sirf website owner ke liye (Shortcut: Ctrl + Shift + A).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenAdminPanel}
            className="settings-panel__btn--13"
          >
            <Lock className="settings-panel__icon--6" />
            Open Console
          </button>
        </div>
      )}
      </div>
      )}

      {/* SECTION: CARD THEME & PREVIEW */}
      {activeSection === 'design' && (
      <div className="settings-panel__box--4">
      {/* Live Paper Header, Theme & Signatures Preview */}
      {(() => {
        const activeTheme = resolveCardTheme(form.cardTheme);
        return (
          <div className="settings-panel__box--17">
            <div className="settings-panel__box--40">
              <div>
                <h3 className="settings-panel__subheading--2">
                  Live Result Card Branding Preview
                </h3>
                <p className="settings-panel__text--5">
                  Har result card sirf aap ke school ki identity ke sath Monthly Personal Report style mein print hoga.
                </p>
              </div>
              {isPrincipal && (
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  className="settings-panel__btn--14"
                >
                  {savedMsg ? <Check className="settings-panel__icon--6" /> : <Save className="settings-panel__icon--6" />}
                  {saving ? 'Saving...' : savedMsg || 'Save Branding'}
                </button>
              )}
            </div>

            <div className={`rs-border-2 ${activeTheme.outerBorder} rs-p-2 rs-bg-white`}>
              <div className={`rs-border ${activeTheme.innerBorder} rs-p-4 rs-sm-p-5 rs-space-y-4`}>
                <div className={`rs-h-1_5 rs-w-full ${activeTheme.topAccentBar} rs-mt-4 rs-sm-mt-5 rs-mx-4 rs-sm-mx-5 rs-mb-3`} style={{ width: 'calc(100% + 2.5rem)' }} />
                <div className="settings-panel__box--41">
                  <img
                    src={previewLogo}
                    alt="Academy Logo Preview"
                    width={80}
                    height={80}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="settings-panel__img"
                  />
                  <div className="settings-panel__box--42">
                    <h4 className={`rs-text-lg rs-sm-text-2xl rs-font-extrabold rs-tracking-tight rs-uppercase ${activeTheme.headingText}`}>
                      {form.schoolName || 'School / Academy Name'}
                    </h4>
                    {form.subtitle && (
                      <p className="settings-panel__text--16">
                        {form.subtitle}
                      </p>
                    )}
                    {(form.address || form.contact) && (
                      <p className="settings-panel__text--17">
                        {form.address}
                        {form.address && form.contact ? ' · ' : ''}
                        {form.contact ? `Phone: ${form.contact}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="settings-panel__box--43" />
                </div>

                <div className={`${activeTheme.bannerBg} ${activeTheme.bannerText} rs-py-1_5 rs-px-4 rs-text-center`}>
                  <span className="settings-panel__label--8">
                    {form.reportTitle || 'Student Progress Report'} ({form.examSession || 'Session'})
                  </span>
                </div>

                {/* School Stamp, QR Code & Principal Signature Preview Row */}
                {(() => {
                  const showStamp = form.showSchoolStamp !== false;
                  const showQr = form.showQrCode !== false;
                  const showPrincipal = form.showPrincipalSignature !== false;
                  const activeCount = [showStamp, showQr, showPrincipal].filter(Boolean).length;
                  if (activeCount === 0) {
                    return (
                      <div className="settings-panel__box--44">
                        School Stamp, QR Code &amp; Principal Signature result card par hidden hain.
                      </div>
                    );
                  }
                  const gridCols =
                    activeCount === 3
                      ? 'grid-cols-3'
                      : activeCount === 2
                        ? 'grid-cols-2'
                        : 'grid-cols-1 max-w-xs mx-auto';
                  return (
                    <div
                      className={`rs-grid rs-gap-4 rs-sm-gap-6 rs-pt-4 rs-text-center rs-text-11px rs-font-semibold rs-text-slate-700 rs-items-end ${gridCols}`}
                    >
                      {showStamp && (
                        <div className="settings-panel__box--45">
                          <div className="settings-panel__box--46">
                            {form.schoolStampDataUrl && (
                              <img
                                src={form.schoolStampDataUrl}
                                alt="School Stamp"
                                width={72}
                                height={48}
                                loading="lazy"
                                decoding="async"
                                className="settings-panel__img--2"
                              />
                            )}
                          </div>
                          <div className={`rs-w-full rs-border-t ${activeTheme.sigBorder} rs-pt-1`}>
                            Official School Stamp
                          </div>
                        </div>
                      )}
                      {showQr && (
                        <div className="settings-panel__box--45">
                          <div className="settings-panel__box--47">
                            <QrCode className="settings-panel__icon--14" aria-hidden="true" />
                          </div>
                          <span className="settings-panel__label--9">
                            Scan to Verify
                          </span>
                        </div>
                      )}
                      {showPrincipal && (
                        <div className="settings-panel__box--45">
                          <div className="settings-panel__box--48">
                            {form.principalSignatureDataUrl && (
                              <img
                                src={form.principalSignatureDataUrl}
                                alt="Principal Signature"
                                width={120}
                                height={40}
                                loading="lazy"
                                decoding="async"
                                className="settings-panel__img--3"
                              />
                            )}
                          </div>
                          <div className={`rs-w-full rs-border-t ${activeTheme.sigBorder} rs-pt-1`}>
                            {form.principalSignatureLabel || 'Principal Signature'}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Card Design / Color Theme & Result Style Selector */}
      <div className="settings-panel__box--49">
        <div className="settings-panel__box--50">
          <div className="settings-panel__box--13">
            <div className="settings-panel__box--51">
              <Palette className="settings-panel__icon--7" />
            </div>
            <div>
              <h3 className="settings-panel__subheading--3">
                Result Card Design, Color Theme &amp; Style
              </h3>
              <p className="settings-panel__text--5">
                Apne school ke mutabiq card ka color theme aur layout style chunein — PDF aur Print dono mein wahi style lagega.
              </p>
            </div>
          </div>
          {isPrincipal && (
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="settings-panel__btn--15"
            >
              {savedMsg ? <Check className="settings-panel__icon" /> : <Save className="settings-panel__icon" />}
              {saving ? 'Saving...' : savedMsg || 'Save Theme'}
            </button>
          )}
        </div>

        {/* Color Themes */}
        <div className="settings-panel__box--52">
          <p className="settings-panel__text--18">
            1. Card Color Theme
          </p>
          <div className="settings-panel__box--53">
            {CARD_THEME_LIST.map((theme) => {
              const selected = resolveCardTheme(form.cardTheme).id === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  disabled={!isPrincipal}
                  onClick={() =>
                    setForm((prev) => ({ ...prev, cardTheme: theme.id as CardTheme }))
                  }
                  className={`rs-text-left rs-p-4 rs-rounded-xl rs-border-2 rs-transition-all rs-dis-opacity-75 ${
                    selected
                      ? 'rs-border-slate-900 rs-bg-slate-50 rs-shadow-sm'
                      : 'rs-border-slate-200 rs-h-border-slate-400 rs-bg-white'
                  }`}
                >
                  <div className="settings-panel__box--54">
                    <div className="settings-panel__box--55">
                      <span
                        className="settings-panel__label--10"
                        style={{ backgroundColor: theme.swatchPrimary }}
                      />
                      <span
                        className="settings-panel__label--10"
                        style={{ backgroundColor: theme.swatchSecondary }}
                      />
                      <span
                        className="settings-panel__label--10"
                        style={{ backgroundColor: theme.swatchAccent }}
                      />
                    </div>
                    {selected && (
                      <span className="settings-panel__label--11">
                        <Check className="settings-panel__icon--6" />
                        Selected
                      </span>
                    )}
                  </div>
                  <p className="settings-panel__text--19">{theme.label}</p>
                  <p className="settings-panel__text--11">{theme.subtitle}</p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      </div>
      )}

      {/* SECTION: GRADING & PASSING RULES */}
      {activeSection === 'grading' && (
      <>
      {/* Academy Passing Marks %, Fail/Supply Label & Grading Scale Rules */}
      {(() => {
        const currentScale = form.gradingScale || [];
        const liveScalePreview = formatGradeScaleDisplay(
          currentScale,
          Math.min(90, Math.max(1, Math.round(Number(form.passingPercentage) || 33))),
          form.failGradeLabel
        );
        const activeFailLabel = getFailStatusLabel(form.failStatusLabel);
        const activeFailGrade = getFailGradeLabel(form.failGradeLabel);

        return (
          <div className="settings-panel__box--49">
            <div className="settings-panel__box--50">
              <div className="settings-panel__box--13">
                <div className="settings-panel__box--51">
                  <SlidersHorizontal className="settings-panel__icon--7" />
                </div>
                <div>
                  <h3 className="settings-panel__subheading--3">
                    Passing Marks %, Fail Label &amp; Grading Scale
                  </h3>
                  <p className="settings-panel__text--5">
                    Har academy ka apna passing % (33%, 40% waghera), non-pass label (FAIL / SUPPLY / COMPARTMENT), aur grading scale yahan set karein.
                  </p>
                </div>
              </div>
              {isPrincipal && (
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  className="settings-panel__btn--15"
                >
                  {savedMsg ? <Check className="settings-panel__icon" /> : <Save className="settings-panel__icon" />}
                  {saving ? 'Saving...' : savedMsg || 'Save Grading Rules'}
                </button>
              )}
            </div>

            {/* One-Click Presets */}
            {isPrincipal && (
              <div className="settings-panel__box--56">
                <p className="settings-panel__text--18">
                  Quick Presets
                </p>
                <div className="settings-panel__box--57">
                  {GRADING_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          passingPercentage: preset.passingPercentage,
                          failStatusLabel: preset.failStatusLabel,
                          failGradeLabel: preset.failGradeLabel,
                          gradingScale: preset.gradingScale.map((g) => ({ ...g })),
                        }))
                      }
                      className="settings-panel__box--58"
                    >
                      <p className="settings-panel__text--20">{preset.label}</p>
                      <p className="settings-panel__text--10">{preset.subtitle}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Passing Percentage & Fail/Supply/Compartment Label */}
            <div className="settings-panel__box--59">
              <div className="settings-panel__box--60">
                <label className="settings-panel__field-label--2">
                  Default Passing Marks (%)
                </label>
                <div className="settings-panel__box--61">
                  <input
                    type="number"
                    min={1}
                    max={90}
                    disabled={!isPrincipal}
                    value={form.passingPercentage}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        passingPercentage: Math.min(90, Math.max(1, Number(e.target.value) || 33)),
                      }))
                    }
                    className="settings-panel__box--62 font-mono-num"
                  />
                  <span className="settings-panel__label--12">%</span>
                  {isPrincipal && onApplyPassingToAllClasses && classes.length > 0 && (
                    <button
                      type="button"
                      disabled={applyingPassAll}
                      onClick={handleApplyPassAll}
                      className="settings-panel__btn--16"
                    >
                      {applyingPassAll ? 'Applying...' : 'Apply to All Classes'}
                    </button>
                  )}
                </div>
                {passAllMsg && (
                  <p className="settings-panel__text--21">{passAllMsg}</p>
                )}
                <p className="settings-panel__text--7">
                  Nayi classes aur default rules par yahi % lagu hoga.
                </p>
              </div>

              <div className="settings-panel__box--63">
                <label className="settings-panel__field-label--2">
                  Fail / Supply / Compartment Label
                </label>
                <input
                  type="text"
                  maxLength={24}
                  disabled={!isPrincipal}
                  value={form.failStatusLabel || ''}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, failStatusLabel: e.target.value.toUpperCase() }))
                  }
                  placeholder="FAIL, SUPPLY, COMPARTMENT..."
                  className="settings-panel__input--2"
                />
                {isPrincipal && (
                  <div className="settings-panel__box--64">
                    {FAIL_STATUS_PRESETS.map((lbl) => {
                      const active = activeFailLabel === lbl;
                      return (
                        <button
                          key={lbl}
                          type="button"
                          onClick={() => setForm((prev) => ({ ...prev, failStatusLabel: lbl }))}
                          className={`rs-px-2_5 rs-py-1 rs-text-11px rs-font-bold rs-rounded-md rs-border rs-transition-colors ${
                            active
                              ? 'rs-bg-red-700 rs-text-white rs-border-red-700'
                              : 'rs-bg-slate-50 rs-text-slate-700 rs-border-slate-200 rs-h-border-slate-400'
                          }`}
                        >
                          {lbl}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="settings-panel__box--65">
                <label className="settings-panel__field-label--2">
                  Fail Grade Symbol
                </label>
                <input
                  type="text"
                  maxLength={8}
                  disabled={!isPrincipal}
                  value={form.failGradeLabel || ''}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, failGradeLabel: e.target.value.toUpperCase() }))
                  }
                  placeholder="F"
                  className="settings-panel__input--2 font-mono-num"
                />
                <p className="settings-panel__text--7">
                  e.g. <strong className="font-mono-num">F</strong>, <strong className="font-mono-num">S</strong>, ya <strong className="font-mono-num">U</strong>
                </p>
              </div>
            </div>

            {/* Custom Grading Scale Tiers */}
            <div className="settings-panel__box--66">
              <div className="settings-panel__box--40">
                <div>
                  <p className="settings-panel__text--18">
                    Custom Grading Scale (Min % → Grade)
                  </p>
                  <p className="settings-panel__text--7">
                    Save karte hi grades baray percentage se chotay percentage ki tarteeb mein auto-sort ho jayenge.
                  </p>
                </div>
                {isPrincipal && currentScale.length < 10 && (
                  <button
                    type="button"
                    onClick={handleAddGradeRow}
                    className="settings-panel__btn--17"
                  >
                    <Plus className="settings-panel__icon--6" />
                    Add Grade Tier
                  </button>
                )}
              </div>

              <div className="settings-panel__box--67">
                {currentScale.map((row, idx) => (
                  <div
                    key={idx}
                    className="settings-panel__box--68"
                  >
                    <input
                      type="text"
                      maxLength={8}
                      disabled={!isPrincipal}
                      value={row.grade}
                      onChange={(e) => handleGradeRowChange(idx, { grade: e.target.value })}
                      placeholder="A+"
                      className="settings-panel__input--3"
                    />
                    <span className="settings-panel__label--13">≥</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      disabled={!isPrincipal}
                      value={row.minPercent}
                      onChange={(e) =>
                        handleGradeRowChange(idx, {
                          minPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                        })
                      }
                      className="settings-panel__input--3 font-mono-num"
                    />
                    <span className="settings-panel__label--13">%</span>
                    {isPrincipal && currentScale.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveGradeRow(idx)}
                        className="settings-panel__btn--18"
                        title="Remove grade tier"
                      >
                        <Trash2 className="settings-panel__icon--6" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="settings-panel__box--69">
                <div className="settings-panel__box--70 font-mono-num">
                  <span className="settings-panel__label--14">
                    Preview:
                  </span>
                  {liveScalePreview.map((item) => (
                    <span
                      key={`${item.grade}_${item.range}`}
                      className={`rs-px-2 rs-py-0_5 rs-rounded-md rs-border rs-text-11px rs-font-bold ${
                        item.grade === activeFailGrade && item.range.startsWith('<')
                          ? 'rs-bg-red-50 rs-border-red-200 rs-text-red-700'
                          : 'rs-bg-white rs-border-slate-200 rs-text-slate-800'
                      }`}
                    >
                      {item.grade}: {item.range}
                    </span>
                  ))}
                </div>
                <span className="settings-panel__label--15">
                  Below {form.passingPercentage}% → {activeFailLabel} ({activeFailGrade})
                </span>
              </div>
            </div>
          </div>
        );
      })()}
      </>
      )}

      {/* SECTION: SIGNATURES & SCHOOL STAMP */}
      {activeSection === 'signatures' && (
      <div className="settings-panel__box--49">
        <div className="settings-panel__box--50">
          <div className="settings-panel__box--13">
            <div className="settings-panel__box--51">
              <PenTool className="settings-panel__icon--7" />
            </div>
            <div>
              <h3 className="settings-panel__subheading--3">
                Digital Signatures &amp; School Stamp
              </h3>
              <p className="settings-panel__text--5">
                Official School Stamp aur Principal Signature ki image (PNG/JPG) upload karein — aur neeche se chunein ke result card par print ho ya nahi.
              </p>
            </div>
          </div>
          {isPrincipal && (
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="settings-panel__btn--15"
            >
              {savedMsg ? <Check className="settings-panel__icon" /> : <Save className="settings-panel__icon" />}
              {saving ? 'Saving...' : savedMsg || 'Save Signatures'}
            </button>
          )}
        </div>

        <div className="settings-panel__box--57">
          <label
            className={`rs-flex rs-items-center rs-justify-between rs-gap-3 rs-rounded-xl rs-border rs-p-3_5 rs-transition-colors ${
              isPrincipal ? 'rs-cursor-pointer rs-h-bg-slate-50' : 'rs-opacity-70'
            } ${
              form.showSchoolStamp !== false
                ? 'rs-border-emerald-200 rs-bg-emerald-50-50'
                : 'rs-border-slate-200 rs-bg-slate-50-60'
            }`}
          >
            <div>
              <p className="settings-panel__text--15">Show School Stamp on Result Card</p>
              <p className="settings-panel__text--7">
                {form.showSchoolStamp !== false
                  ? 'ON — Official School Stamp result card par show hogi.'
                  : 'OFF — Official School Stamp result card par nahi aayegi.'}
              </p>
            </div>
            <input
              type="checkbox"
              disabled={!isPrincipal}
              checked={form.showSchoolStamp !== false}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, showSchoolStamp: e.target.checked }))
              }
              className="settings-panel__input--4"
            />
          </label>

          <label
            className={`rs-flex rs-items-center rs-justify-between rs-gap-3 rs-rounded-xl rs-border rs-p-3_5 rs-transition-colors ${
              isPrincipal ? 'rs-cursor-pointer rs-h-bg-slate-50' : 'rs-opacity-70'
            } ${
              form.showQrCode !== false
                ? 'rs-border-emerald-200 rs-bg-emerald-50-50'
                : 'rs-border-slate-200 rs-bg-slate-50-60'
            }`}
          >
            <div>
              <p className="settings-panel__text--15">
                Show QR Code on Result Card
              </p>
              <p className="settings-panel__text--7">
                {form.showQrCode !== false
                  ? 'ON — Card aur PDF par QR code show hoga (auto-verified).'
                  : 'OFF — Card aur PDF par QR code nahi aayega.'}
              </p>
            </div>
            <input
              type="checkbox"
              disabled={!isPrincipal}
              checked={form.showQrCode !== false}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, showQrCode: e.target.checked }))
              }
              className="settings-panel__input--4"
            />
          </label>

          <label
            className={`rs-flex rs-items-center rs-justify-between rs-gap-3 rs-rounded-xl rs-border rs-p-3_5 rs-transition-colors ${
              isPrincipal ? 'rs-cursor-pointer rs-h-bg-slate-50' : 'rs-opacity-70'
            } ${
              form.showPrincipalSignature !== false
                ? 'rs-border-emerald-200 rs-bg-emerald-50-50'
                : 'rs-border-slate-200 rs-bg-slate-50-60'
            }`}
          >
            <div>
              <p className="settings-panel__text--15">
                Show Principal Signature on Result Card
              </p>
              <p className="settings-panel__text--7">
                {form.showPrincipalSignature !== false
                  ? 'ON — Principal Signature result card par show hoga.'
                  : 'OFF — Principal Signature result card par nahi aayega.'}
              </p>
            </div>
            <input
              type="checkbox"
              disabled={!isPrincipal}
              checked={form.showPrincipalSignature !== false}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, showPrincipalSignature: e.target.checked }))
              }
              className="settings-panel__input--4"
            />
          </label>
        </div>

        <div className="settings-panel__box--71">
          {(
            [
              {
                key: 'schoolStampDataUrl' as const,
                title: 'Official School Stamp',
                desc: 'Result card ke bottom left/center slot mein print hogi.',
                icon: Stamp,
              },
              {
                key: 'principalSignatureDataUrl' as const,
                title: 'Principal Signature / Stamp',
                desc: 'Result card ke right corner mein print hoga.',
                icon: PenTool,
              },
            ]
          ).map((slot) => {
            const Icon = slot.icon;
            const value = form[slot.key] || '';
            return (
              <div
                key={slot.key}
                className="settings-panel__box--72"
              >
                <div className="settings-panel__box--73">
                  {value ? (
                    <img
                      src={value}
                      alt={slot.title}
                      width={160}
                      height={80}
                      loading="lazy"
                      decoding="async"
                      className="settings-panel__img--4"
                    />
                  ) : (
                    <div className="settings-panel__box--74">
                      <Icon className="settings-panel__icon--7" />
                      <span className="settings-panel__label--16">No image uploaded</span>
                    </div>
                  )}
                </div>
                <div>
                  <p className="settings-panel__text--15">{slot.title}</p>
                  <p className="settings-panel__text--10">{slot.desc}</p>
                  {value && (
                    <span className="settings-panel__label--17 font-mono-num">
                      {formatDataUrlSizeKb(value)}
                    </span>
                  )}
                </div>
                {isPrincipal && (
                  <div className="settings-panel__box--75">
                    <label className="settings-panel__field-label--3">
                      <Upload className="settings-panel__icon--6" />
                      {value ? 'Change' : 'Upload'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleSignatureUpload(slot.key)}
                        className="settings-panel__input"
                      />
                    </label>
                    {value && (
                      <button
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, [slot.key]: '' }))}
                        className="settings-panel__btn--19"
                      >
                        <Trash2 className="settings-panel__icon--6" />
                        Remove
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      )}

      {/* SECTION: ACADEMY PROFILE & LOGO */}
      {activeSection === 'school' && (
      <div className="settings-panel__box--76">
        <div className="settings-panel__box--50">
          <div>
            <h3 className="settings-panel__text--6">
              School / Academy Profile & Logo Settings
            </h3>
            <p className="settings-panel__text--5">
              Apne school ya academy ka naam, address, contact number, aur logo yahan set karein.
            </p>
          </div>
          {isPrincipal ? (
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="settings-panel__btn--20"
            >
              {savedMsg ? <Check className="settings-panel__icon" /> : <Save className="settings-panel__icon" />}
              {saving ? 'Saving...' : savedMsg || 'Save School Settings'}
            </button>
          ) : (
            <span className="settings-panel__label--18">
              <Lock className="settings-panel__icon--6" />
              Only Principal can edit school branding
            </span>
          )}
        </div>

        <div className="settings-panel__box--77">
          {/* Logo Upload Box */}
          <div className="settings-panel__box--78">
            <img
              src={previewLogo}
              alt="School Logo"
              width={96}
              height={96}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="settings-panel__img--5"
            />
            <p className="settings-panel__text--22">Academy / School Logo</p>
            <p className="settings-panel__text--23">
              Auto-compressed WebP/JPEG (low storage) jo paper header par print hoga.
            </p>
            {form.logoDataUrl && (
              <span className="settings-panel__label--19 font-mono-num">
                Size: {formatDataUrlSizeKb(form.logoDataUrl)}
              </span>
            )}
            {isPrincipal && (
              <div className="settings-panel__box--56">
                <label className="settings-panel__field-label--4">
                  <Upload className="settings-panel__icon" />
                  Upload Logo
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleLogoUpload}
                    className="settings-panel__input"
                  />
                </label>
                {form.logoDataUrl && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, logoDataUrl: '' }))}
                      className="settings-panel__btn--21"
                    >
                      Use Default Crest
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Text Fields */}
          <div className="settings-panel__box--79">
            <div className="settings-panel__box--80">
              <label className="settings-panel__field-label--5">
                School / Academy Name *
              </label>
              <input
                type="text"
                disabled={!isPrincipal}
                value={form.schoolName}
                onChange={(e) => setForm((p) => ({ ...p, schoolName: e.target.value }))}
                placeholder="e.g. New Lahore Science Academy"
                className="settings-panel__input--5"
              />
            </div>

            <div>
              <label className="settings-panel__field-label--5">
                Subtitle / Project Name
              </label>
              <input
                type="text"
                disabled={!isPrincipal}
                value={form.subtitle}
                onChange={(e) => setForm((p) => ({ ...p, subtitle: e.target.value }))}
                placeholder="e.g. Secondary Project UMS School"
                className="settings-panel__input--5"
              />
            </div>

            <div>
              <label className="settings-panel__field-label--5">
                Contact Number(s)
              </label>
              <input
                type="text"
                disabled={!isPrincipal}
                value={form.contact || ''}
                onChange={(e) => setForm((p) => ({ ...p, contact: e.target.value }))}
                placeholder="e.g. 0323-8484699, 0309-942713"
                className="settings-panel__input--5 font-mono-num"
              />
            </div>

            <div className="settings-panel__box--80">
              <label className="settings-panel__field-label--5">
                Academy Address
              </label>
              <input
                type="text"
                disabled={!isPrincipal}
                value={form.address}
                onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                placeholder="Street, Town, City"
                className="settings-panel__input--5"
              />
            </div>

            <div>
              <label className="settings-panel__field-label--5">
                Paper Report Title
              </label>
              <input
                type="text"
                disabled={!isPrincipal}
                value={form.reportTitle}
                onChange={(e) => setForm((p) => ({ ...p, reportTitle: e.target.value }))}
                className="settings-panel__input--5"
              />
            </div>

            <div>
              <label className="settings-panel__field-label--5">
                Session / Year
              </label>
              <input
                type="text"
                disabled={!isPrincipal}
                value={form.examSession}
                onChange={(e) => setForm((p) => ({ ...p, examSession: e.target.value }))}
                className="settings-panel__input--5"
              />
            </div>

            <div className="settings-panel__box--80">
              <label className="settings-panel__field-label--5">
                Principal Sign Label
              </label>
              <input
                type="text"
                disabled={!isPrincipal}
                value={form.principalSignatureLabel}
                onChange={(e) =>
                  setForm((p) => ({ ...p, principalSignatureLabel: e.target.value }))
                }
                className="settings-panel__input--5"
              />
            </div>
          </div>
        </div>
      </div>
      )}
    </div>
  );
}

function ChangeAccountPasswordCard({ staffUser }: { staffUser: StaffUser }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const fbUser = auth.currentUser;
  const hasPasswordProvider = Boolean(
    fbUser?.providerData.some((p) => p.providerId === 'password')
  );

  if (!hasPasswordProvider) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!fbUser || !fbUser.email) {
      setErrorMsg('Please sign in again to change your password.');
      return;
    }
    if (newPassword.length < 6) {
      setErrorMsg('Naya password kam az kam 6 characters ka hona chahiye.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Naya password aur confirm password match nahi kar rahe.');
      return;
    }
    if (currentPassword === newPassword) {
      setErrorMsg('Naya password purane password se alag hona chahiye.');
      return;
    }

    setBusy(true);
    try {
      const cred = EmailAuthProvider.credential(fbUser.email, currentPassword);
      await reauthenticateWithCredential(fbUser, cred);
      await updatePassword(fbUser, newPassword);
      await recordPasswordChanged(staffUser);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccessMsg('Aap ka login password successfully update ho gaya hai.');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        setErrorMsg('Current password ghalat hai. Dobara check karein.');
      } else if (code === 'auth/weak-password') {
        setErrorMsg('Password weak hai. Kam az kam 6 characters aur numbers use karein.');
      } else if (code === 'auth/requires-recent-login') {
        setErrorMsg('Security ke liye dubara login kar ke password change karein.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Password update nahi ho saka.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="settings-panel__form"
    >
      <div className="settings-panel__box--13">
        <div className="settings-panel__box--81">
          <KeyRound className="settings-panel__icon" />
        </div>
        <div>
          <h3 className="settings-panel__subheading--4">Change Account Password</h3>
          <p className="settings-panel__text--5">
            Apna login password securely update karein (audit log mein time record hota hai).
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="settings-panel__box--82">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="settings-panel__box--83">
          <Check className="settings-panel__icon--10" />
          {successMsg}
        </div>
      )}

      <div className="settings-panel__box--84">
        <div>
          <label className="settings-panel__field-label--5">
            Current Password
          </label>
          <input
            type="password"
            required
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Existing password"
            className="settings-panel__input--6"
          />
        </div>
        <div>
          <label className="settings-panel__field-label--5">
            New Password
          </label>
          <input
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Min 6 characters"
            className="settings-panel__input--6"
          />
        </div>
        <div>
          <label className="settings-panel__field-label--5">
            Confirm New Password
          </label>
          <input
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter new password"
            className="settings-panel__input--6"
          />
        </div>
      </div>

      <div className="settings-panel__box--85">
        <button
          type="submit"
          disabled={busy}
          className="settings-panel__btn--22"
        >
          <KeyRound className="settings-panel__icon--6" />
          {busy ? 'Updating...' : 'Update Password'}
        </button>
      </div>
    </form>
  );
}

