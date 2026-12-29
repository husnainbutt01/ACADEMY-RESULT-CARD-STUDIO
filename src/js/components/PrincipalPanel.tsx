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
} from './Icons';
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
    <div className="staff-panel__box">
      {/* Vibrant Purple-Violet Banner matching Dashboard Card 4 (Sub Users) */}
      <div className="staff-panel__box--2 grad-subusers">
        <div
          aria-hidden="true"
          className="staff-panel__box--3"
        />
        <div className="staff-panel__box--4">
          <div className="staff-panel__box--5">
            {onBackToDashboard && (
              <button
                type="button"
                onClick={onBackToDashboard}
                className="staff-panel__btn"
              >
                <ArrowLeft className="staff-panel__icon" />
                Dashboard
              </button>
            )}
            <div>
              <h2 className="staff-panel__heading">
                Sub Users &amp; Principal Control
              </h2>
              <p className="staff-panel__text">
                Teachers login accounts, classes &amp; subjects, aur master result lock manage karein.
              </p>
            </div>
          </div>

          <div className="staff-panel__box--6">
            <span className="staff-panel__label">
              {cfgForm.globalResultsLocked ? 'All Results Locked' : 'Results Open'}
            </span>
            <button
              type="button"
              onClick={handleToggleGlobalLock}
              className="staff-panel__btn--2"
            >
              {cfgForm.globalResultsLocked ? (
                <>
                  <Unlock className="staff-panel__icon" />
                  Unlock All
                </>
              ) : (
                <>
                  <Lock className="staff-panel__icon" />
                  Lock All Results
                </>
              )}
            </button>
          </div>
        </div>

        <div className="staff-panel__box--7">
          <button
            type="button"
            onClick={() => setSectionTab('teachers')}
            className={`rs-inline-flex rs-items-center rs-gap-2 rs-px-3_5 rs-py-2 rs-text-xs rs-font-bold rs-rounded-lg rs-transition-all rs-whitespace-nowrap rs-shrink-0 ${
              sectionTab === 'teachers'
                ? 'rs-bg-white rs-text-purple-800 rs-shadow-sm'
                : 'rs-text-white-90 rs-h-text-white rs-h-bg-white-10'
            }`}
          >
            <Users className="staff-panel__icon" />
            Sub Users / Teachers ({teacherInvites.length})
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('classes')}
            className={`rs-inline-flex rs-items-center rs-gap-2 rs-px-3_5 rs-py-2 rs-text-xs rs-font-bold rs-rounded-lg rs-transition-all rs-whitespace-nowrap rs-shrink-0 ${
              sectionTab === 'classes'
                ? 'rs-bg-white rs-text-purple-800 rs-shadow-sm'
                : 'rs-text-white-90 rs-h-text-white rs-h-bg-white-10'
            }`}
          >
            <BookOpen className="staff-panel__icon" />
            Classes &amp; Subjects ({classes.length})
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('branding')}
            className={`rs-inline-flex rs-items-center rs-gap-2 rs-px-3_5 rs-py-2 rs-text-xs rs-font-bold rs-rounded-lg rs-transition-all rs-whitespace-nowrap rs-shrink-0 ${
              sectionTab === 'branding'
                ? 'rs-bg-white rs-text-purple-800 rs-shadow-sm'
                : 'rs-text-white-90 rs-h-text-white rs-h-bg-white-10'
            }`}
          >
            <Building2 className="staff-panel__icon" />
            School &amp; Locks
          </button>
        </div>
      </div>

      {/* SECTION 1: BRANDING & LOCKS */}
      {sectionTab === 'branding' && (
        <div className="staff-panel__box--8">
          <div className="staff-panel__box--9">
            <div className="staff-panel__box--10">
              <div>
                <h2 className="staff-panel__heading--2">School Identity & Card Header</h2>
                <p className="staff-panel__text--2">
                  Printed at the top of every A4 result card and PDF export.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSaveConfig}
                disabled={savingCfg}
                className="staff-panel__btn--3"
              >
                {cfgSavedMsg ? <Check className="staff-panel__icon" /> : <Save className="staff-panel__icon" />}
                {savingCfg ? 'Saving...' : cfgSavedMsg || 'Save Settings'}
              </button>
            </div>

            <div className="staff-panel__box--11">
              <div className="staff-panel__box--12">
                <label className="staff-panel__field-label">
                  School Name
                </label>
                <input
                  type="text"
                  value={cfgForm.schoolName}
                  onChange={(e) => setCfgForm((p) => ({ ...p, schoolName: e.target.value }))}
                  className="staff-panel__input"
                />
              </div>

              <div>
                <label className="staff-panel__field-label">
                  Subtitle / Project Line
                </label>
                <input
                  type="text"
                  value={cfgForm.subtitle}
                  onChange={(e) => setCfgForm((p) => ({ ...p, subtitle: e.target.value }))}
                  className="staff-panel__input"
                />
              </div>

              <div>
                <label className="staff-panel__field-label">
                  Result Card Title
                </label>
                <input
                  type="text"
                  value={cfgForm.reportTitle}
                  onChange={(e) => setCfgForm((p) => ({ ...p, reportTitle: e.target.value }))}
                  className="staff-panel__input"
                />
              </div>

              <div>
                <label className="staff-panel__field-label">
                  Address
                </label>
                <input
                  type="text"
                  value={cfgForm.address}
                  onChange={(e) => setCfgForm((p) => ({ ...p, address: e.target.value }))}
                  className="staff-panel__input"
                />
              </div>

              <div>
                <label className="staff-panel__field-label">
                  Contact Numbers
                </label>
                <input
                  type="text"
                  value={cfgForm.contact || ''}
                  onChange={(e) => setCfgForm((p) => ({ ...p, contact: e.target.value }))}
                  className="staff-panel__input font-mono-num"
                />
              </div>

              <div>
                <label className="staff-panel__field-label">
                  Academic Session
                </label>
                <input
                  type="text"
                  value={cfgForm.examSession}
                  onChange={(e) => setCfgForm((p) => ({ ...p, examSession: e.target.value }))}
                  className="staff-panel__input"
                />
              </div>

              <div>
                <label className="staff-panel__field-label">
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
                  className="staff-panel__input font-mono-num"
                />
              </div>

              <div className="staff-panel__box--13">
                <label className="staff-panel__field-label--2">
                  <input
                    type="checkbox"
                    checked={cfgForm.showSchoolStamp !== false}
                    onChange={(e) =>
                      setCfgForm((p) => ({ ...p, showSchoolStamp: e.target.checked }))
                    }
                    className="staff-panel__input--2"
                  />
                  Show School Stamp on Result Card
                </label>
                <label className="staff-panel__field-label--2">
                  <input
                    type="checkbox"
                    checked={cfgForm.showPrincipalSignature !== false}
                    onChange={(e) =>
                      setCfgForm((p) => ({ ...p, showPrincipalSignature: e.target.checked }))
                    }
                    className="staff-panel__input--2"
                  />
                  Show Principal Signature on Result Card
                </label>
              </div>

              <div>
                <label className="staff-panel__field-label">
                  Principal Signature Label
                </label>
                <input
                  type="text"
                  value={cfgForm.principalSignatureLabel}
                  onChange={(e) =>
                    setCfgForm((p) => ({ ...p, principalSignatureLabel: e.target.value }))
                  }
                  className="staff-panel__input"
                />
              </div>
            </div>
          </div>

          <div className="staff-panel__box--14">
            {/* Logo Upload */}
            <div className="staff-panel__box--15">
              <h3 className="staff-panel__subheading">School Logo</h3>
              <p className="staff-panel__text--3">
                Displayed on result cards and PDF downloads.
              </p>
              <div className="staff-panel__box--16">
                <img
                  src={cfgForm.logoDataUrl || DEFAULT_CREST_PATH}
                  alt="School Logo Preview"
                  width={80}
                  height={80}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="staff-panel__img"
                />
                <div className="staff-panel__box--17">
                  <label className="staff-panel__field-label--3">
                    <Upload className="staff-panel__icon" />
                    Upload Logo Image
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleLogoUpload}
                      className="staff-panel__input--3"
                    />
                  </label>
                  {cfgForm.logoDataUrl && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setCfgForm((p) => ({ ...p, logoDataUrl: '' }))}
                        className="staff-panel__btn--4"
                      >
                        Reset to Default School Crest
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Per-Class Result Lock Controls */}
            <div className="staff-panel__box--15">
              <h3 className="staff-panel__subheading">
                Per-Class Result Controls (Band / Kholna)
              </h3>
              <p className="staff-panel__text--3">
                Lock individual classes so teachers cannot change marks after submission.
              </p>
              <div className="staff-panel__box--18">
                {classes.map((cls) => (
                  <div key={cls.id} className="staff-panel__box--19">
                    <div>
                      <p className="staff-panel__text--4">
                        Class {cls.name} {cls.section ? `· ${cls.section}` : ''}
                      </p>
                      <p className="staff-panel__text--2">
                        {cls.resultsLocked ? 'Locked for Teacher' : 'Open for Marks Entry'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClass(cls.id, { resultsLocked: !cls.resultsLocked })
                      }
                      className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-3 rs-py-1_5 rs-text-xs rs-font-semibold rs-rounded-lg rs-border rs-transition-colors rs-whitespace-nowrap rs-shrink-0 ${
                        cls.resultsLocked
                          ? 'rs-bg-emerald-50 rs-text-emerald-800 rs-border-emerald-200 rs-h-bg-emerald-100'
                          : 'rs-bg-amber-50 rs-text-amber-800 rs-border-amber-200 rs-h-bg-amber-100'
                      }`}
                    >
                      {cls.resultsLocked ? (
                        <>
                          <Unlock className="staff-panel__icon--2" />
                          Open Result
                        </>
                      ) : (
                        <>
                          <Lock className="staff-panel__icon--2" />
                          Lock Result
                        </>
                      )}
                    </button>
                  </div>
                ))}
                {classes.length === 0 && (
                  <p className="staff-panel__text--5">No classes created yet.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: CLASSES & SUBJECTS */}
      {sectionTab === 'classes' && (
        <div className="staff-panel__box--8">
          <div className="staff-panel__box--20">
            <h2 className="staff-panel__heading--3">
              Add New Class
            </h2>
            <div className="staff-panel__box--21">
              <div>
                <label className="staff-panel__field-label--4">Class Name</label>
                <input
                  type="text"
                  placeholder="e.g. 9th"
                  value={newClassName}
                  onChange={(e) => setNewClassName(e.target.value)}
                  className="staff-panel__input"
                />
              </div>
              <div>
                <label className="staff-panel__field-label--4">
                  Section (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Science"
                  value={newClassSection}
                  onChange={(e) => setNewClassSection(e.target.value)}
                  className="staff-panel__input"
                />
              </div>
              <div className="staff-panel__box--22">
                <label className="staff-panel__field-label--4">
                  Exam / Report Title
                </label>
                <input
                  type="text"
                  value={newClassExamTitle}
                  onChange={(e) => setNewClassExamTitle(e.target.value)}
                  className="staff-panel__input"
                />
              </div>
              <div className="staff-panel__box--22">
                <label className="staff-panel__field-label--4">
                  Passing Percentage (%)
                </label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={newClassPassPct}
                  onChange={(e) => setNewClassPassPct(Number(e.target.value) || 33)}
                  className="staff-panel__input font-mono-num"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={handleCreateClassSubmit}
              disabled={creatingClass || !newClassName.trim()}
              className="staff-panel__btn--5"
            >
              <Plus className="staff-panel__icon" />
              {creatingClass ? 'Creating Class...' : 'Create Class (with 9 Academy Subjects)'}
            </button>

            <div className="staff-panel__box--23">
              <h3 className="staff-panel__text--4">Existing Classes</h3>
              {classes.map((cls) => (
                <div
                  key={cls.id}
                  className={`rs-flex rs-items-center rs-justify-between rs-p-3 rs-rounded-lg rs-border rs-cursor-pointer rs-transition-colors ${
                    activeEditingClass?.id === cls.id
                      ? 'rs-border-slate-900 rs-bg-slate-50'
                      : 'rs-border-slate-200 rs-h-bg-slate-50'
                  }`}
                  onClick={() => setEditingClassId(cls.id)}
                >
                  <div>
                    <p className="staff-panel__text--4">
                      Class {cls.name} {cls.section ? `· ${cls.section}` : ''}
                    </p>
                    <p className="staff-panel__text--2">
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
                    className="staff-panel__btn--6"
                  >
                    <Trash2 className="staff-panel__icon" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="staff-panel__box--24">
            {activeEditingClass ? (
              <div className="staff-panel__box--25">
                <div className="staff-panel__box--26">
                  <div>
                    <h2 className="staff-panel__heading--2">
                      Subjects for Class {activeEditingClass.name}{' '}
                      {activeEditingClass.section ? `· ${activeEditingClass.section}` : ''}
                    </h2>
                    <p className="staff-panel__text--2">
                      Configure subject names, maximum marks, and minimum passing marks.
                    </p>
                  </div>
                  <div className="staff-panel__box--27">
                    <button
                      type="button"
                      onClick={() => addSubjectRow(activeEditingClass.id)}
                      disabled={currentSubjects.length >= 15}
                      className="staff-panel__btn--7"
                    >
                      <Plus className="staff-panel__icon--2" />
                      Add Subject
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveSubjects}
                      disabled={savingSubjects}
                      className="staff-panel__btn--8"
                    >
                      <Save className="staff-panel__icon--2" />
                      {savingSubjects ? 'Saving...' : 'Save Subjects'}
                    </button>
                  </div>
                </div>

                <div className="staff-panel__box--28">
                  <table className="staff-panel__table">
                    <thead>
                      <tr className="staff-panel__row">
                        <th className="staff-panel__th">Subject Name</th>
                        <th className="staff-panel__th--2">Max Marks</th>
                        <th className="staff-panel__th--2">Pass Marks</th>
                        <th className="staff-panel__th--3"></th>
                      </tr>
                    </thead>
                    <tbody className="staff-panel__tbody">
                      {currentSubjects.map((sub, idx) => (
                        <tr key={sub.id}>
                          <td className="staff-panel__th">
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
                              className="staff-panel__box--29"
                            />
                          </td>
                          <td className="staff-panel__td">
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
                              className="staff-panel__box--29 font-mono-num"
                            />
                          </td>
                          <td className="staff-panel__td">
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
                              className="staff-panel__box--29 font-mono-num"
                            />
                          </td>
                          <td className="staff-panel__td--2">
                            <button
                              type="button"
                              onClick={() => removeSubjectRow(activeEditingClass.id, idx)}
                              disabled={currentSubjects.length <= 1}
                              className="staff-panel__btn--9"
                            >
                              <Trash2 className="staff-panel__icon" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <p className="staff-panel__text--6">Select or create a class to configure subjects.</p>
            )}
          </div>
        </div>
      )}

      {/* SECTION 3: TEACHERS & ACCESS */}
      {sectionTab === 'teachers' && (
        <div className="staff-panel__box--8">
          <div className="staff-panel__box--30">
            <div className="staff-panel__box--31">
              <h2 className="staff-panel__heading--2">Create Class Teacher Account</h2>
              <p className="staff-panel__text--7">
                Teacher ka email aur password set karein taake wo is login se apni assigned classes manage kar sakein.
              </p>
            </div>

            <div>
              <label htmlFor="teacher-name-input" className="staff-panel__field-label--5">
                Teacher Name
              </label>
              <input
                id="teacher-name-input"
                type="text"
                placeholder="e.g. Sir Kamran Ali"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                className="staff-panel__input--4"
              />
            </div>

            <div>
              <label htmlFor="teacher-email-input" className="staff-panel__field-label--5">
                Teacher Email
              </label>
              <input
                id="teacher-email-input"
                type="email"
                autoComplete="off"
                placeholder="teacher@school.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="staff-panel__input--4"
              />
            </div>

            <div>
              <div className="staff-panel__box--32">
                <label htmlFor="teacher-password-input" className="staff-panel__field-label--6">
                  Login Password (min 6 characters)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setInvitePassword(generateTeacherPassword(10));
                    setShowInvitePassword(true);
                  }}
                  aria-label="Generate random teacher password"
                  className="staff-panel__btn--10"
                >
                  <RefreshCw className="staff-panel__icon--3" />
                  Generate
                </button>
              </div>
              <div className="staff-panel__box--33">
                <KeyRound className="staff-panel__icon--4" aria-hidden="true" />
                <input
                  id="teacher-password-input"
                  type={showInvitePassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Kam az kam 6 characters"
                  value={invitePassword}
                  onChange={(e) => setInvitePassword(e.target.value)}
                  className="staff-panel__input--5 font-mono-num"
                />
                <button
                  type="button"
                  onClick={() => setShowInvitePassword((prev) => !prev)}
                  aria-label={showInvitePassword ? 'Hide password' : 'Show password'}
                  className="staff-panel__btn--11"
                >
                  {showInvitePassword ? <EyeOff className="staff-panel__icon" /> : <Eye className="staff-panel__icon" />}
                </button>
              </div>
              <p className="staff-panel__text--8">
                Ye email aur password teacher ko share karein taake wo login karke sirf apni class manage kare.
              </p>
            </div>

            <div>
              <label className="staff-panel__field-label--7">
                Allowed Classes ({inviteClassIds.length} selected)
              </label>
              <div className="staff-panel__box--34">
                {classes.map((cls) => {
                  const checked = inviteClassIds.includes(cls.id);
                  return (
                    <label
                      key={cls.id}
                      className="staff-panel__field-label--8"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setInviteClassIds((prev) =>
                            checked ? prev.filter((id) => id !== cls.id) : [...prev, cls.id]
                          )
                        }
                        className="staff-panel__input--6"
                      />
                      <span>
                        Class {cls.name} {cls.section ? `· ${cls.section}` : ''}
                      </span>
                    </label>
                  );
                })}
                {classes.length === 0 && (
                  <p className="staff-panel__text--2">Pehle kam az kam ek class create karein.</p>
                )}
              </div>
            </div>

            {inviteError && (
              <div
                role="alert"
                className="staff-panel__box--35"
              >
                {inviteError}
              </div>
            )}

            {inviteSuccess && (
              <div
                role="status"
                className="staff-panel__box--36"
              >
                <Check className="staff-panel__icon--5" />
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
              className="staff-panel__box--37"
            >
              <UserPlus className="staff-panel__icon" />
              {creatingInvite ? 'Creating Account...' : 'Create Teacher Login Account'}
            </button>
          </div>

          <div className="staff-panel__box--38">
            <div className="staff-panel__box--15">
              <h3 className="staff-panel__subheading--2">
                Authorized Teachers ({teacherInvites.length})
              </h3>
              {teacherInvites.length === 0 ? (
                <p className="staff-panel__text--9">
                  Abhi koi teacher account nahi bana. Left side form se email, password aur class select karke teacher account banayein.
                </p>
              ) : (
                <div className="staff-panel__box--18">
                  {teacherInvites.map((inv) => (
                    <div key={inv.id} className="staff-panel__box--39">
                      <div className="staff-panel__box--40">
                        <div>
                          <p className="staff-panel__text--4">
                            {inv.teacherName}{' '}
                            <span className="staff-panel__label--2">
                              · {inv.email}
                            </span>
                          </p>
                          <p className="staff-panel__text--2">
                            Status:{' '}
                            <span
                              className={
                                inv.active
                                  ? 'rs-text-emerald-700 rs-font-semibold'
                                  : 'rs-text-red-700 rs-font-semibold'
                              }
                            >
                              {inv.active ? 'Active' : 'Paused'}
                            </span>
                          </p>
                        </div>
                        <div className="staff-panel__box--27">
                          <button
                            type="button"
                            onClick={() => onUpdateInvite(inv.id, { active: !inv.active })}
                            className="staff-panel__btn--12"
                          >
                            {inv.active ? 'Pause Access' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteInvite(inv.id)}
                            className="staff-panel__btn--13"
                            title="Remove Teacher"
                          >
                            <Trash2 className="staff-panel__icon" />
                          </button>
                        </div>
                      </div>

                      <div className="staff-panel__box--41">
                        {classes.map((cls) => {
                          const assigned = inv.assignedClassIds.includes(cls.id);
                          return (
                            <button
                              key={cls.id}
                              type="button"
                              onClick={() => toggleInviteClass(inv, cls.id)}
                              className={`rs-px-2_5 rs-py-1 rs-text-xs rs-font-medium rs-rounded-md rs-border rs-transition-colors ${
                                assigned
                                  ? 'rs-bg-slate-900 rs-text-white rs-border-slate-900'
                                  : 'rs-bg-white rs-text-slate-600 rs-border-slate-200 rs-h-bg-slate-50'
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

            <div className="staff-panel__box--15">
              <h3 className="staff-panel__subheading--2">
                Signed-In Staff Accounts ({staffUsers.length})
              </h3>
              <div className="staff-panel__box--42">
                {staffUsers.map((u) => (
                  <div key={u.uid} className="staff-panel__box--43">
                    <div>
                      <p className="staff-panel__text--10">{u.displayName}</p>
                      <p className="staff-panel__text--2">{u.email}</p>
                    </div>
                    <span className="staff-panel__label--3">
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
