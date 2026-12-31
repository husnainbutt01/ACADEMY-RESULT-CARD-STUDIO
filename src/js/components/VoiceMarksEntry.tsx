import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SchoolClass, StudentRecord } from '../types/school';
import { getClassRounds } from '../utils/calculations';
import {
  getEffectiveSubjectMaxForRound,
  parseVoiceTranscript,
  revalidateAllVoiceRows,
  type ParsedVoiceRow,
  type UnmatchedVoiceSegment,
  type VoiceSessionContext,
} from '../utils/voiceMarksParser';

// Minimal TypeScript definitions for the native Web Speech API (zero external packages)
interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
}
interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}
interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export interface VoiceMarksApplyEntry {
  studentId: string;
  subjectId: string;
  obtainedMarks: number;
  totalMarks: number;
  isAbsent: boolean;
}

export interface VoiceMarksApplyPayload {
  classId: string;
  roundId: string;
  entries: VoiceMarksApplyEntry[];
  syncMaxMarksBySubject: Record<string, number>;
}

interface VoiceMarksEntryProps {
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  activeClassId: string | null;
  isPrincipal: boolean;
  onBackToDashboard: () => void;
  onApplyVoiceMarks: (payload: VoiceMarksApplyPayload) => Promise<void>;
  onOpenMarksheet: (classId: string) => void;
  onOpenSavedResults: (classId: string) => void;
}

type VoiceLangCode = 'en-PK' | 'en-US' | 'ur-PK';

const LANG_OPTIONS: Array<{ code: VoiceLangCode; label: string }> = [
  { code: 'en-PK', label: 'English (Pakistan)' },
  { code: 'en-US', label: 'English (US Fallback)' },
  { code: 'ur-PK', label: 'Urdu (Pakistan)' },
];

export function VoiceMarksEntry({
  classes,
  studentsByClass,
  activeClassId,
  onBackToDashboard,
  onApplyVoiceMarks,
  onOpenMarksheet,
  onOpenSavedResults,
}: VoiceMarksEntryProps) {
  const initialClassId =
    (activeClassId && classes.some((c) => c.id === activeClassId) ? activeClassId : classes[0]?.id) ||
    '';

  const initialClass = classes.find((c) => c.id === initialClassId) || null;
  const initialRounds = initialClass ? getClassRounds(initialClass) : [];
  const initialRoundId = initialRounds[initialRounds.length - 1]?.id || 'round_1';
  const initialSubjectId = initialClass?.subjects[0]?.id || '';
  const initialMax = getEffectiveSubjectMaxForRound(
    initialClass,
    initialRounds[initialRounds.length - 1] || null,
    initialSubjectId
  );

  const [selectedClassId, setSelectedClassId] = useState<string>(initialClassId);
  const [selectedRoundId, setSelectedRoundId] = useState<string>(initialRoundId);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(initialSubjectId);
  const [defaultTotal, setDefaultTotal] = useState<string>(initialMax ? String(initialMax) : '30');
  const [lang, setLang] = useState<VoiceLangCode>('en-PK');
  const [syncSpokenMax, setSyncSpokenMax] = useState<boolean>(true);

  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [micPermission, setMicPermission] = useState<'unknown' | 'prompt' | 'granted' | 'denied'>(() => {
    try {
      return localStorage.getItem('rs_voice_mic_granted_v1') === '1' ? 'granted' : 'unknown';
    } catch {
      return 'unknown';
    }
  });
  const [requestingMic, setRequestingMic] = useState<boolean>(false);
  const [finalTranscript, setFinalTranscript] = useState<string>('');
  const [interimTranscript, setInterimTranscript] = useState<string>('');
  const [speechError, setSpeechError] = useState<string>('');
  const [fallbackNotice, setFallbackNotice] = useState<string>('');

  const [parsedRows, setParsedRows] = useState<ParsedVoiceRow[]>([]);
  const [unmatchedSegments, setUnmatchedSegments] = useState<UnmatchedVoiceSegment[]>([]);
  const [parseTimeMs, setParseTimeMs] = useState<number | null>(null);
  const [contextBanner, setContextBanner] = useState<string>('');

  const [saving, setSaving] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string>('');
  const [saveSuccess, setSaveSuccess] = useState<{ count: number; classId: string; roundLabel: string } | null>(
    null
  );
  const [assignPickerMap, setAssignPickerMap] = useState<Record<string, string>>({});

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const keepListeningRef = useRef<boolean>(false);
  const fallbackAttemptedRef = useRef<boolean>(false);
  const micGrantedRef = useRef<boolean>(micPermission === 'granted');
  const finalTextRef = useRef<string>('');
  const parseTimerRef = useRef<number | null>(null);

  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);

  useEffect(() => {
    micGrantedRef.current = micPermission === 'granted';
  }, [micPermission]);

  // Sync live browser microphone permission state (so popup is only requested once)
  useEffect(() => {
    let active = true;
    let statusObj: PermissionStatus | null = null;
    const handlePermChange = () => {
      if (!active || !statusObj) return;
      const st = statusObj.state;
      setMicPermission(st);
      if (st === 'granted') {
        micGrantedRef.current = true;
        setSpeechError('');
        try {
          localStorage.setItem('rs_voice_mic_granted_v1', '1');
        } catch {
          // ignore storage errors
        }
      } else {
        micGrantedRef.current = false;
        if (st === 'denied') {
          try {
            localStorage.removeItem('rs_voice_mic_granted_v1');
          } catch {
            // ignore
          }
        }
      }
    };

    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((status) => {
          if (!active) return;
          statusObj = status;
          handlePermChange();
          status.onchange = handlePermChange;
        })
        .catch(() => {
          // Browser doesn't support querying microphone permission
        });
    }

    return () => {
      active = false;
      if (statusObj) statusObj.onchange = null;
    };
  }, []);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) || null,
    [classes, selectedClassId]
  );

  const classRounds = useMemo(
    () => (selectedClass ? getClassRounds(selectedClass) : []),
    [selectedClass]
  );

  const selectedRound = useMemo(
    () => classRounds.find((r) => r.id === selectedRoundId) || classRounds[classRounds.length - 1] || null,
    [classRounds, selectedRoundId]
  );

  const activeStudents = useMemo(
    () => (selectedClassId ? studentsByClass[selectedClassId] || [] : []),
    [selectedClassId, studentsByClass]
  );

  const classSubjects = selectedClass?.subjects || [];

  const getCurrentContext = useCallback((): VoiceSessionContext => {
    const parsedDefTotal = Number(defaultTotal);
    return {
      classId: selectedClassId || null,
      roundId: selectedRound?.id || null,
      subjectId: selectedSubjectId || null,
      defaultTotalMarks: Number.isFinite(parsedDefTotal) && parsedDefTotal > 0 ? parsedDefTotal : null,
    };
  }, [selectedClassId, selectedRound?.id, selectedSubjectId, defaultTotal]);

  const runLocalParse = useCallback(
    (rawText: string, overrideCtx?: VoiceSessionContext) => {
      const text = rawText.trim();
      if (!text) {
        setParsedRows([]);
        setUnmatchedSegments([]);
        setParseTimeMs(null);
        setContextBanner('');
        return;
      }

      const result = parseVoiceTranscript({
        transcript: text,
        classes,
        studentsByClass,
        currentContext: overrideCtx || getCurrentContext(),
      });

      setParsedRows(result.rows);
      setUnmatchedSegments(result.unmatchedSegments);
      setParseTimeMs(result.parseTimeMs);

      const notes: string[] = [];
      if (result.contextChanged.classChanged && result.detectedContext.classId) {
        setSelectedClassId(result.detectedContext.classId);
        if (result.detectedContext.roundId) {
          setSelectedRoundId(result.detectedContext.roundId);
        }
        const matchedCls = classes.find((c) => c.id === result.detectedContext.classId);
        if (matchedCls) {
          notes.push(`Class ${matchedCls.name}${matchedCls.section ? ` (${matchedCls.section})` : ''}`);
        }
      }
      if (result.contextChanged.subjectChanged && result.detectedContext.subjectId) {
        setSelectedSubjectId(result.detectedContext.subjectId);
        const clsForSub =
          classes.find((c) => c.id === result.detectedContext.classId) || selectedClass;
        const matchedSub = clsForSub?.subjects.find((s) => s.id === result.detectedContext.subjectId);
        if (matchedSub) notes.push(matchedSub.name);
      }
      if (result.contextChanged.totalChanged && result.detectedContext.defaultTotalMarks) {
        setDefaultTotal(String(result.detectedContext.defaultTotalMarks));
        notes.push(`Total ${result.detectedContext.defaultTotalMarks}`);
      }
      if (notes.length > 0) {
        setContextBanner(`Context carried over: ${notes.join(' · ')}`);
      }
    },
    [classes, studentsByClass, getCurrentContext, selectedClass]
  );

  const scheduleParse = useCallback(
    (text: string) => {
      if (parseTimerRef.current !== null) {
        window.clearTimeout(parseTimerRef.current);
      }
      parseTimerRef.current = window.setTimeout(() => {
        runLocalParse(text);
      }, 60);
    },
    [runLocalParse]
  );

  useEffect(() => {
    finalTextRef.current = finalTranscript;
  }, [finalTranscript]);

  // Keep selected round & subject aligned when class changes manually
  const handleClassChange = (nextClassId: string) => {
    setSelectedClassId(nextClassId);
    setSaveSuccess(null);
    const cls = classes.find((c) => c.id === nextClassId);
    if (!cls) return;
    const rounds = getClassRounds(cls);
    const latestRound = rounds[rounds.length - 1] || null;
    setSelectedRoundId(latestRound?.id || 'round_1');
    const firstSub = cls.subjects[0] || null;
    setSelectedSubjectId(firstSub?.id || '');
    const maxVal = getEffectiveSubjectMaxForRound(cls, latestRound, firstSub?.id);
    if (maxVal) setDefaultTotal(String(maxVal));

    if (finalTextRef.current.trim()) {
      runLocalParse(finalTextRef.current, {
        classId: nextClassId,
        roundId: latestRound?.id || null,
        subjectId: firstSub?.id || null,
        defaultTotalMarks: maxVal || (Number(defaultTotal) > 0 ? Number(defaultTotal) : null),
      });
    }
  };

  const handleSubjectChange = (nextSubjectId: string) => {
    setSelectedSubjectId(nextSubjectId);
    const maxVal = getEffectiveSubjectMaxForRound(selectedClass, selectedRound, nextSubjectId);
    if (maxVal) setDefaultTotal(String(maxVal));
  };

  // Stop speech cleanly on unmount
  useEffect(() => {
    return () => {
      keepListeningRef.current = false;
      if (parseTimerRef.current !== null) {
        window.clearTimeout(parseTimerRef.current);
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const stopRecording = useCallback(() => {
    keepListeningRef.current = false;
    setIsRecording(false);
    setInterimTranscript('');
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
    }
  }, []);

  const startRecognitionWithLang = useCallback(
    (targetLang: VoiceLangCode) => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        setSpeechError(
          'Your browser does not support built-in Web Speech Recognition. Please use Google Chrome / Edge, or type/paste phrases in the transcript box below.'
        );
        return;
      }

      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
      }

      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = targetLang;

      rec.onstart = () => {
        setIsRecording(true);
        setSpeechError('');
      };

      rec.onresult = (event: SpeechRecognitionEventLike) => {
        let addedFinal = '';
        let liveInterim = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript || '';
          if (res.isFinal) {
            addedFinal += (addedFinal ? ' ' : '') + text.trim();
          } else {
            liveInterim += (liveInterim ? ' ' : '') + text.trim();
          }
        }

        if (addedFinal) {
          const merged = finalTextRef.current
            ? `${finalTextRef.current.trim()}, ${addedFinal}`
            : addedFinal;
          finalTextRef.current = merged;
          setFinalTranscript(merged);
          setSaveSuccess(null);
          scheduleParse(merged);
        }
        setInterimTranscript(liveInterim);
      };

      rec.onerror = (event: SpeechRecognitionErrorEventLike) => {
        const err = event.error;
        if (err === 'no-speech') {
          return;
        }
        if (err === 'aborted') {
          return;
        }
        if ((err === 'language-not-supported' || err === 'service-not-allowed') && !fallbackAttemptedRef.current) {
          fallbackAttemptedRef.current = true;
          const fallbackLang: VoiceLangCode = targetLang === 'en-PK' ? 'en-US' : 'en-PK';
          setLang(fallbackLang);
          setFallbackNotice(`Switched accent automatically to ${fallbackLang} for browser compatibility.`);
          startRecognitionWithLang(fallbackLang);
          return;
        }
        if (err === 'not-allowed' || err === 'permission-denied') {
          const inIframe = (() => {
            try {
              return window.self !== window.top;
            } catch {
              return true;
            }
          })();
          setMicPermission('denied');
          micGrantedRef.current = false;
          try {
            localStorage.removeItem('rs_voice_mic_granted_v1');
          } catch {
            // ignore
          }
          setSpeechError(
            inIframe
              ? 'Microphone is blocked by this embedded preview frame. Open your live site URL directly in Google Chrome and tap Mic once — Chrome will show the Allow popup and remember it.'
              : 'Microphone permission is blocked in Chrome. Click the tune/lock icon in the address bar → Microphone → Allow, then tap Mic again.'
          );
          keepListeningRef.current = false;
          setIsRecording(false);
          return;
        }
        setSpeechError(`Voice recognition paused (${err}). You can resume speaking or edit the transcript manually.`);
      };

      rec.onend = () => {
        setInterimTranscript('');
        if (keepListeningRef.current) {
          // Auto-restart seamlessly during continuous dictation sessions
          try {
            rec.start();
          } catch {
            setIsRecording(false);
            keepListeningRef.current = false;
          }
        } else {
          setIsRecording(false);
        }
      };

      recognitionRef.current = rec;
      try {
        rec.start();
      } catch (err) {
        setSpeechError(
          err instanceof Error ? err.message : 'Unable to start microphone. Please try again.'
        );
        setIsRecording(false);
        keepListeningRef.current = false;
      }
    },
    [scheduleParse]
  );

  const ensureOneTimeMicPermission = useCallback(async (): Promise<boolean> => {
    if (micGrantedRef.current) {
      return true;
    }

    // Check current browser permission state first
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      try {
        const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        if (status.state === 'granted') {
          setMicPermission('granted');
          micGrantedRef.current = true;
          try {
            localStorage.setItem('rs_voice_mic_granted_v1', '1');
          } catch {
            // ignore
          }
          return true;
        }
      } catch {
        // Proceed to getUserMedia prompt below
      }
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      // Fall back to direct SpeechRecognition prompt on older browsers
      return true;
    }

    setRequestingMic(true);
    setSpeechError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Release the probe stream immediately so SpeechRecognition gets exclusive mic access
      stream.getTracks().forEach((track) => track.stop());
      setMicPermission('granted');
      micGrantedRef.current = true;
      try {
        localStorage.setItem('rs_voice_mic_granted_v1', '1');
      } catch {
        // ignore
      }
      return true;
    } catch (err) {
      const errName = err instanceof Error ? err.name : '';
      const inIframe = (() => {
        try {
          return window.self !== window.top;
        } catch {
          return true;
        }
      })();
      if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setSpeechError('No microphone device found. Connect a microphone or headset and tap Mic again.');
        return false;
      }
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError' || errName === 'SecurityError') {
        setMicPermission('denied');
        micGrantedRef.current = false;
        try {
          localStorage.removeItem('rs_voice_mic_granted_v1');
        } catch {
          // ignore
        }
        setSpeechError(
          inIframe
            ? 'Embedded preview blocked the microphone popup. Open the live site directly in Google Chrome and tap Mic — Chrome will ask "Allow Microphone" once and save it permanently.'
            : 'Microphone access is blocked. Click the tune/lock icon on the left side of the Chrome address bar → turn Microphone ON (Allow), then tap Mic again.'
        );
        return false;
      }
      // For any other unexpected probe error, still let SpeechRecognition try natively
      return true;
    } finally {
      setRequestingMic(false);
    }
  }, []);

  const handleToggleRecording = () => {
    setSaveError('');
    setSaveSuccess(null);
    if (isRecording) {
      stopRecording();
      return;
    }
    if (requestingMic) return;

    fallbackAttemptedRef.current = false;
    setFallbackNotice('');

    void (async () => {
      const allowed = await ensureOneTimeMicPermission();
      if (!allowed) return;
      keepListeningRef.current = true;
      startRecognitionWithLang(lang);
    })();
  };

  const handleClearAll = () => {
    stopRecording();
    finalTextRef.current = '';
    setFinalTranscript('');
    setInterimTranscript('');
    setParsedRows([]);
    setUnmatchedSegments([]);
    setParseTimeMs(null);
    setContextBanner('');
    setSpeechError('');
    setSaveError('');
    setSaveSuccess(null);
  };

  const handleManualTranscriptChange = (val: string) => {
    finalTextRef.current = val;
    setFinalTranscript(val);
    setSaveSuccess(null);
    scheduleParse(val);
  };

  const handleInsertSample = (mode: 'single' | 'multi' | 'urdu') => {
    const s1 = activeStudents[0]?.name || 'Husnain Butt';
    const s2 = activeStudents[1]?.name || 'Ali Raza';
    const s3 = activeStudents[2]?.name || 'Zoya Khan';
    const subName =
      classSubjects.find((s) => s.id === selectedSubjectId)?.name ||
      classSubjects[0]?.name ||
      'Physics';
    const clsName = selectedClass?.name || '10th';

    let sample = '';
    if (mode === 'single') {
      sample = `Class ${clsName} ${s1} ${subName} total 30 mein se 25`;
    } else if (mode === 'multi') {
      sample = `${s1} 25 out of 30, ${s2} 28 out of 30, ${s3} 20 out of 30 in ${subName}`;
    } else {
      sample = `${s1} pachees out of tees, ${s2} ${subName} 30 mein se...`;
    }
    finalTextRef.current = sample;
    setFinalTranscript(sample);
    setSaveSuccess(null);
    runLocalParse(sample);
  };

  // ---------- Inline Row Editors (Instant Re-Validation) ----------

  const updateRow = (rowId: string, updater: (prev: ParsedVoiceRow) => ParsedVoiceRow) => {
    setSaveError('');
    setSaveSuccess(null);
    setParsedRows((prev) =>
      revalidateAllVoiceRows(prev.map((row) => (row.rowId === rowId ? updater(row) : row)))
    );
  };

  const handleRowStudentChange = (rowId: string, studentId: string) => {
    const stu = activeStudents.find((s) => s.id === studentId);
    updateRow(rowId, (row) => ({
      ...row,
      studentId: stu ? stu.id : null,
      matchedName: stu ? stu.name : '',
      matchedRollNo: stu ? stu.rollNo : '',
      confidence: stu ? 1 : 0, // Manually confirmed by teacher -> clears low-confidence warning!
    }));
  };

  const handleRowSubjectChange = (rowId: string, subjectId: string) => {
    const sub = classSubjects.find((s) => s.id === subjectId);
    const maxVal = getEffectiveSubjectMaxForRound(selectedClass, selectedRound, subjectId);
    updateRow(rowId, (row) => ({
      ...row,
      subjectId: sub ? sub.id : null,
      subjectName: sub ? sub.name : '',
      totalMarks: row.totalMarks ?? maxVal ?? null,
    }));
  };

  const handleRowDelete = (rowId: string) => {
    setParsedRows((prev) => revalidateAllVoiceRows(prev.filter((r) => r.rowId !== rowId)));
  };

  const handleAddBlankRow = () => {
    const defaultStu = activeStudents[0] || null;
    const defaultSub =
      classSubjects.find((s) => s.id === selectedSubjectId) || classSubjects[0] || null;
    const defMax =
      Number(defaultTotal) > 0
        ? Number(defaultTotal)
        : getEffectiveSubjectMaxForRound(selectedClass, selectedRound, defaultSub?.id);
    const newRow: ParsedVoiceRow = {
      rowId: `vrow_manual_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      rawText: 'Manual entry',
      spokenName: defaultStu?.name || '',
      studentId: null,
      matchedName: '',
      matchedRollNo: '',
      confidence: 1,
      candidates: [],
      subjectId: defaultSub?.id || null,
      subjectName: defaultSub?.name || '',
      obtainedMarks: null,
      totalMarks: defMax || 30,
      isAbsent: false,
      status: 'warning',
      issues: ['missing_student', 'missing_obtained'],
      warningMessage: 'Double Check: Select a student · Obtained marks missing',
    };
    setParsedRows((prev) => revalidateAllVoiceRows([...prev, newRow]));
  };

  const handleAssignUnmatched = (seg: UnmatchedVoiceSegment) => {
    const targetStuId = assignPickerMap[seg.id];
    const stu = activeStudents.find((s) => s.id === targetStuId);
    if (!stu) return;
    const subId = seg.detectedSubjectId || selectedSubjectId || classSubjects[0]?.id || null;
    const sub = classSubjects.find((s) => s.id === subId) || null;
    const fallbackMax =
      seg.detectedTotal ??
      (Number(defaultTotal) > 0 ? Number(defaultTotal) : null) ??
      getEffectiveSubjectMaxForRound(selectedClass, selectedRound, subId);

    const assignedRow: ParsedVoiceRow = {
      rowId: `vrow_assign_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      rawText: seg.rawText,
      spokenName: seg.rawText,
      studentId: stu.id,
      matchedName: stu.name,
      matchedRollNo: stu.rollNo,
      confidence: 1,
      candidates: [],
      subjectId: sub?.id || null,
      subjectName: sub?.name || '',
      obtainedMarks: seg.detectedObtained,
      totalMarks: fallbackMax,
      isAbsent: false,
      status: 'ok',
      issues: [],
      warningMessage: '',
    };

    setParsedRows((prev) => revalidateAllVoiceRows([...prev, assignedRow]));
    setUnmatchedSegments((prev) => prev.filter((u) => u.id !== seg.id));
  };

  const handleDismissUnmatched = (id: string) => {
    setUnmatchedSegments((prev) => prev.filter((u) => u.id !== id));
  };

  // ---------- Stats & Save Readiness ----------

  const stats = useMemo(() => {
    let ready = 0;
    let warning = 0;
    let error = 0;
    for (const r of parsedRows) {
      if (r.status === 'ok') ready++;
      else if (r.status === 'warning') warning++;
      else error++;
    }
    const applicableRows = parsedRows.filter(
      (r) =>
        Boolean(r.studentId) &&
        Boolean(r.subjectId) &&
        (r.isAbsent ||
          (r.obtainedMarks !== null &&
            r.totalMarks !== null &&
            r.totalMarks > 0 &&
            r.obtainedMarks >= 0 &&
            r.obtainedMarks <= r.totalMarks))
    );
    return { ready, warning, error, applicableCount: applicableRows.length, applicableRows };
  }, [parsedRows]);

  const maxDiffSubjects = useMemo(() => {
    if (!selectedClass) return [];
    const diffs = new Map<string, { subjectName: string; currentMax: number; spokenMax: number }>();
    for (const r of stats.applicableRows) {
      if (!r.subjectId || !r.totalMarks || r.totalMarks <= 0) continue;
      const curMax = getEffectiveSubjectMaxForRound(selectedClass, selectedRound, r.subjectId) ?? 0;
      if (curMax !== r.totalMarks) {
        diffs.set(r.subjectId, {
          subjectName: r.subjectName || 'Subject',
          currentMax: curMax,
          spokenMax: r.totalMarks,
        });
      }
    }
    return Array.from(diffs.entries()).map(([subjectId, d]) => ({ subjectId, ...d }));
  }, [selectedClass, selectedRound, stats.applicableRows]);

  const handleConfirmApply = async () => {
    if (!selectedClass || !selectedRound) {
      setSaveError('Please select a class and exam round first.');
      return;
    }
    if (stats.applicableRows.length === 0) {
      setSaveError('No valid rows ready to save. Please resolve incomplete or error rows first.');
      return;
    }
    if (selectedClass.resultsLocked) {
      setSaveError('This class is currently locked. Unlock it from the Principal panel or Marksheet before saving.');
      return;
    }

    setSaving(true);
    setSaveError('');
    setSaveSuccess(null);

    const syncMaxMarksBySubject: Record<string, number> = {};
    if (syncSpokenMax) {
      for (const d of maxDiffSubjects) {
        syncMaxMarksBySubject[d.subjectId] = d.spokenMax;
      }
    }

    try {
      await onApplyVoiceMarks({
        classId: selectedClass.id,
        roundId: selectedRound.id,
        entries: stats.applicableRows.map((r) => ({
          studentId: r.studentId as string,
          subjectId: r.subjectId as string,
          obtainedMarks: r.isAbsent ? 0 : (r.obtainedMarks as number),
          totalMarks: r.totalMarks as number,
          isAbsent: r.isAbsent,
        })),
        syncMaxMarksBySubject,
      });
      setSaveSuccess({
        count: stats.applicableRows.length,
        classId: selectedClass.id,
        roundLabel: selectedRound.label,
      });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save marks.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rs-voice">
      {/* Header */}
      <header className="rs-voice__header">
        <div className="rs-voice__header-left">
          <button
            type="button"
            onClick={() => {
              stopRecording();
              onBackToDashboard();
            }}
            className="rs-voice__back-btn"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5" />
              <path d="m12 19-7-7 7-7" />
            </svg>
            <span>Back</span>
          </button>
          <div>
            <h1 className="rs-voice__title">Method 4: Smart Voice Entry</h1>
            <p className="rs-voice__subtitle">
              100% local browser speech recognition &amp; instant fuzzy parser — zero API cost.
            </p>
          </div>
        </div>
        {parseTimeMs !== null && (
          <div className="rs-voice__speed" aria-live="polite">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
            </svg>
            <span>Parsed in {parseTimeMs} ms</span>
          </div>
        )}
      </header>

      {!speechSupported && (
        <div className="rs-voice__alert rs-voice__alert--amber" role="status">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <div>
            <strong>Web Speech API not detected in this browser.</strong> Live microphone dictation works best in Google Chrome or Microsoft Edge. You can still type or paste marks below and use the instant local parser.
          </div>
        </div>
      )}

      {/* Session Context Bar */}
      <section className="rs-voice__card" aria-label="Session context">
        <div className="rs-voice__ctx-grid">
          <label className="rs-voice__field">
            <span className="rs-voice__label">Class ({activeStudents.length} students)</span>
            <select
              className="rs-voice__select"
              value={selectedClassId}
              onChange={(e) => handleClassChange(e.target.value)}
            >
              {classes.length === 0 && <option value="">No classes created</option>}
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  Class {cls.name}
                  {cls.section ? ` (${cls.section})` : ''}
                </option>
              ))}
            </select>
          </label>

          <label className="rs-voice__field">
            <span className="rs-voice__label">Exam Round</span>
            <select
              className="rs-voice__select"
              value={selectedRound?.id || ''}
              onChange={(e) => setSelectedRoundId(e.target.value)}
            >
              {classRounds.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label} ({r.month})
                </option>
              ))}
            </select>
          </label>

          <label className="rs-voice__field">
            <span className="rs-voice__label">Active Subject</span>
            <select
              className="rs-voice__select"
              value={selectedSubjectId}
              onChange={(e) => handleSubjectChange(e.target.value)}
            >
              {classSubjects.length === 0 && <option value="">No subjects</option>}
              {classSubjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name}
                </option>
              ))}
            </select>
          </label>

          <label className="rs-voice__field">
            <span className="rs-voice__label">Default Total</span>
            <input
              type="number"
              min="1"
              step="0.5"
              className="rs-voice__input"
              value={defaultTotal}
              onChange={(e) => setDefaultTotal(e.target.value)}
              placeholder="e.g. 30"
            />
          </label>

          <label className="rs-voice__field">
            <span className="rs-voice__label">Accent / Language</span>
            <select
              className="rs-voice__select"
              value={lang}
              onChange={(e) => {
                const next = e.target.value as VoiceLangCode;
                setLang(next);
                if (isRecording) {
                  fallbackAttemptedRef.current = false;
                  startRecognitionWithLang(next);
                }
              }}
            >
              {LANG_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {contextBanner && (
          <div className="rs-voice__ctx-note" role="status">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="20 6 9 17 4 12" />
            </svg>
            <span>{contextBanner}</span>
          </div>
        )}
      </section>

      {/* Voice Studio & Live Transcript */}
      <section className="rs-voice__card rs-voice__studio" aria-label="Voice dictation">
        <div className="rs-voice__studio-top">
          <div className="rs-voice__mic-wrap">
            <button
              type="button"
              onClick={handleToggleRecording}
              className={`rs-voice__mic-btn${isRecording ? ' rs-voice__mic-btn--active' : ''}`}
              aria-pressed={isRecording}
              aria-label={isRecording ? 'Stop voice recording' : 'Start voice recording'}
            >
              {isRecording && <span className="rs-voice__mic-pulse" aria-hidden="true" />}
              {isRecording ? (
                <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <rect x="6" y="6" width="12" height="12" rx="2" />
                </svg>
              ) : (
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                  <line x1="12" x2="12" y1="19" y2="22" />
                </svg>
              )}
            </button>
            <div className="rs-voice__mic-meta">
              <div className="rs-voice__mic-status">
                {isRecording ? (
                  <>
                    <span className="rs-voice__live-dot" aria-hidden="true" />
                    <span>Listening live ({lang})...</span>
                  </>
                ) : requestingMic ? (
                  <span>Waiting for microphone Allow popup...</span>
                ) : micPermission === 'granted' ? (
                  <span>Mic Ready — Tap to Speak Marks</span>
                ) : (
                  <span>Tap Mic &amp; Allow Once to Start</span>
                )}
              </div>
              <p className="rs-voice__mic-hint">
                {micPermission === 'granted'
                  ? 'Microphone allowed. Tap Mic anytime to enter marks — no popup will ask again.'
                  : 'First click triggers Chrome’s one-time "Allow microphone" popup. After allowing once, you can dictate anytime.'}
              </p>
            </div>
          </div>

          <div className="rs-voice__controls">
            <button
              type="button"
              onClick={() => runLocalParse(finalTranscript)}
              disabled={!finalTranscript.trim()}
              className="rs-voice__btn rs-voice__btn--ghost"
            >
              Re-parse
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              disabled={!finalTranscript && parsedRows.length === 0 && unmatchedSegments.length === 0}
              className="rs-voice__btn rs-voice__btn--ghost"
            >
              Clear
            </button>
          </div>
        </div>

        {(speechError || fallbackNotice) && (
          <div className={`rs-voice__alert ${speechError ? 'rs-voice__alert--red' : 'rs-voice__alert--amber'}`}>
            <div style={{ flex: 1, minWidth: 0 }}>{speechError || fallbackNotice}</div>
            {speechError && !isRecording && (
              <button
                type="button"
                onClick={handleToggleRecording}
                className="rs-voice__btn rs-voice__btn--sm"
              >
                Try Again
              </button>
            )}
          </div>
        )}

        <div className="rs-voice__transcript-wrap">
          <label htmlFor="rs-voice-transcript" className="rs-voice__label">
            Live Transcript (Editable)
          </label>
          <textarea
            id="rs-voice-transcript"
            className="rs-voice__textarea"
            rows={3}
            value={finalTranscript}
            onChange={(e) => handleManualTranscriptChange(e.target.value)}
            placeholder='Start speaking or type/paste: "Class 10th Husnain Butt physics total 30 mein se 25"'
          />
          {interimTranscript && (
            <div className="rs-voice__interim" aria-live="polite">
              <span className="rs-voice__interim-tag">Hearing:</span>
              <em>{interimTranscript}</em>
            </div>
          )}
        </div>

        <div className="rs-voice__samples">
          <span className="rs-voice__samples-label">Try quick example:</span>
          <button
            type="button"
            onClick={() => handleInsertSample('single')}
            className="rs-voice__sample-btn"
          >
            Urdu Phrase
          </button>
          <button
            type="button"
            onClick={() => handleInsertSample('multi')}
            className="rs-voice__sample-btn"
          >
            3 Students Batch
          </button>
          <button
            type="button"
            onClick={() => handleInsertSample('urdu')}
            className="rs-voice__sample-btn"
          >
            Words + Incomplete Check
          </button>
        </div>
      </section>

      {/* Unmatched / Incomplete Audio Alert Box */}
      {unmatchedSegments.length > 0 && (
        <section className="rs-voice__unmatched" role="alert" aria-label="Unmatched audio segments">
          <div className="rs-voice__unmatched-head">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <strong>Unmatched / Incomplete Audio ({unmatchedSegments.length})</strong>
          </div>
          <div className="rs-voice__unmatched-list">
            {unmatchedSegments.map((seg) => (
              <div key={seg.id} className="rs-voice__unmatched-item">
                <div className="rs-voice__unmatched-copy">
                  <p className="rs-voice__unmatched-quote">&ldquo;{seg.rawText}&rdquo;</p>
                  <p className="rs-voice__unmatched-reason">
                    {seg.reason}
                    {seg.detectedObtained !== null && ` · Detected score: ${seg.detectedObtained}`}
                    {seg.detectedTotal !== null && ` / ${seg.detectedTotal}`}
                  </p>
                </div>
                <div className="rs-voice__unmatched-actions">
                  <select
                    className="rs-voice__select rs-voice__select--sm"
                    value={assignPickerMap[seg.id] || ''}
                    onChange={(e) =>
                      setAssignPickerMap((prev) => ({ ...prev, [seg.id]: e.target.value }))
                    }
                    aria-label="Choose student to assign snippet"
                  >
                    <option value="">Assign student...</option>
                    {activeStudents.map((stu) => (
                      <option key={stu.id} value={stu.id}>
                        #{stu.rollNo} — {stu.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!assignPickerMap[seg.id]}
                    onClick={() => handleAssignUnmatched(seg)}
                    className="rs-voice__btn rs-voice__btn--sm"
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDismissUnmatched(seg.id)}
                    className="rs-voice__icon-btn"
                    aria-label="Dismiss unmatched snippet"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Save Feedback */}
      {saveError && (
        <div className="rs-voice__alert rs-voice__alert--red" role="alert">
          <span>{saveError}</span>
        </div>
      )}
      {saveSuccess && (
        <div className="rs-voice__success" role="status">
          <div>
            <strong>
              Applied {saveSuccess.count} mark{saveSuccess.count === 1 ? '' : 's'} to {saveSuccess.roundLabel}!
            </strong>{' '}
            Saved instantly to local cache &amp; synced with your class record.
          </div>
          <div className="rs-voice__success-actions">
            <button
              type="button"
              onClick={() => onOpenMarksheet(saveSuccess.classId)}
              className="rs-voice__btn rs-voice__btn--sm rs-voice__btn--emerald"
            >
              Open Marksheet
            </button>
            <button
              type="button"
              onClick={() => onOpenSavedResults(saveSuccess.classId)}
              className="rs-voice__btn rs-voice__btn--sm rs-voice__btn--ghost"
            >
              Saved Results
            </button>
          </div>
        </div>
      )}

      {/* Instant Review & Bulk Save Table */}
      <section className="rs-voice__card rs-voice__table-card" aria-label="Parsed marks review">
        <div className="rs-voice__table-head">
          <div>
            <h2 className="rs-voice__section-title">Instant Review Table</h2>
            <div className="rs-voice__counters">
              <span className="rs-voice__count rs-voice__count--ok">{stats.ready} Ready</span>
              {stats.warning > 0 && (
                <span className="rs-voice__count rs-voice__count--warn">
                  {stats.warning} Double Check
                </span>
              )}
              {stats.error > 0 && (
                <span className="rs-voice__count rs-voice__count--err">{stats.error} Error</span>
              )}
            </div>
          </div>

          <div className="rs-voice__table-head-actions">
            <button
              type="button"
              onClick={handleAddBlankRow}
              disabled={activeStudents.length === 0}
              className="rs-voice__btn rs-voice__btn--ghost"
            >
              + Add Row
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmApply()}
              disabled={saving || stats.applicableCount === 0}
              className="rs-voice__btn rs-voice__btn--primary"
            >
              {saving ? 'Applying...' : `Confirm & Apply All Marks (${stats.applicableCount})`}
            </button>
          </div>
        </div>

        {maxDiffSubjects.length > 0 && (
          <label className="rs-voice__sync-opt">
            <input
              type="checkbox"
              checked={syncSpokenMax}
              onChange={(e) => setSyncSpokenMax(e.target.checked)}
            />
            <span>
              Update {selectedRound?.label || 'round'} max marks to match spoken totals:{' '}
              {maxDiffSubjects
                .map((d) => `${d.subjectName} (${d.currentMax} → ${d.spokenMax})`)
                .join(', ')}
            </span>
          </label>
        )}

        {parsedRows.length === 0 ? (
          <div className="rs-voice__empty">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" x2="12" y1="19" y2="22" />
            </svg>
            <p>No parsed entries yet. Press the microphone button above or click a quick example to preview instant parsing.</p>
          </div>
        ) : (
          <div className="rs-voice__table-scroll">
            <table className="rs-voice__table">
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Student Name</th>
                  <th>Subject</th>
                  <th>Obtained</th>
                  <th>Total</th>
                  <th className="rs-voice__th-action">Action</th>
                </tr>
              </thead>
              <tbody>
                {parsedRows.map((row) => {
                  const pct = Math.round(row.confidence * 100);
                  return (
                    <tr
                      key={row.rowId}
                      className={`rs-voice__row rs-voice__row--${row.status}`}
                    >
                      <td className="rs-voice__td-status" data-label="Status">
                        <span className={`rs-voice__badge rs-voice__badge--${row.status}`}>
                          {row.status === 'ok'
                            ? 'Ready'
                            : row.status === 'error'
                              ? 'Error'
                              : 'Double Check'}
                        </span>
                        {row.warningMessage && (
                          <p className="rs-voice__row-warn">{row.warningMessage}</p>
                        )}
                        {row.status === 'ok' && row.spokenName && (
                          <p className="rs-voice__row-meta">
                            Heard &ldquo;{row.spokenName}&rdquo; ({pct}%)
                          </p>
                        )}
                      </td>

                      <td data-label="Student Name">
                        <select
                          className="rs-voice__cell-select"
                          value={row.studentId || ''}
                          onChange={(e) => handleRowStudentChange(row.rowId, e.target.value)}
                          aria-label="Matched student"
                        >
                          <option value="">Select student...</option>
                          {activeStudents.map((stu) => (
                            <option key={stu.id} value={stu.id}>
                              #{stu.rollNo} — {stu.name}
                            </option>
                          ))}
                        </select>
                        {row.issues.includes('low_confidence_name') && row.candidates.length > 1 && (
                          <div className="rs-voice__cand-note">
                            Similarity {pct}% for &ldquo;{row.spokenName}&rdquo;
                          </div>
                        )}
                      </td>

                      <td data-label="Subject">
                        <select
                          className="rs-voice__cell-select"
                          value={row.subjectId || ''}
                          onChange={(e) => handleRowSubjectChange(row.rowId, e.target.value)}
                          aria-label="Subject"
                        >
                          <option value="">Select subject...</option>
                          {classSubjects.map((sub) => (
                            <option key={sub.id} value={sub.id}>
                              {sub.name}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td data-label="Obtained">
                        <div className="rs-voice__obt-wrap">
                          <input
                            type="number"
                            step="0.5"
                            disabled={row.isAbsent}
                            className={`rs-voice__cell-input${
                              row.issues.includes('exceeds_total') ||
                              row.issues.includes('negative_marks') ||
                              row.issues.includes('missing_obtained') ||
                              row.issues.includes('missing_marks')
                                ? ' rs-voice__cell-input--flag'
                                : ''
                            }`}
                            value={row.isAbsent ? '' : row.obtainedMarks ?? ''}
                            placeholder={row.isAbsent ? 'ABS' : '—'}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const num = raw === '' ? null : Number(raw);
                              updateRow(row.rowId, (prev) => ({
                                ...prev,
                                isAbsent: false,
                                obtainedMarks: num !== null && Number.isFinite(num) ? num : null,
                              }));
                            }}
                            aria-label="Obtained marks"
                          />
                          <button
                            type="button"
                            className={`rs-voice__abs-btn${row.isAbsent ? ' rs-voice__abs-btn--on' : ''}`}
                            onClick={() =>
                              updateRow(row.rowId, (prev) => ({
                                ...prev,
                                isAbsent: !prev.isAbsent,
                                obtainedMarks: !prev.isAbsent ? null : prev.obtainedMarks,
                              }))
                            }
                            title="Toggle Absent"
                          >
                            A
                          </button>
                        </div>
                      </td>

                      <td data-label="Total">
                        <input
                          type="number"
                          min="1"
                          step="0.5"
                          className={`rs-voice__cell-input${
                            row.issues.includes('missing_total') ||
                            row.issues.includes('missing_marks')
                              ? ' rs-voice__cell-input--flag'
                              : ''
                          }`}
                          value={row.totalMarks ?? ''}
                          placeholder="—"
                          onChange={(e) => {
                            const raw = e.target.value;
                            const num = raw === '' ? null : Number(raw);
                            updateRow(row.rowId, (prev) => ({
                              ...prev,
                              totalMarks: num !== null && Number.isFinite(num) ? num : null,
                            }));
                          }}
                          aria-label="Total marks"
                        />
                      </td>

                      <td className="rs-voice__td-action" data-label="Action">
                        <button
                          type="button"
                          onClick={() => handleRowDelete(row.rowId)}
                          className="rs-voice__icon-btn rs-voice__icon-btn--danger"
                          aria-label={`Remove ${row.matchedName || 'row'}`}
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <polyline points="3 6 5 6 21 6" />
                            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                            <path d="M10 11v6" />
                            <path d="M14 11v6" />
                            <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                          </svg>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
