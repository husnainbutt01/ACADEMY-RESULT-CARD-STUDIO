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
} from 'lucide-react';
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
      gradient: 'bg-gradient-to-br from-[#3b82f6] to-[#1d4ed8]',
      shadow: 'shadow-[0_14px_30px_-14px_rgba(37,99,235,0.55)]',
      activeChip: 'bg-[#2563eb] text-white border-[#2563eb]',
    },
    {
      id: 'design' as const,
      title: 'Card Theme & Preview',
      subtitle: 'Result card ka color theme chunein aur live branding preview dekhein.',
      badge: resolveCardTheme(form.cardTheme).label,
      icon: Palette,
      gradient: 'bg-gradient-to-br from-[#9333ea] to-[#6d28d9]',
      shadow: 'shadow-[0_14px_30px_-14px_rgba(124,58,237,0.55)]',
      activeChip: 'bg-[#7c3aed] text-white border-[#7c3aed]',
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
      gradient: 'bg-gradient-to-br from-[#10b981] to-[#047857]',
      shadow: 'shadow-[0_14px_30px_-14px_rgba(5,150,105,0.55)]',
      activeChip: 'bg-[#059669] text-white border-[#059669]',
    },
    {
      id: 'grading' as const,
      title: 'Grading & Passing Rules',
      subtitle: 'Passing %, Fail / Supply label aur A+ to F grade scale customize karein.',
      badge: `${Math.min(90, Math.max(1, Math.round(Number(form.passingPercentage) || 33)))}% Pass`,
      icon: SlidersHorizontal,
      gradient: 'bg-gradient-to-br from-[#ff9800] to-[#ea580c]',
      shadow: 'shadow-[0_14px_30px_-14px_rgba(234,88,12,0.55)]',
      activeChip: 'bg-[#ea580c] text-white border-[#ea580c]',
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
      gradient: 'bg-gradient-to-br from-[#06b6d4] to-[#0369a1]',
      shadow: 'shadow-[0_14px_30px_-14px_rgba(2,132,199,0.55)]',
      activeChip: 'bg-[#0284c7] text-white border-[#0284c7]',
    },
    {
      id: 'excel' as const,
      title: 'Excel / CSV Import & Export',
      subtitle: 'Poori class ka Gazette / Award List Excel mein download karein ya Excel/CSV se bachay import karein.',
      badge: 'Gazette & Import',
      icon: FileSpreadsheet,
      gradient: 'bg-gradient-to-br from-[#10b981] to-[#047857]',
      shadow: 'shadow-[0_14px_30px_-14px_rgba(16,185,129,0.55)]',
      activeChip: 'bg-[#059669] text-white border-[#059669]',
    },
    {
      id: 'security' as const,
      title: 'Account & Password',
      subtitle: 'Apna role/profile dekhein, login password update karein aur console access.',
      badge: isPrincipal ? 'Principal' : 'Teacher',
      icon: KeyRound,
      gradient: 'bg-gradient-to-br from-[#f43f5e] to-[#be123c]',
      shadow: 'shadow-[0_14px_30px_-14px_rgba(225,29,72,0.55)]',
      activeChip: 'bg-[#e11d48] text-white border-[#e11d48]',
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
    <div className="space-y-6 animate-view-in">
      {/* Vibrant Dynamic Header Banner */}
      <div
        className={`relative overflow-hidden rounded-2xl p-6 text-white flex flex-wrap items-center justify-between gap-4 transition-all ${
          activeMeta
            ? `${activeMeta.gradient} ${activeMeta.shadow}`
            : 'grad-settings shadow-[0_12px_30px_-12px_rgba(235,30,30,0.5)]'
        }`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-0 top-0 bottom-0 w-1/2 bg-gradient-to-bl from-white/15 to-transparent"
        />
        <div className="relative z-10 flex items-center gap-3.5">
          {activeSection !== 'hub' ? (
            <button
              type="button"
              onClick={() => setActiveSection('hub')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-white/25 hover:bg-white/35 rounded-xl transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              All Settings
            </button>
          ) : onBackToDashboard ? (
            <button
              type="button"
              onClick={onBackToDashboard}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-white/25 hover:bg-white/35 rounded-xl transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Dashboard
            </button>
          ) : null}
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              {activeMeta ? activeMeta.title : 'Account Settings'}
            </h2>
            <p className="text-xs sm:text-sm text-white/90">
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
            className="relative z-10 inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-slate-900 bg-white hover:bg-slate-50 rounded-xl shadow-sm transition-colors whitespace-nowrap shrink-0"
          >
            {savedMsg ? <Check className="w-4 h-4 text-emerald-600" /> : <Save className="w-4 h-4" />}
            {saving ? 'Saving...' : savedMsg || 'Save Settings'}
          </button>
        )}
      </div>

      {/* HUB VIEW: Colorful Section Boxes Grid */}
      {activeSection === 'hub' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {sectionCards.map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setActiveSection(card.id)}
                  className={`group relative overflow-hidden rounded-3xl p-6 text-left text-white transition-all duration-200 hover:-translate-y-1 active:translate-y-0 ${card.gradient} ${card.shadow}`}
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-6 -bottom-6 w-28 h-28 rounded-full bg-white/10 group-hover:scale-125 transition-transform duration-300"
                  />
                  <div className="relative z-10 flex flex-col h-full justify-between gap-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center shrink-0">
                        <Icon className="w-6 h-6 text-white" />
                      </div>
                      <span className="px-2.5 py-1 text-[10px] font-extrabold bg-white/20 rounded-full text-white max-w-[140px] truncate">
                        {card.badge}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <h3 className="text-lg font-extrabold tracking-tight leading-snug">
                        {card.title}
                      </h3>
                      <p className="text-xs text-white/90 leading-relaxed">
                        {card.subtitle}
                      </p>
                    </div>

                    <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-white/95 pt-1">
                      Open Section
                      <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {onOpenAdminPanel && (
            <div className="bg-slate-900 text-white rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4 text-emerald-400" />
                </div>
                <div>
                  <p className="text-xs font-extrabold">Website Owner Admin Console</p>
                  <p className="text-[11px] text-slate-300">
                    Password-protected master panel — sirf website owner ke liye (Ctrl + Shift + A).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenAdminPanel}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-900 bg-white hover:bg-slate-100 rounded-xl transition-colors whitespace-nowrap shrink-0"
              >
                <Lock className="w-3.5 h-3.5" />
                Open Console
              </button>
            </div>
          )}
        </div>
      )}

      {/* Quick Colorful Section Switcher Strip (shown when inside any section) */}
      {activeSection !== 'hub' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-2 shadow-xs overflow-x-auto">
          <div className="flex items-center gap-1.5 min-w-max">
            {sectionCards.map((card) => {
              const Icon = card.icon;
              const selected = activeSection === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setActiveSection(card.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl border transition-colors whitespace-nowrap shrink-0 ${
                    selected
                      ? card.activeChip
                      : 'bg-slate-50 text-slate-600 border-transparent hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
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
      <div className="space-y-5">
      {/* Offline Support, App Install & Backup Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                isOnline ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
              }`}
            >
              {isOnline ? <Wifi className="w-5 h-5" /> : <WifiOff className="w-5 h-5" />}
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Offline Support &amp; Device Backup
              </h3>
              <p className="text-xs text-slate-500">
                {isOnline
                  ? 'Online — Tamam data cloud aur device dono par save ho raha hai.'
                  : 'Offline Mode — Kaam jaari rakhein, internet aate hi khud sync ho jayega.'}
              </p>
            </div>
          </div>
          <PWAInstallButton variant="settings" />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
          <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
            <p className="font-mono-num text-lg font-bold text-slate-900">
              {storageSummary.classCount}
            </p>
            <p className="text-[11px] text-slate-500">Cached Classes</p>
          </div>
          <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
            <p className="font-mono-num text-lg font-bold text-slate-900">
              {storageSummary.studentCount}
            </p>
            <p className="text-[11px] text-slate-500">Cached Students</p>
          </div>
          <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
            <p className="font-mono-num text-lg font-bold text-amber-700">
              {storageSummary.pendingCount}
            </p>
            <p className="text-[11px] text-slate-500">Pending Sync</p>
          </div>
          <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
            <p className="text-xs font-bold text-slate-900 mt-1">
              {storageSummary.lastSyncedAt
                ? new Date(storageSummary.lastSyncedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'Ready'}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">Last Sync</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Download Offline Backup (JSON)
          </button>

          <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer transition-colors">
            <Database className="w-3.5 h-3.5" />
            Restore Backup
            <input
              type="file"
              accept="application/json"
              onChange={handleRestoreBackup}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={handleClearCache}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-lg transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Local Cache
          </button>

          {onRefreshFromCloud && (
            <button
              type="button"
              disabled={refreshingCloud || !isOnline}
              onClick={handleRefreshCloud}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingCloud ? 'animate-spin' : ''}`} />
              {refreshingCloud ? 'Syncing...' : 'Sync Cloud Now'}
            </button>
          )}

          {offlineMsg && (
            <span className="text-xs font-semibold text-emerald-700 ml-1">{offlineMsg}</span>
          )}
        </div>

        {/* Low-Storage Firebase Saver Strip */}
        {(() => {
          const stats = getSchoolConfigBrandingStats(form);
          return (
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600">
                <span className="inline-flex items-center gap-1.5 font-bold text-emerald-800">
                  <Zap className="w-3.5 h-3.5 text-emerald-600" />
                  Storage Saver Active
                </span>
                <span>
                  Branding Images:{' '}
                  <strong className="font-mono-num text-slate-900">
                    {stats.totalKb.toFixed(1)} KB
                  </strong>
                </span>
                <span>
                  Cache-First Sync:{' '}
                  <strong className="text-slate-900">30 min</strong> (saves reads on refresh)
                </span>
              </div>
              {isPrincipal && stats.needsOptimization && (
                <button
                  type="button"
                  disabled={optimizingImages}
                  onClick={handleOptimizeExistingImages}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors disabled:opacity-60"
                >
                  <Zap className="w-3.5 h-3.5" />
                  {optimizingImages ? 'Compressing...' : 'Compress Existing Images'}
                </button>
              )}
            </div>
          );
        })()}
      </div>

      {/* Automated Daily Cloud Backup Snapshots (Principal Only · Premium Feature) */}
      {isPrincipal && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <History className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900">
                    Daily Cloud Backup Snapshots
                  </h3>
                  {hasCloudBackup ? (
                    <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Auto-backup active · Every 24h
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-amber-50 text-amber-800 border border-amber-300">
                      Premium Plan Feature
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Har 24 ghante baad compressed cloud snapshot khud save hota hai (akhri {DAILY_SNAPSHOT_KEEP_COUNT} din mehfooz). Kisi bhi tareekh par 1 click se restore karein.
                </p>
              </div>
            </div>
            {hasCloudBackup && (
              <button
                type="button"
                disabled={snapBusy || !isOnline || classes.length === 0}
                onClick={handleManualSnapshot}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors disabled:opacity-50"
              >
                <CloudUpload className="w-4 h-4" />
                {snapBusy ? 'Backing up...' : 'Backup Now'}
              </button>
            )}
          </div>

          {!hasCloudBackup && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-extrabold text-amber-950">
                    Cloud Backup sirf Premium Plan mein available hai (Rs. 18,000 / 1 Year)
                  </p>
                  <p className="text-xs text-amber-900/90 mt-0.5">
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
              className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700"
            >
              {snapErr}
            </div>
          )}

          {snapMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-700 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              {snapMsg}
            </div>
          )}

          {snapshots.length === 0 ? (
            <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50">
              <History className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-700">Abhi koi cloud snapshot save nahi hua</p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                &ldquo;Backup Now&rdquo; dabayein ya app online khulne par rozana auto-backup khud ban jayega.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-3">Contents</th>
                    <th className="py-2.5 px-3">Size</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {snapshots.map((rec) => {
                    const isRestoring = restoringSnapKey === rec.dateKey;
                    const isConfirming = confirmRestoreKey === rec.dateKey;
                    const isDeleting = deletingSnapKey === rec.dateKey;
                    return (
                      <tr key={rec.dateKey} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-mono-num font-bold text-slate-900">
                          {rec.dateKey}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 font-mono-num">
                          {rec.classCount} classes · {rec.studentCount} students
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 font-mono-num">
                          {formatSnapshotSizeKb(rec.sizeBytes)}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-2 py-0.5 text-[10px] font-bold rounded ${
                              rec.trigger === 'auto'
                                ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                : 'bg-slate-100 text-slate-700 border border-slate-200'
                            }`}
                          >
                            {rec.trigger === 'auto' ? 'Auto' : 'Manual'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <div className="inline-flex items-center gap-2">
                            {isConfirming ? (
                              <>
                                <button
                                  type="button"
                                  disabled={isRestoring}
                                  onClick={() => handleRestoreSnapshot(rec)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
                                >
                                  <Check className="w-3 h-3" />
                                  Confirm Restore
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRestoreKey(null)}
                                  className="px-2 py-1 text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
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
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors disabled:opacity-50"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  {isRestoring ? 'Restoring...' : 'Restore'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isDeleting || !isOnline}
                                  onClick={() => handleDeleteSnapshot(rec.dateKey)}
                                  className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors disabled:opacity-40"
                                  title="Delete snapshot"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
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
      <div className="space-y-5">
      {/* Staff Account Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            {isPrincipal ? <ShieldCheck className="w-6 h-6" /> : <UserCheck className="w-6 h-6" />}
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">{staffUser.displayName}</h2>
            <p className="text-xs text-slate-500">
              {staffUser.email} ·{' '}
              <span className="font-semibold text-slate-800">
                {isPrincipal ? 'Principal Account (Full Control)' : 'Class Teacher Account'}
              </span>
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-extrabold ${currentPlan.badgeClass}`}>
                {currentPlan.name} Plan ({currentPlan.priceLabel})
              </span>
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-700 font-mono-num">
                AI Scan: {currentPlan.dailyScanLimit}/day default
              </span>
            </div>
          </div>
        </div>
        <div className="text-xs text-slate-600">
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
        <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-900">
                Website Owner Admin Console
              </p>
              <p className="text-[11px] text-slate-500">
                Password-protected master console — sirf website owner ke liye (Shortcut: Ctrl + Shift + A).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenAdminPanel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Lock className="w-3.5 h-3.5" />
            Open Console
          </button>
        </div>
      )}
      </div>
      )}

      {/* SECTION: CARD THEME & PREVIEW */}
      {activeSection === 'design' && (
      <div className="space-y-5">
      {/* Live Paper Header, Theme & Signatures Preview */}
      {(() => {
        const activeTheme = resolveCardTheme(form.cardTheme);
        return (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Live Result Card Branding Preview
                </h3>
                <p className="text-xs text-slate-500">
                  Har result card sirf aap ke school ki identity ke sath Monthly Personal Report style mein print hoga.
                </p>
              </div>
              {isPrincipal && (
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
                >
                  {savedMsg ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                  {saving ? 'Saving...' : savedMsg || 'Save Branding'}
                </button>
              )}
            </div>

            <div className={`border-2 ${activeTheme.outerBorder} p-2 bg-white`}>
              <div className={`border ${activeTheme.innerBorder} p-4 sm:p-5 space-y-4`}>
                <div className={`h-1.5 w-full ${activeTheme.topAccentBar} -mt-4 sm:-mt-5 -mx-4 sm:-mx-5 mb-3`} style={{ width: 'calc(100% + 2.5rem)' }} />
                <div className="flex items-center gap-4 border-b border-slate-200 pb-4">
                  <img
                    src={previewLogo}
                    alt="Academy Logo Preview"
                    width={80}
                    height={80}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 sm:w-20 sm:h-20 object-contain border border-slate-200 rounded bg-white p-1 shrink-0"
                  />
                  <div className="flex-1 text-center">
                    <h4 className={`text-lg sm:text-2xl font-extrabold tracking-tight uppercase ${activeTheme.headingText}`}>
                      {form.schoolName || 'School / Academy Name'}
                    </h4>
                    {form.subtitle && (
                      <p className="text-xs sm:text-sm font-medium text-slate-600 mt-0.5">
                        {form.subtitle}
                      </p>
                    )}
                    {(form.address || form.contact) && (
                      <p className="text-xs text-slate-500 mt-1">
                        {form.address}
                        {form.address && form.contact ? ' · ' : ''}
                        {form.contact ? `Phone: ${form.contact}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="hidden sm:block w-16 shrink-0" />
                </div>

                <div className={`${activeTheme.bannerBg} ${activeTheme.bannerText} py-1.5 px-4 text-center`}>
                  <span className="text-xs font-bold tracking-wide uppercase">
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
                      <div className="pt-4 text-center text-[11px] font-medium text-slate-400">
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
                      className={`grid gap-4 sm:gap-6 pt-4 text-center text-[11px] font-semibold text-slate-700 items-end ${gridCols}`}
                    >
                      {showStamp && (
                        <div className="flex flex-col items-center justify-end">
                          <div className="h-12 flex items-center justify-center mb-1">
                            {form.schoolStampDataUrl && (
                              <img
                                src={form.schoolStampDataUrl}
                                alt="School Stamp"
                                width={72}
                                height={48}
                                loading="lazy"
                                decoding="async"
                                className="max-h-12 max-w-[72px] object-contain opacity-90 mix-blend-multiply"
                              />
                            )}
                          </div>
                          <div className={`w-full border-t ${activeTheme.sigBorder} pt-1`}>
                            Official School Stamp
                          </div>
                        </div>
                      )}
                      {showQr && (
                        <div className="flex flex-col items-center justify-end">
                          <div className="p-1.5 rounded border border-slate-300 bg-white mb-1 inline-flex flex-col items-center">
                            <QrCode className="w-8 h-8 text-slate-900" aria-hidden="true" />
                          </div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700">
                            Scan to Verify
                          </span>
                        </div>
                      )}
                      {showPrincipal && (
                        <div className="flex flex-col items-center justify-end">
                          <div className="h-11 flex items-end justify-center mb-1">
                            {form.principalSignatureDataUrl && (
                              <img
                                src={form.principalSignatureDataUrl}
                                alt="Principal Signature"
                                width={120}
                                height={40}
                                loading="lazy"
                                decoding="async"
                                className="max-h-10 max-w-full object-contain mix-blend-multiply"
                              />
                            )}
                          </div>
                          <div className={`w-full border-t ${activeTheme.sigBorder} pt-1`}>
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
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Palette className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                Result Card Design, Color Theme &amp; Style
              </h3>
              <p className="text-xs text-slate-500">
                Apne school ke mutabiq card ka color theme aur layout style chunein — PDF aur Print dono mein wahi style lagega.
              </p>
            </div>
          </div>
          {isPrincipal && (
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
            >
              {savedMsg ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
              {saving ? 'Saving...' : savedMsg || 'Save Theme'}
            </button>
          )}
        </div>

        {/* Color Themes */}
        <div className="space-y-2.5">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
            1. Card Color Theme
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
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
                  className={`text-left p-4 rounded-xl border-2 transition-all disabled:opacity-75 ${
                    selected
                      ? 'border-slate-900 bg-slate-50 shadow-sm'
                      : 'border-slate-200 hover:border-slate-400 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-5 h-5 rounded-md border border-black/10"
                        style={{ backgroundColor: theme.swatchPrimary }}
                      />
                      <span
                        className="w-5 h-5 rounded-md border border-black/10"
                        style={{ backgroundColor: theme.swatchSecondary }}
                      />
                      <span
                        className="w-5 h-5 rounded-md border border-black/10"
                        style={{ backgroundColor: theme.swatchAccent }}
                      />
                    </div>
                    {selected && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                        <Check className="w-3.5 h-3.5" />
                        Selected
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-extrabold text-slate-900">{theme.label}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{theme.subtitle}</p>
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
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                  <SlidersHorizontal className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900">
                    Passing Marks %, Fail Label &amp; Grading Scale
                  </h3>
                  <p className="text-xs text-slate-500">
                    Har academy ka apna passing % (33%, 40% waghera), non-pass label (FAIL / SUPPLY / COMPARTMENT), aur grading scale yahan set karein.
                  </p>
                </div>
              </div>
              {isPrincipal && (
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
                >
                  {savedMsg ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
                  {saving ? 'Saving...' : savedMsg || 'Save Grading Rules'}
                </button>
              )}
            </div>

            {/* One-Click Presets */}
            {isPrincipal && (
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                  Quick Presets
                </p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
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
                      className="text-left p-3 rounded-xl border border-slate-200 hover:border-slate-900 hover:bg-slate-50 transition-colors"
                    >
                      <p className="text-xs font-extrabold text-slate-900">{preset.label}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">{preset.subtitle}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Passing Percentage & Fail/Supply/Compartment Label */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-1">
              <div className="md:col-span-4 space-y-2">
                <label className="block text-xs font-bold text-slate-700">
                  Default Passing Marks (%)
                </label>
                <div className="flex items-center gap-2">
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
                    className="w-24 px-3 py-2 text-sm font-mono-num font-bold border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900 disabled:bg-slate-50"
                  />
                  <span className="text-xs font-semibold text-slate-500">%</span>
                  {isPrincipal && onApplyPassingToAllClasses && classes.length > 0 && (
                    <button
                      type="button"
                      disabled={applyingPassAll}
                      onClick={handleApplyPassAll}
                      className="ml-auto px-3 py-2 text-[11px] font-bold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
                    >
                      {applyingPassAll ? 'Applying...' : 'Apply to All Classes'}
                    </button>
                  )}
                </div>
                {passAllMsg && (
                  <p className="text-[11px] font-semibold text-emerald-700">{passAllMsg}</p>
                )}
                <p className="text-[11px] text-slate-500">
                  Nayi classes aur default rules par yahi % lagu hoga.
                </p>
              </div>

              <div className="md:col-span-5 space-y-2">
                <label className="block text-xs font-bold text-slate-700">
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
                  className="w-full px-3 py-2 text-sm font-bold uppercase border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900 disabled:bg-slate-50"
                />
                {isPrincipal && (
                  <div className="flex flex-wrap gap-1.5">
                    {FAIL_STATUS_PRESETS.map((lbl) => {
                      const active = activeFailLabel === lbl;
                      return (
                        <button
                          key={lbl}
                          type="button"
                          onClick={() => setForm((prev) => ({ ...prev, failStatusLabel: lbl }))}
                          className={`px-2.5 py-1 text-[11px] font-bold rounded-md border transition-colors ${
                            active
                              ? 'bg-red-700 text-white border-red-700'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-400'
                          }`}
                        >
                          {lbl}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="md:col-span-3 space-y-2">
                <label className="block text-xs font-bold text-slate-700">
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
                  className="w-full px-3 py-2 text-sm font-mono-num font-bold uppercase border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900 disabled:bg-slate-50"
                />
                <p className="text-[11px] text-slate-500">
                  e.g. <strong className="font-mono-num">F</strong>, <strong className="font-mono-num">S</strong>, ya <strong className="font-mono-num">U</strong>
                </p>
              </div>
            </div>

            {/* Custom Grading Scale Tiers */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                    Custom Grading Scale (Min % → Grade)
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Save karte hi grades baray percentage se chotay percentage ki tarteeb mein auto-sort ho jayenge.
                  </p>
                </div>
                {isPrincipal && currentScale.length < 10 && (
                  <button
                    type="button"
                    onClick={handleAddGradeRow}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Grade Tier
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {currentScale.map((row, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-2 p-2.5 border border-slate-200 rounded-xl bg-slate-50/60"
                  >
                    <input
                      type="text"
                      maxLength={8}
                      disabled={!isPrincipal}
                      value={row.grade}
                      onChange={(e) => handleGradeRowChange(idx, { grade: e.target.value })}
                      placeholder="A+"
                      className="w-16 px-2.5 py-1.5 text-xs font-bold text-center border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-slate-900 disabled:bg-slate-100"
                    />
                    <span className="text-[11px] text-slate-500 font-semibold">≥</span>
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
                      className="w-16 px-2.5 py-1.5 text-xs font-mono-num font-bold text-center border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-slate-900 disabled:bg-slate-100"
                    />
                    <span className="text-[11px] font-semibold text-slate-500">%</span>
                    {isPrincipal && currentScale.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveGradeRow(idx)}
                        className="ml-auto p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                        title="Remove grade tier"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Live Preview Strip */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono-num">
                  <span className="text-[11px] font-sans font-bold text-slate-500 uppercase mr-1">
                    Preview:
                  </span>
                  {liveScalePreview.map((item) => (
                    <span
                      key={`${item.grade}_${item.range}`}
                      className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                        item.grade === activeFailGrade && item.range.startsWith('<')
                          ? 'bg-red-50 border-red-200 text-red-700'
                          : 'bg-white border-slate-200 text-slate-800'
                      }`}
                    >
                      {item.grade}: {item.range}
                    </span>
                  ))}
                </div>
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-md bg-red-50 text-red-700 border border-red-200">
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
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <PenTool className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                Digital Signatures &amp; School Stamp
              </h3>
              <p className="text-xs text-slate-500">
                Official School Stamp aur Principal Signature ki image (PNG/JPG) upload karein — aur neeche se chunein ke result card par print ho ya nahi.
              </p>
            </div>
          </div>
          {isPrincipal && (
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
            >
              {savedMsg ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
              {saving ? 'Saving...' : savedMsg || 'Save Signatures'}
            </button>
          )}
        </div>

        {/* Show / Hide Toggles for Result Card Footer */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label
            className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
              isPrincipal ? 'cursor-pointer hover:bg-slate-50' : 'opacity-70'
            } ${
              form.showSchoolStamp !== false
                ? 'border-emerald-200 bg-emerald-50/50'
                : 'border-slate-200 bg-slate-50/60'
            }`}
          >
            <div>
              <p className="text-xs font-bold text-slate-900">Show School Stamp on Result Card</p>
              <p className="text-[11px] text-slate-500">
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
              className="h-4 w-4 accent-emerald-600 rounded shrink-0"
            />
          </label>

          <label
            className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
              isPrincipal ? 'cursor-pointer hover:bg-slate-50' : 'opacity-70'
            } ${
              form.showQrCode !== false
                ? 'border-emerald-200 bg-emerald-50/50'
                : 'border-slate-200 bg-slate-50/60'
            }`}
          >
            <div>
              <p className="text-xs font-bold text-slate-900">
                Show QR Code on Result Card
              </p>
              <p className="text-[11px] text-slate-500">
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
              className="h-4 w-4 accent-emerald-600 rounded shrink-0"
            />
          </label>

          <label
            className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
              isPrincipal ? 'cursor-pointer hover:bg-slate-50' : 'opacity-70'
            } ${
              form.showPrincipalSignature !== false
                ? 'border-emerald-200 bg-emerald-50/50'
                : 'border-slate-200 bg-slate-50/60'
            }`}
          >
            <div>
              <p className="text-xs font-bold text-slate-900">
                Show Principal Signature on Result Card
              </p>
              <p className="text-[11px] text-slate-500">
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
              className="h-4 w-4 accent-emerald-600 rounded shrink-0"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
                className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 flex flex-col items-center text-center gap-3"
              >
                <div className="w-full h-24 rounded-lg border border-dashed border-slate-300 bg-white flex items-center justify-center p-2">
                  {value ? (
                    <img
                      src={value}
                      alt={slot.title}
                      width={160}
                      height={80}
                      loading="lazy"
                      decoding="async"
                      className="max-h-20 max-w-full object-contain mix-blend-multiply"
                    />
                  ) : (
                    <div className="text-slate-400 flex flex-col items-center gap-1">
                      <Icon className="w-5 h-5" />
                      <span className="text-[11px]">No image uploaded</span>
                    </div>
                  )}
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-900">{slot.title}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{slot.desc}</p>
                  {value && (
                    <span className="inline-block mt-1 font-mono-num text-[10px] font-bold text-emerald-700">
                      {formatDataUrlSizeKb(value)}
                    </span>
                  )}
                </div>
                {isPrincipal && (
                  <div className="flex items-center gap-2 mt-auto">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer transition-colors">
                      <Upload className="w-3.5 h-3.5" />
                      {value ? 'Change' : 'Upload'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleSignatureUpload(slot.key)}
                        className="hidden"
                      />
                    </label>
                    {value && (
                      <button
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, [slot.key]: '' }))}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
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
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900">
              School / Academy Profile & Logo Settings
            </h3>
            <p className="text-xs text-slate-500">
              Apne school ya academy ka naam, address, contact number, aur logo yahan set karein.
            </p>
          </div>
          {isPrincipal ? (
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {savedMsg ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
              {saving ? 'Saving...' : savedMsg || 'Save School Settings'}
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg">
              <Lock className="w-3.5 h-3.5" />
              Only Principal can edit school branding
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          {/* Logo Upload Box */}
          <div className="md:col-span-4 border border-slate-200 rounded-xl p-5 flex flex-col items-center justify-center text-center bg-slate-50/50">
            <img
              src={previewLogo}
              alt="School Logo"
              width={96}
              height={96}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-24 h-24 object-contain border border-slate-200 rounded-xl bg-white p-2 mb-4"
            />
            <p className="text-xs font-semibold text-slate-900 mb-1">Academy / School Logo</p>
            <p className="text-[11px] text-slate-500 mb-1">
              Auto-compressed WebP/JPEG (low storage) jo paper header par print hoga.
            </p>
            {form.logoDataUrl && (
              <span className="font-mono-num text-[10px] font-bold text-emerald-700 mb-3">
                Size: {formatDataUrlSizeKb(form.logoDataUrl)}
              </span>
            )}
            {isPrincipal && (
              <div className="space-y-2">
                <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer transition-colors">
                  <Upload className="w-4 h-4" />
                  Upload Logo
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                </label>
                {form.logoDataUrl && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, logoDataUrl: '' }))}
                      className="text-xs text-red-700 hover:underline"
                    >
                      Use Default Crest
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Text Fields */}
          <div className="md:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                School / Academy Name *
              </label>
              <input
                type="text"
                disabled={!isPrincipal}
                value={form.schoolName}
                onChange={(e) => setForm((p) => ({ ...p, schoolName: e.target.value }))}
                placeholder="e.g. New Lahore Science Academy"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900 disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Subtitle / Project Name
              </label>
              <input
                type="text"
                disabled={!isPrincipal}
                value={form.subtitle}
                onChange={(e) => setForm((p) => ({ ...p, subtitle: e.target.value }))}
                placeholder="e.g. Secondary Project UMS School"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900 disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Contact Number(s)
              </label>
              <input
                type="text"
                disabled={!isPrincipal}
                value={form.contact || ''}
                onChange={(e) => setForm((p) => ({ ...p, contact: e.target.value }))}
                placeholder="e.g. 0323-8484699, 0309-942713"
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900 disabled:bg-slate-50"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Academy Address
              </label>
              <input
                type="text"
                disabled={!isPrincipal}
                value={form.address}
                onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                placeholder="Street, Town, City"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900 disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Paper Report Title
              </label>
              <input
                type="text"
                disabled={!isPrincipal}
                value={form.reportTitle}
                onChange={(e) => setForm((p) => ({ ...p, reportTitle: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900 disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Session / Year
              </label>
              <input
                type="text"
                disabled={!isPrincipal}
                value={form.examSession}
                onChange={(e) => setForm((p) => ({ ...p, examSession: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900 disabled:bg-slate-50"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Principal Sign Label
              </label>
              <input
                type="text"
                disabled={!isPrincipal}
                value={form.principalSignatureLabel}
                onChange={(e) =>
                  setForm((p) => ({ ...p, principalSignatureLabel: e.target.value }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900 disabled:bg-slate-50"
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
      className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
    >
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-200 text-[#3d5af1] flex items-center justify-center shrink-0">
          <KeyRound className="w-4 h-4" />
        </div>
        <div>
          <h3 className="text-sm font-bold text-slate-900">Change Account Password</h3>
          <p className="text-xs text-slate-500">
            Apna login password securely update karein (audit log mein time record hota hai).
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-semibold text-red-700">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-semibold text-emerald-700 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          {successMsg}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Current Password
          </label>
          <input
            type="password"
            required
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Existing password"
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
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
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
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
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
          />
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors disabled:opacity-50"
        >
          <KeyRound className="w-3.5 h-3.5" />
          {busy ? 'Updating...' : 'Update Password'}
        </button>
      </div>
    </form>
  );
}

