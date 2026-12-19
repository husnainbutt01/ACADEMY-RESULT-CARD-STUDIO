import type {
  ComputedRoundResult,
  ComputedStudentResult,
  RoundConfig,
  SchoolClass,
  StudentRecord,
  StudentRoundData,
  SubjectResultDetail,
} from '../types/school';

export const DEFAULT_ROUNDS: RoundConfig[] = [
  { id: 'round_1', label: 'Round 1', month: 'July' },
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

export function getClassRounds(schoolClass: SchoolClass): RoundConfig[] {
  if (schoolClass.rounds && schoolClass.rounds.length > 0) {
    return schoolClass.rounds;
  }
  return DEFAULT_ROUNDS;
}

export function getStudentRoundEntry(
  student: StudentRecord,
  roundId: string,
  firstRoundId: string
): StudentRoundData {
  if (student.roundData && student.roundData[roundId]) {
    return student.roundData[roundId];
  }
  // Backward compatibility: first round falls back to top-level student marks/attendance/remarks
  if (roundId === firstRoundId) {
    return {
      marks: student.marks || {},
      absentSubjects: student.absentSubjects || [],
      isOverallAbsent: Boolean(student.isOverallAbsent),
      totalDays: Number(student.totalDays) || 0,
      presentDays: Number(student.presentDays) || 0,
      lateDays: Number(student.lateDays) || 0,
      remarks: student.remarks || '',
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

export function calculateGrade(percentage: number, passingPercentage: number): string {
  if (percentage < passingPercentage) return 'F';
  if (percentage >= 90) return 'A+';
  if (percentage >= 80) return 'A';
  if (percentage >= 70) return 'B';
  if (percentage >= 60) return 'C';
  if (percentage >= 50) return 'D';
  return 'E';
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
  specificRoundId?: string | null
): ComputedStudentResult[] {
  const passingPct = schoolClass.passingPercentage || fallbackPassingPct;
  const rounds = getClassRounds(schoolClass);
  const firstRoundId = rounds[0].id;
  const targetRounds =
    specificRoundId && rounds.some((r) => r.id === specificRoundId)
      ? rounds.filter((r) => r.id === specificRoundId)
      : rounds;

  const baseResults = students.map((student) => {
    const roundResults: ComputedRoundResult[] = targetRounds.map((round) => {
      const entry = getStudentRoundEntry(student, round.id, firstRoundId);
      let rMax = 0;
      let rObt = 0;
      const rFailed: string[] = [];

      const rSubjects: SubjectResultDetail[] = schoolClass.subjects.map((sub) => {
        const overrideMax = round.subjectMaxMarks?.[sub.id];
        const maxMarks = Math.max(0, Number(overrideMax ?? sub.maxMarks) || 0);
        const passMarks =
          overrideMax !== undefined
            ? Math.ceil((maxMarks * passingPct) / 100)
            : Math.max(0, Number(sub.passMarks) || Math.ceil((maxMarks * passingPct) / 100));

        const isNotHeld = maxMarks === 0;
        const isAbsent = !isNotHeld && (entry.isOverallAbsent || entry.absentSubjects.includes(sub.id));
        const rawMark = Number(entry.marks[sub.id] ?? 0);
        const obtainedMarks = isNotHeld || isAbsent ? 0 : Math.min(maxMarks, Math.max(0, rawMark));

        rMax += maxMarks;
        rObt += obtainedMarks;

        const subPct = maxMarks > 0 ? (obtainedMarks / maxMarks) * 100 : 0;
        const subPassed = isNotHeld ? true : !isAbsent && obtainedMarks >= passMarks;

        if (!subPassed) {
          rFailed.push(sub.name);
        }

        return {
          subjectId: sub.id,
          subjectName: sub.name,
          maxMarks,
          passMarks,
          obtainedMarks,
          isAbsent,
          percentage: Number(subPct.toFixed(1)),
          grade: isNotHeld ? '—' : isAbsent ? 'ABS' : calculateGrade(subPct, passingPct),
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
        grade: entry.isOverallAbsent ? 'ABS' : rPassed ? calculateGrade(rPct, passingPct) : 'F',
        passed: rPassed,
        statusLabel: rStatus,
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

    const subjectDetails: SubjectResultDetail[] = schoolClass.subjects.map((sub, subIdx) => {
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
        grade: isSubNotHeld ? '—' : subAbsentAll ? 'ABS' : calculateGrade(subPct, passingPct),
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
        ? calculateGrade(percentage, passingPct)
        : 'F';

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
  return results
    .filter((r) => !r.passed)
    .sort((a, b) => a.student.rollNo.localeCompare(b.student.rollNo, undefined, { numeric: true }));
}
