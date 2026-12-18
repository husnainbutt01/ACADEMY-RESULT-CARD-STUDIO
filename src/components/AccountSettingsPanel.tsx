import {
  ArrowLeft,
  Check,
  Database,
  Download,
  Lock,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useEffect, useState, type ChangeEvent } from 'react';
import { DEFAULT_CREST_PATH } from '../firebase';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { SchoolClass, SchoolConfig, StaffUser, StudentRecord } from '../types/school';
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
  onBackToDashboard,
  onBackupRestored,
  onOpenAdminPanel,
}: AccountSettingsPanelProps) {
  const isOnline = useOnlineStatus();
  const [offlineMsg, setOfflineMsg] = useState('');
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
    globalResultsLocked: schoolConfig.globalResultsLocked,
    principalSignatureLabel: schoolConfig.principalSignatureLabel,
    teacherSignatureLabel: schoolConfig.teacherSignatureLabel,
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
      globalResultsLocked: schoolConfig.globalResultsLocked,
      principalSignatureLabel: schoolConfig.principalSignatureLabel,
      teacherSignatureLabel: schoolConfig.teacherSignatureLabel,
    });
  }, [schoolConfig]);

  const handleLogoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    if (!isPrincipal) return;
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxDim = 200;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        setForm((prev) => ({ ...prev, logoDataUrl: dataUrl }));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    if (!isPrincipal) return;
    setSaving(true);
    setSavedMsg('');
    try {
      await onSaveSchoolConfig(form);
      setSavedMsg('Saved to Cloud');
      setTimeout(() => setSavedMsg(''), 2500);
    } finally {
      setSaving(false);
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

          {offlineMsg && (
            <span className="text-xs font-semibold text-emerald-700 ml-1">{offlineMsg}</span>
          )}
        </div>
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

      {/* Live Paper Header Preview */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Live A4 Paper Header Preview
            </h3>
            <p className="text-xs text-slate-500">
              Yeh header har result card aur PDF ke upar print hoga.
            </p>
          </div>
        </div>

        <div className="border-2 border-slate-900 p-4 sm:p-5 bg-white">
          <div className="flex items-center gap-4 border-b border-slate-300 pb-4">
            <img
              src={previewLogo}
              alt="Academy Logo Preview"
              referrerPolicy="no-referrer"
              className="w-16 h-16 sm:w-20 sm:h-20 object-contain border border-slate-200 rounded bg-white p-1 shrink-0"
            />
            <div className="flex-1 text-center">
              <h4 className="text-lg sm:text-2xl font-extrabold tracking-tight text-slate-900 uppercase">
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
                  {form.contact ? `Contact: ${form.contact}` : ''}
                </p>
              )}
            </div>
            <div className="hidden sm:block w-16 shrink-0" />
          </div>
          <div className="bg-slate-900 text-white py-1.5 px-4 text-center mt-4">
            <span className="text-xs font-bold tracking-wide uppercase">
              {form.reportTitle || 'Student Progress Report'} ({form.examSession || 'Session'})
            </span>
          </div>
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
            <p className="text-[11px] text-slate-500 mb-4">
              PNG ya JPG logo upload karein jo paper header par print hoga.
            </p>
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

      {/* Discreet Principal-only Admin Access Console Trigger (Password-Protected) */}
      {isPrincipal && onOpenAdminPanel && (
        <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-900">
                Admin Access &amp; Expiry Console
              </p>
              <p className="text-[11px] text-slate-500">
                Password-protected console — accounts aur days limit manage karein (Shortcut: Ctrl + Shift + A).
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
