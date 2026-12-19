import {
  ArrowLeft,
  Check,
  Database,
  Download,
  FileText,
  Lock,
  Palette,
  PenTool,
  Plus,
  RefreshCw,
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
import { useEffect, useState, type ChangeEvent } from 'react';
import { DEFAULT_CREST_PATH } from '../firebase';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type {
  CardTheme,
  GradeRule,
  ResultStyle,
  SchoolClass,
  SchoolConfig,
  StaffUser,
  StudentRecord,
} from '../types/school';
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
  RESULT_STYLE_LIST,
  resolveCardTheme,
  resolveResultStyle,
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
import { PWAInstallButton } from './PWAStatus';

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
}: AccountSettingsPanelProps) {
  const isOnline = useOnlineStatus();
  const [offlineMsg, setOfflineMsg] = useState('');
  const [applyingPassAll, setApplyingPassAll] = useState(false);
  const [passAllMsg, setPassAllMsg] = useState('');
  const [refreshingCloud, setRefreshingCloud] = useState(false);
  const [optimizingImages, setOptimizingImages] = useState(false);
  const storageSummary = getOfflineStorageSummary();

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
    cardTheme: resolveCardTheme(schoolConfig.cardTheme).id,
    resultStyle: resolveResultStyle(schoolConfig.resultStyle),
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
      cardTheme: resolveCardTheme(schoolConfig.cardTheme).id,
      resultStyle: resolveResultStyle(schoolConfig.resultStyle),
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

  return (
    <div className="space-y-6">
      {/* Vibrant Coral-Red Header Banner matching Dashboard Card 6 */}
      <div className="grad-settings relative overflow-hidden rounded-2xl p-6 text-white shadow-[0_12px_30px_-12px_rgba(235,30,30,0.5)] flex flex-wrap items-center justify-between gap-4">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-0 top-0 bottom-0 w-1/2 bg-gradient-to-bl from-white/15 to-transparent"
        />
        <div className="relative z-10 flex items-center gap-3.5">
          {onBackToDashboard && (
            <button
              type="button"
              onClick={onBackToDashboard}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-white/25 hover:bg-white/35 rounded-xl transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Dashboard
            </button>
          )}
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              Account Settings
            </h2>
            <p className="text-xs sm:text-sm text-white/90">
              School ka naam, address, contact, logo header aur offline backup settings update karein.
            </p>
          </div>
        </div>
        {isPrincipal && (
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="relative z-10 inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-red-700 bg-white hover:bg-red-50 rounded-xl shadow-sm transition-colors whitespace-nowrap shrink-0"
          >
            {savedMsg ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
            {saving ? 'Saving...' : savedMsg || 'Save Settings'}
          </button>
        )}
      </div>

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

      {/* Live Paper Header, Theme & Signatures Preview */}
      {(() => {
        const activeTheme = resolveCardTheme(form.cardTheme);
        const activeStyle = resolveResultStyle(form.resultStyle);
        return (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Live Result Card Branding Preview
                </h3>
                <p className="text-xs text-slate-500">
                  Har result card sirf aap ke school ki identity ke sath print hoga ({activeTheme.label} · {RESULT_STYLE_LIST.find((s) => s.id === activeStyle)?.label}).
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

                {/* Signatures & Stamp Preview Row */}
                <div className="grid grid-cols-3 gap-4 sm:gap-8 pt-4 text-center text-[11px] font-semibold text-slate-700">
                  <div className="flex flex-col items-center justify-end">
                    <div className="h-11 flex items-end justify-center mb-1">
                      {form.teacherSignatureDataUrl && (
                        <img
                          src={form.teacherSignatureDataUrl}
                          alt="Teacher Signature"
                          className="max-h-10 max-w-full object-contain mix-blend-multiply"
                        />
                      )}
                    </div>
                    <div className={`w-full border-t ${activeTheme.sigBorder} pt-1`}>
                      {form.teacherSignatureLabel || 'Class Teacher Signature'}
                    </div>
                  </div>
                  <div className="flex flex-col items-center justify-end">
                    <div className="h-12 flex items-center justify-center mb-1">
                      {form.schoolStampDataUrl && (
                        <img
                          src={form.schoolStampDataUrl}
                          alt="School Stamp"
                          className="max-h-12 max-w-[72px] object-contain opacity-90 mix-blend-multiply"
                        />
                      )}
                    </div>
                    <div className={`w-full border-t ${activeTheme.sigBorder} pt-1`}>
                      School Stamp / Date
                    </div>
                  </div>
                  <div className="flex flex-col items-center justify-end">
                    <div className="h-11 flex items-end justify-center mb-1">
                      {form.principalSignatureDataUrl && (
                        <img
                          src={form.principalSignatureDataUrl}
                          alt="Principal Signature"
                          className="max-h-10 max-w-full object-contain mix-blend-multiply"
                        />
                      )}
                    </div>
                    <div className={`w-full border-t ${activeTheme.sigBorder} pt-1`}>
                      {form.principalSignatureLabel || 'Principal Signature'}
                    </div>
                  </div>
                </div>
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

        {/* Result Styles */}
        <div className="space-y-2.5 pt-2">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
            2. Result Sheet Style / Layout
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {RESULT_STYLE_LIST.map((st) => {
              const selected = resolveResultStyle(form.resultStyle) === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  disabled={!isPrincipal}
                  onClick={() =>
                    setForm((prev) => ({ ...prev, resultStyle: st.id as ResultStyle }))
                  }
                  className={`text-left p-4 rounded-xl border-2 transition-all disabled:opacity-75 ${
                    selected
                      ? 'border-slate-900 bg-slate-50 shadow-sm'
                      : 'border-slate-200 hover:border-slate-400 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <FileText className={`w-5 h-5 ${selected ? 'text-slate-900' : 'text-slate-400'}`} />
                    {selected && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                        <Check className="w-3.5 h-3.5" />
                        Active
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-extrabold text-slate-900">{st.label}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{st.subtitle}</p>
                </button>
              );
            })}
          </div>
        </div>
      </div>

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

      {/* Digital Signatures & School Stamp Uploads */}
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
                Principal signature, Class Teacher signature, aur Official School Stamp ki image (PNG/JPG) upload karein — har result card ke neeche automatic print hogi.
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

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(
            [
              {
                key: 'teacherSignatureDataUrl' as const,
                title: 'Class Teacher Signature',
                desc: 'Safed kagaz par sign ki photo ya transparent PNG.',
                icon: PenTool,
              },
              {
                key: 'schoolStampDataUrl' as const,
                title: 'Official School Stamp',
                desc: 'Center stamp slot mein issue date ke sath print hogi.',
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

      {/* School / Academy Settings Form */}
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

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Class Teacher Sign Label
              </label>
              <input
                type="text"
                disabled={!isPrincipal}
                value={form.teacherSignatureLabel}
                onChange={(e) => setForm((p) => ({ ...p, teacherSignatureLabel: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900 disabled:bg-slate-50"
              />
            </div>

            <div>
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
  );
}
