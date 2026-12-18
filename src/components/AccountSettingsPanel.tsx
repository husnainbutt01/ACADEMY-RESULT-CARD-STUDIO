import { Check, Lock, Save, ShieldCheck, Upload, UserCheck } from 'lucide-react';
import { useEffect, useState, type ChangeEvent } from 'react';
import { DEFAULT_CREST_PATH } from '../firebase';
import type { SchoolClass, SchoolConfig, StaffUser } from '../types/school';

interface AccountSettingsPanelProps {
  staffUser: StaffUser;
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  isPrincipal: boolean;
  onSaveSchoolConfig: (cfg: Omit<SchoolConfig, 'updatedAt'>) => Promise<void>;
}

export function AccountSettingsPanel({
  staffUser,
  schoolConfig,
  classes,
  isPrincipal,
  onSaveSchoolConfig,
}: AccountSettingsPanelProps) {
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

  const previewLogo = form.logoDataUrl || DEFAULT_CREST_PATH;

  return (
    <div className="space-y-6">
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
    </div>
  );
}
