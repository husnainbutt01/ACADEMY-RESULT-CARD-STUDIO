import type { ComputedRoundResult, ComputedStudentResult, SchoolClass } from '../types/school';
import { getAutoRemark } from './calculations';

export interface PersonalReportSubjectColumn {
  id: string;
  name: string;
  totalMax: number;
  totalObt: number;
}

export interface PersonalReportCell {
  maxText: string;
  obtText: string;
  isAbsent: boolean;
}

export interface PersonalReportRow {
  monthLabel: string;
  hasRound: boolean;
  cells: PersonalReportCell[];
  grandMax: number;
  grandObt: number;
}

export interface PersonalReportData {
  subjectColumns: PersonalReportSubjectColumn[];
  rows: PersonalReportRow[];
  grandTotalMax: number;
  grandTotalObt: number;
  attendanceLine: {
    roundLabel: string;
    totalDays: string;
    totalPresents: string;
    lateComing: string;
    remarks: string;
  };
  topRemarks: string;
}

const DEFAULT_ACADEMIC_MONTHS = [
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const TOTAL_DISPLAY_ROWS = 11; // 7 months (June-Dec) + 4 blank rows matching register template

const MONTH_CANONICAL_MAP: Record<string, string> = {
  jan: 'January',
  january: 'January',
  feb: 'February',
  february: 'February',
  mar: 'March',
  march: 'March',
  apr: 'April',
  april: 'April',
  may: 'May',
  jun: 'June',
  june: 'June',
  jul: 'July',
  july: 'July',
  aug: 'August',
  august: 'August',
  sep: 'September',
  sept: 'September',
  september: 'September',
  oct: 'October',
  october: 'October',
  nov: 'November',
  november: 'November',
  dec: 'December',
  december: 'December',
};

function normalizeMonthName(raw?: string): string {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return '';
  if (MONTH_CANONICAL_MAP[clean]) return MONTH_CANONICAL_MAP[clean];
  for (const [key, full] of Object.entries(MONTH_CANONICAL_MAP)) {
    if (key.length >= 3 && clean.includes(key)) return full;
  }
  return '';
}

export function formatReportNumber(num: number): string {
  if (!Number.isFinite(num)) return '0';
  const rounded = Math.round(num * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function buildPersonalReportData(
  schoolClass: SchoolClass,
  result: ComputedStudentResult
): PersonalReportData {
  // Preserve class subject order exactly
  const subjects = schoolClass.subjects.length > 0 ? schoolClass.subjects : [];
  const subjectColumns: PersonalReportSubjectColumn[] =
    subjects.length > 0
      ? subjects.map((sub) => ({ id: sub.id, name: sub.name, totalMax: 0, totalObt: 0 }))
      : result.subjectDetails.map((sd) => ({
          id: sd.subjectId,
          name: sd.subjectName,
          totalMax: 0,
          totalObt: 0,
        }));

  // Prepare 11 rows: June-December + 4 blank rows
  const slots: Array<{ label: string; round: ComputedRoundResult | null }> = [
    ...DEFAULT_ACADEMIC_MONTHS.map((m) => ({ label: m, round: null })),
    ...Array.from({ length: TOTAL_DISPLAY_ROWS - DEFAULT_ACADEMIC_MONTHS.length }, () => ({
      label: '',
      round: null,
    })),
  ];

  // Place each computed round into its matching month row or first free blank row
  for (const rr of result.roundResults) {
    const canonMonth = normalizeMonthName(rr.round.month);
    let placed = false;

    if (canonMonth) {
      const idx = slots.findIndex(
        (slot) => slot.label.toLowerCase() === canonMonth.toLowerCase() && slot.round === null
      );
      if (idx !== -1) {
        slots[idx].round = rr;
        placed = true;
      }
    }

    if (!placed) {
      const freeIdx = slots.findIndex((slot) => slot.round === null && slot.label === '');
      const fallbackLabel = canonMonth || rr.round.month?.trim() || rr.round.label || 'Test';
      if (freeIdx !== -1) {
        slots[freeIdx] = { label: fallbackLabel, round: rr };
      } else {
        slots.push({ label: fallbackLabel, round: rr });
      }
    }
  }

  let grandTotalMax = 0;
  let grandTotalObt = 0;

  const rows: PersonalReportRow[] = slots.map((slot) => {
    if (!slot.round) {
      return {
        monthLabel: slot.label,
        hasRound: false,
        cells: subjectColumns.map(() => ({ maxText: '', obtText: '', isAbsent: false })),
        grandMax: 0,
        grandObt: 0,
      };
    }

    const rr = slot.round;
    let rowMax = 0;
    let rowObt = 0;

    const cells: PersonalReportCell[] = subjectColumns.map((col) => {
      const sd = rr.subjectDetails.find((d) => d.subjectId === col.id);
      if (!sd || sd.maxMarks <= 0) {
        return { maxText: '', obtText: '', isAbsent: false };
      }
      const obt = sd.isAbsent ? 0 : sd.obtainedMarks;
      rowMax += sd.maxMarks;
      rowObt += obt;
      col.totalMax += sd.maxMarks;
      col.totalObt += obt;
      return {
        maxText: formatReportNumber(sd.maxMarks),
        obtText: sd.isAbsent ? 'ABS' : formatReportNumber(sd.obtainedMarks),
        isAbsent: sd.isAbsent,
      };
    });

    grandTotalMax += rowMax;
    grandTotalObt += rowObt;

    return {
      monthLabel: slot.label,
      hasRound: true,
      cells,
      grandMax: rowMax,
      grandObt: rowObt,
    };
  });

  const roundWithAttendance =
    result.roundResults.find((rr) => rr.totalDays > 0 || rr.presentDays > 0 || rr.lateDays > 0) ||
    result.roundResults[0];
  const latestRoundRemarks =
    [...result.roundResults]
      .reverse()
      .find((rr) => rr.remarks.trim().length > 0)?.remarks ||
    result.student.remarks ||
    '';
  const resolvedRemark =
    latestRoundRemarks.trim() ||
    (result.totalMax > 0 || result.statusLabel === 'ABSENT'
      ? getAutoRemark(result, 'english')
      : '');

  const totalDaysVal = roundWithAttendance?.totalDays ?? result.combinedTotalDays;
  const totalPresentsVal = roundWithAttendance?.presentDays ?? result.combinedPresentDays;
  const lateVal = roundWithAttendance?.lateDays ?? result.combinedLateDays;

  return {
    subjectColumns,
    rows,
    grandTotalMax,
    grandTotalObt,
    attendanceLine: {
      roundLabel: roundWithAttendance?.round?.label || 'Round 1',
      totalDays: totalDaysVal > 0 ? String(totalDaysVal) : '',
      totalPresents: totalPresentsVal > 0 ? String(totalPresentsVal) : '',
      lateComing: lateVal > 0 ? String(lateVal) : '',
      remarks: roundWithAttendance?.remarks?.trim() || resolvedRemark,
    },
    topRemarks: resolvedRemark,
  };
}
