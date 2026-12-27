import * as XLSX from 'xlsx';
import type { SchoolClass, SchoolConfig, StudentRecord } from '../types/school';
import { computeClassResults, getAutoRemark } from './calculations';
import { getSavedParentPhone } from './whatsappShare';

export interface ParsedExcelImportRow {
  student: Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>;
  parentPhone: string;
}

export interface ExcelImportResult {
  rows: ParsedExcelImportRow[];
  matchedSubjects: string[];
  warnings: string[];
}

function makeSafeSheetName(name: string, fallback: string): string {
  const cleaned = String(name || fallback)
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31);
  return cleaned || fallback;
}

function buildGazetteSheetData(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  students: StudentRecord[]
): Array<Record<string, string | number>> {
  const results = computeClassResults(
    schoolClass,
    students,
    schoolConfig.passingPercentage,
    undefined,
    {
      failStatusLabel: schoolConfig.failStatusLabel,
      failGradeLabel: schoolConfig.failGradeLabel,
      gradingScale: schoolConfig.gradingScale,
    }
  );

  return results.map((res) => {
    const s = res.student;
    const parentPhone = getSavedParentPhone(schoolClass.id, s.id, s.rollNo);
    const manualRemark =
      [...res.roundResults]
        .reverse()
        .find((rr) => rr.remarks.trim().length > 0)?.remarks ||
      s.remarks ||
      '';
    const row: Record<string, string | number> = {
      'Roll No': s.rollNo,
      'Student Name': s.name,
      'Father Name': s.fatherName || '',
      'Parent WhatsApp': parentPhone,
    };

    for (const sub of schoolClass.subjects) {
      const detail = res.subjectDetails.find((sd) => sd.subjectId === sub.id);
      row[`${sub.name} (${detail?.maxMarks || sub.maxMarks})`] = detail
        ? detail.isAbsent
          ? 'ABS'
          : detail.obtainedMarks
        : 0;
    }

    row['Obtained Marks'] = res.totalObtained;
    row['Total Marks'] = res.totalMax;
    row['Percentage (%)'] = Number(res.percentage.toFixed(1));
    row['Grade'] = res.grade;
    row['Position'] = res.positionLabel;
    row['Status'] = res.displayStatusLabel || res.statusLabel;
    row['Present Days'] = res.combinedPresentDays;
    row['Total Days'] = res.combinedTotalDays;
    row['Remarks'] = manualRemark.trim() || getAutoRemark(res, 'english');

    return row;
  });
}

function triggerDownloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportClassGazette(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  students: StudentRecord[],
  format: 'xlsx' | 'csv' = 'xlsx'
): void {
  const rows = buildGazetteSheetData(schoolConfig, schoolClass, students);
  const safeClass = schoolClass.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Info: 'No students yet' }]);

  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    triggerDownloadBlob(blob, `Class_${safeClass}_Gazette_Award_List.csv`);
    return;
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, makeSafeSheetName(`Class ${schoolClass.name}`, 'Gazette'));
  XLSX.writeFile(wb, `Class_${safeClass}_Gazette_Award_List.xlsx`);
}

export function exportAllClassesGazetteWorkbook(
  schoolConfig: SchoolConfig,
  classes: SchoolClass[],
  studentsByClass: Record<string, StudentRecord[]>
): void {
  const wb = XLSX.utils.book_new();
  const summaryRows: Array<Record<string, string | number>> = [];

  const usedNames = new Set<string>();
  const ensureUniqueSheet = (base: string): string => {
    let candidate = makeSafeSheetName(base, 'Class');
    let i = 2;
    while (usedNames.has(candidate.toLowerCase())) {
      const suffix = `_${i}`;
      candidate = `${candidate.slice(0, 31 - suffix.length)}${suffix}`;
      i += 1;
    }
    usedNames.add(candidate.toLowerCase());
    return candidate;
  };

  for (const cls of classes) {
    const list = studentsByClass[cls.id] || [];
    const computed = computeClassResults(cls, list, schoolConfig.passingPercentage, undefined, {
      failStatusLabel: schoolConfig.failStatusLabel,
      failGradeLabel: schoolConfig.failGradeLabel,
      gradingScale: schoolConfig.gradingScale,
    });
    const passCount = computed.filter((r) => r.statusLabel === 'PASS').length;
    const failCount = computed.filter((r) => r.statusLabel === 'FAIL').length;
    const absentCount = computed.filter((r) => r.statusLabel === 'ABSENT').length;
    summaryRows.push({
      Class: `Class ${cls.name}${cls.section ? ` (${cls.section})` : ''}`,
      'Total Students': computed.length,
      Passed: passCount,
      Failed: failCount,
      Absent: absentCount,
      'Pass Rate (%)':
        computed.length > 0 ? Number(((passCount / computed.length) * 100).toFixed(1)) : 0,
    });
  }

  const summarySheet = XLSX.utils.json_to_sheet(
    summaryRows.length > 0 ? summaryRows : [{ Info: 'No classes yet' }]
  );
  XLSX.utils.book_append_sheet(wb, summarySheet, ensureUniqueSheet('Summary'));

  for (const cls of classes) {
    const list = studentsByClass[cls.id] || [];
    const data = buildGazetteSheetData(schoolConfig, cls, list);
    const ws = XLSX.utils.json_to_sheet(
      data.length > 0 ? data : [{ Info: 'No students in this class' }]
    );
    XLSX.utils.book_append_sheet(
      wb,
      ws,
      ensureUniqueSheet(`Class ${cls.name}${cls.section ? ` ${cls.section}` : ''}`)
    );
  }

  const safeSchool = (schoolConfig.schoolName || 'ResultStudio').replace(/[^a-zA-Z0-9_-]+/g, '_');
  XLSX.writeFile(wb, `${safeSchool}_All_Classes_Gazette.xlsx`);
}

export function downloadSampleImportTemplate(
  schoolClass: SchoolClass,
  format: 'xlsx' | 'csv' = 'xlsx'
): void {
  const sampleRow: Record<string, string | number> = {
    'Roll No': '1',
    'Student Name': 'Ali Ahmed',
    'Father Name': 'Muhammad Ahmed',
    'Parent WhatsApp': '03001234567',
  };
  for (const sub of schoolClass.subjects) {
    sampleRow[sub.name] = Math.round((sub.maxMarks || 100) * 0.8);
  }
  sampleRow['Total Days'] = 26;
  sampleRow['Present Days'] = 24;
  sampleRow['Late Days'] = 1;
  sampleRow['Remarks'] = '';

  const ws = XLSX.utils.json_to_sheet([sampleRow]);
  const safeClass = schoolClass.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    triggerDownloadBlob(blob, `Class_${safeClass}_Import_Template.csv`);
    return;
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, makeSafeSheetName(`Class ${schoolClass.name}`, 'Template'));
  XLSX.writeFile(wb, `Class_${safeClass}_Import_Template.xlsx`);
}

function normalizeHeaderKey(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export async function parseExcelStudentsFile(
  file: File,
  schoolClass: SchoolClass
): Promise<ExcelImportResult> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('The uploaded file contains no sheets.');
  }
  const sheet = workbook.Sheets[firstSheetName];
  const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  });

  if (rawObjects.length === 0) {
    throw new Error('The uploaded sheet is empty. Please add at least one student row.');
  }

  const headerKeys = Object.keys(rawObjects[0] || {});
  const normalizedMap = new Map<string, string>();
  headerKeys.forEach((hk) => {
    normalizedMap.set(hk, normalizeHeaderKey(hk));
  });

  const findHeader = (candidates: RegExp[]): string | undefined =>
    headerKeys.find((hk) => {
      const norm = normalizedMap.get(hk) || '';
      return candidates.some((re) => re.test(norm));
    });

  const rollHeader = findHeader([/^roll\b/, /^roll no/, /^roll number/, /^sr\b/, /^id$/]);
  const nameHeader = findHeader([/^student name$/, /^name$/, /student.*name/]);
  const fatherHeader = findHeader([/father/, /guardian/, /^s o$/, /^d o$/]);
  const phoneHeader = findHeader([/whatsapp/, /parent.*phone/, /phone/, /mobile/, /contact/, /cell/]);
  const remarksHeader = findHeader([/remark/, /comment/, /note/]);
  const totalDaysHeader = findHeader([/total days/, /working days/]);
  const presentDaysHeader = findHeader([/present days/, /presents/, /^present$/]);
  const lateDaysHeader = findHeader([/late days/, /late coming/, /^late$/]);

  const subjectColumnMap = new Map<string, string>();
  const matchedSubjects: string[] = [];
  for (const sub of schoolClass.subjects) {
    const targetNorm = normalizeHeaderKey(sub.name);
    const exact = headerKeys.find((hk) => normalizedMap.get(hk) === targetNorm);
    const loose =
      exact ||
      headerKeys.find((hk) => {
        const hn = normalizedMap.get(hk) || '';
        return (
          hn.length >= 3 &&
          targetNorm.length >= 3 &&
          (hn === targetNorm || hn.startsWith(`${targetNorm} `) || targetNorm.startsWith(`${hn} `))
        );
      });
    if (loose) {
      subjectColumnMap.set(sub.id, loose);
      matchedSubjects.push(sub.name);
    }
  }

  const warnings: string[] = [];
  if (!nameHeader) {
    warnings.push('No "Student Name" column detected; using best guess.');
  }
  if (matchedSubjects.length === 0 && schoolClass.subjects.length > 0) {
    warnings.push('No subject mark columns matched this class — students will be imported with blank marks.');
  }

  const rows: ParsedExcelImportRow[] = [];
  rawObjects.slice(0, 300).forEach((obj, idx) => {
    const rawName = String(nameHeader ? obj[nameHeader] ?? '' : '').trim();
    const rawRoll = String(rollHeader ? obj[rollHeader] ?? '' : '').trim();
    if (!rawName && !rawRoll) return;

    const fatherName = String(fatherHeader ? obj[fatherHeader] ?? '' : '').trim().slice(0, 80);
    const parentPhone = String(phoneHeader ? obj[phoneHeader] ?? '' : '').trim().slice(0, 24);
    const remarks = String(remarksHeader ? obj[remarksHeader] ?? '' : '').trim().slice(0, 300);

    const parseDay = (hdr?: string) => {
      if (!hdr) return 0;
      const n = Math.round(Number(String(obj[hdr] ?? '').replace(/[^\d.]/g, '')));
      return Number.isFinite(n) && n >= 0 && n <= 366 ? n : 0;
    };

    const marks: Record<string, number> = {};
    const absentSubjects: string[] = [];
    for (const sub of schoolClass.subjects) {
      const col = subjectColumnMap.get(sub.id);
      if (!col) continue;
      const cellStr = String(obj[col] ?? '').trim();
      if (!cellStr || cellStr === '-' || cellStr === '—') continue;
      if (/^(a|ab|abs|absent|غائب)$/i.test(cellStr)) {
        absentSubjects.push(sub.id);
        marks[sub.id] = 0;
        continue;
      }
      const num = Number(cellStr.split('/')[0]);
      if (Number.isFinite(num) && num >= 0 && num <= 1000) {
        marks[sub.id] = Math.round(num * 100) / 100;
      }
    }

    rows.push({
      student: {
        rollNo: (rawRoll || String(idx + 1)).slice(0, 30),
        name: (rawName || `Student ${idx + 1}`).slice(0, 80),
        fatherName,
        totalDays: parseDay(totalDaysHeader),
        presentDays: parseDay(presentDaysHeader),
        lateDays: parseDay(lateDaysHeader),
        remarks,
        marks,
        absentSubjects,
        isOverallAbsent: false,
      },
      parentPhone,
    });
  });

  if (rows.length === 0) {
    throw new Error('No valid student rows found. Ensure your file has Name or Roll No columns.');
  }

  return { rows, matchedSubjects, warnings };
}
