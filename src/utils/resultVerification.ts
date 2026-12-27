import { doc, getDoc, serverTimestamp, setDoc, type Timestamp } from 'firebase/firestore';
import { primaryDb } from '../firebase';
import type { ComputedStudentResult, SchoolClass, SchoolConfig } from '../types/school';
import { getAutoRemark } from './calculations';

export interface VerifiedSubjectEntry {
  name: string;
  maxMarks: number;
  obtainedMarks: number;
  isAbsent: boolean;
  passed: boolean;
  grade: string;
}

export interface VerifiedResultRecord {
  verificationCode: string;
  principalId: string;
  classId: string;
  studentId: string;
  schoolName: string;
  subtitle: string;
  reportTitle: string;
  examSession: string;
  className: string;
  rollNo: string;
  studentName: string;
  fatherName: string;
  totalObtained: number;
  totalMax: number;
  percentage: number;
  grade: string;
  statusLabel: 'PASS' | 'FAIL' | 'ABSENT';
  displayStatusLabel: string;
  positionLabel: string;
  passingPercentage: number;
  totalDays: number;
  presentDays: number;
  attendancePercentage: number;
  remarks: string;
  subjects: VerifiedSubjectEntry[];
  verifiedAt?: Timestamp | string;
}

/**
 * Generates a deterministic, URL-safe, hard-to-guess verification code
 * (e.g. `rs_a1b2c3d4e5f60718`) from principalId + classId + studentId.
 * Because it is deterministic per student, updating marks and re-printing
 * automatically updates the same verification record in Firestore so old
 * printed cards always resolve to the school's latest official marks.
 */
function mixHash(input: string, seed: number): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export function getVerificationCode(
  principalId: string | undefined | null,
  classId: string,
  studentId: string
): string {
  const safePrincipal = String(principalId || 'school').trim();
  const safeClass = String(classId || 'cls').trim();
  const safeStudent = String(studentId || 'stu').trim();
  const raw = `ResultStudio::v1::${safePrincipal}::${safeClass}::${safeStudent}`;
  const partA = mixHash(raw, 0x9e3779b9);
  const partB = mixHash(`${safeStudent}:${raw}`, 0x85ebca6b);
  return `rs_${partA.slice(0, 10)}${partB.slice(0, 6)}`;
}

export function formatVerificationCodeDisplay(code: string): string {
  const clean = String(code || '').replace(/^rs_/i, '').toUpperCase();
  if (!clean) return 'RS-VERIFY';
  return `RS-${clean.slice(0, 4)}-${clean.slice(4, 8)}-${clean.slice(8, 12)}`;
}

export function getVerificationBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    const origin = window.location.origin;
    if (origin.includes('resultstudio.web.app')) {
      return 'https://resultstudio.web.app';
    }
    return origin;
  }
  return 'https://resultstudio.web.app';
}

export function getVerificationUrl(code: string): string {
  const base = getVerificationBaseUrl().replace(/\/+$/, '');
  return `${base}/verify?code=${encodeURIComponent(code)}`;
}

function cleanText(val: unknown, maxLen: number): string {
  return String(val ?? '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function cleanId(val: unknown, fallback = 'item'): string {
  const c = String(val ?? '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return c || fallback;
}

export function buildVerifiedResultPayload(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  result: ComputedStudentResult
): VerifiedResultRecord {
  const principalId = cleanId(
    result.student.principalId || schoolClass.principalId || schoolConfig.principalId,
    'school'
  );
  const classId = cleanId(schoolClass.id, 'class');
  const studentId = cleanId(result.student.id, 'student');
  const verificationCode = getVerificationCode(principalId, classId, studentId);

  const manualRemark =
    [...result.roundResults]
      .reverse()
      .find((rr) => rr.remarks.trim().length > 0)?.remarks ||
    result.student.remarks ||
    '';
  const finalRemark = manualRemark.trim() || getAutoRemark(result, 'english');

  const classLabel = `${schoolClass.name}${schoolClass.section ? ` (${schoolClass.section})` : ''}`;

  const subjects: VerifiedSubjectEntry[] = result.subjectDetails
    .filter((sd) => sd.maxMarks > 0)
    .slice(0, 15)
    .map((sd) => ({
      name: cleanText(sd.subjectName, 60) || 'Subject',
      maxMarks: Math.min(10000, Math.max(1, Number(sd.maxMarks) || 1)),
      obtainedMarks: Math.min(10000, Math.max(0, Number(sd.obtainedMarks) || 0)),
      isAbsent: Boolean(sd.isAbsent),
      passed: Boolean(sd.passed),
      grade: cleanText(sd.grade, 8) || '—',
    }));

  const safeStatus: 'PASS' | 'FAIL' | 'ABSENT' =
    result.statusLabel === 'PASS' || result.statusLabel === 'ABSENT' ? result.statusLabel : 'FAIL';

  return {
    verificationCode,
    principalId,
    classId,
    studentId,
    schoolName: cleanText(schoolConfig.schoolName, 120) || 'Result Studio School',
    subtitle: cleanText(schoolConfig.subtitle, 160),
    reportTitle: cleanText(schoolConfig.reportTitle, 120) || 'Student Personal Report',
    examSession: cleanText(schoolConfig.examSession || schoolClass.examTitle, 80),
    className: cleanText(classLabel, 80) || 'Class',
    rollNo: cleanText(result.student.rollNo, 30) || '—',
    studentName: cleanText(result.student.name, 80) || 'Student',
    fatherName: cleanText(result.student.fatherName, 80),
    totalObtained: Math.min(100000, Math.max(0, Number(result.totalObtained) || 0)),
    totalMax: Math.min(100000, Math.max(0, Number(result.totalMax) || 0)),
    percentage: Math.min(100, Math.max(0, Number(result.percentage) || 0)),
    grade: cleanText(result.grade, 10) || '—',
    statusLabel: safeStatus,
    displayStatusLabel: cleanText(result.displayStatusLabel || safeStatus, 24) || safeStatus,
    positionLabel: cleanText(result.positionLabel, 20) || '—',
    passingPercentage: Math.min(90, Math.max(1, Number(schoolClass.passingPercentage || schoolConfig.passingPercentage) || 33)),
    totalDays: Math.min(3660, Math.max(0, Number(result.combinedTotalDays) || 0)),
    presentDays: Math.min(3660, Math.max(0, Number(result.combinedPresentDays) || 0)),
    attendancePercentage: Math.min(100, Math.max(0, Number(result.attendancePercentage) || 0)),
    remarks: cleanText(finalRemark, 300),
    subjects,
  };
}

// In-memory digest cache to avoid redundant Firestore writes on unchanged cards
const publishedDigestCache = new Map<string, string>();
const inFlightPublishes = new Map<string, Promise<string>>();

export async function publishVerifiedResult(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  result: ComputedStudentResult
): Promise<string> {
  const payload = buildVerifiedResultPayload(schoolConfig, schoolClass, result);
  const code = payload.verificationCode;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return code;
  }

  const digest = JSON.stringify(payload);
  if (publishedDigestCache.get(code) === digest) {
    return code;
  }

  const existing = inFlightPublishes.get(code);
  if (existing) {
    return existing;
  }

  const task = (async () => {
    try {
      const ref = doc(primaryDb, 'verifiedResults', code);
      await setDoc(ref, {
        ...payload,
        verifiedAt: serverTimestamp(),
      });
      publishedDigestCache.set(code, digest);
    } catch (err) {
      // Never block PDF/print/share if user is offline or unauthenticated
      console.warn('QR verification sync skipped:', err);
    } finally {
      inFlightPublishes.delete(code);
    }
    return code;
  })();

  inFlightPublishes.set(code, task);
  return task;
}

export async function publishVerifiedResultsBatch(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  results: ComputedStudentResult[]
): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const list = results.slice(0, 200);
  // Publish sequentially in small chunks to avoid overloading browser/network
  const chunkSize = 6;
  for (let i = 0; i < list.length; i += chunkSize) {
    const chunk = list.slice(i, i + chunkSize);
    await Promise.all(chunk.map((r) => publishVerifiedResult(schoolConfig, schoolClass, r)));
  }
}

export async function fetchVerifiedResultByCode(
  rawCode: string
): Promise<VerifiedResultRecord | null> {
  const code = String(rawCode || '').trim().toLowerCase();
  if (!/^rs_[a-f0-9]{16}$/.test(code) && !/^[a-z0-9_-]{6,64}$/.test(code)) {
    return null;
  }
  const snap = await getDoc(doc(primaryDb, 'verifiedResults', code));
  if (!snap.exists()) return null;
  return snap.data() as VerifiedResultRecord;
}
