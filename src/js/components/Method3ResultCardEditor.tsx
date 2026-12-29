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
} from './Icons';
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
      // Sync row canonicalIds so subsequent edits target the saved records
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
      <div className="card-editor__box">
        {/* Vibrant Header Banner */}
        <div className="card-editor__box--2 grad-method3">
          <div
            aria-hidden="true"
            className="card-editor__box--3"
          />
          <div className="card-editor__box--4">
            <button
              type="button"
              onClick={onBackToDashboard}
              className="card-editor__btn"
            >
              <ArrowLeft className="card-editor__icon" />
              Dashboard
            </button>
            <div>
              <h2 className="card-editor__heading">
                <FilePenLine className="card-editor__icon--2" />
                Method 3: Generate / Edit Result Card
              </h2>
              <p className="card-editor__text">
                Naya Result Card scratch se banayein ya kisi existing student ka card seedha print layout mein edit karein.
              </p>
            </div>
          </div>
        </div>

        {/* Section A: + Add New Student */}
        <div className="card-editor__box--5">
          <div className="card-editor__box--6">
            <div>
              <h3 className="card-editor__subheading">
                <UserPlus className="card-editor__icon--3" />
                Create New Student Result Card
              </h3>
              <p className="card-editor__text--2">
                Quick details darj karke ya direct blank editable Result Card khol kar marks type karein.
              </p>
            </div>
            <div className="card-editor__box--7">
              <button
                type="button"
                onClick={() => setShowNewForm((v) => !v)}
                className="card-editor__btn--2 grad-method3"
              >
                <Plus className="card-editor__icon" />
                + Add New Student
              </button>
              <button
                type="button"
                disabled={creatingClass}
                onClick={() => void handleOpenBlankNewStudent()}
                className="card-editor__btn--3"
              >
                <FilePenLine className="card-editor__icon" />
                Blank Result Card
              </button>
            </div>
          </div>

          {editorError && (
            <div
              role="alert"
              className="card-editor__box--8"
            >
              <AlertTriangle className="card-editor__icon--4" />
              {editorError}
            </div>
          )}

          {showNewForm && (
            <div className="card-editor__box--9">
              <div>
                <label className="card-editor__field-label">
                  Student Name
                </label>
                <input
                  type="text"
                  value={newStuName}
                  onChange={(e) => setNewStuName(e.target.value)}
                  placeholder="e.g. Ali Raza"
                  maxLength={80}
                  className="card-editor__input"
                />
              </div>
              <div>
                <label className="card-editor__field-label">
                  Father Name
                </label>
                <input
                  type="text"
                  value={newStuFather}
                  onChange={(e) => setNewStuFather(e.target.value)}
                  placeholder="e.g. Muhammad Ahmed"
                  maxLength={80}
                  className="card-editor__input"
                />
              </div>
              <div>
                <label className="card-editor__field-label">
                  Roll Number
                </label>
                <input
                  type="text"
                  value={newStuRoll}
                  onChange={(e) => setNewStuRoll(e.target.value)}
                  placeholder="e.g. 101"
                  maxLength={30}
                  className={`rs-w-full rs-px-3 rs-py-2 rs-text-sm font-mono-num rs-font-bold rs-border rs-rounded-xl rs-f-outline-none ${
                    newStuRollDuplicate
                      ? 'rs-bg-red-50 rs-border-red-500 rs-text-red-900 rs-f-border-red-600'
                      : 'rs-bg-white rs-border-slate-300 rs-f-border-fuchsia-600'
                  }`}
                />
                {newStuRollDuplicate && (
                  <p role="alert" className="card-editor__text--3">
                    Roll #{newStuRoll.trim()} pehle se mojood hai ({newStuRollDuplicate.name})
                  </p>
                )}
              </div>
              {classes.length > 0 ? (
                <div>
                  <label className="card-editor__field-label">Class</label>
                  <select
                    value={newStuClassId || classes[0]?.id || ''}
                    onChange={(e) => setNewStuClassId(e.target.value)}
                    className="card-editor__select"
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
                <div className="card-editor__box--10">
                  <div className="card-editor__box--11">
                    <label className="card-editor__field-label">New Class</label>
                    <input
                      type="text"
                      value={inlineClassName}
                      onChange={(e) => setInlineClassName(e.target.value)}
                      placeholder="10th"
                      className="card-editor__input--2"
                    />
                  </div>
                  <div className="card-editor__box--12">
                    <label className="card-editor__field-label">Section</label>
                    <input
                      type="text"
                      value={inlineClassSection}
                      onChange={(e) => setInlineClassSection(e.target.value)}
                      placeholder="A"
                      className="card-editor__input--2"
                    />
                  </div>
                </div>
              )}

              <div className="card-editor__box--13">
                <button
                  type="button"
                  onClick={() => setShowNewForm(false)}
                  className="card-editor__btn--4"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={creatingClass}
                  onClick={() => void handleOpenBlankNewStudent()}
                  className="card-editor__btn--5 grad-method3"
                >
                  {creatingClass ? (
                    <Loader2 className="card-editor__icon--5" />
                  ) : (
                    <FilePenLine className="card-editor__icon" />
                  )}
                  Open Editable Result Card
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Section B: Choose Existing Student */}
        <div className="card-editor__box--14">
          <div className="card-editor__box--15">
            <div className="card-editor__box--6">
              <div>
                <h3 className="card-editor__subheading">
                  <Users className="card-editor__icon--6" />
                  Choose Existing Student ({allSavedEntries.length})
                </h3>
                <p className="card-editor__text--2">
                  Firestore se saved student results filter ya search karein aur &ldquo;Edit Result Card&rdquo; click karein.
                </p>
              </div>
              {onRefreshClassStudents && (
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={handleRefreshList}
                  className="card-editor__btn--6"
                >
                  <RefreshCw className={`rs-w-3_5 rs-h-3_5 ${refreshing ? 'rs-animate-spin' : ''}`} />
                  {refreshing ? 'Refreshing...' : 'Refresh Firestore'}
                </button>
              )}
            </div>

            <div className="card-editor__box--16">
              <div className="card-editor__box--17">
                <Search className="card-editor__icon--7" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Search students by name or roll number"
                  placeholder="Search by Student Name, Roll No., or Father Name..."
                  className="card-editor__input--3"
                />
              </div>
              <select
                value={classFilter}
                onChange={(e) => {
                  setClassFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter students by class"
                className="card-editor__select--2"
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
            <div className="card-editor__box--18">
              <p className="card-editor__text--4">Koi saved student result nahi mila.</p>
              <p className="card-editor__text--5">
                Upar &ldquo;+ Add New Student&rdquo; button click karke naya Result Card create karein.
              </p>
            </div>
          ) : (
            <div className="card-editor__box--19">
              <div className="card-editor__box--20">
                {pagedEntries.map(({ student, cls, subjectsCount, percentage, grade, passed, positionLabel }) => {
                  const classLabel = `${cls.name}${cls.section ? ` (${cls.section})` : ''}`;
                  return (
                    <div
                      key={`${cls.id}_${student.id}`}
                      className="card-editor__box--21"
                    >
                      <div className="card-editor__box--22">
                        <div className="card-editor__box--23">
                          <div className="card-editor__box--24">
                            <p className="card-editor__text--6">
                              {student.name}
                            </p>
                            {student.fatherName && (
                              <p className="card-editor__text--7">
                                S/O {student.fatherName}
                              </p>
                            )}
                          </div>
                          <span className="card-editor__label font-mono-num">
                            Roll #{student.rollNo}
                          </span>
                        </div>

                        <div className="card-editor__box--25">
                          <span className="card-editor__label--2">
                            Class {classLabel}
                          </span>
                          <span className="card-editor__label--3">
                            {subjectsCount} subject{subjectsCount === 1 ? '' : 's'} saved
                          </span>
                          <span
                            className={`rs-px-2 rs-py-0_5 rs-rounded-md font-mono-num rs-font-bold ${
                              passed
                                ? 'rs-bg-emerald-50 rs-text-emerald-800 rs-border rs-border-emerald-200'
                                : 'rs-bg-red-50 rs-text-red-700 rs-border rs-border-red-200'
                            }`}
                          >
                            {percentage}% · {grade}
                          </span>
                          {positionLabel !== '—' && (
                            <span className="card-editor__label--4 font-mono-num">
                              {positionLabel} Pos
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => openEditorForExistingStudent(student, cls)}
                        className="card-editor__btn--7"
                      >
                        <FilePenLine className="card-editor__icon--8" />
                        Edit Result Card
                      </button>
                    </div>
                  );
                })}
              </div>

              {totalPages > 1 && (
                <div className="card-editor__box--26">
                  <span className="card-editor__label--5">
                    Page <strong className="card-editor__strong">{currentPage}</strong> of{' '}
                    <strong className="card-editor__strong">{totalPages}</strong> ({allSavedEntries.length} students)
                  </span>
                  <div className="card-editor__box--27">
                    <button
                      type="button"
                      disabled={currentPage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      aria-label="Previous page"
                      className="card-editor__btn--8"
                    >
                      <ChevronLeft className="card-editor__icon--8" />
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={currentPage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      aria-label="Next page"
                      className="card-editor__btn--8"
                    >
                      Next
                      <ChevronRight className="card-editor__icon--8" />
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
    <div className="card-editor__box--28">
      {/* Top Action Toolbar */}
      <div className="card-editor__box--29">
        <div className="card-editor__box--30">
          <button
            type="button"
            onClick={() => {
              setEditorError(null);
              setView('entry');
            }}
            className="card-editor__btn--9"
          >
            <ArrowLeft className="card-editor__icon" />
            All Students
          </button>

          <span
            className={`rs-text-xs rs-font-bold rs-px-2_5 rs-py-1 rs-rounded-lg ${
              editorStudentId
                ? 'rs-bg-blue-50 rs-text-blue-800 rs-border rs-border-blue-200'
                : 'rs-bg-emerald-50 rs-text-emerald-800 rs-border rs-border-emerald-200'
            }`}
          >
            {editorStudentId ? 'Editing Existing Result' : 'New Student Result Card'}
          </span>

          {dirty && (
            <span className="card-editor__label--6">Unsaved changes</span>
          )}

          {activeRounds.length > 1 && (
            <select
              value={editorRoundId}
              onChange={(e) => handleSwitchEditorRound(e.target.value)}
              aria-label="Select exam round"
              className="card-editor__select--3"
            >
              {activeRounds.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label} ({r.month})
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="card-editor__box--7">
          <button
            type="button"
            disabled={saving || exportingPdf || isLockedForUser || effectiveQrStatus === 'syncing'}
            onClick={() => void executeSave(false)}
            className="card-editor__btn--10 grad-method2"
          >
            {saving && !exportingPdf ? (
              <Loader2 className="card-editor__icon--5" />
            ) : (
              <Save className="card-editor__icon" />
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
              className={`rs-inline-flex rs-items-center rs-gap-2 rs-px-5 rs-py-2_5 rs-text-xs rs-sm-text-sm rs-font-bold rs-rounded-xl rs-shadow-md rs-transition-colors rs-dis-cursor-not-allowed ${
                effectiveQrStatus === 'syncing'
                  ? 'rs-bg-slate-700 rs-text-white rs-opacity-75'
                  : effectiveQrStatus === 'synced'
                    ? 'rs-bg-emerald-50 rs-text-emerald-800 rs-border rs-border-emerald-200 rs-shadow-none'
                    : effectiveQrStatus === 'error'
                      ? 'rs-bg-red-600 rs-h-bg-red-700 rs-text-white rs-cursor-pointer'
                      : 'rs-bg-3d5af1 rs-h-bg-324ad1 rs-text-white rs-cursor-pointer'
              }`}
            >
              {effectiveQrStatus === 'syncing' ? (
                <Loader2 className="card-editor__icon--5" />
              ) : effectiveQrStatus === 'synced' ? (
                <ShieldCheck className="card-editor__icon--9" />
              ) : (
                <RefreshCw className="card-editor__icon" />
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
            className="card-editor__btn--10 grad-method1"
          >
            {exportingPdf ? (
              <Loader2 className="card-editor__icon--5" />
            ) : (
              <Printer className="card-editor__icon" />
            )}
            {exportingPdf ? 'Generating PDF...' : 'Save & Print / Download PDF'}
          </button>
        </div>
      </div>

      {isLockedForUser && (
        <div className="card-editor__box--31">
          <Lock className="card-editor__icon--4" />
          Result Locked by Principal — editing is currently disabled.
        </div>
      )}

      {editorError && (
        <div
          role="alert"
          className="card-editor__box--32"
        >
          <AlertTriangle className="card-editor__icon--4" />
          {editorError}
        </div>
      )}

      {effectiveQrStatus === 'error' && activeClass && (
        <div
          role="alert"
          className="card-editor__box--33"
        >
          <div className="card-editor__box--34">
            <AlertTriangle className="card-editor__icon--10" />
            <div className="card-editor__box--24">
              <p className="card-editor__text--8">QR Sync Error — Result safely stored locally</p>
              {qrSyncError && (
                <p className="card-editor__text--9">{qrSyncError}</p>
              )}
            </div>
          </div>
          {onRetryCloudSync && (
            <button
              type="button"
              disabled={saving || exportingPdf}
              onClick={() => void handleSaveAndSyncQrClick()}
              className="card-editor__btn--11"
            >
              <RefreshCw className="card-editor__icon--8" />
              Retry Sync
            </button>
          )}
        </div>
      )}

      {/* Helpful Editing Tip */}
      <p className="card-editor__text--10">
        Seedha card ke kisi bhi box par click karke <strong>Student Name, Roll No., Subject Name, Total Marks, Obtained Marks</strong> ya <strong>Remarks</strong> edit karein — Grand Total, Percentage aur Grade khud live update honge.
      </p>

      {/* LIVE WYSIWYG PRINT-STYLE RESULT CARD */}
      <div className="card-editor__box--35 paper-surface">
        <div className="card-editor__box--36">
          <div className="card-editor__box--37">
            <img
              src={schoolConfig.logoDataUrl || DEFAULT_CREST_PATH}
              alt={`${schoolConfig.schoolName} logo`}
              width={64}
              height={64}
              decoding="async"
              className="card-editor__img"
            />
            <div className="card-editor__box--38">
              <h2 className="card-editor__heading--2">
                {schoolConfig.schoolName}
              </h2>
              {schoolConfig.subtitle && (
                <p className="card-editor__text--11">{schoolConfig.subtitle}</p>
              )}
              {addressLine && <p className="card-editor__text--12">{addressLine}</p>}
            </div>
          </div>

          <div className="card-editor__box--39">
            <p className="card-editor__text--13">
              {reportHeading}
            </p>
            {schoolConfig.examSession && (
              <p className="card-editor__text--14">{schoolConfig.examSession}</p>
            )}
          </div>

          <div className="card-editor__box--40">
            <label htmlFor="m3-top-remarks" className="card-editor__field-label--2">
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
              className="card-editor__input--4"
            />
          </div>

          <div className="card-editor__box--41">
            <div className="card-editor__box--42">
              <label htmlFor="m3-stu-name" className="card-editor__field-label--3">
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
                className="card-editor__input--5"
              />
            </div>

            <div className="card-editor__box--42">
              <label htmlFor="m3-father-name" className="card-editor__field-label--3">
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
                className="card-editor__input--5"
              />
            </div>

            <div className="card-editor__box--42">
              <label htmlFor="m3-class-select" className="card-editor__field-label--3">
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
                  className="card-editor__input--5"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.section ? ` (${c.section})` : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="card-editor__label--7">
                  {classDisplay}
                </span>
              )}
            </div>

            <div className="card-editor__box--43">
              <div className="card-editor__box--42">
                <label htmlFor="m3-roll-no" className="card-editor__field-label--3">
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
                  className={`rs-flex-1 rs-px-2 rs-py-0_5 font-mono-num rs-font-bold rs-border rs-f-outline-none rs-rounded-sm ${
                    editorRollDuplicate
                      ? 'rs-bg-red-50 rs-text-red-900 rs-border-red-500 rs-f-border-red-600'
                      : 'rs-bg-transparent rs-text-black rs-border-transparent rs-border-b rs-border-b-black rs-h-bg-indigo-50-50 rs-f-bg-indigo-50 rs-f-border-indigo-600'
                  }`}
                />
              </div>
              {editorRollDuplicate && (
                <p role="alert" className="card-editor__text--15">
                  Roll #{rollNo.trim()} pehle se mojood hai ({editorRollDuplicate.name})
                </p>
              )}
            </div>
          </div>

          <div className="card-editor__box--44">
            <span className="card-editor__text--8">{activeRoundObj?.label || 'Round 1'}:</span>
            <label className="card-editor__field-label--4">
              <span className="card-editor__label--8">Total Days:</span>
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
                className="card-editor__input--6 font-mono-num"
              />
            </label>
            <label className="card-editor__field-label--4">
              <span className="card-editor__label--8">Total Presents:</span>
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
                className="card-editor__input--6 font-mono-num"
              />
            </label>
            <label className="card-editor__field-label--4">
              <span className="card-editor__label--8">Late Coming:</span>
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
                className="card-editor__input--6 font-mono-num"
              />
            </label>
          </div>

          <table className="card-editor__table">
            <thead>
              <tr className="card-editor__row">
                <th className="card-editor__th">#</th>
                <th className="card-editor__th--2">
                  Subject Name
                </th>
                <th className="card-editor__th--3">
                  Total Marks
                </th>
                <th className="card-editor__th--4">
                  Obtained Marks
                </th>
                <th className="card-editor__th--5">
                  ABS
                </th>
                <th className="card-editor__th--6">
                  %
                </th>
                <th className="card-editor__th--4">
                  Status / Grade
                </th>
                <th className="card-editor__th--7" aria-label="Remove row" />
              </tr>
            </thead>
            <tbody>
              {subjectRows.map((row, idx) => {
                const detail = liveCalculations.rowDetails[idx];
                return (
                  <tr key={row.rowKey} className="card-editor__row--2">
                    <td className="card-editor__td font-mono-num">
                      {idx + 1}
                    </td>
                    <td className="card-editor__td--2">
                      <input
                        type="text"
                        disabled={isLockedForUser}
                        value={row.name}
                        onChange={(e) => updateRow(row.rowKey, { name: e.target.value })}
                        maxLength={60}
                        placeholder="Type subject name..."
                        aria-label={`Subject ${idx + 1} name`}
                        className="card-editor__box--45"
                      />
                    </td>
                    <td className="card-editor__td--2">
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        disabled={isLockedForUser}
                        value={row.maxMarks}
                        onChange={(e) => updateRow(row.rowKey, { maxMarks: e.target.value })}
                        placeholder="100"
                        aria-label={`${row.name || `Subject ${idx + 1}`} total marks`}
                        className="card-editor__box--46 font-mono-num"
                      />
                    </td>
                    <td className="card-editor__td--2">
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
                        className={`rs-w-full rs-px-1_5 rs-py-1_5 rs-text-center font-mono-num rs-font-bold rs-border rs-border-transparent rs-f-outline-none ${
                          row.isAbsent
                            ? 'rs-bg-amber-50 rs-text-amber-800 rs-ph-text-amber-700'
                            : detail?.overMax
                              ? 'rs-bg-red-100 rs-text-red-800 rs-f-border-red-500'
                              : 'rs-bg-transparent rs-text-black rs-h-bg-indigo-50-60 rs-f-bg-indigo-50 rs-f-border-indigo-500'
                        }`}
                      />
                    </td>
                    <td className="card-editor__td--3">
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
                        className={`rs-w-8 rs-h-6 rs-rounded rs-text-10px rs-font-extrabold rs-border rs-transition-colors ${
                          row.isAbsent
                            ? 'rs-bg-amber-600 rs-text-white rs-border-amber-700'
                            : 'rs-bg-slate-100 rs-text-slate-600 rs-border-slate-300 rs-h-bg-amber-50'
                        }`}
                      >
                        A
                      </button>
                    </td>
                    <td className="card-editor__td font-mono-num">
                      {detail?.isActive && !row.isAbsent && row.obtainedMarks.trim() !== ''
                        ? `${detail.pct}%`
                        : '—'}
                    </td>
                    <td className="card-editor__td--4">
                      {detail?.isActive ? (
                        <span
                          className={
                            detail.statusText === 'PASS'
                              ? 'rs-text-emerald-800'
                              : detail.statusText === 'PENDING'
                                ? 'rs-text-slate-500'
                                : 'rs-text-red-700'
                          }
                        >
                          {detail.statusText}
                          {detail.grade !== '—' ? ` · ${detail.grade}` : ''}
                        </span>
                      ) : (
                        <span className="card-editor__label--9">—</span>
                      )}
                    </td>
                    <td className="card-editor__td--5">
                      <button
                        type="button"
                        disabled={isLockedForUser}
                        onClick={() => handleRemoveSubjectRow(row.rowKey)}
                        aria-label={`Delete ${row.name || `Subject ${idx + 1}`} row`}
                        title="Remove subject row"
                        className="card-editor__btn--12"
                      >
                        <Trash2 className="card-editor__icon--8" />
                      </button>
                    </td>
                  </tr>
                );
              })}

              {/* + Add Subject Row button row */}
              {!isLockedForUser && subjectRows.length < 15 && (
                <tr className="card-editor__row--3">
                  <td colSpan={8} className="card-editor__td--6">
                    <button
                      type="button"
                      onClick={handleAddSubjectRow}
                      className="card-editor__btn--13"
                    >
                      <Plus className="card-editor__icon--8" />
                      + Add Subject Row
                    </button>
                    <span className="card-editor__label--10">
                      ({subjectRows.length}/15 subjects)
                    </span>
                  </td>
                </tr>
              )}

              <tr className="card-editor__row--4">
                <td colSpan={2} className="card-editor__td--7">
                  Grand Total
                </td>
                <td className="card-editor__td--8 font-mono-num">
                  {liveCalculations.totalMax}
                </td>
                <td className="card-editor__td--8 font-mono-num">
                  {liveCalculations.totalObtained}
                </td>
                <td className="card-editor__td--9">—</td>
                <td className="card-editor__td--8 font-mono-num">
                  {liveCalculations.totalMax > 0 ? `${liveCalculations.overallPct}%` : '—'}
                </td>
                <td colSpan={2} className="card-editor__td--10">
                  {liveCalculations.overallStatus}
                  {liveCalculations.finalGrade !== '—' ? ` · Grade ${liveCalculations.finalGrade}` : ''}
                </td>
              </tr>
            </tbody>
          </table>

          {/* 7. Bottom Summary KPI Band (with live auto-calculated Class Position) */}
          <div className="card-editor__box--47">
            <div className="card-editor__box--48">
              <p className="card-editor__text--16">Total Marks</p>
              <p className="card-editor__text--17 font-mono-num">
                {liveCalculations.totalObtained} / {liveCalculations.totalMax}
              </p>
            </div>
            <div className="card-editor__box--48">
              <p className="card-editor__text--16">Percentage</p>
              <p className="card-editor__text--17 font-mono-num">
                {liveCalculations.totalMax > 0 ? `${liveCalculations.overallPct}%` : '—'}
              </p>
            </div>
            <div className="card-editor__box--48">
              <p className="card-editor__text--16">Final Grade</p>
              <p className="card-editor__text--17">
                {liveCalculations.finalGrade}
              </p>
            </div>
            <div className="card-editor__box--48">
              <p className="card-editor__text--16">Class Position</p>
              <p className="card-editor__text--17 font-mono-num">
                {livePositionLabel}
              </p>
            </div>
            <div className="card-editor__box--49">
              <p className="card-editor__text--16">Result Status</p>
              <p
                className={`rs-text-sm rs-font-extrabold rs-mt-0_5 ${
                  liveCalculations.overallStatus === 'PASS'
                    ? 'rs-text-emerald-700'
                    : liveCalculations.overallStatus === '—'
                      ? 'rs-text-slate-500'
                      : 'rs-text-red-700'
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
                className={`rs-px-8 rs-py-6 rs-grid rs-gap-6 rs-items-end rs-text-center rs-text-xs ${
                  showStamp && showPrincipal ? 'rs-grid-cols-2' : 'rs-grid-cols-1 rs-max-w-xs rs-mx-auto'
                }`}
              >
                {showStamp && (
                  <div className="card-editor__box--50">
                    <div className="card-editor__box--51">
                      {schoolConfig.schoolStampDataUrl && (
                        <img
                          src={schoolConfig.schoolStampDataUrl}
                          alt="Official School Stamp"
                          width={64}
                          height={64}
                          decoding="async"
                          className="card-editor__img--2"
                        />
                      )}
                    </div>
                    <div className="card-editor__box--52">
                      Official School Stamp
                    </div>
                  </div>
                )}

                {showPrincipal && (
                  <div className="card-editor__box--50">
                    <div className="card-editor__box--53">
                      {schoolConfig.principalSignatureDataUrl && (
                        <img
                          src={schoolConfig.principalSignatureDataUrl}
                          alt="Principal Signature"
                          width={120}
                          height={44}
                          decoding="async"
                          className="card-editor__img--3"
                        />
                      )}
                    </div>
                    <div className="card-editor__box--54">
                      {schoolConfig.principalSignatureLabel || 'Principal Signature'}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>

      <div className="card-editor__box--29">
        <div className="card-editor__box--7">
          {!isLockedForUser && subjectRows.length < 15 && (
            <button
              type="button"
              onClick={handleAddSubjectRow}
              className="card-editor__btn--14"
            >
              <Plus className="card-editor__icon" />
              + Add Subject Row
            </button>
          )}
        </div>

        <div className="card-editor__box--7">
          <button
            type="button"
            disabled={saving || exportingPdf || isLockedForUser || effectiveQrStatus === 'syncing'}
            onClick={() => void executeSave(false)}
            className="card-editor__btn--15 grad-method2"
          >
            {saving && !exportingPdf ? (
              <Loader2 className="card-editor__icon--5" />
            ) : (
              <Save className="card-editor__icon" />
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
              className={`rs-inline-flex rs-items-center rs-gap-2 rs-px-5 rs-py-2_5 rs-text-sm rs-font-bold rs-rounded-xl rs-shadow-md rs-transition-colors rs-dis-cursor-not-allowed ${
                effectiveQrStatus === 'syncing'
                  ? 'rs-bg-slate-700 rs-text-white rs-opacity-75'
                  : effectiveQrStatus === 'synced'
                    ? 'rs-bg-emerald-50 rs-text-emerald-800 rs-border rs-border-emerald-200 rs-shadow-none'
                    : effectiveQrStatus === 'error'
                      ? 'rs-bg-red-600 rs-h-bg-red-700 rs-text-white rs-cursor-pointer'
                      : 'rs-bg-3d5af1 rs-h-bg-324ad1 rs-text-white rs-cursor-pointer'
              }`}
            >
              {effectiveQrStatus === 'syncing' ? (
                <Loader2 className="card-editor__icon--5" />
              ) : effectiveQrStatus === 'synced' ? (
                <ShieldCheck className="card-editor__icon--9" />
              ) : (
                <RefreshCw className="card-editor__icon" />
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
            className="card-editor__btn--15 grad-method1"
          >
            {exportingPdf ? (
              <Loader2 className="card-editor__icon--5" />
            ) : (
              <Printer className="card-editor__icon" />
            )}
            {exportingPdf ? 'Generating PDF...' : 'Save & Print / Download PDF'}
          </button>
        </div>
      </div>
    </div>
  );
}
