import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  FilePenLine,
  Loader2,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { DEFAULT_ACADEMY_SUBJECTS, DEFAULT_CREST_PATH } from '../firebase';
import type {
  RoundConfig,
  SchoolClass,
  SchoolConfig,
  StudentRecord,
  StudentRoundData,
  SubjectConfig,
} from '../types/school';
import {
  calculateGrade,
  computeClassResults,
  findDuplicateRollStudent,
  formatOrdinal,
  getClassRounds,
  getFailGradeLabel,
  getFailStatusLabel,
  getStudentRoundEntry,
} from '../utils/calculations';
import { downloadSingleStudentPdf } from '../utils/pdfExport';
import { isStudentResultQrSynced } from '../utils/resultVerification';
import { sanitizeText } from '../utils/sanitize';

export interface Method3SavePayload {
  classId: string;
  existingStudentId?: string;
  roundId: string;
  student: Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>;
  nextSubjects: SubjectConfig[];
  nextRounds: RoundConfig[];
  subjectsChanged: boolean;
  roundsChanged: boolean;
}

export interface Method3SaveResult {
  savedStudent: StudentRecord;
  updatedClass: SchoolClass;
  qrSyncPending?: boolean;
  qrSyncError?: string;
}

interface Method3ResultCardEditorProps {
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  isPrincipal: boolean;
  onBackToDashboard: () => void;
  onCreateClass: (
    cls: Omit<SchoolClass, 'id' | 'classKey' | 'createdAt' | 'updatedAt'>
  ) => Promise<SchoolClass>;
  onRefreshClassStudents?: (classId: string) => Promise<StudentRecord[]>;
  onSaveResult: (payload: Method3SavePayload) => Promise<Method3SaveResult>;
  onRetryCloudSync?: (classId: string, studentId: string) => Promise<{ ok: boolean; error?: string }>;
}

interface EditableSubjectRow {
  rowKey: string;
  canonicalId: string | null; // Existing class subject ID if matched
  name: string;
  maxMarks: string; // String for clean inline editing / empty blank cells
  obtainedMarks: string;
  isAbsent: boolean;
}

function normalizeSubjectKey(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function makeSubjectSlugId(name: string, usedIds: Set<string>): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 36) || 'subject';
  let candidate = base;
  let counter = 2;
  while (usedIds.has(candidate)) {
    candidate = `${base}_${counter}`;
    counter += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

function makeRowKey(): string {
  return `m3row_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function countSavedSubjectsForStudent(stu: StudentRecord, cls: SchoolClass): number {
  const rounds = getClassRounds(cls);
  const firstRoundId = rounds[0]?.id || 'round_1';
  const savedIds = new Set<string>();

  const checkEntry = (marks?: Record<string, number>, absent?: string[]) => {
    if (marks) {
      for (const [k, v] of Object.entries(marks)) {
        if (Number(v) > 0) savedIds.add(k);
      }
    }
    if (absent) {
      for (const id of absent) savedIds.add(id);
    }
  };

  checkEntry(stu.marks, stu.absentSubjects);
  if (stu.roundData) {
    for (const rd of Object.values(stu.roundData)) {
      checkEntry(rd.marks, rd.absentSubjects);
    }
  } else {
    const fallback = getStudentRoundEntry(stu, firstRoundId, firstRoundId);
    checkEntry(fallback.marks, fallback.absentSubjects);
  }
  return savedIds.size;
}

function buildRowsFromStudent(
  stu: StudentRecord,
  cls: SchoolClass,
  roundId: string
): EditableSubjectRow[] {
  const rounds = getClassRounds(cls);
  const firstRoundId = rounds[0]?.id || 'round_1';
  const activeRound = rounds.find((r) => r.id === roundId) || rounds[0];
  const entry = getStudentRoundEntry(stu, activeRound.id, firstRoundId);

  const existingRows: EditableSubjectRow[] = [];
  const usedIds = new Set<string>();

  for (const sub of cls.subjects) {
    const overrideMax = activeRound.subjectMaxMarks?.[sub.id];
    const maxVal = overrideMax !== undefined ? Number(overrideMax) : Number(sub.maxMarks);
    const hasMarkKey = Object.prototype.hasOwnProperty.call(entry.marks || {}, sub.id);
    const markVal = hasMarkKey ? Number(entry.marks[sub.id]) : NaN;
    const isAbs = (entry.absentSubjects || []).includes(sub.id);

    // Include subjects that have recorded marks, absent flag, or belong to the class template
    if (maxVal > 0 || hasMarkKey || isAbs) {
      usedIds.add(sub.id);
      existingRows.push({
        rowKey: makeRowKey(),
        canonicalId: sub.id,
        name: sub.name,
        maxMarks: maxVal > 0 ? String(maxVal) : '',
        obtainedMarks: isAbs ? '' : hasMarkKey && Number.isFinite(markVal) ? String(markVal) : '',
        isAbsent: isAbs,
      });
    }
  }

  // Fallback if student has marks keys not yet in cls.subjects
  for (const [sid, val] of Object.entries(entry.marks || {})) {
    if (usedIds.has(sid)) continue;
    if (Number(val) > 0 || (entry.absentSubjects || []).includes(sid)) {
      existingRows.push({
        rowKey: makeRowKey(),
        canonicalId: sid,
        name: sid.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        maxMarks: '100',
        obtainedMarks: (entry.absentSubjects || []).includes(sid) ? '' : String(val),
        isAbsent: (entry.absentSubjects || []).includes(sid),
      });
    }
  }

  if (existingRows.length === 0) {
    return cls.subjects.slice(0, 6).map((sub) => ({
      rowKey: makeRowKey(),
      canonicalId: sub.id,
      name: sub.name,
      maxMarks: String(sub.maxMarks || 100),
      obtainedMarks: '',
      isAbsent: false,
    }));
  }

  return existingRows;
}

function buildBlankRowsForClass(cls: SchoolClass | null): EditableSubjectRow[] {
  const source = cls && cls.subjects.length > 0 ? cls.subjects : DEFAULT_ACADEMY_SUBJECTS;
  return source.slice(0, 8).map((sub) => ({
    rowKey: makeRowKey(),
    canonicalId: cls ? sub.id : null,
    name: sub.name,
    maxMarks: String(sub.maxMarks || 100),
    obtainedMarks: '',
    isAbsent: false,
  }));
}

const STUDENTS_PER_PAGE = 24;

export function Method3ResultCardEditor({
  schoolConfig,
  classes,
  studentsByClass,
  isPrincipal,
  onBackToDashboard,
  onCreateClass,
  onRefreshClassStudents,
  onSaveResult,
  onRetryCloudSync,
}: Method3ResultCardEditorProps) {
  // Screen view: 'entry' (Add New + Choose Existing) or 'editor' (Live WYSIWYG Result Card)
  const [view, setView] = useState<'entry' | 'editor'>('entry');

  // Entry Screen State
  const [showNewForm, setShowNewForm] = useState(false);
  const [newStuName, setNewStuName] = useState('');
  const [newStuFather, setNewStuFather] = useState('');
  const [newStuRoll, setNewStuRoll] = useState('');
  const [newStuClassId, setNewStuClassId] = useState<string>(() => classes[0]?.id || '');
  const [inlineClassName, setInlineClassName] = useState('10th');
  const [inlineClassSection, setInlineClassSection] = useState('');
  const [creatingClass, setCreatingClass] = useState(false);

  const [classFilter, setClassFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  // Editor State
  const [editorClassId, setEditorClassId] = useState<string>('');
  const [editorStudentId, setEditorStudentId] = useState<string | null>(null);
  const [editorRoundId, setEditorRoundId] = useState<string>('round_1');
  const [studentName, setStudentName] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [rollNo, setRollNo] = useState('');
  const [totalDays, setTotalDays] = useState('');
  const [presentDays, setPresentDays] = useState('');
  const [lateDays, setLateDays] = useState('');
  const [remarks, setRemarks] = useState('');
  const [subjectRows, setSubjectRows] = useState<EditableSubjectRow[]>([]);

  const [saving, setSaving] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [qrSyncStatus, setQrSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [qrSyncError, setQrSyncError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const activeClass = useMemo(
    () => classes.find((c) => c.id === editorClassId) || null,
    [classes, editorClassId]
  );

  const activeRounds = useMemo(
    () => (activeClass ? getClassRounds(activeClass) : [{ id: 'round_1', label: 'Round 1', month: 'July' }]),
    [activeClass]
  );

  const activeRoundObj = useMemo(
    () => activeRounds.find((r) => r.id === editorRoundId) || activeRounds[0],
    [activeRounds, editorRoundId]
  );

  const isLockedForUser = Boolean(
    activeClass &&
      !isPrincipal &&
      (schoolConfig.globalResultsLocked || activeClass.resultsLocked)
  );

  const passingPct = activeClass?.passingPercentage || schoolConfig.passingPercentage || 33;
  const failStatusLabel = getFailStatusLabel(schoolConfig.failStatusLabel);
  const failGradeLabel = getFailGradeLabel(schoolConfig.failGradeLabel);

  // Flatten all students across classes for "Choose Existing Student"
  const allSavedEntries = useMemo(() => {
    const items: Array<{
      student: StudentRecord;
      cls: SchoolClass;
      subjectsCount: number;
      percentage: number;
      grade: string;
      passed: boolean;
      positionLabel: string;
    }> = [];

    const filteredClasses =
      classFilter === 'all' ? classes : classes.filter((c) => c.id === classFilter);

    for (const cls of filteredClasses) {
      const list = studentsByClass[cls.id] || [];
      if (list.length === 0) continue;
      const computed = computeClassResults(cls, list, schoolConfig.passingPercentage, undefined, {
        failStatusLabel: schoolConfig.failStatusLabel,
        failGradeLabel: schoolConfig.failGradeLabel,
        gradingScale: schoolConfig.gradingScale,
      });
      for (const res of computed) {
        items.push({
          student: res.student,
          cls,
          subjectsCount: countSavedSubjectsForStudent(res.student, cls),
          percentage: res.percentage,
          grade: res.grade,
          passed: res.passed,
          positionLabel: res.position !== null ? res.positionLabel : '—',
        });
      }
    }

    const q = searchTerm.trim().toLowerCase();
    const matched = q
      ? items.filter(
          (entry) =>
            entry.student.name.toLowerCase().includes(q) ||
            entry.student.rollNo.toLowerCase().includes(q) ||
            entry.student.fatherName.toLowerCase().includes(q) ||
            entry.cls.name.toLowerCase().includes(q)
        )
      : items;

    return matched.sort(
      (a, b) =>
        a.cls.name.localeCompare(b.cls.name, undefined, { numeric: true }) ||
        a.student.rollNo.localeCompare(b.student.rollNo, undefined, { numeric: true })
    );
  }, [
    classFilter,
    classes,
    schoolConfig.failGradeLabel,
    schoolConfig.failStatusLabel,
    schoolConfig.gradingScale,
    schoolConfig.passingPercentage,
    searchTerm,
    studentsByClass,
  ]);

  const totalPages = Math.max(1, Math.ceil(allSavedEntries.length / STUDENTS_PER_PAGE));
  const currentPage = Math.min(page, totalPages);
  const pagedEntries = useMemo(
    () =>
      allSavedEntries.slice(
        (currentPage - 1) * STUDENTS_PER_PAGE,
        currentPage * STUDENTS_PER_PAGE
      ),
    [allSavedEntries, currentPage]
  );

  // Real-Time Auto-Calculation for the WYSIWYG Result Card
  const liveCalculations = useMemo(() => {
    let totalMax = 0;
    let totalObtained = 0;
    let hasAnyNamedRow = false;
    let hasAnyFailed = false;
    let hasAnyPresentRow = false;

    const rowDetails = subjectRows.map((row) => {
      const cleanName = row.name.trim();
      const maxNum = Number(row.maxMarks);
      const maxMarks = Number.isFinite(maxNum) && maxNum > 0 ? maxNum : 0;
      const obtNum = row.obtainedMarks.trim() === '' ? NaN : Number(row.obtainedMarks);
      const rawObt = Number.isFinite(obtNum) && obtNum >= 0 ? obtNum : 0;
      const obtained = row.isAbsent ? 0 : rawObt;
      const passMarks = maxMarks > 0 ? Math.ceil((maxMarks * passingPct) / 100) : 0;
      const pct = maxMarks > 0 ? Number(((obtained / maxMarks) * 100).toFixed(1)) : 0;
      const overMax = !row.isAbsent && maxMarks > 0 && rawObt > maxMarks;

      const isActive = cleanName.length > 0 && maxMarks > 0;
      if (isActive) {
        hasAnyNamedRow = true;
        totalMax += maxMarks;
        totalObtained += obtained;
        if (!row.isAbsent) hasAnyPresentRow = true;
      }

      let passed = true;
      let statusText = '—';
      let grade = '—';

      if (isActive) {
        if (row.isAbsent) {
          passed = false;
          hasAnyFailed = true;
          statusText = 'ABSENT';
          grade = 'ABS';
        } else if (row.obtainedMarks.trim() === '') {
          statusText = 'PENDING';
          grade = '—';
        } else {
          passed = obtained >= passMarks;
          if (!passed) hasAnyFailed = true;
          statusText = passed ? 'PASS' : failStatusLabel;
          grade = passed
            ? calculateGrade(pct, passingPct, schoolConfig.gradingScale, failGradeLabel)
            : failGradeLabel;
        }
      }

      return {
        rowKey: row.rowKey,
        maxMarks,
        obtained,
        passMarks,
        pct,
        overMax,
        passed,
        statusText,
        grade,
        isActive,
      };
    });

    const overallPct =
      totalMax > 0 ? Number(((totalObtained / totalMax) * 100).toFixed(1)) : 0;
    const allAbsent = hasAnyNamedRow && !hasAnyPresentRow;
    const overallPassed =
      hasAnyNamedRow && totalMax > 0 && !allAbsent && !hasAnyFailed && overallPct >= passingPct;
    const overallStatus = !hasAnyNamedRow
      ? '—'
      : allAbsent
        ? 'ABSENT'
        : overallPassed
          ? 'PASS'
          : failStatusLabel;
    const finalGrade = !hasAnyNamedRow
      ? '—'
      : allAbsent
        ? 'ABS'
        : overallPassed
          ? calculateGrade(overallPct, passingPct, schoolConfig.gradingScale, failGradeLabel)
          : failGradeLabel;

    return {
      rowDetails,
      totalMax,
      totalObtained,
      overallPct,
      overallPassed,
      overallStatus,
      finalGrade,
    };
  }, [
    failGradeLabel,
    failStatusLabel,
    passingPct,
    schoolConfig.gradingScale,
    subjectRows,
  ]);

  // Duplicate roll number checks (for New Student form & active Editor)
  const newStuTargetClassId = newStuClassId || classes[0]?.id || '';
  const newStuRollDuplicate = useMemo(
    () =>
      newStuTargetClassId
        ? findDuplicateRollStudent(studentsByClass[newStuTargetClassId] || [], newStuRoll)
        : null,
    [newStuRoll, newStuTargetClassId, studentsByClass]
  );

  const editorRollDuplicate = useMemo(
    () =>
      activeClass
        ? findDuplicateRollStudent(
            studentsByClass[activeClass.id] || [],
            rollNo,
            editorStudentId
          )
        : null,
    [activeClass, editorStudentId, rollNo, studentsByClass]
  );

  // Live Class Position (1st, 2nd, 3rd Rank) computed against peers in activeClass
  const livePositionLabel = useMemo(() => {
    if (!activeClass || !liveCalculations.overallPassed) return '—';
    const classPeers = studentsByClass[activeClass.id] || [];
    const peerComputed = computeClassResults(
      activeClass,
      classPeers,
      schoolConfig.passingPercentage,
      activeRoundObj?.id,
      {
        failStatusLabel: schoolConfig.failStatusLabel,
        failGradeLabel: schoolConfig.failGradeLabel,
        gradingScale: schoolConfig.gradingScale,
      }
    );
    const otherScores = peerComputed
      .filter((r) => r.passed && r.student.id !== editorStudentId)
      .map((r) => ({ totalObtained: r.totalObtained, percentage: r.percentage }));
    otherScores.push({
      totalObtained: liveCalculations.totalObtained,
      percentage: liveCalculations.overallPct,
    });
    otherScores.sort((a, b) => b.totalObtained - a.totalObtained || b.percentage - a.percentage);

    let rank = 0;
    let lastScore: number | null = null;
    for (let i = 0; i < otherScores.length; i += 1) {
      const entry = otherScores[i];
      if (lastScore === null || entry.totalObtained < lastScore) {
        rank = i + 1;
        lastScore = entry.totalObtained;
      }
      if (entry.totalObtained === liveCalculations.totalObtained) {
        return formatOrdinal(rank);
      }
    }
    return '—';
  }, [
    activeClass,
    activeRoundObj?.id,
    editorStudentId,
    liveCalculations.overallPassed,
    liveCalculations.overallPct,
    liveCalculations.totalObtained,
    schoolConfig.failGradeLabel,
    schoolConfig.failStatusLabel,
    schoolConfig.gradingScale,
    schoolConfig.passingPercentage,
    studentsByClass,
  ]);

  const handleRefreshList = async () => {
    if (!onRefreshClassStudents || refreshing) return;
    setRefreshing(true);
    try {
      const targetClasses =
        classFilter === 'all' ? classes : classes.filter((c) => c.id === classFilter);
      await Promise.all(targetClasses.map((cls) => onRefreshClassStudents(cls.id)));
    } finally {
      setRefreshing(false);
    }
  };

  const openEditorForExistingStudent = (stu: StudentRecord, cls: SchoolClass) => {
    const rounds = getClassRounds(cls);
    const firstRound = rounds[0]?.id || 'round_1';
    const entry = getStudentRoundEntry(stu, firstRound, firstRound);

    setEditorClassId(cls.id);
    setEditorStudentId(stu.id);
    setEditorRoundId(firstRound);
    setStudentName(stu.name);
    setFatherName(stu.fatherName || '');
    setRollNo(stu.rollNo);
    setTotalDays(entry.totalDays > 0 ? String(entry.totalDays) : '');
    setPresentDays(entry.presentDays > 0 ? String(entry.presentDays) : '');
    setLateDays(entry.lateDays > 0 ? String(entry.lateDays) : '');
    setRemarks(entry.remarks || stu.remarks || '');
    setSubjectRows(buildRowsFromStudent(stu, cls, firstRound));
    setEditorError(null);
    const list = studentsByClass[cls.id] || [];
    const computed = computeClassResults(cls, list, schoolConfig.passingPercentage, undefined, {
      failStatusLabel: schoolConfig.failStatusLabel,
      failGradeLabel: schoolConfig.failGradeLabel,
      gradingScale: schoolConfig.gradingScale,
    });
    const matched = computed.find((r) => r.student.id === stu.id);
    const isSynced =
      matched && schoolConfig.showQrCode !== false
        ? isStudentResultQrSynced(schoolConfig, cls, matched)
        : false;
    setQrSyncStatus(isSynced ? 'synced' : 'idle');
    setQrSyncError(null);
    setDirty(false);
    setView('editor');
  };

  const handleSwitchEditorRound = (nextRoundId: string) => {
    if (!activeClass) return;
    setEditorRoundId(nextRoundId);
    const existingStu = editorStudentId
      ? (studentsByClass[activeClass.id] || []).find((s) => s.id === editorStudentId)
      : undefined;
    if (existingStu) {
      const rounds = getClassRounds(activeClass);
      const entry = getStudentRoundEntry(existingStu, nextRoundId, rounds[0]?.id || 'round_1');
      setTotalDays(entry.totalDays > 0 ? String(entry.totalDays) : '');
      setPresentDays(entry.presentDays > 0 ? String(entry.presentDays) : '');
      setLateDays(entry.lateDays > 0 ? String(entry.lateDays) : '');
      setRemarks(entry.remarks || existingStu.remarks || '');
      setSubjectRows(buildRowsFromStudent(existingStu, activeClass, nextRoundId));
    }
    setEditorError(null);
    setDirty(false);
  };

  const handleOpenBlankNewStudent = async () => {
    setEditorError(null);
    let targetCls = classes.find((c) => c.id === newStuClassId) || classes[0] || null;

    if (!targetCls) {
      if (!isPrincipal) {
        setEditorError('Aap ke account ko koi class assigned nahi hai.');
        return;
      }
      const cleanName = inlineClassName.trim() || '10th';
      setCreatingClass(true);
      try {
        targetCls = await onCreateClass({
          name: cleanName,
          section: inlineClassSection.trim(),
          examTitle: 'Monthly Student Personal Report',
          passingPercentage: schoolConfig.passingPercentage || 33,
          resultsLocked: false,
          subjects: DEFAULT_ACADEMY_SUBJECTS.map((s) => ({ ...s })),
          rounds: [{ id: 'round_1', label: 'Round 1', month: 'July' }],
        });
        setNewStuClassId(targetCls.id);
      } catch (err) {
        setEditorError(err instanceof Error ? err.message : 'Class create nahi ho saki.');
        return;
      } finally {
        setCreatingClass(false);
      }
    }

    const rounds = getClassRounds(targetCls);
    setEditorClassId(targetCls.id);
    setEditorStudentId(null);
    setEditorRoundId(rounds[0]?.id || 'round_1');
    setStudentName(newStuName.trim());
    setFatherName(newStuFather.trim());
    setRollNo(newStuRoll.trim());
    setTotalDays('');
    setPresentDays('');
    setLateDays('');
    setRemarks('');
    setSubjectRows(buildBlankRowsForClass(targetCls));
    setQrSyncStatus('idle');
    setQrSyncError(null);
    setDirty(false);
    setShowNewForm(false);
    setView('editor');
  };

  const updateRow = (
    rowKey: string,
    patch: Partial<Pick<EditableSubjectRow, 'name' | 'maxMarks' | 'obtainedMarks' | 'isAbsent'>>
  ) => {
    setSubjectRows((prev) =>
      prev.map((row) => (row.rowKey === rowKey ? { ...row, ...patch } : row))
    );
    setDirty(true);
  };

  const handleAddSubjectRow = () => {
    if (subjectRows.length >= 15) {
      setEditorError('Maximum 15 subjects allowed per class.');
      return;
    }
    setEditorError(null);
    setSubjectRows((prev) => [
      ...prev,
      {
        rowKey: makeRowKey(),
        canonicalId: null,
        name: '',
        maxMarks: '100',
        obtainedMarks: '',
        isAbsent: false,
      },
    ]);
    setDirty(true);
  };

  const handleRemoveSubjectRow = (rowKey: string) => {
    setSubjectRows((prev) => prev.filter((r) => r.rowKey !== rowKey));
    setDirty(true);
  };

  const executeSave = async (shouldPrintPdf: boolean): Promise<Method3SaveResult | null> => {
    if (!activeClass || isLockedForUser || saving || exportingPdf) return null;
    setEditorError(null);

    const cleanName = sanitizeText(studentName, 80);
    const cleanFather = sanitizeText(fatherName, 80);
    const cleanRoll = sanitizeText(rollNo, 30);

    if (!cleanName) {
      setEditorError('Please Student Name darj karein.');
      return null;
    }
    if (!cleanRoll) {
      setEditorError('Please Roll Number darj karein.');
      return null;
    }

    const dupStudent = findDuplicateRollStudent(
      studentsByClass[activeClass.id] || [],
      cleanRoll,
      editorStudentId
    );
    if (dupStudent) {
      setEditorError(
        `Roll #${cleanRoll} pehle se mojood hai (${dupStudent.name}). Please alag Roll Number darj karein.`
      );
      return null;
    }

    const validRows = subjectRows.filter((r) => r.name.trim().length > 0);
    if (validRows.length === 0) {
      setEditorError('Kam az kam ek subject ka naam darj karein.');
      return null;
    }

    const rounds = getClassRounds(activeClass);
    const firstRoundId = rounds[0]?.id || 'round_1';
    const targetRoundId = activeRoundObj?.id || firstRoundId;
    const isFirstRound = targetRoundId === firstRoundId;

    // Build merged class subjects (preserve all other existing subjects so other students never lose marks!)
    const nextSubjects = activeClass.subjects.map((s) => ({ ...s }));
    const usedIds = new Set(nextSubjects.map((s) => s.id));
    let subjectsChanged = false;

    const nextRounds = rounds.map((r) => ({
      ...r,
      subjectMaxMarks: r.subjectMaxMarks ? { ...r.subjectMaxMarks } : undefined,
    }));
    let roundsChanged = false;
    const targetRoundIdx = nextRounds.findIndex((r) => r.id === targetRoundId);

    const newMarks: Record<string, number> = {};
    const newAbsent: string[] = [];

    for (const row of validRows) {
      const subName = sanitizeText(row.name, 60);
      if (!subName) continue;
      const subNorm = normalizeSubjectKey(subName);
      const parsedMax = Math.round(Number(row.maxMarks));
      const maxMarks = Number.isFinite(parsedMax) && parsedMax > 0 ? Math.min(1000, parsedMax) : 100;
      const parsedObt = Number(row.obtainedMarks);
      const obtMarks = row.isAbsent
        ? 0
        : Number.isFinite(parsedObt) && parsedObt >= 0
          ? Math.min(1000, parsedObt)
          : 0;

      // Match existing subject by canonicalId or normalized name
      let matchIdx = row.canonicalId
        ? nextSubjects.findIndex((s) => s.id === row.canonicalId)
        : -1;
      if (matchIdx === -1) {
        matchIdx = nextSubjects.findIndex((s) => normalizeSubjectKey(s.name) === subNorm);
      }

      let subId: string;
      if (matchIdx !== -1) {
        subId = nextSubjects[matchIdx].id;
        const existingSub = nextSubjects[matchIdx];
        if (isFirstRound && existingSub.maxMarks !== maxMarks) {
          // If creating a new student or single-student tweak on multi-round, store round override when editing existing
          if (rounds.length > 1 && targetRoundIdx !== -1) {
            const rm = { ...(nextRounds[targetRoundIdx].subjectMaxMarks || {}) };
            rm[subId] = maxMarks;
            nextRounds[targetRoundIdx] = { ...nextRounds[targetRoundIdx], subjectMaxMarks: rm };
            roundsChanged = true;
          } else {
            nextSubjects[matchIdx] = {
              ...existingSub,
              maxMarks,
              passMarks: Math.ceil((maxMarks * passingPct) / 100),
            };
            subjectsChanged = true;
          }
        } else if (!isFirstRound && targetRoundIdx !== -1) {
          const rm = { ...(nextRounds[targetRoundIdx].subjectMaxMarks || {}) };
          if (existingSub.maxMarks === maxMarks) {
            if (Object.prototype.hasOwnProperty.call(rm, subId)) {
              delete rm[subId];
              nextRounds[targetRoundIdx] = { ...nextRounds[targetRoundIdx], subjectMaxMarks: rm };
              roundsChanged = true;
            }
          } else if (rm[subId] !== maxMarks) {
            rm[subId] = maxMarks;
            nextRounds[targetRoundIdx] = { ...nextRounds[targetRoundIdx], subjectMaxMarks: rm };
            roundsChanged = true;
          }
        }
      } else {
        if (nextSubjects.length >= 15) {
          setEditorError('Class mein maximum 15 subjects ho sakte hain.');
          return null;
        }
        subId = makeSubjectSlugId(subName, usedIds);
        nextSubjects.push({
          id: subId,
          name: subName,
          maxMarks,
          passMarks: Math.ceil((maxMarks * passingPct) / 100),
        });
        subjectsChanged = true;
      }

      newMarks[subId] = obtMarks;
      if (row.isAbsent) {
        newAbsent.push(subId);
      }
    }

    const existingStu = editorStudentId
      ? (studentsByClass[activeClass.id] || []).find((s) => s.id === editorStudentId)
      : undefined;

    const cleanTotalDays = Math.max(0, Math.min(366, Math.round(Number(totalDays) || 0)));
    const cleanPresentDays = Math.max(0, Math.min(366, Math.round(Number(presentDays) || 0)));
    const cleanLateDays = Math.max(0, Math.min(366, Math.round(Number(lateDays) || 0)));
    const cleanRemarks = sanitizeText(remarks, 300);

    const activeSubjectKeys = Object.keys(newMarks);
    const isOverallAbsent =
      activeSubjectKeys.length > 0 && newAbsent.length >= activeSubjectKeys.length;

    const roundEntry: StudentRoundData = {
      marks: newMarks,
      absentSubjects: newAbsent,
      isOverallAbsent,
      totalDays: cleanTotalDays,
      presentDays: cleanPresentDays,
      lateDays: cleanLateDays,
      remarks: cleanRemarks,
    };

    const mergedRoundData: Record<string, StudentRoundData> = {
      ...(existingStu?.roundData || {}),
      [targetRoundId]: roundEntry,
    };

    const studentPayload: Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'> = {
      rollNo: cleanRoll,
      name: cleanName,
      fatherName: cleanFather,
      totalDays: isFirstRound ? cleanTotalDays : existingStu?.totalDays ?? cleanTotalDays,
      presentDays: isFirstRound ? cleanPresentDays : existingStu?.presentDays ?? cleanPresentDays,
      lateDays: isFirstRound ? cleanLateDays : existingStu?.lateDays ?? cleanLateDays,
      remarks: isFirstRound ? cleanRemarks : existingStu?.remarks || cleanRemarks,
      marks: isFirstRound ? newMarks : existingStu?.marks || newMarks,
      absentSubjects: isFirstRound ? newAbsent : existingStu?.absentSubjects || newAbsent,
      isOverallAbsent: isFirstRound
        ? isOverallAbsent
        : Boolean(existingStu?.isOverallAbsent),
      roundData: mergedRoundData,
    };

    setSaving(true);
    try {
      const result = await onSaveResult({
        classId: activeClass.id,
        existingStudentId: editorStudentId || undefined,
        roundId: targetRoundId,
        student: studentPayload,
        nextSubjects,
        nextRounds,
        subjectsChanged,
        roundsChanged,
      });

      setEditorStudentId(result.savedStudent.id);
      setQrSyncStatus(result.qrSyncPending === false ? 'synced' : 'idle');
      setQrSyncError(null);
      // Sync row canonicalIds so further edits map to saved IDs seamlessly
      setSubjectRows((prev) =>
        prev.map((row) => {
          const norm = normalizeSubjectKey(row.name);
          const match = result.updatedClass.subjects.find(
            (s) => s.id === row.canonicalId || (norm && normalizeSubjectKey(s.name) === norm)
          );
          return match ? { ...row, canonicalId: match.id } : row;
        })
      );
      setDirty(false);

      if (shouldPrintPdf) {
        setExportingPdf(true);
        try {
          const classStudents = [
            ...(studentsByClass[activeClass.id] || []).filter(
              (s) => s.id !== result.savedStudent.id
            ),
            result.savedStudent,
          ];
          const computedAll = computeClassResults(
            result.updatedClass,
            classStudents,
            schoolConfig.passingPercentage,
            undefined,
            {
              failStatusLabel: schoolConfig.failStatusLabel,
              failGradeLabel: schoolConfig.failGradeLabel,
              gradingScale: schoolConfig.gradingScale,
            }
          );
          const computedTarget =
            computedAll.find((r) => r.student.id === result.savedStudent.id) || computedAll[0];
          if (computedTarget) {
            await downloadSingleStudentPdf(schoolConfig, result.updatedClass, computedTarget, true);
          }
        } finally {
          setExportingPdf(false);
        }
      }
      return result;
    } catch (err) {
      setEditorError(err instanceof Error ? err.message : 'Result save karne mein error aaya.');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndSyncQrClick = async () => {
    if (!onRetryCloudSync || !activeClass || isLockedForUser || saving || exportingPdf || qrSyncStatus === 'syncing') {
      return;
    }
    setQrSyncStatus('syncing');
    setQrSyncError(null);
    try {
      let targetClassId = activeClass.id;
      let targetStudentId = editorStudentId;
      if (!targetStudentId || dirty) {
        const saved = await executeSave(false);
        if (!saved) {
          setQrSyncStatus('idle');
          return;
        }
        targetClassId = saved.updatedClass.id;
        targetStudentId = saved.savedStudent.id;
      }
      const res = await onRetryCloudSync(targetClassId, targetStudentId);
      if (res.ok) {
        setQrSyncStatus('synced');
        setQrSyncError(null);
      } else {
        setQrSyncStatus('error');
        setQrSyncError(res.error || 'QR sync failed. Check internet connection and retry.');
      }
    } catch (err) {
      setQrSyncStatus('error');
      setQrSyncError(
        err instanceof Error ? err.message : 'QR sync failed. Check internet connection and retry.'
      );
    }
  };

  const effectiveQrStatus: 'idle' | 'syncing' | 'synced' | 'error' =
    qrSyncStatus === 'syncing'
      ? 'syncing'
      : dirty && qrSyncStatus === 'synced'
        ? 'idle'
        : qrSyncStatus;

  // ==================== VIEW 1: ENTRY SCREEN ====================
  if (view === 'entry') {
    return (
      <div className="space-y-6">
        {/* Vibrant Header Banner */}
        <div className="grad-method3 relative overflow-hidden rounded-2xl p-6 text-white shadow-[0_12px_30px_-12px_rgba(168,85,247,0.5)] flex flex-wrap items-center justify-between gap-4">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-12 w-56 h-56 rounded-full bg-white/15"
          />
          <div className="relative z-10 flex items-center gap-3.5">
            <button
              type="button"
              onClick={onBackToDashboard}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-white/25 hover:bg-white/35 rounded-xl transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Dashboard
            </button>
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2">
                <FilePenLine className="w-6 h-6" />
                Method 3: Generate / Edit Result Card
              </h2>
              <p className="text-xs sm:text-sm text-white/95 mt-0.5">
                Naya Result Card scratch se banayein ya kisi existing student ka card seedha print layout mein edit karein.
              </p>
            </div>
          </div>
        </div>

        {/* Section A: + Add New Student */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-extrabold text-black flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-fuchsia-600" />
                Create New Student Result Card
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Quick details darj karke ya direct blank editable Result Card khol kar marks type karein.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowNewForm((v) => !v)}
                className="grad-method3 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white rounded-xl shadow-md hover:opacity-95 transition-opacity"
              >
                <Plus className="w-4 h-4" />
                + Add New Student
              </button>
              <button
                type="button"
                disabled={creatingClass}
                onClick={() => void handleOpenBlankNewStudent()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors disabled:opacity-50"
              >
                <FilePenLine className="w-4 h-4" />
                Blank Result Card
              </button>
            </div>
          </div>

          {editorError && (
            <div
              role="alert"
              className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700 flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {editorError}
            </div>
          )}

          {showNewForm && (
            <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Student Name
                </label>
                <input
                  type="text"
                  value={newStuName}
                  onChange={(e) => setNewStuName(e.target.value)}
                  placeholder="e.g. Ali Raza"
                  maxLength={80}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-fuchsia-600"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Father Name
                </label>
                <input
                  type="text"
                  value={newStuFather}
                  onChange={(e) => setNewStuFather(e.target.value)}
                  placeholder="e.g. Muhammad Ahmed"
                  maxLength={80}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-fuchsia-600"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Roll Number
                </label>
                <input
                  type="text"
                  value={newStuRoll}
                  onChange={(e) => setNewStuRoll(e.target.value)}
                  placeholder="e.g. 101"
                  maxLength={30}
                  className={`w-full px-3 py-2 text-sm font-mono-num font-bold border rounded-xl focus:outline-none ${
                    newStuRollDuplicate
                      ? 'bg-red-50 border-red-500 text-red-900 focus:border-red-600'
                      : 'bg-white border-slate-300 focus:border-fuchsia-600'
                  }`}
                />
                {newStuRollDuplicate && (
                  <p role="alert" className="mt-1 text-[11px] font-bold text-red-600">
                    Roll #{newStuRoll.trim()} pehle se mojood hai ({newStuRollDuplicate.name})
                  </p>
                )}
              </div>
              {classes.length > 0 ? (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Class</label>
                  <select
                    value={newStuClassId || classes[0]?.id || ''}
                    onChange={(e) => setNewStuClassId(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-semibold bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-fuchsia-600"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        Class {c.name}
                        {c.section ? ` (${c.section})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="flex gap-2">
                  <div className="flex-1">
                    <label className="block text-xs font-bold text-slate-700 mb-1">New Class</label>
                    <input
                      type="text"
                      value={inlineClassName}
                      onChange={(e) => setInlineClassName(e.target.value)}
                      placeholder="10th"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div className="w-24">
                    <label className="block text-xs font-bold text-slate-700 mb-1">Section</label>
                    <input
                      type="text"
                      value={inlineClassSection}
                      onChange={(e) => setInlineClassSection(e.target.value)}
                      placeholder="A"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl"
                    />
                  </div>
                </div>
              )}

              <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowNewForm(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={creatingClass}
                  onClick={() => void handleOpenBlankNewStudent()}
                  className="grad-method3 inline-flex items-center gap-2 px-5 py-2 text-sm font-bold text-white rounded-xl shadow-sm hover:opacity-95 disabled:opacity-50"
                >
                  {creatingClass ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FilePenLine className="w-4 h-4" />
                  )}
                  Open Editable Result Card
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Section B: Choose Existing Student */}
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="p-5 sm:p-6 border-b border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-black flex items-center gap-2">
                  <Users className="w-5 h-5 text-indigo-600" />
                  Choose Existing Student ({allSavedEntries.length})
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Firestore se saved student results filter ya search karein aur &ldquo;Edit Result Card&rdquo; click karein.
                </p>
              </div>
              {onRefreshClassStudents && (
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={handleRefreshList}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  {refreshing ? 'Refreshing...' : 'Refresh Firestore'}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Search students by name or roll number"
                  placeholder="Search by Student Name, Roll No., or Father Name..."
                  className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-indigo-600"
                />
              </div>
              <select
                value={classFilter}
                onChange={(e) => {
                  setClassFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter students by class"
                className="w-full px-3.5 py-2.5 text-sm font-semibold bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-indigo-600"
              >
                <option value="all">All Classes ({classes.length})</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    Class {c.name}
                    {c.section ? ` (${c.section})` : ''} — {(studentsByClass[c.id] || []).length}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {pagedEntries.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-bold text-slate-700">Koi saved student result nahi mila.</p>
              <p className="text-xs text-slate-500">
                Upar &ldquo;+ Add New Student&rdquo; button click karke naya Result Card create karein.
              </p>
            </div>
          ) : (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {pagedEntries.map(({ student, cls, subjectsCount, percentage, grade, passed, positionLabel }) => {
                  const classLabel = `${cls.name}${cls.section ? ` (${cls.section})` : ''}`;
                  return (
                    <div
                      key={`${cls.id}_${student.id}`}
                      className="rounded-2xl border border-slate-200 bg-white hover:border-indigo-400 hover:shadow-md transition-all p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-extrabold text-black truncate">
                              {student.name}
                            </p>
                            {student.fatherName && (
                              <p className="text-[11px] text-slate-500 truncate">
                                S/O {student.fatherName}
                              </p>
                            )}
                          </div>
                          <span className="font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-lg bg-slate-100 text-slate-800 shrink-0">
                            Roll #{student.rollNo}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                          <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200">
                            Class {classLabel}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                            {subjectsCount} subject{subjectsCount === 1 ? '' : 's'} saved
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md font-mono-num font-bold ${
                              passed
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-red-50 text-red-700 border border-red-200'
                            }`}
                          >
                            {percentage}% · {grade}
                          </span>
                          {positionLabel !== '—' && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-mono-num font-bold">
                              {positionLabel} Pos
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => openEditorForExistingStudent(student, cls)}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-colors"
                      >
                        <FilePenLine className="w-3.5 h-3.5" />
                        Edit Result Card
                      </button>
                    </div>
                  );
                })}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-3 border-t border-slate-200 text-xs">
                  <span className="text-slate-600 font-medium">
                    Page <strong className="text-black">{currentPage}</strong> of{' '}
                    <strong className="text-black">{totalPages}</strong> ({allSavedEntries.length} students)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={currentPage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      aria-label="Previous page"
                      className="inline-flex items-center gap-1 px-3 py-1.5 font-bold rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={currentPage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      aria-label="Next page"
                      className="inline-flex items-center gap-1 px-3 py-1.5 font-bold rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    >
                      Next
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== VIEW 2: LIVE WYSIWYG PRINT-STYLE RESULT CARD EDITOR ====================
  const contactDisplay = schoolConfig.contact ? `Contact No: ${schoolConfig.contact}` : '';
  const addressLine = [schoolConfig.address?.trim(), contactDisplay].filter(Boolean).join('. ');
  const reportHeading = schoolConfig.reportTitle?.trim() || 'Monthly Student Personal Report';
  const classDisplay = activeClass
    ? `${activeClass.name}${activeClass.section ? ` (${activeClass.section})` : ''}`
    : 'Class';

  return (
    <div className="space-y-5">
      {/* Top Action Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setEditorError(null);
              setView('entry');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
          >
            <ArrowLeft className="w-4 h-4" />
            All Students
          </button>

          <span
            className={`text-xs font-bold px-2.5 py-1 rounded-lg ${
              editorStudentId
                ? 'bg-blue-50 text-blue-800 border border-blue-200'
                : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
            }`}
          >
            {editorStudentId ? 'Editing Existing Result' : 'New Student Result Card'}
          </span>

          {dirty && (
            <span className="text-[11px] font-bold text-amber-700">Unsaved changes</span>
          )}

          {activeRounds.length > 1 && (
            <select
              value={editorRoundId}
              onChange={(e) => handleSwitchEditorRound(e.target.value)}
              aria-label="Select exam round"
              className="px-3 py-1.5 text-xs font-bold bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-indigo-600"
            >
              {activeRounds.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label} ({r.month})
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={saving || exportingPdf || isLockedForUser || effectiveQrStatus === 'syncing'}
            onClick={() => void executeSave(false)}
            className="grad-method2 inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-bold text-white rounded-xl shadow-md hover:opacity-95 disabled:opacity-50"
          >
            {saving && !exportingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            {saving && !exportingPdf ? 'Saving...' : 'Save Result'}
          </button>

          {schoolConfig.showQrCode !== false && onRetryCloudSync && (
            <button
              type="button"
              disabled={
                saving ||
                exportingPdf ||
                isLockedForUser ||
                effectiveQrStatus === 'syncing' ||
                effectiveQrStatus === 'synced'
              }
              onClick={() => void handleSaveAndSyncQrClick()}
              className={`inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-bold rounded-xl shadow-md transition-colors disabled:cursor-not-allowed ${
                effectiveQrStatus === 'syncing'
                  ? 'bg-slate-700 text-white opacity-75'
                  : effectiveQrStatus === 'synced'
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 shadow-none'
                    : effectiveQrStatus === 'error'
                      ? 'bg-red-600 hover:bg-red-700 text-white cursor-pointer'
                      : 'bg-[#3d5af1] hover:bg-[#324ad1] text-white cursor-pointer'
              }`}
            >
              {effectiveQrStatus === 'syncing' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : effectiveQrStatus === 'synced' ? (
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              {effectiveQrStatus === 'syncing'
                ? 'Syncing QR...'
                : effectiveQrStatus === 'synced'
                  ? 'QR Synced ✓'
                  : effectiveQrStatus === 'error'
                    ? 'Retry Sync'
                    : 'Save & Sync QR'}
            </button>
          )}

          <button
            type="button"
            disabled={saving || exportingPdf || isLockedForUser}
            onClick={() => void executeSave(true)}
            className="grad-method1 inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-bold text-white rounded-xl shadow-md hover:opacity-95 disabled:opacity-50"
          >
            {exportingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Printer className="w-4 h-4" />
            )}
            {exportingPdf ? 'Generating PDF...' : 'Save & Print / Download PDF'}
          </button>
        </div>
      </div>

      {isLockedForUser && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" />
          Result Locked by Principal — editing is currently disabled.
        </div>
      )}

      {editorError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {editorError}
        </div>
      )}

      {effectiveQrStatus === 'error' && activeClass && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-bold">QR Sync Error — Result safely stored locally</p>
              {qrSyncError && (
                <p className="text-[11px] text-red-700 mt-0.5 break-all">{qrSyncError}</p>
              )}
            </div>
          </div>
          {onRetryCloudSync && (
            <button
              type="button"
              disabled={saving || exportingPdf}
              onClick={() => void handleSaveAndSyncQrClick()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold transition-colors disabled:opacity-55 shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry Sync
            </button>
          )}
        </div>
      )}

      {/* Helpful Editing Tip */}
      <p className="text-xs text-slate-600 text-center">
        Seedha card ke kisi bhi box par click karke <strong>Student Name, Roll No., Subject Name, Total Marks, Obtained Marks</strong> ya <strong>Remarks</strong> edit karein — Grand Total, Percentage aur Grade khud live update honge.
      </p>

      {/* LIVE WYSIWYG PRINT-STYLE RESULT CARD */}
      <div className="paper-surface bg-white mx-auto w-full max-w-[960px] p-4 sm:p-7 text-black rounded-lg overflow-x-auto">
        <div className="min-w-[680px] border-[2px] border-black bg-white text-black font-sans">
          {/* 1. School Header */}
          <div className="border-b-[2px] border-black px-5 py-3.5 flex items-center gap-4">
            <img
              src={schoolConfig.logoDataUrl || DEFAULT_CREST_PATH}
              alt={`${schoolConfig.schoolName} logo`}
              width={64}
              height={64}
              decoding="async"
              className="w-16 h-16 object-contain shrink-0"
            />
            <div className="flex-1 text-center leading-tight pr-16">
              <h2 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-black">
                {schoolConfig.schoolName}
              </h2>
              {schoolConfig.subtitle && (
                <p className="text-xs font-medium text-black mt-0.5">{schoolConfig.subtitle}</p>
              )}
              {addressLine && <p className="text-[11px] text-black mt-0.5">{addressLine}</p>}
            </div>
          </div>

          {/* 2. Report Title Band */}
          <div className="border-b border-black px-4 py-1.5 text-center bg-slate-100">
            <p className="text-lg sm:text-xl font-bold tracking-wide text-black uppercase">
              {reportHeading}
            </p>
            {schoolConfig.examSession && (
              <p className="text-[11px] font-semibold text-black">{schoolConfig.examSession}</p>
            )}
          </div>

          {/* 3. Editable Top Remarks Strip */}
          <div className="border-b border-black px-3 py-1.5 flex items-center gap-2 text-xs">
            <label htmlFor="m3-top-remarks" className="font-bold shrink-0 text-black">
              Teacher Remarks:
            </label>
            <input
              id="m3-top-remarks"
              type="text"
              disabled={isLockedForUser}
              value={remarks}
              onChange={(e) => {
                setRemarks(e.target.value);
                setDirty(true);
              }}
              maxLength={300}
              placeholder="Click here to write remarks (e.g. Good progress, keep it up!)"
              className="flex-1 bg-transparent px-1.5 py-0.5 text-xs font-medium text-black border border-transparent border-b-dotted border-b-slate-400 hover:bg-indigo-50/50 focus:bg-indigo-50 focus:border-indigo-500 focus:outline-none rounded-sm"
            />
          </div>

          {/* 4. Editable Student Bio Block */}
          <div className="border-b-[2px] border-black px-3 py-2 text-xs sm:text-[13px] grid grid-cols-2 gap-x-6 gap-y-2">
            <div className="flex items-center gap-2">
              <label htmlFor="m3-stu-name" className="font-bold shrink-0 w-24">
                Student Name:
              </label>
              <input
                id="m3-stu-name"
                type="text"
                disabled={isLockedForUser}
                value={studentName}
                onChange={(e) => {
                  setStudentName(e.target.value);
                  setDirty(true);
                }}
                maxLength={80}
                placeholder="Enter student name"
                className="flex-1 bg-transparent px-2 py-0.5 font-bold text-black border border-transparent border-b border-b-black hover:bg-indigo-50/50 focus:bg-indigo-50 focus:border-indigo-600 focus:outline-none rounded-sm"
              />
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="m3-father-name" className="font-bold shrink-0 w-24">
                Father Name:
              </label>
              <input
                id="m3-father-name"
                type="text"
                disabled={isLockedForUser}
                value={fatherName}
                onChange={(e) => {
                  setFatherName(e.target.value);
                  setDirty(true);
                }}
                maxLength={80}
                placeholder="Enter father name"
                className="flex-1 bg-transparent px-2 py-0.5 font-bold text-black border border-transparent border-b border-b-black hover:bg-indigo-50/50 focus:bg-indigo-50 focus:border-indigo-600 focus:outline-none rounded-sm"
              />
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="m3-class-select" className="font-bold shrink-0 w-24">
                Class:
              </label>
              {!editorStudentId && classes.length > 1 ? (
                <select
                  id="m3-class-select"
                  value={editorClassId}
                  onChange={(e) => {
                    const nextCls = classes.find((c) => c.id === e.target.value);
                    if (!nextCls) return;
                    setEditorClassId(nextCls.id);
                    const r0 = getClassRounds(nextCls)[0]?.id || 'round_1';
                    setEditorRoundId(r0);
                    setSubjectRows(buildBlankRowsForClass(nextCls));
                    setDirty(true);
                  }}
                  className="flex-1 bg-transparent px-2 py-0.5 font-bold text-black border border-transparent border-b border-b-black hover:bg-indigo-50/50 focus:bg-indigo-50 focus:border-indigo-600 focus:outline-none rounded-sm"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.section ? ` (${c.section})` : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="flex-1 px-2 py-0.5 font-bold text-black border-b border-b-black">
                  {classDisplay}
                </span>
              )}
            </div>

            <div className="flex flex-col gap-0.5">
              <div className="flex items-center gap-2">
                <label htmlFor="m3-roll-no" className="font-bold shrink-0 w-24">
                  Roll No:
                </label>
                <input
                  id="m3-roll-no"
                  type="text"
                  disabled={isLockedForUser}
                  value={rollNo}
                  onChange={(e) => {
                    setRollNo(e.target.value);
                    setDirty(true);
                  }}
                  maxLength={30}
                  placeholder="Enter roll number"
                  className={`flex-1 px-2 py-0.5 font-mono-num font-bold border focus:outline-none rounded-sm ${
                    editorRollDuplicate
                      ? 'bg-red-50 text-red-900 border-red-500 focus:border-red-600'
                      : 'bg-transparent text-black border-transparent border-b border-b-black hover:bg-indigo-50/50 focus:bg-indigo-50 focus:border-indigo-600'
                  }`}
                />
              </div>
              {editorRollDuplicate && (
                <p role="alert" className="pl-26 text-[11px] font-bold text-red-600">
                  Roll #{rollNo.trim()} pehle se mojood hai ({editorRollDuplicate.name})
                </p>
              )}
            </div>
          </div>

          {/* 5. Editable Attendance Dotted Strip */}
          <div className="border-b-[2px] border-black px-3 py-1.5 text-[11px] flex flex-wrap items-center gap-x-5 gap-y-1">
            <span className="font-bold">{activeRoundObj?.label || 'Round 1'}:</span>
            <label className="inline-flex items-center gap-1.5">
              <span className="font-semibold">Total Days:</span>
              <input
                type="number"
                min={0}
                max={366}
                disabled={isLockedForUser}
                value={totalDays}
                onChange={(e) => {
                  setTotalDays(e.target.value);
                  setDirty(true);
                }}
                placeholder="—"
                className="w-12 text-center font-mono-num font-bold bg-transparent border-b border-dotted border-black focus:bg-indigo-50 focus:outline-none"
              />
            </label>
            <label className="inline-flex items-center gap-1.5">
              <span className="font-semibold">Total Presents:</span>
              <input
                type="number"
                min={0}
                max={366}
                disabled={isLockedForUser}
                value={presentDays}
                onChange={(e) => {
                  setPresentDays(e.target.value);
                  setDirty(true);
                }}
                placeholder="—"
                className="w-12 text-center font-mono-num font-bold bg-transparent border-b border-dotted border-black focus:bg-indigo-50 focus:outline-none"
              />
            </label>
            <label className="inline-flex items-center gap-1.5">
              <span className="font-semibold">Late Coming:</span>
              <input
                type="number"
                min={0}
                max={366}
                disabled={isLockedForUser}
                value={lateDays}
                onChange={(e) => {
                  setLateDays(e.target.value);
                  setDirty(true);
                }}
                placeholder="—"
                className="w-12 text-center font-mono-num font-bold bg-transparent border-b border-dotted border-black focus:bg-indigo-50 focus:outline-none"
              />
            </label>
          </div>

          {/* 6. Interactive WYSIWYG Subject Marks Table */}
          <table className="w-full border-collapse text-black text-xs">
            <thead>
              <tr className="border-b-[1.5px] border-black bg-[#d8dde4]">
                <th className="border-r border-black py-2 px-2 w-9 text-center font-bold">#</th>
                <th className="border-r border-black py-2 px-2 text-left font-bold min-w-[180px]">
                  Subject Name
                </th>
                <th className="border-r border-black py-2 px-2 text-center font-bold w-24">
                  Total Marks
                </th>
                <th className="border-r border-black py-2 px-2 text-center font-bold w-28">
                  Obtained Marks
                </th>
                <th className="border-r border-black py-2 px-1.5 text-center font-bold w-14">
                  ABS
                </th>
                <th className="border-r border-black py-2 px-2 text-center font-bold w-20">
                  %
                </th>
                <th className="border-r border-black py-2 px-2 text-center font-bold w-28">
                  Status / Grade
                </th>
                <th className="py-2 px-1.5 text-center font-bold w-10" aria-label="Remove row" />
              </tr>
            </thead>
            <tbody>
              {subjectRows.map((row, idx) => {
                const detail = liveCalculations.rowDetails[idx];
                return (
                  <tr key={row.rowKey} className="border-b border-black hover:bg-slate-50/70">
                    <td className="border-r border-black py-1 px-2 text-center font-mono-num font-semibold">
                      {idx + 1}
                    </td>
                    <td className="border-r border-black p-0.5">
                      <input
                        type="text"
                        disabled={isLockedForUser}
                        value={row.name}
                        onChange={(e) => updateRow(row.rowKey, { name: e.target.value })}
                        maxLength={60}
                        placeholder="Type subject name..."
                        aria-label={`Subject ${idx + 1} name`}
                        className="w-full px-2 py-1.5 bg-transparent font-semibold text-black border border-transparent hover:bg-indigo-50/60 focus:bg-indigo-50 focus:border-indigo-500 focus:outline-none"
                      />
                    </td>
                    <td className="border-r border-black p-0.5">
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        disabled={isLockedForUser}
                        value={row.maxMarks}
                        onChange={(e) => updateRow(row.rowKey, { maxMarks: e.target.value })}
                        placeholder="100"
                        aria-label={`${row.name || `Subject ${idx + 1}`} total marks`}
                        className="w-full px-1.5 py-1.5 text-center font-mono-num font-bold text-black bg-transparent border border-transparent hover:bg-indigo-50/60 focus:bg-indigo-50 focus:border-indigo-500 focus:outline-none"
                      />
                    </td>
                    <td className="border-r border-black p-0.5">
                      <input
                        type="number"
                        min={0}
                        max={1000}
                        step="any"
                        disabled={isLockedForUser || row.isAbsent}
                        value={row.isAbsent ? '' : row.obtainedMarks}
                        onChange={(e) => updateRow(row.rowKey, { obtainedMarks: e.target.value })}
                        placeholder={row.isAbsent ? 'ABS' : '0'}
                        aria-label={`${row.name || `Subject ${idx + 1}`} obtained marks`}
                        className={`w-full px-1.5 py-1.5 text-center font-mono-num font-bold border border-transparent focus:outline-none ${
                          row.isAbsent
                            ? 'bg-amber-50 text-amber-800 placeholder:text-amber-700'
                            : detail?.overMax
                              ? 'bg-red-100 text-red-800 focus:border-red-500'
                              : 'bg-transparent text-black hover:bg-indigo-50/60 focus:bg-indigo-50 focus:border-indigo-500'
                        }`}
                      />
                    </td>
                    <td className="border-r border-black p-1 text-center">
                      <button
                        type="button"
                        disabled={isLockedForUser}
                        onClick={() =>
                          updateRow(row.rowKey, {
                            isAbsent: !row.isAbsent,
                            obtainedMarks: !row.isAbsent ? '' : row.obtainedMarks,
                          })
                        }
                        aria-label={`Toggle absent for ${row.name || `Subject ${idx + 1}`}`}
                        className={`w-8 h-6 rounded text-[10px] font-extrabold border transition-colors ${
                          row.isAbsent
                            ? 'bg-amber-600 text-white border-amber-700'
                            : 'bg-slate-100 text-slate-600 border-slate-300 hover:bg-amber-50'
                        }`}
                      >
                        A
                      </button>
                    </td>
                    <td className="border-r border-black px-2 py-1 text-center font-mono-num font-semibold">
                      {detail?.isActive && !row.isAbsent && row.obtainedMarks.trim() !== ''
                        ? `${detail.pct}%`
                        : '—'}
                    </td>
                    <td className="border-r border-black px-2 py-1 text-center font-bold">
                      {detail?.isActive ? (
                        <span
                          className={
                            detail.statusText === 'PASS'
                              ? 'text-emerald-800'
                              : detail.statusText === 'PENDING'
                                ? 'text-slate-500'
                                : 'text-red-700'
                          }
                        >
                          {detail.statusText}
                          {detail.grade !== '—' ? ` · ${detail.grade}` : ''}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="p-1 text-center">
                      <button
                        type="button"
                        disabled={isLockedForUser}
                        onClick={() => handleRemoveSubjectRow(row.rowKey)}
                        aria-label={`Delete ${row.name || `Subject ${idx + 1}`} row`}
                        title="Remove subject row"
                        className="p-1 text-slate-500 hover:text-red-600 rounded disabled:opacity-30"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}

              {/* + Add Subject Row button row */}
              {!isLockedForUser && subjectRows.length < 15 && (
                <tr className="border-b-[1.5px] border-black bg-indigo-50/40">
                  <td colSpan={8} className="py-2 px-3">
                    <button
                      type="button"
                      onClick={handleAddSubjectRow}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-indigo-800 bg-white border border-indigo-300 hover:bg-indigo-100 rounded-lg transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      + Add Subject Row
                    </button>
                    <span className="ml-3 text-[11px] text-slate-600">
                      ({subjectRows.length}/15 subjects)
                    </span>
                  </td>
                </tr>
              )}

              {/* Grand Total Auto-Calculated Row */}
              <tr className="bg-black text-white font-bold text-xs sm:text-[13px]">
                <td colSpan={2} className="border-r border-white/25 py-2.5 px-3 uppercase tracking-wide">
                  Grand Total
                </td>
                <td className="border-r border-white/25 py-2.5 px-2 text-center font-mono-num">
                  {liveCalculations.totalMax}
                </td>
                <td className="border-r border-white/25 py-2.5 px-2 text-center font-mono-num">
                  {liveCalculations.totalObtained}
                </td>
                <td className="border-r border-white/25 py-2.5 px-1 text-center text-[10px]">—</td>
                <td className="border-r border-white/25 py-2.5 px-2 text-center font-mono-num">
                  {liveCalculations.totalMax > 0 ? `${liveCalculations.overallPct}%` : '—'}
                </td>
                <td colSpan={2} className="py-2.5 px-2 text-center">
                  {liveCalculations.overallStatus}
                  {liveCalculations.finalGrade !== '—' ? ` · Grade ${liveCalculations.finalGrade}` : ''}
                </td>
              </tr>
            </tbody>
          </table>

          {/* 7. Bottom Summary KPI Band (with live auto-calculated Class Position) */}
          <div className="border-b-[2px] border-black grid grid-cols-2 sm:grid-cols-5 divide-x divide-y sm:divide-y-0 divide-black text-center text-xs bg-slate-50">
            <div className="p-2.5">
              <p className="text-[10px] font-bold uppercase text-slate-600">Total Marks</p>
              <p className="font-mono-num text-sm font-extrabold text-black mt-0.5">
                {liveCalculations.totalObtained} / {liveCalculations.totalMax}
              </p>
            </div>
            <div className="p-2.5">
              <p className="text-[10px] font-bold uppercase text-slate-600">Percentage</p>
              <p className="font-mono-num text-sm font-extrabold text-black mt-0.5">
                {liveCalculations.totalMax > 0 ? `${liveCalculations.overallPct}%` : '—'}
              </p>
            </div>
            <div className="p-2.5">
              <p className="text-[10px] font-bold uppercase text-slate-600">Final Grade</p>
              <p className="text-sm font-extrabold text-black mt-0.5">
                {liveCalculations.finalGrade}
              </p>
            </div>
            <div className="p-2.5">
              <p className="text-[10px] font-bold uppercase text-slate-600">Class Position</p>
              <p className="font-mono-num text-sm font-extrabold text-black mt-0.5">
                {livePositionLabel}
              </p>
            </div>
            <div className="p-2.5 col-span-2 sm:col-span-1">
              <p className="text-[10px] font-bold uppercase text-slate-600">Result Status</p>
              <p
                className={`text-sm font-extrabold mt-0.5 ${
                  liveCalculations.overallStatus === 'PASS'
                    ? 'text-emerald-700'
                    : liveCalculations.overallStatus === '—'
                      ? 'text-slate-500'
                      : 'text-red-700'
                }`}
              >
                {liveCalculations.overallStatus}
              </p>
            </div>
          </div>

          {/* 8. Signature Footer Block (School Stamp & Principal Signature only) */}
          {(() => {
            const showStamp = schoolConfig.showSchoolStamp !== false;
            const showPrincipal = schoolConfig.showPrincipalSignature !== false;
            if (!showStamp && !showPrincipal) return null;
            return (
              <div
                className={`px-8 py-6 grid gap-6 items-end text-center text-xs ${
                  showStamp && showPrincipal ? 'grid-cols-2' : 'grid-cols-1 max-w-xs mx-auto'
                }`}
              >
                {showStamp && (
                  <div className="flex flex-col items-center">
                    <div className="h-16 flex items-center justify-center mb-1">
                      {schoolConfig.schoolStampDataUrl && (
                        <img
                          src={schoolConfig.schoolStampDataUrl}
                          alt="Official School Stamp"
                          width={64}
                          height={64}
                          decoding="async"
                          className="w-16 h-16 object-contain mix-blend-multiply"
                        />
                      )}
                    </div>
                    <div className="w-44 max-w-full border-t border-black pt-1 font-bold">
                      Official School Stamp
                    </div>
                  </div>
                )}

                {showPrincipal && (
                  <div className="flex flex-col items-center">
                    <div className="h-16 flex items-end justify-center mb-1">
                      {schoolConfig.principalSignatureDataUrl && (
                        <img
                          src={schoolConfig.principalSignatureDataUrl}
                          alt="Principal Signature"
                          width={120}
                          height={44}
                          decoding="async"
                          className="h-11 max-w-[120px] object-contain mix-blend-multiply"
                        />
                      )}
                    </div>
                    <div className="w-48 max-w-full border-t border-black pt-1 font-bold">
                      {schoolConfig.principalSignatureLabel || 'Principal Signature'}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>

      {/* Bottom Action Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {!isLockedForUser && subjectRows.length < 15 && (
            <button
              type="button"
              onClick={handleAddSubjectRow}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-xl"
            >
              <Plus className="w-4 h-4" />
              + Add Subject Row
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={saving || exportingPdf || isLockedForUser || effectiveQrStatus === 'syncing'}
            onClick={() => void executeSave(false)}
            className="grad-method2 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white rounded-xl shadow-md hover:opacity-95 disabled:opacity-50"
          >
            {saving && !exportingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            {saving && !exportingPdf ? 'Saving...' : 'Save Result'}
          </button>

          {schoolConfig.showQrCode !== false && onRetryCloudSync && (
            <button
              type="button"
              disabled={
                saving ||
                exportingPdf ||
                isLockedForUser ||
                effectiveQrStatus === 'syncing' ||
                effectiveQrStatus === 'synced'
              }
              onClick={() => void handleSaveAndSyncQrClick()}
              className={`inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold rounded-xl shadow-md transition-colors disabled:cursor-not-allowed ${
                effectiveQrStatus === 'syncing'
                  ? 'bg-slate-700 text-white opacity-75'
                  : effectiveQrStatus === 'synced'
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 shadow-none'
                    : effectiveQrStatus === 'error'
                      ? 'bg-red-600 hover:bg-red-700 text-white cursor-pointer'
                      : 'bg-[#3d5af1] hover:bg-[#324ad1] text-white cursor-pointer'
              }`}
            >
              {effectiveQrStatus === 'syncing' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : effectiveQrStatus === 'synced' ? (
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              {effectiveQrStatus === 'syncing'
                ? 'Syncing QR...'
                : effectiveQrStatus === 'synced'
                  ? 'QR Synced ✓'
                  : effectiveQrStatus === 'error'
                    ? 'Retry Sync'
                    : 'Save & Sync QR'}
            </button>
          )}

          <button
            type="button"
            disabled={saving || exportingPdf || isLockedForUser}
            onClick={() => void executeSave(true)}
            className="grad-method1 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white rounded-xl shadow-md hover:opacity-95 disabled:opacity-50"
          >
            {exportingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Printer className="w-4 h-4" />
            )}
            {exportingPdf ? 'Generating PDF...' : 'Save & Print / Download PDF'}
          </button>
        </div>
      </div>
    </div>
  );
}
