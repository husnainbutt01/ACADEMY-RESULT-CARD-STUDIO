import type {
  ComputedRoundResult,
  ComputedStudentResult,
  GradeRule,
  RoundConfig,
  SchoolClass,
  StudentRecord,
  StudentRoundData,
  SubjectResultDetail,
} from '../types/school';

export const DEFAULT_ROUNDS: RoundConfig[] = [
  { id: 'round_1', label: 'Round 1', month: 'July' },
];

export const DEFAULT_GRADING_SCALE: GradeRule[] = [
  { grade: 'A+', minPercent: 80 },
  { grade: 'A', minPercent: 70 },
  { grade: 'B', minPercent: 60 },
  { grade: 'C', minPercent: 50 },
  { grade: 'D', minPercent: 40 },
  { grade: 'E', minPercent: 33 },
];

export const FAIL_STATUS_PRESETS = ['FAIL', 'SUPPLY', 'COMPARTMENT', 'RE-APPEAR'] as const;

export interface GradingRulesOptions {
  failStatusLabel?: string;
  failGradeLabel?: string;
  gradingScale?: GradeRule[];
}

export interface GradingPreset {
  id: string;
  label: string;
  subtitle: string;
  passingPercentage: number;
  failStatusLabel: string;
  failGradeLabel: string;
  gradingScale: GradeRule[];
}

export const GRADING_PRESETS: GradingPreset[] = [
  {
    id: 'board-33',
    label: 'Board / Matric (33%)',
    subtitle: 'A+ 80%+ · Supply label',
    passingPercentage: 33,
    failStatusLabel: 'SUPPLY',
    failGradeLabel: 'F',
    gradingScale: [
      { grade: 'A+', minPercent: 80 },
      { grade: 'A', minPercent: 70 },
      { grade: 'B', minPercent: 60 },
      { grade: 'C', minPercent: 50 },
      { grade: 'D', minPercent: 40 },
      { grade: 'E', minPercent: 33 },
    ],
  },
  {
    id: 'academy-33',
    label: 'Classic Academy (33%)',
    subtitle: 'A+ 90%+ · Fail label',
    passingPercentage: 33,
    failStatusLabel: 'FAIL',
    failGradeLabel: 'F',
    gradingScale: [
      { grade: 'A+', minPercent: 90 },
      { grade: 'A', minPercent: 80 },
      { grade: 'B', minPercent: 70 },
      { grade: 'C', minPercent: 60 },
      { grade: 'D', minPercent: 50 },
      { grade: 'E', minPercent: 33 },
    ],
  },
  {
    id: 'college-40',
    label: 'BS / College (40%)',
    subtitle: 'A+ 85%+ · Compartment label',
    passingPercentage: 40,
    failStatusLabel: 'COMPARTMENT',
    failGradeLabel: 'F',
    gradingScale: [
      { grade: 'A+', minPercent: 85 },
      { grade: 'A', minPercent: 75 },
      { grade: 'B+', minPercent: 68 },
      { grade: 'B', minPercent: 60 },
      { grade: 'C', minPercent: 50 },
      { grade: 'D', minPercent: 40 },
    ],
  },
];

export const MONTH_OPTIONS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function getFailStatusLabel(failStatusLabel?: string): string {
  const cleaned = String(failStatusLabel || '').trim().replace(/\s+/g, ' ').slice(0, 24);
  return cleaned ? cleaned.toUpperCase() : 'FAIL';
}

export function getFailGradeLabel(failGradeLabel?: string): string {
  const cleaned = String(failGradeLabel || '').trim().slice(0, 8);
  return cleaned || 'F';
}

export function normalizeGradingScale(scale?: GradeRule[]): GradeRule[] {
  if (!Array.isArray(scale) || scale.length === 0) {
    return DEFAULT_GRADING_SCALE;
  }
  const cleaned = scale
    .map((item) => ({
      grade: String(item?.grade || '').trim().slice(0, 8),
      minPercent: Math.min(100, Math.max(0, Math.round(Number(item?.minPercent) || 0))),
    }))
    .filter((item) => item.grade.length > 0);

  if (cleaned.length === 0) return DEFAULT_GRADING_SCALE;

  // Sort highest minPercent first, deduplicate identical thresholds
  cleaned.sort((a, b) => b.minPercent - a.minPercent);
  const seen = new Set<number>();
  const unique: GradeRule[] = [];
  for (const item of cleaned) {
    if (seen.has(item.minPercent)) continue;
    seen.add(item.minPercent);
    unique.push(item);
    if (unique.length >= 10) break;
  }
  return unique;
}

export function formatGradeScaleDisplay(
  scale: GradeRule[] | undefined,
  passingPercentage: number,
  failGradeLabel?: string
): Array<{ grade: string; range: string }> {
  const sorted = normalizeGradingScale(scale);
  const failGrade = getFailGradeLabel(failGradeLabel);
  const rows: Array<{ grade: string; range: string }> = [];

  sorted.forEach((rule, idx) => {
    if (idx === 0) {
      rows.push({
        grade: rule.grade,
        range: `${rule.minPercent}%+`,
      });
    } else {
      const upper = Math.max(rule.minPercent, sorted[idx - 1].minPercent - 1);
      rows.push({
        grade: rule.grade,
        range: rule.minPercent === upper ? `${rule.minPercent}%` : `${rule.minPercent}–${upper}%`,
      });
    }
  });

  rows.push({
    grade: failGrade,
    range: `<${passingPercentage}%`,
  });

  return rows;
}

export function getDisplayStatusText(
  status: 'PASS' | 'FAIL' | 'ABSENT',
  failStatusLabel?: string
): string {
  if (status === 'PASS') return 'PASS';
  if (status === 'ABSENT') return 'ABSENT';
  return getFailStatusLabel(failStatusLabel);
}

export function getClassRounds(schoolClass: SchoolClass): RoundConfig[] {
  if (Array.isArray(schoolClass?.rounds) && schoolClass.rounds.length > 0) {
    return schoolClass.rounds;
  }
  return DEFAULT_ROUNDS;
}

function toFiniteNonNegative(val: unknown, fallback = 0): number {
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

export function getStudentRoundEntry(
  student: StudentRecord,
  roundId: string,
  firstRoundId: string
): StudentRoundData {
  const entry = student?.roundData?.[roundId];
  if (entry && typeof entry === 'object') {
    return {
      marks: entry.marks && typeof entry.marks === 'object' ? entry.marks : {},
      absentSubjects: Array.isArray(entry.absentSubjects) ? entry.absentSubjects : [],
      isOverallAbsent: Boolean(entry.isOverallAbsent),
      totalDays: toFiniteNonNegative(entry.totalDays, 0),
      presentDays: toFiniteNonNegative(entry.presentDays, 0),
      lateDays: toFiniteNonNegative(entry.lateDays, 0),
      remarks: typeof entry.remarks === 'string' ? entry.remarks : '',
    };
  }
  // Backward compatibility: first round falls back to top-level student marks/attendance/remarks
  if (roundId === firstRoundId) {
    return {
      marks: student?.marks && typeof student.marks === 'object' ? student.marks : {},
      absentSubjects: Array.isArray(student?.absentSubjects) ? student.absentSubjects : [],
      isOverallAbsent: Boolean(student?.isOverallAbsent),
      totalDays: toFiniteNonNegative(student?.totalDays, 0),
      presentDays: toFiniteNonNegative(student?.presentDays, 0),
      lateDays: toFiniteNonNegative(student?.lateDays, 0),
      remarks: typeof student?.remarks === 'string' ? student.remarks : '',
    };
  }
  return {
    marks: {},
    absentSubjects: [],
    isOverallAbsent: false,
    totalDays: 0,
    presentDays: 0,
    lateDays: 0,
    remarks: '',
  };
}

export function calculateGrade(
  percentage: number,
  passingPercentage: number,
  gradingScale?: GradeRule[],
  failGradeLabel?: string
): string {
  const safePct = Number.isFinite(percentage) ? percentage : 0;
  const safePass = Number.isFinite(passingPercentage) ? passingPercentage : 33;
  if (safePct < safePass) return getFailGradeLabel(failGradeLabel);
  const rules = normalizeGradingScale(gradingScale);
  for (const rule of rules) {
    if (safePct >= rule.minPercent) {
      return rule.grade;
    }
  }
  return rules[rules.length - 1]?.grade || 'E';
}

export function getAutoRemark(
  result: Pick<ComputedStudentResult, 'percentage' | 'statusLabel' | 'passed'>,
  style: 'english' | 'urdu' = 'english'
): string {
  if (result.statusLabel === 'ABSENT') {
    return style === 'urdu'
      ? 'Imtihan mein ghair hazir rahe. Walidain rabta karein.'
      : 'Absent from exam. Parents are requested to contact school.';
  }
  const pct = Number(result.percentage) || 0;
  if (pct >= 80) {
    return style === 'urdu'
      ? 'Behtareen karkardagi! Aise hi mehnat jari rakhein.'
      : 'Excellent performance, keep it up!';
  }
  if (pct >= 70) {
    return style === 'urdu'
      ? 'Bohat achi koshish. Thori aur mehnat se top kar sakte hain.'
      : 'Very good effort! Keep striving for excellence.';
  }
  if (pct >= 60) {
    return style === 'urdu'
      ? 'Acha nateeja, mazeed tawajjo se behtari aa sakti hai.'
      : 'Good work! With more focus, you can score even higher.';
  }
  if (pct >= 50) {
    return style === 'urdu'
      ? 'Tasalli bakhsh nateeja, rozana practice se behtari aaye gi.'
      : 'Satisfactory performance. Consistent practice recommended.';
  }
  if (pct >= 40) {
    return style === 'urdu'
      ? 'Pass ho gaye, lekin mazeed mehnat ki zaroorat hai.'
      : 'Fair effort, needs more regular study and revision.';
  }
  return style === 'urdu'
    ? 'Parhai par sanjeeda tawajjo ki zaroorat hai.'
    : 'Needs serious attention in studies.';
}

export function formatOrdinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

export function computeClassResults(
  schoolClass: SchoolClass,
  students: StudentRecord[],
  fallbackPassingPct = 33,
  specificRoundId?: string | null,
  gradingRules?: GradingRulesOptions
): ComputedStudentResult[] {
  const rawPassing = Number(schoolClass?.passingPercentage);
  const safeFallbackPassing = Number.isFinite(fallbackPassingPct) ? fallbackPassingPct : 33;
  const passingPct =
    Number.isFinite(rawPassing) && rawPassing >= 1 && rawPassing <= 90
      ? rawPassing
      : safeFallbackPassing;
  const gradingScale = normalizeGradingScale(gradingRules?.gradingScale);
  const failGrade = getFailGradeLabel(gradingRules?.failGradeLabel);
  const failStatusText = getFailStatusLabel(gradingRules?.failStatusLabel);

  const safeSubjects = Array.isArray(schoolClass?.subjects) ? schoolClass.subjects : [];
  const safeStudents = Array.isArray(students) ? students.filter(Boolean) : [];
  const rounds = getClassRounds(schoolClass);
  const firstRoundId = rounds[0]?.id || 'round_1';
  const targetRounds =
    specificRoundId && rounds.some((r) => r.id === specificRoundId)
      ? rounds.filter((r) => r.id === specificRoundId)
      : rounds;

  const baseResults = safeStudents.map((student) => {
    const roundResults: ComputedRoundResult[] = targetRounds.map((round) => {
      const entry = getStudentRoundEntry(student, round.id, firstRoundId);
      let rMax = 0;
      let rObt = 0;
      const rFailed: string[] = [];

      const rSubjects: SubjectResultDetail[] = safeSubjects.map((sub) => {
        const subId = sub?.id || '';
        const subName = sub?.name || 'Subject';
        const overrideMax = round?.subjectMaxMarks?.[subId];
        const maxMarks = Math.max(0, toFiniteNonNegative(overrideMax ?? sub?.maxMarks, 0));
        const passMarks =
          overrideMax !== undefined
            ? Math.ceil((maxMarks * passingPct) / 100)
            : Math.max(
                0,
                toFiniteNonNegative(sub?.passMarks, Math.ceil((maxMarks * passingPct) / 100))
              );

        const isNotHeld = maxMarks === 0;
        const isAbsent =
          !isNotHeld && (entry.isOverallAbsent || entry.absentSubjects.includes(subId));
        const rawMark = toFiniteNonNegative(entry.marks?.[subId], 0);
        const obtainedMarks = isNotHeld || isAbsent ? 0 : Math.min(maxMarks, Math.max(0, rawMark));

        rMax += maxMarks;
        rObt += obtainedMarks;

        const subPct = maxMarks > 0 ? (obtainedMarks / maxMarks) * 100 : 0;
        const subPassed = isNotHeld ? true : !isAbsent && obtainedMarks >= passMarks;

        if (!subPassed) {
          rFailed.push(subName);
        }

        return {
          subjectId: subId,
          subjectName: subName,
          maxMarks,
          passMarks,
          obtainedMarks,
          isAbsent,
          percentage: Number(subPct.toFixed(1)),
          grade: isNotHeld
            ? '—'
            : isAbsent
              ? 'ABS'
              : subPassed
                ? calculateGrade(subPct, passingPct, gradingScale, failGrade)
                : failGrade,
          passed: subPassed,
        };
      });

      const rPct = rMax > 0 ? Number(((rObt / rMax) * 100).toFixed(1)) : 0;
      const rPassed = !entry.isOverallAbsent && rFailed.length === 0 && rPct >= passingPct && rMax > 0;
      const rStatus: 'PASS' | 'FAIL' | 'ABSENT' = entry.isOverallAbsent
        ? 'ABSENT'
        : rPassed
          ? 'PASS'
          : 'FAIL';

      return {
        round,
        subjectDetails: rSubjects,
        totalMax: rMax,
        totalObtained: rObt,
        percentage: rPct,
        grade: entry.isOverallAbsent
          ? 'ABS'
          : rPassed
            ? calculateGrade(rPct, passingPct, gradingScale, failGrade)
            : failGrade,
        passed: rPassed,
        statusLabel: rStatus,
        displayStatusLabel: rStatus === 'FAIL' ? failStatusText : rStatus,
        totalDays: entry.totalDays,
        presentDays: entry.presentDays,
        lateDays: entry.lateDays,
        remarks: entry.remarks,
        isOverallAbsent: entry.isOverallAbsent,
      };
    });

    // Aggregate across targetRounds for overall subject totals & student summary
    const failedSubjects: string[] = [];
    const absentSubjectsList: string[] = [];
    let totalMax = 0;
    let totalObtained = 0;

    const subjectDetails: SubjectResultDetail[] = safeSubjects.map((sub, subIdx) => {
      let subMaxSum = 0;
      let subObtSum = 0;
      let subAbsentAll = true;
      let anyAbsent = false;
      let heldRounds = 0;

      roundResults.forEach((rr) => {
        const d = rr.subjectDetails[subIdx];
        if (!d || d.maxMarks === 0) return;
        heldRounds += 1;
        subMaxSum += d.maxMarks;
        subObtSum += d.obtainedMarks;
        if (d.isAbsent) anyAbsent = true;
        else subAbsentAll = false;
      });

      totalMax += subMaxSum;
      totalObtained += subObtSum;

      const isSubNotHeld = heldRounds === 0 || subMaxSum === 0;
      const subPct = subMaxSum > 0 ? (subObtSum / subMaxSum) * 100 : 0;
      const passThreshold = Math.ceil((subMaxSum * passingPct) / 100);
      const subPassed = isSubNotHeld ? true : !subAbsentAll && subObtSum >= passThreshold;

      if (!isSubNotHeld) {
        if (subAbsentAll && roundResults.length > 0) {
          absentSubjectsList.push(sub.name);
          failedSubjects.push(`${sub.name} (ABS)`);
        } else if (!subPassed) {
          failedSubjects.push(anyAbsent ? `${sub.name} (ABS/Low)` : sub.name);
        }
      }

      return {
        subjectId: sub.id,
        subjectName: sub.name,
        maxMarks: subMaxSum,
        passMarks: passThreshold,
        obtainedMarks: subObtSum,
        isAbsent: !isSubNotHeld && subAbsentAll,
        percentage: Number(subPct.toFixed(1)),
        grade: isSubNotHeld
          ? '—'
          : subAbsentAll
            ? 'ABS'
            : subPassed
              ? calculateGrade(subPct, passingPct, gradingScale, failGrade)
              : failGrade,
        passed: subPassed,
      };
    });

    const combinedTotalDays = roundResults.reduce((acc, r) => acc + r.totalDays, 0);
    const combinedPresentDays = roundResults.reduce((acc, r) => acc + r.presentDays, 0);
    const combinedLateDays = roundResults.reduce((acc, r) => acc + r.lateDays, 0);
    const allRoundsAbsent = roundResults.length > 0 && roundResults.every((r) => r.isOverallAbsent);

    const percentage = totalMax > 0 ? Number(((totalObtained / totalMax) * 100).toFixed(1)) : 0;
    const passed =
      !allRoundsAbsent &&
      failedSubjects.length === 0 &&
      percentage >= passingPct &&
      totalMax > 0;

    const statusLabel: 'PASS' | 'FAIL' | 'ABSENT' = allRoundsAbsent
      ? 'ABSENT'
      : passed
        ? 'PASS'
        : 'FAIL';

    const grade = allRoundsAbsent
      ? 'ABS'
      : passed
        ? calculateGrade(percentage, passingPct, gradingScale, failGrade)
        : failGrade;

    const attendancePercentage =
      combinedTotalDays > 0
        ? Number(((combinedPresentDays / combinedTotalDays) * 100).toFixed(0))
        : 0;

    return {
      student,
      subjectDetails,
      roundResults,
      totalMax,
      totalObtained,
      percentage,
      grade,
      passed,
      statusLabel,
      displayStatusLabel: statusLabel === 'FAIL' ? failStatusText : statusLabel,
      position: null as number | null,
      positionLabel: '—',
      failedSubjects,
      absentSubjectsList,
      attendancePercentage,
      combinedTotalDays,
      combinedPresentDays,
      combinedLateDays,
    };
  });

  // Rank passed students by totalObtained descending
  const passedIndices = baseResults
    .map((r, idx) => ({ idx, totalObtained: r.totalObtained, percentage: r.percentage }))
    .filter((_, i) => baseResults[i].passed)
    .sort((a, b) => b.totalObtained - a.totalObtained || b.percentage - a.percentage);

  let currentRank = 0;
  let lastScore: number | null = null;

  passedIndices.forEach((entry, sortIndex) => {
    if (lastScore === null || entry.totalObtained < lastScore) {
      currentRank = sortIndex + 1;
      lastScore = entry.totalObtained;
    }
    baseResults[entry.idx].position = currentRank;
    baseResults[entry.idx].positionLabel = formatOrdinal(currentRank);
  });

  return baseResults;
}

export function getTopThreeToppers(results: ComputedStudentResult[]): ComputedStudentResult[] {
  return results
    .filter((r) => r.passed && r.position !== null && r.position <= 3)
    .sort((a, b) => (a.position ?? 99) - (b.position ?? 99) || b.totalObtained - a.totalObtained);
}

export function getFailedStudents(results: ComputedStudentResult[]): ComputedStudentResult[] {
  return (Array.isArray(results) ? results : [])
    .filter((r) => !r?.passed)
    .sort((a, b) =>
      String(a?.student?.rollNo || '').localeCompare(String(b?.student?.rollNo || ''), undefined, {
        numeric: true,
      })
    );
}

/**
 * Normalize a roll number string for reliable duplicate detection within a class
 * (ignores surrounding whitespace, leading '#', casing, and leading zeros on pure digits).
 */
export function normalizeRollKey(rollNo: string | undefined | null): string {
  const cleaned = String(rollNo || '')
    .trim()
    .replace(/^#+\s*/, '')
    .replace(/\s+/g, '')
    .toLowerCase();
  if (!cleaned) return '';
  if (/^\d+$/.test(cleaned)) {
    return cleaned.replace(/^0+/, '') || '0';
  }
  return cleaned;
}

/**
 * Find another student in the same class that already uses the given roll number.
 */
export function findDuplicateRollStudent(
  students: StudentRecord[],
  rollNo: string | undefined | null,
  excludeStudentId?: string | null
): StudentRecord | null {
  const key = normalizeRollKey(rollNo);
  if (!key) return null;
  const list = Array.isArray(students) ? students : [];
  for (const s of list) {
    if (!s) continue;
    if (excludeStudentId && s.id === excludeStudentId) continue;
    if (normalizeRollKey(s.rollNo) === key) {
      return s;
    }
  }
  return null;
}

/**
 * Return the set of normalized roll keys that appear more than once in the class.
 */
export function getDuplicateRollKeys(students: StudentRecord[]): Set<string> {
  const counts = new Map<string, number>();
  const list = Array.isArray(students) ? students : [];
  for (const s of list) {
    if (!s) continue;
    const key = normalizeRollKey(s.rollNo);
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const dupes = new Set<string>();
  counts.forEach((count, key) => {
    if (count > 1) dupes.add(key);
  });
  return dupes;
}

