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
} from 'lucide-react';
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
    <div className="space-y-4">
      {/* Lock Warning Banner */}
      {isLocked && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Lock className="w-5 h-5 text-amber-700 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-amber-950">
                Result Band Hai (Marks Entry Locked)
              </p>
              <p className="text-xs text-amber-800">
                Principal has closed editing for this class. You can view results, topper lists, and print or download A4 PDF cards.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Live Class Stats Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="bg-white border border-slate-200/80 rounded-2xl px-4 py-3 shadow-sm">
          <p className="text-[11px] font-semibold text-slate-500">Total Students</p>
          <p className="text-xl font-extrabold font-mono-num text-slate-900 mt-0.5">{classStats.total}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-2xl px-4 py-3 shadow-sm">
          <p className="text-[11px] font-semibold text-slate-500">Pass Percentage</p>
          <p className="text-xl font-extrabold font-mono-num text-emerald-700 mt-0.5">{classStats.passRate}%</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-2xl px-4 py-3 shadow-sm">
          <p className="text-[11px] font-semibold text-slate-500">Class Average</p>
          <p className="text-xl font-extrabold font-mono-num text-[#3d5af1] mt-0.5">{classStats.avgPct}%</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-2xl px-4 py-3 shadow-sm">
          <p className="text-[11px] font-semibold text-slate-500">Highest Score</p>
          <p className="text-xl font-extrabold font-mono-num text-amber-600 mt-0.5">{classStats.highestPct}%</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-2xl px-4 py-3 shadow-sm col-span-2 sm:col-span-1">
          <p className="text-[11px] font-semibold text-slate-500">Pass / Fail / Absent</p>
          <p className="text-sm font-extrabold font-mono-num mt-1.5 flex items-center gap-2">
            <span className="text-emerald-700">{classStats.passCount}P</span>
            <span className="text-slate-300">·</span>
            <span className="text-red-700">{classStats.failCount}F</span>
            <span className="text-slate-300">·</span>
            <span className="text-amber-700">{classStats.absentCount}A</span>
          </p>
        </div>
      </div>

      {/* Rounds & Month Selector Bar */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-700 mr-1">Assessment Rounds:</span>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
            {draftRounds.map((r) => (
              <div key={r.id} className="inline-flex items-center">
                <button
                  type="button"
                  onClick={() => {
                    setActiveRoundId(r.id);
                    setSheetView('entry');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-all whitespace-nowrap shrink-0 ${
                    sheetView === 'entry' && activeRound.id === r.id
                      ? 'grad-method1 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{r.label}</span>
                  <span
                    className={`text-[11px] font-medium ${
                      sheetView === 'entry' && activeRound.id === r.id
                        ? 'text-white/85'
                        : 'text-slate-500'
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
                    className="ml-0.5 p-1 text-slate-400 hover:text-red-700"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
            {draftRounds.length > 1 && (
              <button
                type="button"
                onClick={() => setSheetView('summary')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-all whitespace-nowrap shrink-0 ${
                  sheetView === 'summary'
                    ? 'grad-subusers text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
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
              className="grad-method2 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white rounded-xl shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Round
            </button>
          )}
        </div>

        {sheetView === 'entry' && (
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="round-month" className="font-medium text-slate-600">
              {activeRound.label} Month:
            </label>
            <select
              id="round-month"
              disabled={isLocked}
              value={activeRound.month}
              onChange={(e) => handleChangeActiveRoundMonth(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-slate-900 disabled:bg-slate-100"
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

      {/* Add Round Inline Form */}
      {showAddRoundForm && !isLocked && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-slate-900">
              Add New Assessment Round (Round {draftRounds.length + 1})
            </h3>
            <button
              type="button"
              onClick={() => setShowAddRoundForm(false)}
              className="text-xs text-slate-500 hover:text-slate-900"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Round Name *
              </label>
              <input
                type="text"
                placeholder={`Round ${draftRounds.length + 1}`}
                value={newRoundLabel}
                onChange={(e) => setNewRoundLabel(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Month *
              </label>
              <select
                value={newRoundMonth}
                onChange={(e) => setNewRoundMonth(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-slate-900"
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
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              {addingRound ? 'Creating...' : 'Create Round'}
            </button>
          </div>
        </div>
      )}

      {/* Class Summary & Modern Editor Toolbar */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              Class {schoolClass.name} {schoolClass.section ? `· ${schoolClass.section}` : ''}{' '}
              <span className="text-sm font-semibold text-[#3d5af1]">
                — {sheetView === 'entry' ? `${activeRound.label} (${activeRound.month})` : 'All Rounds Combined'}
              </span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {schoolClass.examTitle} · Max {sheetView === 'entry' ? totalRoundMax : `${draftRounds.length} Rounds`} · Showing {filteredResults.length} of {activeResultsList.length}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl transition-all whitespace-nowrap shrink-0 ${
                    showToolsPanel
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'bg-indigo-50 text-[#3d5af1] hover:bg-indigo-100'
                  }`}
                >
                  <Wrench className="w-3.5 h-3.5" />
                  Result Tools
                </button>
                <button
                  type="button"
                  disabled={undoStack.length === 0}
                  onClick={handleUndo}
                  title="Undo last bulk change (Ctrl+Z)"
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  Undo
                </button>
              </>
            )}

            {activeResultsList.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap shrink-0"
                  title="Download Excel / CSV sheet"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  Excel CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    flushLatestDirtySync();
                    onInstantPrintAll();
                  }}
                  className="grad-saved inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white rounded-xl shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap shrink-0"
                >
                  <Printer className="w-4 h-4" />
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
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-purple-800 bg-purple-50 hover:bg-purple-100 rounded-xl transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  Add Subject
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddForm((v) => !v);
                    setShowAddSubjectForm(false);
                    setShowAddRoundForm(false);
                  }}
                  className="grad-activities inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white rounded-xl shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap shrink-0"
                >
                  <UserPlus className="w-4 h-4" />
                  Add Student
                </button>
                <button
                  type="button"
                  onClick={() => commitDirtyChanges()}
                  disabled={saving || !hasUnsaved}
                  className={`inline-flex items-center justify-center gap-1.5 min-w-[136px] px-4 py-2 text-xs font-bold rounded-xl transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    hasUnsaved
                      ? 'grad-method1 text-white shadow-md hover:opacity-95'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {saveMessage ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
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
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search name or roll..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-xl w-44 sm:w-52 focus:outline-none focus:border-[#3d5af1]"
              />
            </div>

            <div className="inline-flex items-center gap-0.5 p-1 bg-slate-100 rounded-xl text-xs font-bold">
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
                  className={`px-2.5 py-1 rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex items-center gap-1.5 border border-slate-200 rounded-xl px-2.5 py-1.5 bg-slate-50">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" />
              <select
                aria-label="Sort students"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
              >
                <option value="roll">Sort: Roll No</option>
                <option value="pos">Sort: Position</option>
                <option value="pct_desc">Sort: Highest %</option>
                <option value="pct_asc">Sort: Lowest %</option>
                <option value="name">Sort: Name A–Z</option>
              </select>
            </div>

            <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl font-semibold">
              <button
                type="button"
                onClick={() => setDensity('comfort')}
                className={`px-2.5 py-1 rounded-lg text-[11px] ${
                  density === 'comfort' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Comfort
              </button>
              <button
                type="button"
                onClick={() => setDensity('compact')}
                className={`px-2.5 py-1 rounded-lg text-[11px] ${
                  density === 'compact' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Compact
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Expandable Modern Power Tools Panel */}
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

      {/* Quick Add Subject Form */}
      {showAddSubjectForm && !isLocked && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-slate-900">
              Add Subject to Class {schoolClass.name} ({draftSubjects.length}/15 subjects)
            </h3>
            <button
              type="button"
              onClick={() => setShowAddSubjectForm(false)}
              className="text-xs text-slate-500 hover:text-slate-900"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Subject Name *
              </label>
              <input
                type="text"
                placeholder="e.g. Computer Science"
                value={newSubName}
                onChange={(e) => setNewSubName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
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
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
              />
            </div>
            <div className="flex gap-2">
              <div className="flex-1">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Pass Marks
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={newSubPass}
                  onChange={(e) => setNewSubPass(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </div>
              <button
                type="button"
                onClick={handleAddSubjectSubmit}
                disabled={addingSub || !newSubName.trim() || draftSubjects.length >= 15}
                className="self-end inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                {addingSub ? 'Adding...' : 'Add'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Add Student Form */}
      {showAddForm && !isLocked && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-slate-900">
              Add New Student to Class {schoolClass.name}
            </h3>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-xs text-slate-500 hover:text-slate-900"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-6 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Roll No *</label>
              <input
                type="text"
                placeholder="e.g. 102"
                value={newRollNo}
                onChange={(e) => setNewRollNo(e.target.value)}
                className={`w-full px-3 py-2 text-sm font-mono-num border rounded-lg focus:outline-none ${
                  newRollDuplicate
                    ? 'border-red-500 bg-red-50 text-red-900 focus:border-red-600'
                    : 'border-slate-200 focus:border-slate-900'
                }`}
              />
              {newRollDuplicate && (
                <p
                  role="alert"
                  className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1"
                >
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  Roll #{newRollNo.trim()} pehle se mojood hai ({newRollDuplicate.name})
                </p>
              )}
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Student Name *
              </label>
              <input
                type="text"
                placeholder="Full Name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Father Name</label>
              <input
                type="text"
                placeholder="Father Name"
                value={newFatherName}
                onChange={(e) => setNewFatherName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={handleAddStudentSubmit}
                disabled={adding || !newRollNo.trim() || !newName.trim() || Boolean(newRollDuplicate)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                {adding ? 'Adding...' : 'Add'}
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Total Days ({activeRound.month})
              </label>
              <input
                type="number"
                min={0}
                max={366}
                value={newTotalDays}
                onChange={(e) => setNewTotalDays(Number(e.target.value) || 0)}
                className="w-full px-3 py-1.5 text-sm font-mono-num border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Present Days</label>
              <input
                type="number"
                min={0}
                max={366}
                value={newPresentDays}
                onChange={(e) => setNewPresentDays(Number(e.target.value) || 0)}
                className="w-full px-3 py-1.5 text-sm font-mono-num border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Late Coming</label>
              <input
                type="number"
                min={0}
                max={366}
                value={newLateDays}
                onChange={(e) => setNewLateDays(Number(e.target.value) || 0)}
                className="w-full px-3 py-1.5 text-sm font-mono-num border border-slate-200 rounded-lg"
              />
            </div>
          </div>
        </div>
      )}

      {/* VIEW 1: ALL ROUNDS SUMMARY TABLE */}
      {sheetView === 'summary' ? (
        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200 text-slate-700 font-bold">
                  <th className="py-3 px-3">Roll #</th>
                  <th className="py-3 px-3">Student Name</th>
                  {draftRounds.map((r) => (
                    <th key={r.id} className="py-3 px-3 text-center">
                      <div>{r.label}</div>
                      <div className="text-[11px] font-normal text-slate-500">{r.month}</div>
                    </th>
                  ))}
                  <th className="py-3 px-3 text-right">Grand Total</th>
                  <th className="py-3 px-3 text-right">%</th>
                  <th className="py-3 px-3 text-center">Grade</th>
                  <th className="py-3 px-3 text-center">Pos</th>
                  <th className="py-3 px-3 text-center">Result</th>
                  <th className="py-3 px-3 text-center">Print / Card</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {paginatedResults.map((res) => (
                  <tr key={res.student.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono-num font-semibold text-slate-900">
                      {res.student.rollNo}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{res.student.name}</div>
                      {res.student.fatherName && (
                        <div className="text-[11px] text-slate-500">{res.student.fatherName}</div>
                      )}
                    </td>
                    {res.roundResults.map((rr) => (
                      <td key={rr.round.id} className="py-2.5 px-3 text-center font-mono-num">
                        <div className="font-semibold text-slate-900">
                          {rr.isOverallAbsent ? 'ABS' : `${rr.totalObtained}/${rr.totalMax}`}
                        </div>
                        <div className="text-[11px] text-slate-500">{rr.percentage}%</div>
                      </td>
                    ))}
                    <td className="py-2.5 px-3 text-right font-mono-num font-bold text-slate-900">
                      {res.totalObtained}/{res.totalMax}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num">{res.percentage}%</td>
                    <td className="py-2.5 px-3 text-center font-mono-num font-bold">{res.grade}</td>
                    <td className="py-2.5 px-3 text-center font-mono-num font-bold">
                      {res.positionLabel}
                    </td>
                    <td className="py-2.5 px-3 text-center font-bold">
                      <span
                        className={
                          res.statusLabel === 'PASS'
                            ? 'text-emerald-700'
                            : res.statusLabel === 'ABSENT'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }
                      >
                        {res.displayStatusLabel || res.statusLabel}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => onInstantPrintStudent(res.student.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-slate-900 rounded"
                        >
                          <Printer className="w-3 h-3" />
                          Print
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenStudentCard(res.student.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-800 bg-slate-100 rounded"
                        >
                          <FileText className="w-3 h-3" />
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
            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700">
              <div className="flex items-center gap-2">
                <span>
                  Showing <strong className="font-mono-num text-slate-900">{pageStartIndex + 1}–{Math.min(pageStartIndex + pageSize, filteredResults.length)}</strong> of <strong className="font-mono-num text-slate-900">{filteredResults.length}</strong> students
                </span>
                <select
                  aria-label="Students per page"
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="ml-2 px-2 py-1 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-lg"
                >
                  <option value={25}>25 / page</option>
                  <option value={50}>50 / page</option>
                  <option value={100}>100 / page</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Previous students page"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <span className="font-mono-num font-semibold text-slate-800">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  aria-label="Next students page"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* VIEW 2: ACTIVE ROUND SPREADSHEET MARKS ENTRY */
        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
          {duplicateRollLabels.length > 0 && (
            <div
              role="alert"
              className="px-4 py-2.5 bg-red-50 border-b border-red-200 text-xs font-bold text-red-700 flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>
                Duplicate Roll Number Warning:{' '}
                {duplicateRollLabels.map((r) => `Roll #${r}`).join(', ')} pehle se mojood hai —
                please alag roll number darj karein taake result aur position sahi calculate hon.
              </span>
            </div>
          )}
          <div className="min-h-[38px] px-4 py-2 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between gap-3 text-[11px] text-slate-600">
            <span className="font-semibold truncate">
              Fast Entry: <kbd className="px-1.5 py-0.5 rounded bg-white border border-slate-300 font-mono-num text-[10px]">↑ ↓ ← →</kbd> Arrow keys &amp; <kbd className="px-1.5 py-0.5 rounded bg-white border border-slate-300 font-mono-num text-[10px]">Enter</kbd> se agle box par jump karein · Auto-Save active
            </span>
            <span className="h-5 min-w-[190px] shrink-0 flex items-center justify-end whitespace-nowrap font-bold tabular-nums">
              {saving ? (
                <span className="text-[#3d5af1]">Saving changes...</span>
              ) : dirtyIds.size > 0 ? (
                <span className="text-amber-700">
                  {dirtyIds.size} unsaved change{dirtyIds.size > 1 ? 's' : ''} — saving on blur
                </span>
              ) : saveMessage ? (
                <span className="text-emerald-700">{saveMessage}</span>
              ) : (
                <span className="text-slate-400 font-medium">Local &amp; sheet synced</span>
              )}
            </span>
          </div>
          {filteredResults.length === 0 ? (
            <div className="p-12 text-center">
              <AlertCircle className="w-8 h-8 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-semibold text-slate-900 mb-1">No Students Yet</h3>
              <p className="text-sm text-slate-500 mb-4">
                {searchQuery
                  ? 'No student matches your search filter.'
                  : 'Add your first student to begin entering marks, attendance, and remarks on one sheet.'}
              </p>
              {!isLocked && !searchQuery && (
                <button
                  type="button"
                  onClick={() => setShowAddForm(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
                >
                  <UserPlus className="w-4 h-4" />
                  Add First Student
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                    <th className="py-2.5 px-2.5 sticky left-0 bg-slate-50 z-10 border-r border-slate-200 min-w-[72px]">
                      Roll #
                    </th>
                    <th className="py-2.5 px-2.5 sticky left-[72px] bg-slate-50 z-10 border-r border-slate-200 min-w-[165px]">
                      Student & Father Name
                    </th>
                    <th className="py-2.5 px-2 text-center border-r border-slate-200 min-w-[70px]">
                      Absent All
                    </th>
                    {draftSubjects.map((sub) => {
                      const subMax = getRoundSubjectMax(sub);
                      return (
                        <th
                          key={sub.id}
                          className="py-2 px-2 text-center border-r border-slate-200 min-w-[116px] group"
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span
                              className="truncate max-w-[92px] font-bold text-slate-900"
                              title={sub.name}
                            >
                              {sub.name}
                            </span>
                            {!isLocked && draftSubjects.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveSubject(sub.id)}
                                title={`Remove ${sub.name}`}
                                className="opacity-40 group-hover:opacity-100 text-slate-400 hover:text-red-700 transition-opacity"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <div className="mt-1.5 flex items-center justify-center gap-1 text-[11px] font-normal text-slate-600">
                            <span>Total:</span>
                            <input
                              type="number"
                              min={1}
                              max={500}
                              disabled={isLocked}
                              value={subMax}
                              onChange={(e) => handleSubjectMaxMarksChange(sub.id, e.target.value)}
                              title={`Edit Total Marks for ${sub.name} in ${activeRound.label}`}
                              className="w-12 px-1 py-0.5 text-center font-mono-num font-semibold text-slate-900 bg-white border border-slate-300 rounded focus:outline-none focus:border-slate-900 disabled:bg-slate-100"
                            />
                          </div>
                        </th>
                      );
                    })}
                    <th className="py-2.5 px-2 text-center border-r border-slate-200 min-w-[120px]">
                      Attendance (D/P/L)
                    </th>
                    <th className="py-2.5 px-2.5 text-right border-r border-slate-200 min-w-[84px]">
                      {activeRound.label} Total
                    </th>
                    <th className="py-2.5 px-2.5 text-right border-r border-slate-200 min-w-[64px]">
                      %
                    </th>
                    <th className="py-2.5 px-2 text-center border-r border-slate-200 min-w-[54px]">
                      Grade
                    </th>
                    <th className="py-2.5 px-2 text-center border-r border-slate-200 min-w-[54px]">
                      Pos
                    </th>
                    <th className="py-2.5 px-2 text-center border-r border-slate-200 min-w-[74px]">
                      Result
                    </th>
                    <th className="py-2.5 px-2.5 border-r border-slate-200 min-w-[210px]">
                      Remarks ({activeRound.month})
                    </th>
                    <th className="py-2.5 px-2.5 text-center min-w-[150px]">Print / Card</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {paginatedResults.map((res, rowIndex) => {
                    const s = res.student;
                    const entry = getStudentRoundEntry(s, activeRound.id, firstRoundId);
                    const isDirty = dirtyIds.has(s.id);
                    return (
                      <tr
                        key={s.id}
                        className={`hover:bg-slate-50/70 transition-colors ${
                          isDirty ? 'bg-amber-50/30' : ''
                        } ${density === 'compact' ? '[&_td]:py-1 [&_input]:py-0.5 [&_select]:py-0' : ''}`}
                      >
                        {/* Roll No */}
                        <td className="p-1.5 sticky left-0 bg-white z-10 border-r border-slate-200 align-top">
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
                                  className={`w-16 px-2 py-1.5 font-mono-num font-semibold border rounded focus:outline-none disabled:bg-slate-50 ${
                                    isDupRoll
                                      ? 'border-red-500 bg-red-50 text-red-900 focus:border-red-600'
                                      : 'text-slate-900 border-slate-200 focus:border-slate-900'
                                  }`}
                                />
                                {isDupRoll && (
                                  <p className="mt-0.5 text-[9px] font-bold text-red-600 leading-tight whitespace-normal max-w-[82px]">
                                    Roll #{s.rollNo.trim()} pehle se mojood hai
                                  </p>
                                )}
                              </>
                            );
                          })()}
                        </td>

                        {/* Name & Father Name */}
                        <td className="p-1.5 sticky left-[72px] bg-white z-10 border-r border-slate-200 space-y-1 align-top">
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
                            className="w-full px-2 py-1 font-semibold text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-slate-900 disabled:bg-slate-50"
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
                            className="w-full px-2 py-1 text-[11px] text-slate-600 border border-slate-200 rounded focus:outline-none focus:border-slate-900 disabled:bg-slate-50"
                          />
                        </td>

                        {/* Overall Absent Toggle */}
                        <td className="p-1.5 text-center border-r border-slate-200 align-middle">
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() =>
                              updateStudentRoundData(s.id, (prevEntry) => ({
                                ...prevEntry,
                                isOverallAbsent: !prevEntry.isOverallAbsent,
                              }))
                            }
                            className={`px-2 py-1 text-[11px] font-semibold rounded border transition-colors ${
                              entry.isOverallAbsent
                                ? 'bg-amber-100 text-amber-900 border-amber-300'
                                : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-100'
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
                              className="p-1.5 border-r border-slate-200 align-middle"
                            >
                              <div className="flex items-center gap-1 justify-center">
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
                                  className={`w-14 px-1.5 py-1.5 text-right font-mono-num rounded border focus:outline-none focus:border-slate-900 disabled:bg-slate-50 ${
                                    isSubAbsent
                                      ? 'bg-amber-50 border-amber-300 text-amber-800 placeholder:text-amber-700'
                                      : detail && !detail.passed
                                        ? 'border-red-300 text-red-700 bg-red-50/40'
                                        : 'border-slate-200 text-slate-900'
                                  }`}
                                />
                                <button
                                  type="button"
                                  disabled={isLocked || entry.isOverallAbsent}
                                  title="Mark Absent in this subject"
                                  onClick={() => toggleSubjectAbsent(s.id, sub.id)}
                                  className={`w-6 h-7 text-[10px] font-bold rounded border transition-colors shrink-0 ${
                                    isSubAbsent
                                      ? 'bg-amber-600 text-white border-amber-600'
                                      : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-200'
                                  }`}
                                >
                                  A
                                </button>
                              </div>
                            </td>
                          );
                        })}

                        {/* Attendance (Total / Present / Late) */}
                        <td className="p-1.5 border-r border-slate-200 align-middle">
                          <div className="flex items-center gap-1 justify-center">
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
                              className="w-10 px-1 py-1 text-center font-mono-num border border-slate-200 rounded disabled:bg-slate-50"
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
                              className="w-10 px-1 py-1 text-center font-mono-num border border-slate-200 rounded disabled:bg-slate-50"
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
                              className="w-9 px-1 py-1 text-center font-mono-num border border-slate-200 rounded disabled:bg-slate-50"
                            />
                          </div>
                        </td>

                        {/* Total */}
                        <td className="p-2 text-right font-mono-num font-semibold text-slate-900 border-r border-slate-200 align-middle">
                          {res.totalObtained}/{res.totalMax}
                        </td>

                        {/* Percentage */}
                        <td className="p-2 text-right font-mono-num text-slate-800 border-r border-slate-200 align-middle">
                          {res.percentage}%
                        </td>

                        {/* Grade */}
                        <td className="p-2 text-center font-mono-num font-bold text-slate-900 border-r border-slate-200 align-middle">
                          {res.grade}
                        </td>

                        {/* Position */}
                        <td className="p-2 text-center font-mono-num font-bold text-slate-900 border-r border-slate-200 align-middle">
                          {res.positionLabel}
                        </td>

                        {/* PASS / FAIL */}
                        <td className="p-2 text-center border-r border-slate-200 align-middle">
                          <span
                            className={`font-bold ${
                              res.statusLabel === 'PASS'
                                ? 'text-emerald-700'
                                : res.statusLabel === 'ABSENT'
                                  ? 'text-amber-700'
                                  : 'text-red-700'
                            }`}
                          >
                            {res.displayStatusLabel || res.statusLabel}
                          </span>
                        </td>

                        {/* Teacher Remarks + Quick Preset Picker */}
                        <td className="p-1.5 border-r border-slate-200 align-middle space-y-1">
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
                            className="w-full px-2 py-1 text-xs border border-slate-200 rounded focus:outline-none focus:border-slate-900 disabled:bg-slate-50"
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
                              className="w-full px-1.5 py-0.5 text-[10px] text-slate-500 bg-slate-50 border border-slate-200 rounded"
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
                        <td className={`${density === 'compact' ? 'p-1' : 'p-1.5'} text-center align-middle`}>
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              aria-label={`Quick view for ${s.name}`}
                              onClick={() => setQuickViewStudentId(s.id)}
                              className="p-1.5 text-slate-600 bg-slate-100 hover:bg-indigo-50 hover:text-[#3d5af1] rounded-lg transition-colors"
                              title="Quick Student Summary"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Print result card for ${s.name}`}
                              onClick={() => {
                                flushLatestDirtySync();
                                onInstantPrintStudent(s.id);
                              }}
                              className="grad-method1 inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-white rounded-lg shadow-sm hover:opacity-95 transition-opacity"
                              title="Print Result Card Immediately"
                            >
                              <Printer className="w-3 h-3" />
                              Print
                            </button>
                            <button
                              type="button"
                              aria-label={`Open result card for ${s.name}`}
                              onClick={() => {
                                flushLatestDirtySync();
                                onOpenStudentCard(s.id);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                              title="Preview / Download PDF"
                            >
                              <FileText className="w-3 h-3" />
                              Card
                            </button>
                            {(!isLocked || isPrincipal) && (
                              <button
                                type="button"
                                aria-label={`Delete student ${s.name}`}
                                onClick={() => onDeleteStudent(s.id)}
                                className="p-1 text-slate-400 hover:text-red-700 rounded transition-colors"
                                title="Delete Student"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {/* Bottom Totals & Class Average Row */}
                <tfoot>
                  <tr className="bg-slate-50 border-t-2 border-slate-300 text-[11px] font-semibold text-slate-700">
                    <td className="py-2.5 px-2.5 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                      Totals
                    </td>
                    <td
                      className="py-2.5 px-2.5 sticky left-[72px] bg-slate-50 z-10 border-r border-slate-200"
                      colSpan={2}
                    >
                      {activeRound.label} ({activeRound.month}) Avg
                    </td>
                    {draftSubjects.map((sub, idx) => (
                      <td
                        key={sub.id}
                        className="py-2 px-2 text-center border-r border-slate-200 font-mono-num"
                      >
                        <div className="text-slate-900">Total: {getRoundSubjectMax(sub)}</div>
                        <div className="text-[10px] font-normal text-slate-500">
                          Avg: {subjectAverages[idx]?.avg ?? 0} · Top:{' '}
                          {subjectAverages[idx]?.highest ?? 0}
                        </div>
                      </td>
                    ))}
                    <td className="py-2 px-2 text-center border-r border-slate-200 text-slate-500">
                      —
                    </td>
                    <td className="py-2 px-2.5 text-right border-r border-slate-200 font-mono-num text-slate-900">
                      Max {totalRoundMax}
                    </td>
                    <td colSpan={6} className="py-2 px-3 text-slate-500 font-normal">
                      Switch rounds above or click &ldquo;Add Round&rdquo; to enter another month&apos;s marks.
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          {filteredResults.length > pageSize && (
            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700">
              <div className="flex items-center gap-2">
                <span>
                  Showing <strong className="font-mono-num text-slate-900">{pageStartIndex + 1}–{Math.min(pageStartIndex + pageSize, filteredResults.length)}</strong> of <strong className="font-mono-num text-slate-900">{filteredResults.length}</strong> students
                </span>
                <select
                  aria-label="Students per page"
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="ml-2 px-2 py-1 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-lg"
                >
                  <option value={25}>25 / page</option>
                  <option value={50}>50 / page</option>
                  <option value={100}>100 / page</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Previous students page"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <span className="font-mono-num font-semibold text-slate-800">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  aria-label="Next students page"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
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
