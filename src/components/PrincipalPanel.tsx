import {
  ArrowLeft,
  BookOpen,
  Building2,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Unlock,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { useEffect, useState, type ChangeEvent } from 'react';
import { DEFAULT_ACADEMY_SUBJECTS, DEFAULT_CREST_PATH } from '../firebase';
import { IMAGE_PRESETS, compressImageToCompactDataUrl } from '../utils/imageCompress';
import type {
  SchoolClass,
  SchoolConfig,
  StaffUser,
  SubjectConfig,
  TeacherInvite,
} from '../types/school';

interface PrincipalPanelProps {
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  teacherInvites: TeacherInvite[];
  staffUsers: StaffUser[];
  initialSectionTab?: 'branding' | 'classes' | 'teachers';
  onBackToDashboard?: () => void;
  onSaveSchoolConfig: (cfg: Omit<SchoolConfig, 'updatedAt'>) => Promise<void>;
  onCreateClass: (
    cls: Omit<SchoolClass, 'id' | 'classKey' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onUpdateClass: (
    classId: string,
    updates: Partial<
      Pick<SchoolClass, 'name' | 'section' | 'examTitle' | 'passingPercentage' | 'resultsLocked' | 'subjects'>
    >
  ) => Promise<void>;
  onDeleteClass: (classId: string) => Promise<void>;
  onCreateInvite: (
    email: string,
    password: string,
    teacherName: string,
    assignedClassIds: string[]
  ) => Promise<void>;
  onUpdateInvite: (
    inviteId: string,
    updates: Partial<Pick<TeacherInvite, 'email' | 'teacherName' | 'assignedClassIds' | 'active'>>
  ) => Promise<void>;
  onDeleteInvite: (inviteId: string) => Promise<void>;
}

export function PrincipalPanel({
  schoolConfig,
  classes,
  teacherInvites,
  staffUsers,
  initialSectionTab = 'teachers',
  onBackToDashboard,
  onSaveSchoolConfig,
  onCreateClass,
  onUpdateClass,
  onDeleteClass,
  onCreateInvite,
  onUpdateInvite,
  onDeleteInvite,
}: PrincipalPanelProps) {
  const [sectionTab, setSectionTab] = useState<'branding' | 'classes' | 'teachers'>(initialSectionTab);

  useEffect(() => {
    setSectionTab(initialSectionTab);
  }, [initialSectionTab]);

  // School Config local form state
  const [cfgForm, setCfgForm] = useState<Omit<SchoolConfig, 'updatedAt'>>({
    schoolName: schoolConfig.schoolName,
    subtitle: schoolConfig.subtitle,
    address: schoolConfig.address,
    contact: schoolConfig.contact || '',
    reportTitle: schoolConfig.reportTitle,
    examSession: schoolConfig.examSession,
    logoDataUrl: schoolConfig.logoDataUrl,
    passingPercentage: schoolConfig.passingPercentage,
    failStatusLabel: schoolConfig.failStatusLabel,
    failGradeLabel: schoolConfig.failGradeLabel,
    gradingScale: schoolConfig.gradingScale,
    globalResultsLocked: schoolConfig.globalResultsLocked,
    principalSignatureLabel: schoolConfig.principalSignatureLabel,
    teacherSignatureLabel: schoolConfig.teacherSignatureLabel,
    principalSignatureDataUrl: schoolConfig.principalSignatureDataUrl || '',
    teacherSignatureDataUrl: schoolConfig.teacherSignatureDataUrl || '',
    schoolStampDataUrl: schoolConfig.schoolStampDataUrl || '',
    showPrincipalSignature: schoolConfig.showPrincipalSignature !== false,
    showSchoolStamp: schoolConfig.showSchoolStamp !== false,
    cardTheme: schoolConfig.cardTheme,
    resultStyle: schoolConfig.resultStyle,
  });

  useEffect(() => {
    setCfgForm({
      schoolName: schoolConfig.schoolName,
      subtitle: schoolConfig.subtitle,
      address: schoolConfig.address,
      contact: schoolConfig.contact || '',
      reportTitle: schoolConfig.reportTitle,
      examSession: schoolConfig.examSession,
      logoDataUrl: schoolConfig.logoDataUrl,
      passingPercentage: schoolConfig.passingPercentage,
      failStatusLabel: schoolConfig.failStatusLabel,
      failGradeLabel: schoolConfig.failGradeLabel,
      gradingScale: schoolConfig.gradingScale,
      globalResultsLocked: schoolConfig.globalResultsLocked,
      principalSignatureLabel: schoolConfig.principalSignatureLabel,
      teacherSignatureLabel: schoolConfig.teacherSignatureLabel,
      principalSignatureDataUrl: schoolConfig.principalSignatureDataUrl || '',
      teacherSignatureDataUrl: schoolConfig.teacherSignatureDataUrl || '',
      schoolStampDataUrl: schoolConfig.schoolStampDataUrl || '',
      showPrincipalSignature: schoolConfig.showPrincipalSignature !== false,
      showSchoolStamp: schoolConfig.showSchoolStamp !== false,
      cardTheme: schoolConfig.cardTheme,
      resultStyle: schoolConfig.resultStyle,
    });
  }, [schoolConfig]);
  const [savingCfg, setSavingCfg] = useState(false);
  const [cfgSavedMsg, setCfgSavedMsg] = useState('');

  // New Class state
  const [newClassName, setNewClassName] = useState('');
  const [newClassSection, setNewClassSection] = useState('');
  const [newClassExamTitle, setNewClassExamTitle] = useState('Monthly Assessment');
  const [newClassPassPct, setNewClassPassPct] = useState(33);
  const [creatingClass, setCreatingClass] = useState(false);

  // Selected Class for Subject editing
  const [editingClassId, setEditingClassId] = useState<string>(classes[0]?.id || '');
  const activeEditingClass = classes.find((c) => c.id === editingClassId) || classes[0] || null;
  const [subjectDrafts, setSubjectDrafts] = useState<Record<string, SubjectConfig[]>>({});
  const [savingSubjects, setSavingSubjects] = useState(false);

  // New Teacher Sub-User Account state (Email + Password)
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [invitePassword, setInvitePassword] = useState('');
  const [showInvitePassword, setShowInvitePassword] = useState(false);
  const [inviteClassIds, setInviteClassIds] = useState<string[]>([]);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null);

  const generateTeacherPassword = (len = 10): string => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#';
    const bytes = new Uint8Array(len);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => chars[b % chars.length]).join('');
  };

  const currentSubjects = activeEditingClass
    ? subjectDrafts[activeEditingClass.id] ?? activeEditingClass.subjects
    : [];

  const handleLogoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const dataUrl = await compressImageToCompactDataUrl(file, IMAGE_PRESETS.logo);
    if (dataUrl) {
      setCfgForm((prev) => ({ ...prev, logoDataUrl: dataUrl }));
    }
  };

  const handleSaveConfig = async () => {
    setSavingCfg(true);
    setCfgSavedMsg('');
    try {
      await onSaveSchoolConfig(cfgForm);
      setCfgSavedMsg('Saved');
      setTimeout(() => setCfgSavedMsg(''), 2500);
    } finally {
      setSavingCfg(false);
    }
  };

  const handleToggleGlobalLock = async () => {
    const nextLocked = !cfgForm.globalResultsLocked;
    const updated = { ...cfgForm, globalResultsLocked: nextLocked };
    setCfgForm(updated);
    await onSaveSchoolConfig(updated);
  };

  const handleCreateClassSubmit = async () => {
    if (!newClassName.trim()) return;
    setCreatingClass(true);
    try {
      await onCreateClass({
        name: newClassName.trim(),
        section: newClassSection.trim(),
        examTitle: newClassExamTitle.trim() || 'Monthly Assessment',
        passingPercentage: newClassPassPct || 33,
        resultsLocked: false,
        subjects: DEFAULT_ACADEMY_SUBJECTS.map((s) => ({ ...s })),
      });
      setNewClassName('');
      setNewClassSection('');
    } finally {
      setCreatingClass(false);
    }
  };

  const updateSubjectDraft = (
    classId: string,
    index: number,
    field: keyof SubjectConfig,
    value: string | number
  ) => {
    const base = subjectDrafts[classId] ?? activeEditingClass?.subjects ?? [];
    const next = base.map((sub, i) => (i === index ? { ...sub, [field]: value } : sub));
    setSubjectDrafts((prev) => ({ ...prev, [classId]: next }));
  };

  const addSubjectRow = (classId: string) => {
    const base = subjectDrafts[classId] ?? activeEditingClass?.subjects ?? [];
    if (base.length >= 15) return;
    const next: SubjectConfig[] = [
      ...base,
      {
        id: `sub_${Date.now().toString(36)}`,
        name: 'New Subject',
        maxMarks: 50,
        passMarks: 17,
      },
    ];
    setSubjectDrafts((prev) => ({ ...prev, [classId]: next }));
  };

  const removeSubjectRow = (classId: string, index: number) => {
    const base = subjectDrafts[classId] ?? activeEditingClass?.subjects ?? [];
    if (base.length <= 1) return;
    setSubjectDrafts((prev) => ({
      ...prev,
      [classId]: base.filter((_, i) => i !== index),
    }));
  };

  const handleSaveSubjects = async () => {
    if (!activeEditingClass) return;
    setSavingSubjects(true);
    try {
      await onUpdateClass(activeEditingClass.id, {
        subjects: currentSubjects.map((s) => ({
          id: s.id,
          name: s.name.trim() || 'Subject',
          maxMarks: Math.max(1, Number(s.maxMarks) || 50),
          passMarks: Math.max(0, Number(s.passMarks) || 0),
        })),
      });
    } finally {
      setSavingSubjects(false);
    }
  };

  const handleCreateTeacherInvite = async () => {
    const cleanEmail = inviteEmail.trim().toLowerCase();
    const cleanName = inviteName.trim();
    const cleanPassword = invitePassword;
    setInviteError(null);
    setInviteSuccess(null);

    if (!cleanName || !cleanEmail) {
      setInviteError('Teacher ka naam aur valid email darj karein.');
      return;
    }
    if (cleanPassword.length < 6) {
      setInviteError('Password kam az kam 6 characters ka hona chahiye.');
      return;
    }
    if (classes.length > 0 && inviteClassIds.length === 0) {
      setInviteError('Teacher ke liye kam az kam 1 class select karein.');
      return;
    }

    setCreatingInvite(true);
    try {
      await onCreateInvite(cleanEmail, cleanPassword, cleanName, inviteClassIds);
      setInviteSuccess(
        `Account ban gaya! Teacher (${cleanEmail}) ab apne email aur set kiye gaye password se login karke assigned class manage kar sakta hai.`
      );
      setInviteEmail('');
      setInviteName('');
      setInvitePassword('');
      setShowInvitePassword(false);
      setInviteClassIds([]);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (raw.includes('auth/email-already-in-use')) {
        setInviteError('Ye email pehle se registered hai. Doosra email istemal karein.');
      } else if (raw.includes('auth/invalid-email')) {
        setInviteError('Valid email address darj karein.');
      } else if (raw.includes('auth/weak-password')) {
        setInviteError('Password kamzor hai — kam az kam 6 characters rakhein.');
      } else if (raw.includes('permission')) {
        setInviteError('Permission error: Sirf Principal naye teacher accounts bana sakte hain.');
      } else {
        setInviteError(raw || 'Teacher account banane mein masla aaya.');
      }
    } finally {
      setCreatingInvite(false);
    }
  };

  const toggleInviteClass = (invite: TeacherInvite, classId: string) => {
    const exists = invite.assignedClassIds.includes(classId);
    const next = exists
      ? invite.assignedClassIds.filter((id) => id !== classId)
      : [...invite.assignedClassIds, classId];
    onUpdateInvite(invite.id, { assignedClassIds: next });
  };

  return (
    <div className="space-y-6">
      {/* Vibrant Purple-Violet Banner matching Dashboard Card 4 (Sub Users) */}
      <div className="grad-subusers relative overflow-hidden rounded-2xl p-6 text-white shadow-[0_12px_30px_-12px_rgba(139,0,255,0.55)] space-y-4">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-0 top-0 bottom-0 w-1/2 bg-gradient-to-bl from-white/15 to-transparent"
        />
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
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
                Sub Users &amp; Principal Control
              </h2>
              <p className="text-xs sm:text-sm text-white/90">
                Teachers login accounts, classes &amp; subjects, aur master result lock manage karein.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold text-white/90 bg-white/15 px-3 py-1.5 rounded-xl">
              {cfgForm.globalResultsLocked ? 'All Results Locked' : 'Results Open'}
            </span>
            <button
              type="button"
              onClick={handleToggleGlobalLock}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-purple-900 bg-white hover:bg-purple-50 rounded-xl shadow-sm transition-colors whitespace-nowrap shrink-0"
            >
              {cfgForm.globalResultsLocked ? (
                <>
                  <Unlock className="w-4 h-4" />
                  Unlock All
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4" />
                  Lock All Results
                </>
              )}
            </button>
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-1.5 p-1 bg-white/15 backdrop-blur-sm rounded-xl w-fit">
          <button
            type="button"
            onClick={() => setSectionTab('teachers')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-lg transition-all whitespace-nowrap shrink-0 ${
              sectionTab === 'teachers'
                ? 'bg-white text-purple-800 shadow-sm'
                : 'text-white/90 hover:text-white hover:bg-white/10'
            }`}
          >
            <Users className="w-4 h-4" />
            Sub Users / Teachers ({teacherInvites.length})
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('classes')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-lg transition-all whitespace-nowrap shrink-0 ${
              sectionTab === 'classes'
                ? 'bg-white text-purple-800 shadow-sm'
                : 'text-white/90 hover:text-white hover:bg-white/10'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            Classes &amp; Subjects ({classes.length})
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('branding')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-lg transition-all whitespace-nowrap shrink-0 ${
              sectionTab === 'branding'
                ? 'bg-white text-purple-800 shadow-sm'
                : 'text-white/90 hover:text-white hover:bg-white/10'
            }`}
          >
            <Building2 className="w-4 h-4" />
            School &amp; Locks
          </button>
        </div>
      </div>

      {/* SECTION 1: BRANDING & LOCKS */}
      {sectionTab === 'branding' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">School Identity & Card Header</h2>
                <p className="text-xs text-slate-500">
                  Printed at the top of every A4 result card and PDF export.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSaveConfig}
                disabled={savingCfg}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                {cfgSavedMsg ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
                {savingCfg ? 'Saving...' : cfgSavedMsg || 'Save Settings'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  School Name
                </label>
                <input
                  type="text"
                  value={cfgForm.schoolName}
                  onChange={(e) => setCfgForm((p) => ({ ...p, schoolName: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Subtitle / Project Line
                </label>
                <input
                  type="text"
                  value={cfgForm.subtitle}
                  onChange={(e) => setCfgForm((p) => ({ ...p, subtitle: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Result Card Title
                </label>
                <input
                  type="text"
                  value={cfgForm.reportTitle}
                  onChange={(e) => setCfgForm((p) => ({ ...p, reportTitle: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Address
                </label>
                <input
                  type="text"
                  value={cfgForm.address}
                  onChange={(e) => setCfgForm((p) => ({ ...p, address: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Contact Numbers
                </label>
                <input
                  type="text"
                  value={cfgForm.contact || ''}
                  onChange={(e) => setCfgForm((p) => ({ ...p, contact: e.target.value }))}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Academic Session
                </label>
                <input
                  type="text"
                  value={cfgForm.examSession}
                  onChange={(e) => setCfgForm((p) => ({ ...p, examSession: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Default Passing Percentage (%)
                </label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={cfgForm.passingPercentage}
                  onChange={(e) =>
                    setCfgForm((p) => ({ ...p, passingPercentage: Number(e.target.value) || 33 }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>

              <div className="space-y-2.5 pt-1">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfgForm.showSchoolStamp !== false}
                    onChange={(e) =>
                      setCfgForm((p) => ({ ...p, showSchoolStamp: e.target.checked }))
                    }
                    className="h-4 w-4 accent-emerald-600 rounded"
                  />
                  Show School Stamp on Result Card
                </label>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfgForm.showPrincipalSignature !== false}
                    onChange={(e) =>
                      setCfgForm((p) => ({ ...p, showPrincipalSignature: e.target.checked }))
                    }
                    className="h-4 w-4 accent-emerald-600 rounded"
                  />
                  Show Principal Signature on Result Card
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Principal Signature Label
                </label>
                <input
                  type="text"
                  value={cfgForm.principalSignatureLabel}
                  onChange={(e) =>
                    setCfgForm((p) => ({ ...p, principalSignatureLabel: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-6">
            {/* Logo Upload */}
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="text-base font-bold text-slate-900 mb-1">School Logo</h3>
              <p className="text-xs text-slate-500 mb-4">
                Displayed on result cards and PDF downloads.
              </p>
              <div className="flex items-center gap-4">
                <img
                  src={cfgForm.logoDataUrl || DEFAULT_CREST_PATH}
                  alt="School Logo Preview"
                  width={80}
                  height={80}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 object-contain border border-slate-200 rounded-lg bg-white p-1.5 shrink-0"
                />
                <div className="space-y-2">
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer transition-colors">
                    <Upload className="w-4 h-4" />
                    Upload Logo Image
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                  </label>
                  {cfgForm.logoDataUrl && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setCfgForm((p) => ({ ...p, logoDataUrl: '' }))}
                        className="text-xs text-red-700 hover:underline"
                      >
                        Reset to Default School Crest
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Per-Class Result Lock Controls */}
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="text-base font-bold text-slate-900 mb-1">
                Per-Class Result Controls (Band / Kholna)
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Lock individual classes so teachers cannot change marks after submission.
              </p>
              <div className="divide-y divide-slate-200">
                {classes.map((cls) => (
                  <div key={cls.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        Class {cls.name} {cls.section ? `· ${cls.section}` : ''}
                      </p>
                      <p className="text-xs text-slate-500">
                        {cls.resultsLocked ? 'Locked for Teacher' : 'Open for Marks Entry'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClass(cls.id, { resultsLocked: !cls.resultsLocked })
                      }
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                        cls.resultsLocked
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                          : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                      }`}
                    >
                      {cls.resultsLocked ? (
                        <>
                          <Unlock className="w-3.5 h-3.5" />
                          Open Result
                        </>
                      ) : (
                        <>
                          <Lock className="w-3.5 h-3.5" />
                          Lock Result
                        </>
                      )}
                    </button>
                  </div>
                ))}
                {classes.length === 0 && (
                  <p className="text-xs text-slate-500 py-3">No classes created yet.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: CLASSES & SUBJECTS */}
      {sectionTab === 'classes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <h2 className="text-lg font-bold text-slate-900 border-b border-slate-200 pb-3">
              Add New Class
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Class Name</label>
                <input
                  type="text"
                  placeholder="e.g. 9th"
                  value={newClassName}
                  onChange={(e) => setNewClassName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Section (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Science"
                  value={newClassSection}
                  onChange={(e) => setNewClassSection(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Exam / Report Title
                </label>
                <input
                  type="text"
                  value={newClassExamTitle}
                  onChange={(e) => setNewClassExamTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Passing Percentage (%)
                </label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={newClassPassPct}
                  onChange={(e) => setNewClassPassPct(Number(e.target.value) || 33)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={handleCreateClassSubmit}
              disabled={creatingClass || !newClassName.trim()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              {creatingClass ? 'Creating Class...' : 'Create Class (with 9 Academy Subjects)'}
            </button>

            <div className="pt-4 border-t border-slate-200 space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">Existing Classes</h3>
              {classes.map((cls) => (
                <div
                  key={cls.id}
                  className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer transition-colors ${
                    activeEditingClass?.id === cls.id
                      ? 'border-slate-900 bg-slate-50'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                  onClick={() => setEditingClassId(cls.id)}
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      Class {cls.name} {cls.section ? `· ${cls.section}` : ''}
                    </p>
                    <p className="text-xs text-slate-500">
                      {cls.subjects.length} subjects · Pass {cls.passingPercentage}%
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (classes.length > 1) {
                        onDeleteClass(cls.id);
                      }
                    }}
                    title="Delete Class"
                    className="p-1.5 text-slate-400 hover:text-red-700 rounded transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
            {activeEditingClass ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      Subjects for Class {activeEditingClass.name}{' '}
                      {activeEditingClass.section ? `· ${activeEditingClass.section}` : ''}
                    </h2>
                    <p className="text-xs text-slate-500">
                      Configure subject names, maximum marks, and minimum passing marks.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => addSubjectRow(activeEditingClass.id)}
                      disabled={currentSubjects.length >= 15}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Subject
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveSubjects}
                      disabled={savingSubjects}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingSubjects ? 'Saving...' : 'Save Subjects'}
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-2 pr-3">Subject Name</th>
                        <th className="py-2 px-3 w-28">Max Marks</th>
                        <th className="py-2 px-3 w-28">Pass Marks</th>
                        <th className="py-2 pl-2 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {currentSubjects.map((sub, idx) => (
                        <tr key={sub.id}>
                          <td className="py-2 pr-3">
                            <input
                              type="text"
                              value={sub.name}
                              onChange={(e) =>
                                updateSubjectDraft(
                                  activeEditingClass.id,
                                  idx,
                                  'name',
                                  e.target.value
                                )
                              }
                              className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-slate-900"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="number"
                              min={1}
                              max={500}
                              value={sub.maxMarks}
                              onChange={(e) =>
                                updateSubjectDraft(
                                  activeEditingClass.id,
                                  idx,
                                  'maxMarks',
                                  Number(e.target.value)
                                )
                              }
                              className="w-full px-2.5 py-1.5 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-slate-900"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="number"
                              min={0}
                              max={500}
                              value={sub.passMarks}
                              onChange={(e) =>
                                updateSubjectDraft(
                                  activeEditingClass.id,
                                  idx,
                                  'passMarks',
                                  Number(e.target.value)
                                )
                              }
                              className="w-full px-2.5 py-1.5 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-slate-900"
                            />
                          </td>
                          <td className="py-2 pl-2 text-right">
                            <button
                              type="button"
                              onClick={() => removeSubjectRow(activeEditingClass.id, idx)}
                              disabled={currentSubjects.length <= 1}
                              className="p-1.5 text-slate-400 hover:text-red-700 disabled:opacity-30"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <p className="text-sm text-slate-500">Select or create a class to configure subjects.</p>
            )}
          </div>
        </div>
      )}

      {/* SECTION 3: TEACHERS & ACCESS */}
      {sectionTab === 'teachers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">Create Class Teacher Account</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Teacher ka email aur password set karein taake wo is login se apni assigned classes manage kar sakein.
              </p>
            </div>

            <div>
              <label htmlFor="teacher-name-input" className="block text-xs font-semibold text-slate-800 mb-1">
                Teacher Name
              </label>
              <input
                id="teacher-name-input"
                type="text"
                placeholder="e.g. Sir Kamran Ali"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                className="w-full px-3 py-2 text-sm text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
              />
            </div>

            <div>
              <label htmlFor="teacher-email-input" className="block text-xs font-semibold text-slate-800 mb-1">
                Teacher Email
              </label>
              <input
                id="teacher-email-input"
                type="email"
                autoComplete="off"
                placeholder="teacher@school.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="teacher-password-input" className="block text-xs font-semibold text-slate-800">
                  Login Password (min 6 characters)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setInvitePassword(generateTeacherPassword(10));
                    setShowInvitePassword(true);
                  }}
                  aria-label="Generate random teacher password"
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#3d5af1] hover:underline"
                >
                  <RefreshCw className="w-3 h-3" />
                  Generate
                </button>
              </div>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  id="teacher-password-input"
                  type={showInvitePassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Kam az kam 6 characters"
                  value={invitePassword}
                  onChange={(e) => setInvitePassword(e.target.value)}
                  className="w-full pl-9 pr-10 py-2 text-sm text-slate-900 font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setShowInvitePassword((prev) => !prev)}
                  aria-label={showInvitePassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900"
                >
                  {showInvitePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Ye email aur password teacher ko share karein taake wo login karke sirf apni class manage kare.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-2">
                Allowed Classes ({inviteClassIds.length} selected)
              </label>
              <div className="space-y-2 max-h-48 overflow-y-auto border border-slate-300 rounded-lg p-3">
                {classes.map((cls) => {
                  const checked = inviteClassIds.includes(cls.id);
                  return (
                    <label
                      key={cls.id}
                      className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setInviteClassIds((prev) =>
                            checked ? prev.filter((id) => id !== cls.id) : [...prev, cls.id]
                          )
                        }
                        className="rounded border-slate-300"
                      />
                      <span>
                        Class {cls.name} {cls.section ? `· ${cls.section}` : ''}
                      </span>
                    </label>
                  );
                })}
                {classes.length === 0 && (
                  <p className="text-xs text-slate-500">Pehle kam az kam ek class create karein.</p>
                )}
              </div>
            </div>

            {inviteError && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-semibold text-red-700"
              >
                {inviteError}
              </div>
            )}

            {inviteSuccess && (
              <div
                role="status"
                className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-start gap-2"
              >
                <Check className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{inviteSuccess}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleCreateTeacherInvite}
              aria-busy={creatingInvite}
              disabled={
                creatingInvite ||
                !inviteEmail.trim() ||
                !inviteName.trim() ||
                invitePassword.length < 6 ||
                (classes.length > 0 && inviteClassIds.length === 0)
              }
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <UserPlus className="w-4 h-4" />
              {creatingInvite ? 'Creating Account...' : 'Create Teacher Login Account'}
            </button>
          </div>

          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="text-base font-bold text-slate-900 mb-3">
                Authorized Teachers ({teacherInvites.length})
              </h3>
              {teacherInvites.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">
                  Abhi koi teacher account nahi bana. Left side form se email, password aur class select karke teacher account banayein.
                </p>
              ) : (
                <div className="divide-y divide-slate-200">
                  {teacherInvites.map((inv) => (
                    <div key={inv.id} className="py-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            {inv.teacherName}{' '}
                            <span className="text-xs font-normal text-slate-500">
                              · {inv.email}
                            </span>
                          </p>
                          <p className="text-xs text-slate-500">
                            Status:{' '}
                            <span
                              className={
                                inv.active
                                  ? 'text-emerald-700 font-semibold'
                                  : 'text-red-700 font-semibold'
                              }
                            >
                              {inv.active ? 'Active' : 'Paused'}
                            </span>
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onUpdateInvite(inv.id, { active: !inv.active })}
                            className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50"
                          >
                            {inv.active ? 'Pause Access' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteInvite(inv.id)}
                            className="p-1.5 text-slate-400 hover:text-red-700"
                            title="Remove Teacher"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {classes.map((cls) => {
                          const assigned = inv.assignedClassIds.includes(cls.id);
                          return (
                            <button
                              key={cls.id}
                              type="button"
                              onClick={() => toggleInviteClass(inv, cls.id)}
                              className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors ${
                                assigned
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              Class {cls.name} {cls.section ? `(${cls.section})` : ''}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="text-base font-bold text-slate-900 mb-3">
                Signed-In Staff Accounts ({staffUsers.length})
              </h3>
              <div className="divide-y divide-slate-100 text-sm">
                {staffUsers.map((u) => (
                  <div key={u.uid} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-medium text-slate-900">{u.displayName}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </div>
                    <span className="text-xs font-semibold text-slate-700 capitalize">
                      {u.role}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
