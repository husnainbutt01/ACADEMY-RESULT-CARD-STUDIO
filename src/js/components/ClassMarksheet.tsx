import {
  AlertCircle,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileSpreadsheet,
  FileText,
  Layers,
  Lock,
  Plus,
  Printer,
  Save,
  Search,
  Trash2,
  Undo2,
  UserPlus,
  Wrench,
  X,
} from './Icons';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ComputedStudentResult,
  RoundConfig,
  SchoolClass,
  StudentRecord,
  StudentRoundData,
  SubjectConfig,
} from '../types/school';
import {
  MONTH_OPTIONS,
  computeClassResults,
  findDuplicateRollStudent,
  getAutoRemark,
  getClassRounds,
  getDuplicateRollKeys,
  getStudentRoundEntry,
  normalizeRollKey,
  type GradingRulesOptions,
} from '../utils/calculations';
import {
  EditorToolsPanel,
  type EditorToolTab,
  type ParsedStudentImport,
} from './EditorToolsPanel';
import { QuickStudentDrawer } from './QuickStudentDrawer';

interface ClassMarksheetProps {
  schoolClass: SchoolClass;
  students: StudentRecord[];
  passingPercentage: number;
  gradingRules?: GradingRulesOptions;
  isLocked: boolean;
  isPrincipal: boolean;
  onAddStudent: (
    student: Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onAddStudentsBatch: (
    studentsList: Array<Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;
  onSaveStudents: (students: StudentRecord[]) => Promise<void>;
  onDeleteStudent: (studentId: string) => Promise<void>;
  onUpdateSubjects: (subjects: SubjectConfig[]) => Promise<void>;
  onUpdateRounds: (rounds: RoundConfig[]) => Promise<void>;
  onUpdateClassMeta: (updates: {
    examTitle: string;
    passingPercentage: number;
    section: string;
  }) => Promise<void>;
  onOpenStudentCard: (studentId: string) => void;
  onInstantPrintStudent: (studentId: string) => void;
  onInstantPrintAll: () => void;
  onOpenCertificate?: (studentId: string) => void;
  onRegisterFlush?: (flushFn: (() => void) | null) => void;
}

const REMARK_PRESETS = [
  'Excellent performance, keep it up!',
  'Very good effort and neat work.',
  'Good progress, maintain consistency.',
  'Satisfactory, needs more hard work.',
  'Needs improvement in weak subjects.',
  'Irregular attendance, parents requested to meet.',
];

export function ClassMarksheet({
  schoolClass,
  students,
  passingPercentage,
  gradingRules,
  isLocked,
  isPrincipal,
  onAddStudent,
  onAddStudentsBatch,
  onSaveStudents,
  onDeleteStudent,
  onUpdateSubjects,
  onUpdateRounds,
  onUpdateClassMeta,
  onOpenStudentCard,
  onInstantPrintStudent,
  onInstantPrintAll,
  onOpenCertificate,
  onRegisterFlush,
}: ClassMarksheetProps) {
  const [draftStudents, setDraftStudents] = useState<StudentRecord[]>(students);
  const [draftSubjects, setDraftSubjects] = useState<SubjectConfig[]>(schoolClass.subjects);
  const [draftRounds, setDraftRounds] = useState<RoundConfig[]>(() => getClassRounds(schoolClass));
  const [activeRoundId, setActiveRoundId] = useState<string>(
    () => getClassRounds(schoolClass)[0].id
  );
  const [sheetView, setSheetView] = useState<'entry' | 'summary'>('entry');

  // Modern Editor UI Controls
  const [statusFilter, setStatusFilter] = useState<'all' | 'pass' | 'fail' | 'absent'>('all');
  const [sortBy, setSortBy] = useState<'roll' | 'pct_desc' | 'pct_asc' | 'name' | 'pos'>('roll');
  const [density, setDensity] = useState<'comfort' | 'compact'>('comfort');
  const [showToolsPanel, setShowToolsPanel] = useState(false);
  const [activeToolTab, setActiveToolTab] = useState<EditorToolTab>('import');
  const [quickViewStudentId, setQuickViewStudentId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<StudentRecord[][]>([]);

  const [dirtyIds, setDirtyIds] = useState<Set<string>>(new Set());
  const [subjectsDirty, setSubjectsDirty] = useState(false);
  const [roundsDirty, setRoundsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  // Inline forms
  const [showAddForm, setShowAddForm] = useState(false);
  const [showAddSubjectForm, setShowAddSubjectForm] = useState(false);
  const [showAddRoundForm, setShowAddRoundForm] = useState(false);

  // Add Subject state
  const [newSubName, setNewSubName] = useState('');
  const [newSubMax, setNewSubMax] = useState(50);
  const [newSubPass, setNewSubPass] = useState(17);
  const [addingSub, setAddingSub] = useState(false);

  // Add Round state
  const [newRoundLabel, setNewRoundLabel] = useState('');
  const [newRoundMonth, setNewRoundMonth] = useState('August');
  const [addingRound, setAddingRound] = useState(false);

  // Add Student form state
  const [newRollNo, setNewRollNo] = useState('');
  const [newName, setNewName] = useState('');
  const [newFatherName, setNewFatherName] = useState('');
  const [newTotalDays, setNewTotalDays] = useState(26);
  const [newPresentDays, setNewPresentDays] = useState(26);
  const [newLateDays, setNewLateDays] = useState(0);
  const [adding, setAdding] = useState(false);

  const debounceTimerRef = useRef<number | null>(null);
  const draftPersistTimerRef = useRef<number | null>(null);
  const saveMessageTimerRef = useRef<number | null>(null);
  const draftStorageKey = `rc_draft_${schoolClass.id}`;
  const prevDraftKeyRef = useRef<string>(draftStorageKey);

  const draftStudentsRef = useRef<StudentRecord[]>(draftStudents);
  const dirtyIdsRef = useRef<Set<string>>(dirtyIds);
  const draftSubjectsRef = useRef<SubjectConfig[]>(draftSubjects);
  const subjectsDirtyRef = useRef<boolean>(subjectsDirty);
  const draftRoundsRef = useRef<RoundConfig[]>(draftRounds);
  const roundsDirtyRef = useRef<boolean>(roundsDirty);
  const isLockedRef = useRef<boolean>(isLocked);
  isLockedRef.current = isLocked;

  const setDirtyIdsSynced = useCallback((nextSet: Set<string>) => {
    dirtyIdsRef.current = nextSet;
    setDirtyIds(nextSet);
  }, []);

  useEffect(() => {
    draftSubjectsRef.current = schoolClass.subjects;
    setDraftSubjects(schoolClass.subjects);
    const nextRounds = getClassRounds(schoolClass);
    draftRoundsRef.current = nextRounds;
    setDraftRounds(nextRounds);
    setActiveRoundId((prev) =>
      nextRounds.some((r) => r.id === prev) ? prev : nextRounds[0].id
    );
    subjectsDirtyRef.current = false;
    setSubjectsDirty(false);
    roundsDirtyRef.current = false;
    setRoundsDirty(false);
  }, [schoolClass.id, schoolClass.subjects, schoolClass.rounds]);

  // Sync incoming Firestore students while preserving active in-memory/local dirty edits
  useEffect(() => {
    const classChanged = prevDraftKeyRef.current !== draftStorageKey;
    prevDraftKeyRef.current = draftStorageKey;

    let parsedStorage: Record<string, StudentRecord> = {};
    try {
      const savedRaw = localStorage.getItem(draftStorageKey);
      if (savedRaw) {
        parsedStorage = JSON.parse(savedRaw) as Record<string, StudentRecord>;
      }
    } catch {
      parsedStorage = {};
    }

    if (classChanged) {
      const restoredIds = new Set(
        Object.keys(parsedStorage).filter((id) => students.some((s) => s.id === id))
      );
      const merged = students.map((s) =>
        parsedStorage[s.id] ? { ...s, ...parsedStorage[s.id] } : s
      );
      draftStudentsRef.current = merged;
      setDraftStudents(merged);
      setDirtyIdsSynced(restoredIds);
      return;
    }

    const activeDirty = dirtyIdsRef.current;
    const currentDraftMap = new Map(draftStudentsRef.current.map((s) => [s.id, s]));
    const nextDirty = new Set<string>();
    const merged = students.map((s) => {
      if (activeDirty.has(s.id) && currentDraftMap.has(s.id)) {
        nextDirty.add(s.id);
        return currentDraftMap.get(s.id)!;
      }
      if (parsedStorage[s.id]) {
        nextDirty.add(s.id);
        return { ...s, ...parsedStorage[s.id] };
      }
      return s;
    });

    const isSameLength = merged.length === draftStudentsRef.current.length;
    const isSameContent =
      isSameLength &&
      merged.every((item, idx) => item === draftStudentsRef.current[idx] || JSON.stringify(item) === JSON.stringify(draftStudentsRef.current[idx]));

    if (!isSameContent) {
      draftStudentsRef.current = merged;
      setDraftStudents(merged);
    }

    const dirtyChanged =
      nextDirty.size !== activeDirty.size ||
      Array.from(nextDirty).some((id) => !activeDirty.has(id));
    if (dirtyChanged) {
      setDirtyIdsSynced(nextDirty);
    }
  }, [students, draftStorageKey, setDirtyIdsSynced]);

  const effectiveClass: SchoolClass = useMemo(
    () => ({ ...schoolClass, subjects: draftSubjects, rounds: draftRounds }),
    [schoolClass, draftSubjects, draftRounds]
  );

  const activeRound = useMemo(
    () => draftRounds.find((r) => r.id === activeRoundId) || draftRounds[0],
    [draftRounds, activeRoundId]
  );
  const firstRoundId = draftRounds[0].id;

  // Results for active round only (used in Entry view)
  const activeRoundResults: ComputedStudentResult[] = useMemo(
    () =>
      computeClassResults(
        effectiveClass,
        draftStudents,
        passingPercentage,
        activeRound.id,
        gradingRules
      ),
    [effectiveClass, draftStudents, passingPercentage, activeRound.id, gradingRules]
  );

  // Combined results across all rounds (used in Summary view & CSV)
  const combinedResults: ComputedStudentResult[] = useMemo(
    () => computeClassResults(effectiveClass, draftStudents, passingPercentage, undefined, gradingRules),
    [effectiveClass, draftStudents, passingPercentage, gradingRules]
  );

  const activeResultsList = sheetView === 'entry' ? activeRoundResults : combinedResults;

  // Real-time duplicate Roll Number detection across this class
  const duplicateRollKeys = useMemo(
    () => getDuplicateRollKeys(draftStudents),
    [draftStudents]
  );

  const duplicateRollLabels = useMemo(() => {
    const labels: string[] = [];
    const seen = new Set<string>();
    for (const s of draftStudents) {
      const k = normalizeRollKey(s.rollNo);
      if (k && duplicateRollKeys.has(k) && !seen.has(k)) {
        seen.add(k);
        labels.push(s.rollNo.trim());
      }
    }
    return labels;
  }, [draftStudents, duplicateRollKeys]);

  const newRollDuplicate = useMemo(
    () => findDuplicateRollStudent(draftStudents, newRollNo),
    [draftStudents, newRollNo]
  );

  const filteredResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = activeResultsList;

    if (statusFilter === 'pass') {
      list = list.filter((r) => r.statusLabel === 'PASS');
    } else if (statusFilter === 'fail') {
      list = list.filter((r) => r.statusLabel === 'FAIL');
    } else if (statusFilter === 'absent') {
      list = list.filter((r) => r.statusLabel === 'ABSENT');
    }

    if (q) {
      list = list.filter(
        (r) =>
          r.student.name.toLowerCase().includes(q) ||
          r.student.rollNo.toLowerCase().includes(q) ||
          r.student.fatherName.toLowerCase().includes(q)
      );
    }

    const sorted = [...list];
    if (sortBy === 'roll') {
      sorted.sort((a, b) => a.student.rollNo.localeCompare(b.student.rollNo, undefined, { numeric: true }));
    } else if (sortBy === 'pct_desc') {
      sorted.sort((a, b) => b.percentage - a.percentage);
    } else if (sortBy === 'pct_asc') {
      sorted.sort((a, b) => a.percentage - b.percentage);
    } else if (sortBy === 'name') {
      sorted.sort((a, b) => a.student.name.localeCompare(b.student.name));
    } else if (sortBy === 'pos') {
      sorted.sort((a, b) => (a.position ?? 9999) - (b.position ?? 9999));
    }
    return sorted;
  }, [activeResultsList, searchQuery, statusFilter, sortBy]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, statusFilter, sortBy, sheetView, schoolClass.id, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredResults.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStartIndex = (safePage - 1) * pageSize;
  const paginatedResults = useMemo(
    () => filteredResults.slice(pageStartIndex, pageStartIndex + pageSize),
    [filteredResults, pageStartIndex, pageSize]
  );

  const classStats = useMemo(() => {
    const total = activeResultsList.length;
    if (total === 0) {
      return { total: 0, passCount: 0, failCount: 0, absentCount: 0, passRate: 0, avgPct: 0, highestPct: 0 };
    }
    const passCount = activeResultsList.filter((r) => r.statusLabel === 'PASS').length;
    const failCount = activeResultsList.filter((r) => r.statusLabel === 'FAIL').length;
    const absentCount = activeResultsList.filter((r) => r.statusLabel === 'ABSENT').length;
    const pctSum = activeResultsList.reduce((acc, r) => acc + r.percentage, 0);
    const highestPct = Math.max(...activeResultsList.map((r) => r.percentage));
    return {
      total,
      passCount,
      failCount,
      absentCount,
      passRate: Math.round((passCount / total) * 100),
      avgPct: Number((pctSum / total).toFixed(1)),
      highestPct,
    };
  }, [activeResultsList]);

  const subjectAverages = useMemo(() => {
    return draftSubjects.map((sub) => {
      if (activeRoundResults.length === 0) return { avg: 0, highest: 0 };
      let sum = 0;
      let highest = 0;
      activeRoundResults.forEach((r) => {
        const d = r.subjectDetails.find((item) => item.subjectId === sub.id);
        const val = d ? d.obtainedMarks : 0;
        sum += val;
        if (val > highest) highest = val;
      });
      return {
        avg: Number((sum / activeRoundResults.length).toFixed(1)),
        highest,
      };
    });
  }, [draftSubjects, activeRoundResults]);

  const getRoundSubjectMax = (sub: SubjectConfig): number => {
    const override = activeRound.subjectMaxMarks?.[sub.id];
    return override !== undefined ? override : sub.maxMarks;
  };

  const persistLocalDraft = useCallback(
    (updatedList: StudentRecord[], nextDirty: Set<string>, storageKey = draftStorageKey) => {
      try {
        if (nextDirty.size === 0) {
          localStorage.removeItem(storageKey);
          return;
        }
        const map: Record<string, StudentRecord> = {};
        updatedList.forEach((s) => {
          if (nextDirty.has(s.id)) map[s.id] = s;
        });
        localStorage.setItem(storageKey, JSON.stringify(map));
      } catch {
        // Ignore storage quota errors
      }
    },
    [draftStorageKey]
  );

  const scheduleDraftPersist = useCallback(
    (updatedList: StudentRecord[], nextDirty: Set<string>) => {
      if (draftPersistTimerRef.current) {
        window.clearTimeout(draftPersistTimerRef.current);
      }
      draftPersistTimerRef.current = window.setTimeout(() => {
        draftPersistTimerRef.current = null;
        persistLocalDraft(updatedList, nextDirty);
      }, 500);
    },
    [persistLocalDraft]
  );

  const commitDirtyChanges = useCallback(
    async (
      targetList: StudentRecord[] = draftStudentsRef.current,
      targetDirty: Set<string> = dirtyIdsRef.current,
      targetSubjects: SubjectConfig[] = draftSubjectsRef.current,
      isSubsDirty: boolean = subjectsDirtyRef.current,
      targetRounds: RoundConfig[] = draftRoundsRef.current,
      isRoundsDirty: boolean = roundsDirtyRef.current
    ) => {
      if (isLockedRef.current || (targetDirty.size === 0 && !isSubsDirty && !isRoundsDirty)) {
        return;
      }
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (draftPersistTimerRef.current) {
        window.clearTimeout(draftPersistTimerRef.current);
        draftPersistTimerRef.current = null;
      }

      setSaving(true);
      try {
        if (isSubsDirty) {
          await onUpdateSubjects(targetSubjects);
          subjectsDirtyRef.current = false;
          setSubjectsDirty(false);
        }
        if (isRoundsDirty) {
          await onUpdateRounds(targetRounds);
          roundsDirtyRef.current = false;
          setRoundsDirty(false);
        }
        const toSave = targetList.filter((s) => targetDirty.has(s.id));
        if (toSave.length > 0) {
          const savedVersions = new Map(toSave.map((s) => [s.id, s]));
          await onSaveStudents(toSave);

          // Keep any student ID whose draft ref changed again while the async save ran
          const currentMap = new Map(draftStudentsRef.current.map((s) => [s.id, s]));
          const remainingDirty = new Set<string>();
          for (const id of dirtyIdsRef.current) {
            if (!savedVersions.has(id) || currentMap.get(id) !== savedVersions.get(id)) {
              remainingDirty.add(id);
            }
          }
          setDirtyIdsSynced(remainingDirty);
          persistLocalDraft(draftStudentsRef.current, remainingDirty);
        }
        setSaveMessage('Saved ✓');
        if (saveMessageTimerRef.current) window.clearTimeout(saveMessageTimerRef.current);
        saveMessageTimerRef.current = window.setTimeout(() => {
          setSaveMessage(null);
          saveMessageTimerRef.current = null;
        }, 2000);
      } finally {
        setSaving(false);
      }
    },
    [onSaveStudents, onUpdateRounds, onUpdateSubjects, persistLocalDraft, setDirtyIdsSynced]
  );

  const scheduleAutoSave = useCallback(
    (
      updatedList: StudentRecord[],
      nextDirty: Set<string>,
      nextSubjects: SubjectConfig[] = draftSubjectsRef.current,
      nextSubsDirty: boolean = subjectsDirtyRef.current,
      nextRounds: RoundConfig[] = draftRoundsRef.current,
      nextRoundsDirty: boolean = roundsDirtyRef.current
    ) => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void commitDirtyChanges(
          updatedList,
          nextDirty,
          nextSubjects,
          nextSubsDirty,
          nextRounds,
          nextRoundsDirty
        );
      }, 1500);
    },
    [commitDirtyChanges]
  );

  const flushLatestDirtySync = useCallback(() => {
    if (isLockedRef.current) return;
    const latestList = draftStudentsRef.current;
    const latestDirty = dirtyIdsRef.current;
    const latestSubjects = draftSubjectsRef.current;
    const latestSubsDirty = subjectsDirtyRef.current;
    const latestRounds = draftRoundsRef.current;
    const latestRoundsDirty = roundsDirtyRef.current;

    if (latestDirty.size === 0 && !latestSubsDirty && !latestRoundsDirty) return;

    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (draftPersistTimerRef.current) {
      window.clearTimeout(draftPersistTimerRef.current);
      draftPersistTimerRef.current = null;
    }

    if (latestSubsDirty) {
      subjectsDirtyRef.current = false;
      void onUpdateSubjects(latestSubjects);
    }
    if (latestRoundsDirty) {
      roundsDirtyRef.current = false;
      void onUpdateRounds(latestRounds);
    }
    const toSave = latestList.filter((s) => latestDirty.has(s.id));
    if (toSave.length > 0) {
      dirtyIdsRef.current = new Set();
      try {
        localStorage.removeItem(draftStorageKey);
      } catch {
        // ignore
      }
      void onSaveStudents(toSave);
    }
  }, [draftStorageKey, onSaveStudents, onUpdateRounds, onUpdateSubjects]);

  useEffect(() => {
    onRegisterFlush?.(flushLatestDirtySync);
    return () => {
      onRegisterFlush?.(null);
    };
  }, [flushLatestDirtySync, onRegisterFlush]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
      if (draftPersistTimerRef.current) window.clearTimeout(draftPersistTimerRef.current);
      if (saveMessageTimerRef.current) window.clearTimeout(saveMessageTimerRef.current);
      flushLatestDirtySync();
    };
  }, [flushLatestDirtySync]);

  const handleSubjectMaxMarksChange = (subjectId: string, rawVal: string) => {
    if (isLocked) return;
    const maxMarks = Math.min(500, Math.max(1, Number(rawVal) || 1));
    const pct = schoolClass.passingPercentage || passingPercentage || 33;
    const nextPass = Math.ceil((maxMarks * pct) / 100);

    // Update round-specific override AND if Round 1 also update base subject maxMarks
    const nextRounds = draftRounds.map((r) => {
      if (r.id !== activeRound.id) return r;
      return {
        ...r,
        subjectMaxMarks: {
          ...(r.subjectMaxMarks || {}),
          [subjectId]: maxMarks,
        },
      };
    });
    draftRoundsRef.current = nextRounds;
    setDraftRounds(nextRounds);
    roundsDirtyRef.current = true;
    setRoundsDirty(true);

    let nextSubjects = draftSubjectsRef.current;
    let nextSubsDirty = subjectsDirtyRef.current;
    if (activeRound.id === firstRoundId) {
      nextSubjects = draftSubjectsRef.current.map((sub) =>
        sub.id === subjectId ? { ...sub, maxMarks, passMarks: nextPass } : sub
      );
      draftSubjectsRef.current = nextSubjects;
      setDraftSubjects(nextSubjects);
      subjectsDirtyRef.current = true;
      setSubjectsDirty(true);
      nextSubsDirty = true;
    }

    scheduleAutoSave(draftStudentsRef.current, dirtyIdsRef.current, nextSubjects, nextSubsDirty, nextRounds, true);
  };

  const handleAddRoundSubmit = async () => {
    if (isLocked || draftRounds.length >= 12) return;
    setAddingRound(true);
    try {
      const roundNum = draftRounds.length + 1;
      const newRound: RoundConfig = {
        id: `round_${Date.now().toString(36)}`,
        label: newRoundLabel.trim() || `Round ${roundNum}`,
        month: newRoundMonth.trim() || 'August',
      };
      const nextRounds = [...draftRounds, newRound];
      draftRoundsRef.current = nextRounds;
      setDraftRounds(nextRounds);
      await onUpdateRounds(nextRounds);
      roundsDirtyRef.current = false;
      setRoundsDirty(false);
      setActiveRoundId(newRound.id);
      setNewRoundLabel('');
      setShowAddRoundForm(false);
      setSheetView('entry');
    } finally {
      setAddingRound(false);
    }
  };

  const handleChangeActiveRoundMonth = async (month: string) => {
    if (isLocked) return;
    const nextRounds = draftRoundsRef.current.map((r) =>
      r.id === activeRound.id ? { ...r, month } : r
    );
    draftRoundsRef.current = nextRounds;
    setDraftRounds(nextRounds);
    roundsDirtyRef.current = true;
    setRoundsDirty(true);
    scheduleAutoSave(draftStudentsRef.current, dirtyIdsRef.current, draftSubjectsRef.current, subjectsDirtyRef.current, nextRounds, true);
  };

  const handleRemoveRound = async (roundId: string) => {
    if (isLocked || draftRounds.length <= 1) return;
    const nextRounds = draftRounds.filter((r) => r.id !== roundId);
    setDraftRounds(nextRounds);
    await onUpdateRounds(nextRounds);
    setRoundsDirty(false);
    if (activeRoundId === roundId) {
      setActiveRoundId(nextRounds[0].id);
    }
  };

  const handleAddSubjectSubmit = async () => {
    if (isLocked || !newSubName.trim() || draftSubjects.length >= 15) return;
    setAddingSub(true);
    try {
      const nextSub: SubjectConfig = {
        id: `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        name: newSubName.trim().slice(0, 40),
        maxMarks: Math.min(500, Math.max(1, Number(newSubMax) || 50)),
        passMarks: Math.min(500, Math.max(0, Number(newSubPass) || 0)),
      };
      const nextSubjects = [...draftSubjects, nextSub];
      setDraftSubjects(nextSubjects);
      await onUpdateSubjects(nextSubjects);
      setSubjectsDirty(false);
      setNewSubName('');
      setShowAddSubjectForm(false);
    } finally {
      setAddingSub(false);
    }
  };

  const handleRemoveSubject = async (subjectId: string) => {
    if (isLocked || draftSubjects.length <= 1) return;
    const nextSubjects = draftSubjects.filter((s) => s.id !== subjectId);
    setDraftSubjects(nextSubjects);
    await onUpdateSubjects(nextSubjects);
    setSubjectsDirty(false);
  };

  const applyStudentEdits = useCallback(
    (next: StudentRecord[], touchedIds: string[]) => {
      draftStudentsRef.current = next;
      setDraftStudents(next);

      const nextDirty = new Set(dirtyIdsRef.current);
      let dirtyAdded = false;
      for (const id of touchedIds) {
        if (!nextDirty.has(id)) {
          nextDirty.add(id);
          dirtyAdded = true;
        }
      }
      if (dirtyAdded) {
        setDirtyIdsSynced(nextDirty);
      }

      scheduleDraftPersist(next, nextDirty);
      scheduleAutoSave(next, nextDirty);
    },
    [scheduleAutoSave, scheduleDraftPersist, setDirtyIdsSynced]
  );

  const updateStudentBioField = (
    studentId: string,
    updater: (prev: StudentRecord) => StudentRecord
  ) => {
    if (isLocked) return;
    const next = draftStudentsRef.current.map((s) => (s.id === studentId ? updater(s) : s));
    applyStudentEdits(next, [studentId]);
  };

  const updateStudentRoundData = (
    studentId: string,
    updater: (prevEntry: StudentRoundData) => StudentRoundData
  ) => {
    if (isLocked) return;
    const next = draftStudentsRef.current.map((s) => {
      if (s.id !== studentId) return s;
      const currentEntry = getStudentRoundEntry(s, activeRound.id, firstRoundId);
      const updatedEntry = updater(currentEntry);
      const nextRoundData: Record<string, StudentRoundData> = {
        ...(s.roundData || {}),
        [activeRound.id]: updatedEntry,
      };
      // Ensure first round stays synced with top-level fields for backward compatibility
      if (activeRound.id === firstRoundId) {
        return {
          ...s,
          marks: updatedEntry.marks,
          absentSubjects: updatedEntry.absentSubjects,
          isOverallAbsent: updatedEntry.isOverallAbsent,
          totalDays: updatedEntry.totalDays,
          presentDays: updatedEntry.presentDays,
          lateDays: updatedEntry.lateDays,
          remarks: updatedEntry.remarks,
          roundData: nextRoundData,
        };
      }
      return {
        ...s,
        roundData: nextRoundData,
      };
    });
    applyStudentEdits(next, [studentId]);
  };

  const handleMarkChange = (
    studentId: string,
    subjectId: string,
    maxMarks: number,
    raw: string
  ) => {
    if (raw.trim().toUpperCase() === 'A') {
      updateStudentRoundData(studentId, (entry) => ({
        ...entry,
        absentSubjects: entry.absentSubjects.includes(subjectId)
          ? entry.absentSubjects
          : [...entry.absentSubjects, subjectId],
        marks: { ...entry.marks, [subjectId]: 0 },
      }));
      return;
    }
    const parsed = raw === '' ? 0 : Math.min(maxMarks, Math.max(0, Number(raw) || 0));
    updateStudentRoundData(studentId, (entry) => ({
      ...entry,
      absentSubjects: entry.absentSubjects.filter((id) => id !== subjectId),
      marks: { ...entry.marks, [subjectId]: parsed },
    }));
  };

  const toggleSubjectAbsent = (studentId: string, subjectId: string) => {
    updateStudentRoundData(studentId, (entry) => {
      const currentlyAbsent = entry.absentSubjects.includes(subjectId);
      return {
        ...entry,
        absentSubjects: currentlyAbsent
          ? entry.absentSubjects.filter((id) => id !== subjectId)
          : [...entry.absentSubjects, subjectId],
        marks: currentlyAbsent ? entry.marks : { ...entry.marks, [subjectId]: 0 },
      };
    });
  };

  const handleExportCsv = () => {
    const headers = [
      'Roll No',
      'Student Name',
      'Father Name',
      ...draftRounds.map((r) => `${r.label} (${r.month})`),
      'Grand Obtained',
      'Grand Max',
      'Percentage',
      'Grade',
      'Position',
      'Result',
    ];
    const rows = combinedResults.map((r) => [
      r.student.rollNo,
      r.student.name,
      r.student.fatherName,
      ...r.roundResults.map((rr) => `${rr.totalObtained}/${rr.totalMax}`),
      String(r.totalObtained),
      String(r.totalMax),
      `${r.percentage}%`,
      r.grade,
      r.positionLabel,
      r.displayStatusLabel || r.statusLabel,
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Class_${schoolClass.name}_All_Rounds_Marksheet.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAddStudentSubmit = async () => {
    if (!newRollNo.trim() || !newName.trim() || isLocked) return;
    if (findDuplicateRollStudent(draftStudents, newRollNo)) return;
    setAdding(true);
    try {
      const initialMarks: Record<string, number> = {};
      draftSubjects.forEach((sub) => {
        initialMarks[sub.id] = 0;
      });
      const initialRoundData: Record<string, StudentRoundData> = {};
      draftRounds.forEach((r) => {
        initialRoundData[r.id] = {
          marks: { ...initialMarks },
          absentSubjects: [],
          isOverallAbsent: false,
          totalDays: r.id === activeRound.id ? newTotalDays : 0,
          presentDays: r.id === activeRound.id ? newPresentDays : 0,
          lateDays: r.id === activeRound.id ? newLateDays : 0,
          remarks: '',
        };
      });

      await onAddStudent({
        rollNo: newRollNo.trim(),
        name: newName.trim(),
        fatherName: newFatherName.trim(),
        totalDays: newTotalDays,
        presentDays: newPresentDays,
        lateDays: newLateDays,
        remarks: '',
        marks: initialMarks,
        roundData: initialRoundData,
        absentSubjects: [],
        isOverallAbsent: false,
      });
      setNewRollNo('');
      setNewName('');
      setNewFatherName('');
      setShowAddForm(false);
    } finally {
      setAdding(false);
    }
  };

  const pushUndoSnapshot = useCallback((snapshot: StudentRecord[]) => {
    setUndoStack((prev) => [...prev.slice(-19), snapshot.map((s) => JSON.parse(JSON.stringify(s)))]);
  }, []);

  const handleUndo = useCallback(() => {
    if (isLocked) return;
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      draftStudentsRef.current = last;
      setDraftStudents(last);
      const nextDirty = new Set(last.map((s) => s.id));
      setDirtyIdsSynced(nextDirty);
      scheduleDraftPersist(last, nextDirty);
      scheduleAutoSave(last, nextDirty);
      setSaveMessage('Undone');
      if (saveMessageTimerRef.current) window.clearTimeout(saveMessageTimerRef.current);
      saveMessageTimerRef.current = window.setTimeout(() => {
        setSaveMessage(null);
        saveMessageTimerRef.current = null;
      }, 1800);
      return prev.slice(0, -1);
    });
  }, [isLocked, scheduleAutoSave, scheduleDraftPersist, setDirtyIdsSynced]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo]);

  const handleBulkImportStudents = async (rows: ParsedStudentImport[]) => {
    if (isLocked || rows.length === 0) return;
    const initialMarks: Record<string, number> = {};
    draftSubjects.forEach((sub) => {
      initialMarks[sub.id] = 0;
    });
    const payload = rows.map((row) => {
      const initialRoundData: Record<string, StudentRoundData> = {};
      draftRounds.forEach((r) => {
        initialRoundData[r.id] = {
          marks: { ...initialMarks },
          absentSubjects: [],
          isOverallAbsent: false,
          totalDays: r.id === activeRound.id ? newTotalDays : 0,
          presentDays: 0,
          lateDays: 0,
          remarks: '',
        };
      });
      return {
        rollNo: row.rollNo,
        name: row.name,
        fatherName: row.fatherName,
        totalDays: newTotalDays,
        presentDays: 0,
        lateDays: 0,
        remarks: '',
        marks: { ...initialMarks },
        roundData: initialRoundData,
        absentSubjects: [],
        isOverallAbsent: false,
      };
    });
    await onAddStudentsBatch(payload);
  };

  const handleApplyGraceMarks = (targetSubjectId: string | 'all', delta: number) => {
    if (isLocked || draftStudentsRef.current.length === 0 || delta === 0) return;
    pushUndoSnapshot(draftStudentsRef.current);
    const subjectIds =
      targetSubjectId === 'all' ? draftSubjects.map((s) => s.id) : [targetSubjectId];

    const next = draftStudentsRef.current.map((s) => {
      const entry = getStudentRoundEntry(s, activeRound.id, firstRoundId);
      if (entry.isOverallAbsent) return s;
      const nextMarks = { ...entry.marks };
      subjectIds.forEach((sid) => {
        if (entry.absentSubjects.includes(sid)) return;
        const sub = draftSubjects.find((item) => item.id === sid);
        if (!sub) return;
        const max = getRoundSubjectMax(sub);
        const cur = Number(nextMarks[sid]) || 0;
        nextMarks[sid] = Math.min(max, Math.max(0, cur + delta));
      });
      const updated: StudentRoundData = { ...entry, marks: nextMarks };
      const nextRoundData = { ...(s.roundData || {}), [activeRound.id]: updated };
      return activeRound.id === firstRoundId
        ? { ...s, marks: nextMarks, roundData: nextRoundData }
        : { ...s, roundData: nextRoundData };
    });
    applyStudentEdits(next, next.map((s) => s.id));
  };

  const handleAutoFillRemarks = (style: 'english' | 'urdu') => {
    if (isLocked || activeRoundResults.length === 0) return;
    pushUndoSnapshot(draftStudentsRef.current);
    const resultMap = new Map(activeRoundResults.map((r) => [r.student.id, r]));

    const next = draftStudentsRef.current.map((s) => {
      const res = resultMap.get(s.id);
      if (!res) return s;
      const remark = getAutoRemark(res, style);
      const entry = getStudentRoundEntry(s, activeRound.id, firstRoundId);
      const updated: StudentRoundData = { ...entry, remarks: remark };
      const nextRoundData = { ...(s.roundData || {}), [activeRound.id]: updated };
      return activeRound.id === firstRoundId
        ? { ...s, remarks: remark, roundData: nextRoundData }
        : { ...s, roundData: nextRoundData };
    });
    applyStudentEdits(next, next.map((s) => s.id));
  };

  const handleApplyBulkAttendance = (
    totalDays: number,
    presentDays?: number,
    lateDays?: number
  ) => {
    if (isLocked || draftStudentsRef.current.length === 0) return;
    pushUndoSnapshot(draftStudentsRef.current);
    const next = draftStudentsRef.current.map((s) => {
      const entry = getStudentRoundEntry(s, activeRound.id, firstRoundId);
      const updated: StudentRoundData = {
        ...entry,
        totalDays: Math.min(366, Math.max(0, totalDays)),
        presentDays:
          presentDays !== undefined
            ? Math.min(366, Math.max(0, presentDays))
            : entry.presentDays,
        lateDays:
          lateDays !== undefined ? Math.min(366, Math.max(0, lateDays)) : entry.lateDays,
      };
      const nextRoundData = { ...(s.roundData || {}), [activeRound.id]: updated };
      return activeRound.id === firstRoundId
        ? {
            ...s,
            totalDays: updated.totalDays,
            presentDays: updated.presentDays,
            lateDays: updated.lateDays,
            roundData: nextRoundData,
          }
        : { ...s, roundData: nextRoundData };
    });
    applyStudentEdits(next, next.map((s) => s.id));
  };

  const handleCopyAttendanceFromRound = (sourceRoundId: string) => {
    if (isLocked || draftStudentsRef.current.length === 0 || !sourceRoundId) return;
    pushUndoSnapshot(draftStudentsRef.current);
    const next = draftStudentsRef.current.map((s) => {
      const src = getStudentRoundEntry(s, sourceRoundId, firstRoundId);
      const entry = getStudentRoundEntry(s, activeRound.id, firstRoundId);
      const updated: StudentRoundData = {
        ...entry,
        totalDays: src.totalDays,
        presentDays: src.presentDays,
        lateDays: src.lateDays,
      };
      const nextRoundData = { ...(s.roundData || {}), [activeRound.id]: updated };
      return activeRound.id === firstRoundId
        ? {
            ...s,
            totalDays: updated.totalDays,
            presentDays: updated.presentDays,
            lateDays: updated.lateDays,
            roundData: nextRoundData,
          }
        : { ...s, roundData: nextRoundData };
    });
    applyStudentEdits(next, next.map((s) => s.id));
  };

  const handleClearSubjectMarks = (subjectId: string) => {
    if (isLocked || draftStudentsRef.current.length === 0) return;
    pushUndoSnapshot(draftStudentsRef.current);
    const next = draftStudentsRef.current.map((s) => {
      const entry = getStudentRoundEntry(s, activeRound.id, firstRoundId);
      const nextMarks = { ...entry.marks, [subjectId]: 0 };
      const nextAbs = entry.absentSubjects.filter((id) => id !== subjectId);
      const updated: StudentRoundData = { ...entry, marks: nextMarks, absentSubjects: nextAbs };
      const nextRoundData = { ...(s.roundData || {}), [activeRound.id]: updated };
      return activeRound.id === firstRoundId
        ? { ...s, marks: nextMarks, absentSubjects: nextAbs, roundData: nextRoundData }
        : { ...s, roundData: nextRoundData };
    });
    applyStudentEdits(next, next.map((s) => s.id));
  };

  const handleRenameSubject = (subjectId: string, newName: string) => {
    if (isLocked) return;
    const nextSubjects = draftSubjectsRef.current.map((sub) =>
      sub.id === subjectId ? { ...sub, name: newName.slice(0, 40) } : sub
    );
    draftSubjectsRef.current = nextSubjects;
    setDraftSubjects(nextSubjects);
    subjectsDirtyRef.current = true;
    setSubjectsDirty(true);
    scheduleAutoSave(draftStudentsRef.current, dirtyIdsRef.current, nextSubjects, true, draftRoundsRef.current, roundsDirtyRef.current);
  };

  const handleUpdateSubjectPass = (subjectId: string, passMarks: number) => {
    if (isLocked) return;
    const nextSubjects = draftSubjectsRef.current.map((sub) =>
      sub.id === subjectId
        ? { ...sub, passMarks: Math.min(sub.maxMarks, Math.max(0, passMarks)) }
        : sub
    );
    draftSubjectsRef.current = nextSubjects;
    setDraftSubjects(nextSubjects);
    subjectsDirtyRef.current = true;
    setSubjectsDirty(true);
    scheduleAutoSave(draftStudentsRef.current, dirtyIdsRef.current, nextSubjects, true, draftRoundsRef.current, roundsDirtyRef.current);
  };

  const flushAutoSaveOnBlur = useCallback(() => {
    if (isLockedRef.current) return;
    if (dirtyIdsRef.current.size === 0 && !subjectsDirtyRef.current && !roundsDirtyRef.current) return;
    void commitDirtyChanges(
      draftStudentsRef.current,
      dirtyIdsRef.current,
      draftSubjectsRef.current,
      subjectsDirtyRef.current,
      draftRoundsRef.current,
      roundsDirtyRef.current
    );
  }, [commitDirtyChanges]);

  const handleGridKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIndex: number,
    colIndex: number
  ) => {
    let dRow = 0;
    let dCol = 0;
    const isTextInput = e.currentTarget.type === 'text';

    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      dRow = 1;
    } else if (e.key === 'ArrowUp') {
      dRow = -1;
    } else if (e.key === 'ArrowRight') {
      // On number inputs selectionEnd is null — always jump right immediately!
      if (isTextInput && e.currentTarget.selectionEnd !== null && e.currentTarget.selectionEnd < e.currentTarget.value.length) {
        return;
      }
      dCol = 1;
    } else if (e.key === 'ArrowLeft') {
      if (isTextInput && e.currentTarget.selectionStart !== null && e.currentTarget.selectionStart > 0) {
        return;
      }
      dCol = -1;
    } else {
      return;
    }

    // Prevent number input from stepping up/down or cursor jumping unexpectedly
    e.preventDefault();

    const maxAttempts = 20;
    let nextRow = rowIndex + dRow;
    let nextCol = colIndex + dCol;
    for (let step = 0; step < maxAttempts; step += 1) {
      const candidate = document.querySelector<HTMLInputElement>(
        `input[data-cell="${nextRow}-${nextCol}"]`
      );
      if (!candidate) return;
      if (!candidate.disabled) {
        candidate.focus();
        try {
          candidate.select();
        } catch {
          // Ignore select() errors on unsupported types
        }
        return;
      }
      nextRow += dRow;
      nextCol += dCol;
    }
  };

  const quickViewResult = useMemo(
    () => (quickViewStudentId ? activeRoundResults.find((r) => r.student.id === quickViewStudentId) || null : null),
    [quickViewStudentId, activeRoundResults]
  );

  const quickViewRemarks = useMemo(() => {
    if (!quickViewResult) return '';
    return getStudentRoundEntry(quickViewResult.student, activeRound.id, firstRoundId).remarks || '';
  }, [quickViewResult, activeRound.id, firstRoundId]);

  const totalRoundMax = draftSubjects.reduce((acc, s) => acc + getRoundSubjectMax(s), 0);
  const hasUnsaved = dirtyIds.size > 0 || subjectsDirty || roundsDirty;

  return (
    <div className="marksheet__box">
      {/* Lock Warning Banner */}
      {isLocked && (
        <div className="marksheet__box--2">
          <div className="marksheet__box--3">
            <Lock className="marksheet__icon" />
            <div>
              <p className="marksheet__text">
                Result Band Hai (Marks Entry Locked)
              </p>
              <p className="marksheet__text--2">
                Principal has closed editing for this class. You can view results, topper lists, and print or download A4 PDF cards.
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="marksheet__box--4">
        <div className="marksheet__box--5">
          <p className="marksheet__text--3">Total Students</p>
          <p className="marksheet__text--4 font-mono-num">{classStats.total}</p>
        </div>
        <div className="marksheet__box--5">
          <p className="marksheet__text--3">Pass Percentage</p>
          <p className="marksheet__text--5 font-mono-num">{classStats.passRate}%</p>
        </div>
        <div className="marksheet__box--5">
          <p className="marksheet__text--3">Class Average</p>
          <p className="marksheet__text--6 font-mono-num">{classStats.avgPct}%</p>
        </div>
        <div className="marksheet__box--5">
          <p className="marksheet__text--3">Highest Score</p>
          <p className="marksheet__text--7 font-mono-num">{classStats.highestPct}%</p>
        </div>
        <div className="marksheet__box--6">
          <p className="marksheet__text--3">Pass / Fail / Absent</p>
          <p className="marksheet__text--8 font-mono-num">
            <span className="marksheet__label">{classStats.passCount}P</span>
            <span className="marksheet__label--2">·</span>
            <span className="marksheet__label--3">{classStats.failCount}F</span>
            <span className="marksheet__label--2">·</span>
            <span className="marksheet__label--4">{classStats.absentCount}A</span>
          </p>
        </div>
      </div>

      <div className="marksheet__box--7">
        <div className="marksheet__box--8">
          <span className="marksheet__label--5">Assessment Rounds:</span>
          <div className="marksheet__box--9">
            {draftRounds.map((r) => (
              <div key={r.id} className="marksheet__box--10">
                <button
                  type="button"
                  onClick={() => {
                    setActiveRoundId(r.id);
                    setSheetView('entry');
                  }}
                  className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-3 rs-py-1_5 rs-text-xs rs-font-bold rs-rounded-lg rs-transition-all rs-whitespace-nowrap rs-shrink-0 ${
                    sheetView === 'entry' && activeRound.id === r.id
                      ? 'grad-method1 rs-text-white rs-shadow-sm'
                      : 'rs-text-slate-600 rs-h-text-slate-900'
                  }`}
                >
                  <span>{r.label}</span>
                  <span
                    className={`rs-text-11px rs-font-medium ${
                      sheetView === 'entry' && activeRound.id === r.id
                        ? 'rs-text-white-85'
                        : 'rs-text-slate-500'
                    }`}
                  >
                    ({r.month})
                  </span>
                </button>
                {!isLocked && draftRounds.length > 1 && activeRound.id === r.id && (
                  <button
                    type="button"
                    onClick={() => handleRemoveRound(r.id)}
                    title={`Remove ${r.label}`}
                    className="marksheet__btn"
                  >
                    <X className="marksheet__icon--2" />
                  </button>
                )}
              </div>
            ))}
            {draftRounds.length > 1 && (
              <button
                type="button"
                onClick={() => setSheetView('summary')}
                className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-3 rs-py-1_5 rs-text-xs rs-font-bold rs-rounded-lg rs-transition-all rs-whitespace-nowrap rs-shrink-0 ${
                  sheetView === 'summary'
                    ? 'grad-subusers rs-text-white rs-shadow-sm'
                    : 'rs-text-slate-600 rs-h-text-slate-900'
                }`}
              >
                <Layers className="marksheet__icon--3" />
                All Rounds Total
              </button>
            )}
          </div>

          {!isLocked && draftRounds.length < 12 && (
            <button
              type="button"
              onClick={() => {
                setNewRoundLabel(`Round ${draftRounds.length + 1}`);
                setShowAddRoundForm((v) => !v);
                setShowAddSubjectForm(false);
                setShowAddForm(false);
              }}
              className="marksheet__btn--2 grad-method2"
            >
              <Plus className="marksheet__icon--3" />
              Add Round
            </button>
          )}
        </div>

        {sheetView === 'entry' && (
          <div className="marksheet__box--11">
            <label htmlFor="round-month" className="marksheet__field-label">
              {activeRound.label} Month:
            </label>
            <select
              id="round-month"
              disabled={isLocked}
              value={activeRound.month}
              onChange={(e) => handleChangeActiveRoundMonth(e.target.value)}
              className="marksheet__select"
            >
              {MONTH_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
              {!MONTH_OPTIONS.includes(activeRound.month) && (
                <option value={activeRound.month}>{activeRound.month}</option>
              )}
            </select>
          </div>
        )}
      </div>

      {showAddRoundForm && !isLocked && (
        <div className="marksheet__box--12">
          <div className="marksheet__box--13">
            <h3 className="marksheet__subheading">
              Add New Assessment Round (Round {draftRounds.length + 1})
            </h3>
            <button
              type="button"
              onClick={() => setShowAddRoundForm(false)}
              className="marksheet__btn--3"
            >
              Close
            </button>
          </div>
          <div className="marksheet__box--14">
            <div>
              <label className="marksheet__field-label--2">
                Round Name *
              </label>
              <input
                type="text"
                placeholder={`Round ${draftRounds.length + 1}`}
                value={newRoundLabel}
                onChange={(e) => setNewRoundLabel(e.target.value)}
                className="marksheet__input"
              />
            </div>
            <div>
              <label className="marksheet__field-label--2">
                Month *
              </label>
              <select
                value={newRoundMonth}
                onChange={(e) => setNewRoundMonth(e.target.value)}
                className="marksheet__select--2"
              >
                {MONTH_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleAddRoundSubmit}
              disabled={addingRound}
              className="marksheet__btn--4"
            >
              <Plus className="marksheet__icon--4" />
              {addingRound ? 'Creating...' : 'Create Round'}
            </button>
          </div>
        </div>
      )}

      {/* Class Summary & Modern Editor Toolbar */}
      <div className="marksheet__box--15">
        <div className="marksheet__box--16">
          <div>
            <h2 className="marksheet__heading">
              Class {schoolClass.name} {schoolClass.section ? `· ${schoolClass.section}` : ''}{' '}
              <span className="marksheet__label--6">
                — {sheetView === 'entry' ? `${activeRound.label} (${activeRound.month})` : 'All Rounds Combined'}
              </span>
            </h2>
            <p className="marksheet__text--9">
              {schoolClass.examTitle} · Max {sheetView === 'entry' ? totalRoundMax : `${draftRounds.length} Rounds`} · Showing {filteredResults.length} of {activeResultsList.length}
            </p>
          </div>

          <div className="marksheet__box--8">
            {!isLocked && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setShowToolsPanel((v) => !v);
                    setShowAddSubjectForm(false);
                    setShowAddForm(false);
                    setShowAddRoundForm(false);
                  }}
                  className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-3_5 rs-py-2 rs-text-xs rs-font-bold rs-rounded-xl rs-transition-all rs-whitespace-nowrap rs-shrink-0 ${
                    showToolsPanel
                      ? 'rs-bg-slate-900 rs-text-white rs-shadow-sm'
                      : 'rs-bg-indigo-50 rs-text-3d5af1 rs-h-bg-indigo-100'
                  }`}
                >
                  <Wrench className="marksheet__icon--3" />
                  Result Tools
                </button>
                <button
                  type="button"
                  disabled={undoStack.length === 0}
                  onClick={handleUndo}
                  title="Undo last bulk change (Ctrl+Z)"
                  className="marksheet__btn--5"
                >
                  <Undo2 className="marksheet__icon--3" />
                  Undo
                </button>
              </>
            )}

            {activeResultsList.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="marksheet__btn--6"
                  title="Download Excel / CSV sheet"
                >
                  <FileSpreadsheet className="marksheet__icon--4" />
                  Excel CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    flushLatestDirtySync();
                    onInstantPrintAll();
                  }}
                  className="marksheet__btn--2 grad-saved"
                >
                  <Printer className="marksheet__icon--4" />
                  Print Class (A4)
                </button>
              </>
            )}

            {!isLocked && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddSubjectForm((v) => !v);
                    setShowAddForm(false);
                    setShowAddRoundForm(false);
                  }}
                  disabled={draftSubjects.length >= 15}
                  className="marksheet__btn--7"
                >
                  <Plus className="marksheet__icon--4" />
                  Add Subject
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddForm((v) => !v);
                    setShowAddSubjectForm(false);
                    setShowAddRoundForm(false);
                  }}
                  className="marksheet__btn--2 grad-activities"
                >
                  <UserPlus className="marksheet__icon--4" />
                  Add Student
                </button>
                <button
                  type="button"
                  onClick={() => commitDirtyChanges()}
                  disabled={saving || !hasUnsaved}
                  className={`rs-inline-flex rs-items-center rs-justify-center rs-gap-1_5 rs-min-w-136px rs-px-4 rs-py-2 rs-text-xs rs-font-bold rs-rounded-xl rs-transition-colors rs-whitespace-nowrap rs-shrink-0 rs-tabular-nums ${
                    hasUnsaved
                      ? 'grad-method1 rs-text-white rs-shadow-md rs-h-opacity-95'
                      : 'rs-bg-slate-100 rs-text-slate-500'
                  }`}
                >
                  {saveMessage ? <Check className="marksheet__icon--4" /> : <Save className="marksheet__icon--4" />}
                  {saving
                    ? 'Saving...'
                    : saveMessage
                      ? saveMessage
                      : hasUnsaved
                        ? `Save (${dirtyIds.size + (subjectsDirty ? 1 : 0) + (roundsDirty ? 1 : 0)})`
                        : 'All Saved'}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Search, Filter Tabs, Sort & Density Row */}
        <div className="marksheet__box--17">
          <div className="marksheet__box--8">
            <div className="marksheet__box--18">
              <Search className="marksheet__icon--5" />
              <input
                type="text"
                placeholder="Search name or roll..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="marksheet__input--2"
              />
            </div>

            <div className="marksheet__box--19">
              {(
                [
                  { id: 'all', label: `All (${classStats.total})` },
                  { id: 'pass', label: `Pass (${classStats.passCount})` },
                  { id: 'fail', label: `Fail (${classStats.failCount})` },
                  { id: 'absent', label: `Absent (${classStats.absentCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`rs-px-2_5 rs-py-1 rs-rounded-lg rs-transition-colors rs-whitespace-nowrap rs-shrink-0 ${
                    statusFilter === tab.id
                      ? 'rs-bg-white rs-text-slate-900 rs-shadow-sm'
                      : 'rs-text-slate-600 rs-h-text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="marksheet__box--20">
            <div className="marksheet__box--21">
              <ArrowUpDown className="marksheet__icon--6" />
              <select
                aria-label="Sort students"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="marksheet__select--3"
              >
                <option value="roll">Sort: Roll No</option>
                <option value="pos">Sort: Position</option>
                <option value="pct_desc">Sort: Highest %</option>
                <option value="pct_asc">Sort: Lowest %</option>
                <option value="name">Sort: Name A–Z</option>
              </select>
            </div>

            <div className="marksheet__box--22">
              <button
                type="button"
                onClick={() => setDensity('comfort')}
                className={`rs-px-2_5 rs-py-1 rs-rounded-lg rs-text-11px ${
                  density === 'comfort' ? 'rs-bg-white rs-text-slate-900 rs-shadow-sm' : 'rs-text-slate-600'
                }`}
              >
                Comfort
              </button>
              <button
                type="button"
                onClick={() => setDensity('compact')}
                className={`rs-px-2_5 rs-py-1 rs-rounded-lg rs-text-11px ${
                  density === 'compact' ? 'rs-bg-white rs-text-slate-900 rs-shadow-sm' : 'rs-text-slate-600'
                }`}
              >
                Compact
              </button>
            </div>
          </div>
        </div>
      </div>

      {showToolsPanel && !isLocked && (
        <EditorToolsPanel
          activeTool={activeToolTab}
          onSelectTool={setActiveToolTab}
          onClose={() => setShowToolsPanel(false)}
          schoolClass={effectiveClass}
          activeRound={activeRound}
          rounds={draftRounds}
          subjects={draftSubjects}
          studentCount={draftStudents.length}
          getRoundSubjectMax={getRoundSubjectMax}
          onBulkImportStudents={handleBulkImportStudents}
          onApplyGraceMarks={handleApplyGraceMarks}
          onAutoFillRemarks={handleAutoFillRemarks}
          onApplyBulkAttendance={handleApplyBulkAttendance}
          onCopyAttendanceFromRound={handleCopyAttendanceFromRound}
          onClearSubjectMarks={handleClearSubjectMarks}
          onRenameSubject={handleRenameSubject}
          onUpdateSubjectPass={handleUpdateSubjectPass}
          onUpdateClassMeta={onUpdateClassMeta}
        />
      )}

      {showAddSubjectForm && !isLocked && (
        <div className="marksheet__box--12">
          <div className="marksheet__box--13">
            <h3 className="marksheet__subheading">
              Add Subject to Class {schoolClass.name} ({draftSubjects.length}/15 subjects)
            </h3>
            <button
              type="button"
              onClick={() => setShowAddSubjectForm(false)}
              className="marksheet__btn--3"
            >
              Close
            </button>
          </div>
          <div className="marksheet__box--23">
            <div className="marksheet__box--24">
              <label className="marksheet__field-label--2">
                Subject Name *
              </label>
              <input
                type="text"
                placeholder="e.g. Computer Science"
                value={newSubName}
                onChange={(e) => setNewSubName(e.target.value)}
                className="marksheet__input"
              />
            </div>
            <div>
              <label className="marksheet__field-label--2">
                Total Marks *
              </label>
              <input
                type="number"
                min={1}
                max={500}
                value={newSubMax}
                onChange={(e) => {
                  const val = Math.min(500, Math.max(1, Number(e.target.value) || 1));
                  setNewSubMax(val);
                  const pct = schoolClass.passingPercentage || passingPercentage || 33;
                  setNewSubPass(Math.ceil((val * pct) / 100));
                }}
                className="marksheet__input font-mono-num"
              />
            </div>
            <div className="marksheet__box--25">
              <div className="marksheet__box--26">
                <label className="marksheet__field-label--2">
                  Pass Marks
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={newSubPass}
                  onChange={(e) => setNewSubPass(Number(e.target.value) || 0)}
                  className="marksheet__input font-mono-num"
                />
              </div>
              <button
                type="button"
                onClick={handleAddSubjectSubmit}
                disabled={addingSub || !newSubName.trim() || draftSubjects.length >= 15}
                className="marksheet__btn--8"
              >
                <Plus className="marksheet__icon--4" />
                {addingSub ? 'Adding...' : 'Add'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showAddForm && !isLocked && (
        <div className="marksheet__box--12">
          <div className="marksheet__box--13">
            <h3 className="marksheet__subheading">
              Add New Student to Class {schoolClass.name}
            </h3>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="marksheet__btn--3"
            >
              Close
            </button>
          </div>
          <div className="marksheet__box--27">
            <div>
              <label className="marksheet__field-label--2">Roll No *</label>
              <input
                type="text"
                placeholder="e.g. 102"
                value={newRollNo}
                onChange={(e) => setNewRollNo(e.target.value)}
                className={`rs-w-full rs-px-3 rs-py-2 rs-text-sm font-mono-num rs-border rs-rounded-lg rs-f-outline-none ${
                  newRollDuplicate
                    ? 'rs-border-red-500 rs-bg-red-50 rs-text-red-900 rs-f-border-red-600'
                    : 'rs-border-slate-200 rs-f-border-slate-900'
                }`}
              />
              {newRollDuplicate && (
                <p
                  role="alert"
                  className="marksheet__text--10"
                >
                  <AlertCircle className="marksheet__icon--7" />
                  Roll #{newRollNo.trim()} pehle se mojood hai ({newRollDuplicate.name})
                </p>
              )}
            </div>
            <div className="marksheet__box--28">
              <label className="marksheet__field-label--2">
                Student Name *
              </label>
              <input
                type="text"
                placeholder="Full Name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="marksheet__input"
              />
            </div>
            <div className="marksheet__box--28">
              <label className="marksheet__field-label--2">Father Name</label>
              <input
                type="text"
                placeholder="Father Name"
                value={newFatherName}
                onChange={(e) => setNewFatherName(e.target.value)}
                className="marksheet__input"
              />
            </div>
            <div className="marksheet__box--29">
              <button
                type="button"
                onClick={handleAddStudentSubmit}
                disabled={adding || !newRollNo.trim() || !newName.trim() || Boolean(newRollDuplicate)}
                className="marksheet__btn--9"
              >
                <Plus className="marksheet__icon--4" />
                {adding ? 'Adding...' : 'Add'}
              </button>
            </div>
            <div>
              <label className="marksheet__field-label--2">
                Total Days ({activeRound.month})
              </label>
              <input
                type="number"
                min={0}
                max={366}
                value={newTotalDays}
                onChange={(e) => setNewTotalDays(Number(e.target.value) || 0)}
                className="marksheet__input--3 font-mono-num"
              />
            </div>
            <div>
              <label className="marksheet__field-label--2">Present Days</label>
              <input
                type="number"
                min={0}
                max={366}
                value={newPresentDays}
                onChange={(e) => setNewPresentDays(Number(e.target.value) || 0)}
                className="marksheet__input--3 font-mono-num"
              />
            </div>
            <div>
              <label className="marksheet__field-label--2">Late Coming</label>
              <input
                type="number"
                min={0}
                max={366}
                value={newLateDays}
                onChange={(e) => setNewLateDays(Number(e.target.value) || 0)}
                className="marksheet__input--3 font-mono-num"
              />
            </div>
          </div>
        </div>
      )}

      {/* VIEW 1: ALL ROUNDS SUMMARY TABLE */}
      {sheetView === 'summary' ? (
        <div className="marksheet__box--30">
          <div className="marksheet__box--31">
            <table className="marksheet__table">
              <thead>
                <tr className="marksheet__row">
                  <th className="marksheet__th">Roll #</th>
                  <th className="marksheet__th">Student Name</th>
                  {draftRounds.map((r) => (
                    <th key={r.id} className="marksheet__th--2">
                      <div>{r.label}</div>
                      <div className="marksheet__box--32">{r.month}</div>
                    </th>
                  ))}
                  <th className="marksheet__th--3">Grand Total</th>
                  <th className="marksheet__th--3">%</th>
                  <th className="marksheet__th--2">Grade</th>
                  <th className="marksheet__th--2">Pos</th>
                  <th className="marksheet__th--2">Result</th>
                  <th className="marksheet__th--2">Print / Card</th>
                </tr>
              </thead>
              <tbody className="marksheet__tbody">
                {paginatedResults.map((res) => (
                  <tr key={res.student.id} className="marksheet__row--2">
                    <td className="marksheet__td font-mono-num">
                      {res.student.rollNo}
                    </td>
                    <td className="marksheet__td--2">
                      <div className="marksheet__box--33">{res.student.name}</div>
                      {res.student.fatherName && (
                        <div className="marksheet__box--34">{res.student.fatherName}</div>
                      )}
                    </td>
                    {res.roundResults.map((rr) => (
                      <td key={rr.round.id} className="marksheet__td--3 font-mono-num">
                        <div className="marksheet__box--33">
                          {rr.isOverallAbsent ? 'ABS' : `${rr.totalObtained}/${rr.totalMax}`}
                        </div>
                        <div className="marksheet__box--34">{rr.percentage}%</div>
                      </td>
                    ))}
                    <td className="marksheet__td--4 font-mono-num">
                      {res.totalObtained}/{res.totalMax}
                    </td>
                    <td className="marksheet__td--5 font-mono-num">{res.percentage}%</td>
                    <td className="marksheet__td--6 font-mono-num">{res.grade}</td>
                    <td className="marksheet__td--6 font-mono-num">
                      {res.positionLabel}
                    </td>
                    <td className="marksheet__td--6">
                      <span
                        className={
                          res.statusLabel === 'PASS'
                            ? 'rs-text-emerald-700'
                            : res.statusLabel === 'ABSENT'
                              ? 'rs-text-amber-700'
                              : 'rs-text-red-700'
                        }
                      >
                        {res.displayStatusLabel || res.statusLabel}
                      </span>
                    </td>
                    <td className="marksheet__td--3">
                      <div className="marksheet__box--35">
                        <button
                          type="button"
                          onClick={() => onInstantPrintStudent(res.student.id)}
                          className="marksheet__btn--10"
                        >
                          <Printer className="marksheet__icon--2" />
                          Print
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenStudentCard(res.student.id)}
                          className="marksheet__btn--11"
                        >
                          <FileText className="marksheet__icon--2" />
                          Card
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filteredResults.length > pageSize && (
            <div className="marksheet__box--36">
              <div className="marksheet__box--37">
                <span>
                  Showing <strong className="marksheet__strong font-mono-num">{pageStartIndex + 1}–{Math.min(pageStartIndex + pageSize, filteredResults.length)}</strong> of <strong className="marksheet__strong font-mono-num">{filteredResults.length}</strong> students
                </span>
                <select
                  aria-label="Students per page"
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="marksheet__select--4"
                >
                  <option value={25}>25 / page</option>
                  <option value={50}>50 / page</option>
                  <option value={100}>100 / page</option>
                </select>
              </div>
              <div className="marksheet__box--37">
                <button
                  type="button"
                  aria-label="Previous students page"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="marksheet__btn--12"
                >
                  <ChevronLeft className="marksheet__icon--3" />
                  Prev
                </button>
                <span className="marksheet__label--7 font-mono-num">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  aria-label="Next students page"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="marksheet__btn--12"
                >
                  Next
                  <ChevronRight className="marksheet__icon--3" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* VIEW 2: ACTIVE ROUND SPREADSHEET MARKS ENTRY */
        <div className="marksheet__box--30">
          {duplicateRollLabels.length > 0 && (
            <div
              role="alert"
              className="marksheet__box--38"
            >
              <AlertCircle className="marksheet__icon--8" />
              <span>
                Duplicate Roll Number Warning:{' '}
                {duplicateRollLabels.map((r) => `Roll #${r}`).join(', ')} pehle se mojood hai —
                please alag roll number darj karein taake result aur position sahi calculate hon.
              </span>
            </div>
          )}
          <div className="marksheet__box--39">
            <span className="marksheet__label--8">
              Fast Entry: <kbd className="marksheet__el font-mono-num">↑ ↓ ← →</kbd> Arrow keys &amp; <kbd className="marksheet__el font-mono-num">Enter</kbd> se agle box par jump karein · Auto-Save active
            </span>
            <span className="marksheet__label--9">
              {saving ? (
                <span className="marksheet__label--10">Saving changes...</span>
              ) : dirtyIds.size > 0 ? (
                <span className="marksheet__label--4">
                  {dirtyIds.size} unsaved change{dirtyIds.size > 1 ? 's' : ''} — saving on blur
                </span>
              ) : saveMessage ? (
                <span className="marksheet__label">{saveMessage}</span>
              ) : (
                <span className="marksheet__label--11">Local &amp; sheet synced</span>
              )}
            </span>
          </div>
          {filteredResults.length === 0 ? (
            <div className="marksheet__box--40">
              <AlertCircle className="marksheet__icon--9" />
              <h3 className="marksheet__subheading--2">No Students Yet</h3>
              <p className="marksheet__text--11">
                {searchQuery
                  ? 'No student matches your search filter.'
                  : 'Add your first student to begin entering marks, attendance, and remarks on one sheet.'}
              </p>
              {!isLocked && !searchQuery && (
                <button
                  type="button"
                  onClick={() => setShowAddForm(true)}
                  className="marksheet__btn--13"
                >
                  <UserPlus className="marksheet__icon--4" />
                  Add First Student
                </button>
              )}
            </div>
          ) : (
            <div className="marksheet__box--31">
              <table className="marksheet__table">
                <thead>
                  <tr className="marksheet__row--3">
                    <th className="marksheet__th--4">
                      Roll #
                    </th>
                    <th className="marksheet__th--5">
                      Student & Father Name
                    </th>
                    <th className="marksheet__th--6">
                      Absent All
                    </th>
                    {draftSubjects.map((sub) => {
                      const subMax = getRoundSubjectMax(sub);
                      return (
                        <th
                          key={sub.id}
                          className="marksheet__th--7 rs-group"
                        >
                          <div className="marksheet__box--35">
                            <span
                              className="marksheet__label--12"
                              title={sub.name}
                            >
                              {sub.name}
                            </span>
                            {!isLocked && draftSubjects.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveSubject(sub.id)}
                                title={`Remove ${sub.name}`}
                                className="marksheet__btn--14"
                              >
                                <X className="marksheet__icon--3" />
                              </button>
                            )}
                          </div>
                          <div className="marksheet__box--41">
                            <span>Total:</span>
                            <input
                              type="number"
                              min={1}
                              max={500}
                              disabled={isLocked}
                              value={subMax}
                              onChange={(e) => handleSubjectMaxMarksChange(sub.id, e.target.value)}
                              title={`Edit Total Marks for ${sub.name} in ${activeRound.label}`}
                              className="marksheet__box--42 font-mono-num"
                            />
                          </div>
                        </th>
                      );
                    })}
                    <th className="marksheet__th--8">
                      Attendance (D/P/L)
                    </th>
                    <th className="marksheet__th--9">
                      {activeRound.label} Total
                    </th>
                    <th className="marksheet__th--10">
                      %
                    </th>
                    <th className="marksheet__th--11">
                      Grade
                    </th>
                    <th className="marksheet__th--11">
                      Pos
                    </th>
                    <th className="marksheet__th--12">
                      Result
                    </th>
                    <th className="marksheet__th--13">
                      Remarks ({activeRound.month})
                    </th>
                    <th className="marksheet__th--14">Print / Card</th>
                  </tr>
                </thead>
                <tbody className="marksheet__tbody">
                  {paginatedResults.map((res, rowIndex) => {
                    const s = res.student;
                    const entry = getStudentRoundEntry(s, activeRound.id, firstRoundId);
                    const isDirty = dirtyIds.has(s.id);
                    return (
                      <tr
                        key={s.id}
                        className={`rs-h-bg-slate-50-70 rs-transition-colors ${
                          isDirty ? 'rs-bg-amber-50-30' : ''
                        } ${density === 'compact' ? 'rs-td-py-1 rs-input-py-0_5 rs-select-py-0' : ''}`}
                      >
                        {/* Roll No */}
                        <td className="marksheet__td--7">
                          {(() => {
                            const isDupRoll = duplicateRollKeys.has(normalizeRollKey(s.rollNo));
                            return (
                              <>
                                <input
                                  type="text"
                                  disabled={isLocked}
                                  value={s.rollNo}
                                  onBlur={flushAutoSaveOnBlur}
                                  onChange={(e) =>
                                    updateStudentBioField(s.id, (prev) => ({
                                      ...prev,
                                      rollNo: e.target.value,
                                    }))
                                  }
                                  className={`rs-w-16 rs-px-2 rs-py-1_5 font-mono-num rs-font-semibold rs-border rs-rounded rs-f-outline-none rs-dis-bg-slate-50 ${
                                    isDupRoll
                                      ? 'rs-border-red-500 rs-bg-red-50 rs-text-red-900 rs-f-border-red-600'
                                      : 'rs-text-slate-900 rs-border-slate-200 rs-f-border-slate-900'
                                  }`}
                                />
                                {isDupRoll && (
                                  <p className="marksheet__text--12">
                                    Roll #{s.rollNo.trim()} pehle se mojood hai
                                  </p>
                                )}
                              </>
                            );
                          })()}
                        </td>

                        {/* Name & Father Name */}
                        <td className="marksheet__td--8">
                          <input
                            type="text"
                            disabled={isLocked}
                            value={s.name}
                            onBlur={flushAutoSaveOnBlur}
                            placeholder="Student Name"
                            onChange={(e) =>
                              updateStudentBioField(s.id, (prev) => ({
                                ...prev,
                                name: e.target.value,
                              }))
                            }
                            className="marksheet__box--43"
                          />
                          <input
                            type="text"
                            disabled={isLocked}
                            value={s.fatherName}
                            onBlur={flushAutoSaveOnBlur}
                            placeholder="Father Name"
                            onChange={(e) =>
                              updateStudentBioField(s.id, (prev) => ({
                                ...prev,
                                fatherName: e.target.value,
                              }))
                            }
                            className="marksheet__box--44"
                          />
                        </td>

                        {/* Overall Absent Toggle */}
                        <td className="marksheet__td--9">
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() =>
                              updateStudentRoundData(s.id, (prevEntry) => ({
                                ...prevEntry,
                                isOverallAbsent: !prevEntry.isOverallAbsent,
                              }))
                            }
                            className={`rs-px-2 rs-py-1 rs-text-11px rs-font-semibold rs-rounded rs-border rs-transition-colors ${
                              entry.isOverallAbsent
                                ? 'rs-bg-amber-100 rs-text-amber-900 rs-border-amber-300'
                                : 'rs-bg-white rs-text-slate-500 rs-border-slate-200 rs-h-bg-slate-100'
                            }`}
                          >
                            {entry.isOverallAbsent ? 'ABSENT' : 'Present'}
                          </button>
                        </td>

                        {/* Subject Marks + Per-Subject Absent button */}
                        {draftSubjects.map((sub, subIndex) => {
                          const subMax = getRoundSubjectMax(sub);
                          const isSubAbsent =
                            entry.isOverallAbsent || entry.absentSubjects.includes(sub.id);
                          const detail = res.subjectDetails.find((d) => d.subjectId === sub.id);
                          const markVal = entry.marks[sub.id] ?? 0;
                          return (
                            <td
                              key={sub.id}
                              className="marksheet__td--10"
                            >
                              <div className="marksheet__box--35">
                                <input
                                  type="number"
                                  data-cell={`${rowIndex}-${subIndex}`}
                                  min={0}
                                  max={subMax}
                                  disabled={isLocked || entry.isOverallAbsent}
                                  value={isSubAbsent ? '' : markVal}
                                  placeholder={isSubAbsent ? 'ABS' : '0'}
                                  onKeyDown={(e) => handleGridKeyDown(e, rowIndex, subIndex)}
                                  onBlur={flushAutoSaveOnBlur}
                                  onChange={(e) =>
                                    handleMarkChange(s.id, sub.id, subMax, e.target.value)
                                  }
                                  className={`rs-w-14 rs-px-1_5 rs-py-1_5 rs-text-right font-mono-num rs-rounded rs-border rs-f-outline-none rs-f-border-slate-900 rs-dis-bg-slate-50 ${
                                    isSubAbsent
                                      ? 'rs-bg-amber-50 rs-border-amber-300 rs-text-amber-800 rs-ph-text-amber-700'
                                      : detail && !detail.passed
                                        ? 'rs-border-red-300 rs-text-red-700 rs-bg-red-50-40'
                                        : 'rs-border-slate-200 rs-text-slate-900'
                                  }`}
                                />
                                <button
                                  type="button"
                                  disabled={isLocked || entry.isOverallAbsent}
                                  title="Mark Absent in this subject"
                                  onClick={() => toggleSubjectAbsent(s.id, sub.id)}
                                  className={`rs-w-6 rs-h-7 rs-text-10px rs-font-bold rs-rounded rs-border rs-transition-colors rs-shrink-0 ${
                                    isSubAbsent
                                      ? 'rs-bg-amber-600 rs-text-white rs-border-amber-600'
                                      : 'rs-bg-slate-50 rs-text-slate-500 rs-border-slate-200 rs-h-bg-slate-200'
                                  }`}
                                >
                                  A
                                </button>
                              </div>
                            </td>
                          );
                        })}

                        {/* Attendance (Total / Present / Late) */}
                        <td className="marksheet__td--10">
                          <div className="marksheet__box--35">
                            <input
                              type="number"
                              data-cell={`${rowIndex}-${draftSubjects.length}`}
                              min={0}
                              max={366}
                              disabled={isLocked}
                              title="Total Days"
                              value={entry.totalDays}
                              onKeyDown={(e) =>
                                handleGridKeyDown(e, rowIndex, draftSubjects.length)
                              }
                              onBlur={flushAutoSaveOnBlur}
                              onChange={(e) =>
                                updateStudentRoundData(s.id, (prevEntry) => ({
                                  ...prevEntry,
                                  totalDays: Number(e.target.value) || 0,
                                }))
                              }
                              className="marksheet__box--45 font-mono-num"
                            />
                            <input
                              type="number"
                              data-cell={`${rowIndex}-${draftSubjects.length + 1}`}
                              min={0}
                              max={366}
                              disabled={isLocked}
                              title="Present Days"
                              value={entry.presentDays}
                              onKeyDown={(e) =>
                                handleGridKeyDown(e, rowIndex, draftSubjects.length + 1)
                              }
                              onBlur={flushAutoSaveOnBlur}
                              onChange={(e) =>
                                updateStudentRoundData(s.id, (prevEntry) => ({
                                  ...prevEntry,
                                  presentDays: Number(e.target.value) || 0,
                                }))
                              }
                              className="marksheet__box--45 font-mono-num"
                            />
                            <input
                              type="number"
                              data-cell={`${rowIndex}-${draftSubjects.length + 2}`}
                              min={0}
                              max={366}
                              disabled={isLocked}
                              title="Late Coming"
                              value={entry.lateDays}
                              onKeyDown={(e) =>
                                handleGridKeyDown(e, rowIndex, draftSubjects.length + 2)
                              }
                              onBlur={flushAutoSaveOnBlur}
                              onChange={(e) =>
                                updateStudentRoundData(s.id, (prevEntry) => ({
                                  ...prevEntry,
                                  lateDays: Number(e.target.value) || 0,
                                }))
                              }
                              className="marksheet__box--46 font-mono-num"
                            />
                          </div>
                        </td>

                        {/* Total */}
                        <td className="marksheet__td--11 font-mono-num">
                          {res.totalObtained}/{res.totalMax}
                        </td>

                        {/* Percentage */}
                        <td className="marksheet__td--12 font-mono-num">
                          {res.percentage}%
                        </td>

                        {/* Grade */}
                        <td className="marksheet__td--13 font-mono-num">
                          {res.grade}
                        </td>

                        {/* Position */}
                        <td className="marksheet__td--13 font-mono-num">
                          {res.positionLabel}
                        </td>

                        {/* PASS / FAIL */}
                        <td className="marksheet__td--14">
                          <span
                            className={`rs-font-bold ${
                              res.statusLabel === 'PASS'
                                ? 'rs-text-emerald-700'
                                : res.statusLabel === 'ABSENT'
                                  ? 'rs-text-amber-700'
                                  : 'rs-text-red-700'
                            }`}
                          >
                            {res.displayStatusLabel || res.statusLabel}
                          </span>
                        </td>

                        {/* Teacher Remarks + Quick Preset Picker */}
                        <td className="marksheet__td--15">
                          <input
                            type="text"
                            data-cell={`${rowIndex}-${draftSubjects.length + 3}`}
                            disabled={isLocked}
                            placeholder={`Remarks for ${activeRound.month}...`}
                            value={entry.remarks}
                            onKeyDown={(e) =>
                              handleGridKeyDown(e, rowIndex, draftSubjects.length + 3)
                            }
                            onBlur={flushAutoSaveOnBlur}
                            onChange={(e) =>
                              updateStudentRoundData(s.id, (prevEntry) => ({
                                ...prevEntry,
                                remarks: e.target.value,
                              }))
                            }
                            className="marksheet__box--47"
                          />
                          {!isLocked && (
                            <select
                              value=""
                              onChange={(e) => {
                                if (!e.target.value) return;
                                updateStudentRoundData(s.id, (prevEntry) => ({
                                  ...prevEntry,
                                  remarks: e.target.value,
                                }));
                              }}
                              className="marksheet__box--48"
                            >
                              <option value="">Quick remark preset...</option>
                              {REMARK_PRESETS.map((preset) => (
                                <option key={preset} value={preset}>
                                  {preset}
                                </option>
                              ))}
                            </select>
                          )}
                        </td>

                        {/* Row Actions: Quick View + Instant Print + View Card + Delete */}
                        <td className={`${density === 'compact' ? 'rs-p-1' : 'rs-p-1_5'} rs-text-center rs-align-middle`}>
                          <div className="marksheet__box--35">
                            <button
                              type="button"
                              aria-label={`Quick view for ${s.name}`}
                              onClick={() => setQuickViewStudentId(s.id)}
                              className="marksheet__btn--15"
                              title="Quick Student Summary"
                            >
                              <Eye className="marksheet__icon--3" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Print result card for ${s.name}`}
                              onClick={() => {
                                flushLatestDirtySync();
                                onInstantPrintStudent(s.id);
                              }}
                              className="marksheet__btn--16 grad-method1"
                              title="Print Result Card Immediately"
                            >
                              <Printer className="marksheet__icon--2" />
                              Print
                            </button>
                            <button
                              type="button"
                              aria-label={`Open result card for ${s.name}`}
                              onClick={() => {
                                flushLatestDirtySync();
                                onOpenStudentCard(s.id);
                              }}
                              className="marksheet__btn--17"
                              title="Preview / Download PDF"
                            >
                              <FileText className="marksheet__icon--2" />
                              Card
                            </button>
                            {(!isLocked || isPrincipal) && (
                              <button
                                type="button"
                                aria-label={`Delete student ${s.name}`}
                                onClick={() => onDeleteStudent(s.id)}
                                className="marksheet__btn--18"
                                title="Delete Student"
                              >
                                <Trash2 className="marksheet__icon--3" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="marksheet__row--4">
                    <td className="marksheet__td--16">
                      Totals
                    </td>
                    <td
                      className="marksheet__td--17"
                      colSpan={2}
                    >
                      {activeRound.label} ({activeRound.month}) Avg
                    </td>
                    {draftSubjects.map((sub, idx) => (
                      <td
                        key={sub.id}
                        className="marksheet__td--18 font-mono-num"
                      >
                        <div className="marksheet__strong">Total: {getRoundSubjectMax(sub)}</div>
                        <div className="marksheet__box--49">
                          Avg: {subjectAverages[idx]?.avg ?? 0} · Top:{' '}
                          {subjectAverages[idx]?.highest ?? 0}
                        </div>
                      </td>
                    ))}
                    <td className="marksheet__td--19">
                      —
                    </td>
                    <td className="marksheet__td--20 font-mono-num">
                      Max {totalRoundMax}
                    </td>
                    <td colSpan={6} className="marksheet__td--21">
                      Switch rounds above or click &ldquo;Add Round&rdquo; to enter another month&apos;s marks.
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          {filteredResults.length > pageSize && (
            <div className="marksheet__box--36">
              <div className="marksheet__box--37">
                <span>
                  Showing <strong className="marksheet__strong font-mono-num">{pageStartIndex + 1}–{Math.min(pageStartIndex + pageSize, filteredResults.length)}</strong> of <strong className="marksheet__strong font-mono-num">{filteredResults.length}</strong> students
                </span>
                <select
                  aria-label="Students per page"
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="marksheet__select--4"
                >
                  <option value={25}>25 / page</option>
                  <option value={50}>50 / page</option>
                  <option value={100}>100 / page</option>
                </select>
              </div>
              <div className="marksheet__box--37">
                <button
                  type="button"
                  aria-label="Previous students page"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="marksheet__btn--12"
                >
                  <ChevronLeft className="marksheet__icon--3" />
                  Prev
                </button>
                <span className="marksheet__label--7 font-mono-num">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  aria-label="Next students page"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="marksheet__btn--12"
                >
                  Next
                  <ChevronRight className="marksheet__icon--3" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Quick Student Summary Slide-Over */}
      <QuickStudentDrawer
        schoolClass={effectiveClass}
        result={quickViewResult}
        activeRoundLabel={`${activeRound.label} (${activeRound.month})`}
        activeRoundRemarks={quickViewRemarks}
        onClose={() => setQuickViewStudentId(null)}
        onInstantPrint={onInstantPrintStudent}
        onOpenFullCard={onOpenStudentCard}
        onOpenCertificate={onOpenCertificate}
      />
    </div>
  );
}
