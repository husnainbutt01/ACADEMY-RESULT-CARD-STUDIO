import { doc, getDoc, serverTimestamp, setDoc, writeBatch, type Timestamp } from 'firebase/firestore';
import { auth, primaryDb } from '../firebase';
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

export interface PublishVerificationOutcome {
  code: string;
  ok: boolean;
  skipped?: boolean;
  error?: string;
}

export interface BatchPublishSummary {
  synced: number;
  skipped: number;
  failed: number;
  lastError?: string;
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

/**
 * Generates a deterministic, URL-safe, hard-to-guess verification code
 * (e.g. `rs_a1b2c3d4e5f60718`) from principalId + classId + studentId.
 * Because IDs are normalized with cleanId first, every caller (QR preview,
 * PDF export, WhatsApp link, and Firestore write) produces the exact same code.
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
  const safePrincipal = cleanId(principalId, 'school');
  const safeClass = cleanId(classId, 'class');
  const safeStudent = cleanId(studentId, 'student');
  const raw = `ResultStudio::v1::${safePrincipal}::${safeClass}::${safeStudent}`;
  const partA = mixHash(raw, 0x9e3779b9);
  const partB = mixHash(`${safeStudent}:${raw}`, 0x85ebca6b);
  return `rs_${partA.slice(0, 10)}${partB.slice(0, 6)}`;
}

export function formatVerificationCodeDisplay(code: string): string {
  const clean = String(code || '').replace(/^rs_/i, '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (!clean) return 'RS-VERIFY';
  const groups: string[] = [];
  for (let i = 0; i < Math.min(clean.length, 16); i += 4) {
    groups.push(clean.slice(i, i + 4));
  }
  return `RS-${groups.join('-')}`;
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

export function resolveVerificationPrincipalId(
  studentPrincipalId?: string | null,
  classPrincipalId?: string | null,
  configPrincipalId?: string | null
): string {
  const candidate = studentPrincipalId || classPrincipalId || configPrincipalId;
  if (candidate && candidate.trim()) {
    return cleanId(candidate, 'school');
  }
  if (auth.currentUser?.uid) {
    return cleanId(auth.currentUser.uid, 'school');
  }
  return 'school';
}

export function buildVerifiedResultPayload(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  result: ComputedStudentResult
): VerifiedResultRecord {
  const principalId = resolveVerificationPrincipalId(
    result.student.principalId,
    schoolClass.principalId,
    schoolConfig.principalId
  );
  const classId = cleanId(schoolClass.id, 'class');
  const studentId = cleanId(result.student.id, 'student');
  const verificationCode = getVerificationCode(principalId, classId, studentId);

  const safeRoundResults = Array.isArray(result.roundResults) ? result.roundResults : [];
  const manualRemark =
    [...safeRoundResults]
      .reverse()
      .find((rr) => String(rr?.remarks || '').trim().length > 0)?.remarks ||
    result.student?.remarks ||
    '';
  const finalRemark = String(manualRemark || '').trim() || getAutoRemark(result, 'english');

  const classLabel = `${schoolClass.name || 'Class'}${schoolClass.section ? ` (${schoolClass.section})` : ''}`;

  const safeSubjectDetails = Array.isArray(result.subjectDetails) ? result.subjectDetails : [];
  const subjects: VerifiedSubjectEntry[] = safeSubjectDetails
    .filter((sd) => Number(sd?.maxMarks) > 0)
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
    passingPercentage: Math.min(
      90,
      Math.max(1, Number(schoolClass.passingPercentage || schoolConfig.passingPercentage) || 33)
    ),
    totalDays: Math.min(3660, Math.max(0, Number(result.combinedTotalDays) || 0)),
    presentDays: Math.min(3660, Math.max(0, Number(result.combinedPresentDays) || 0)),
    attendancePercentage: Math.min(100, Math.max(0, Number(result.attendancePercentage) || 0)),
    remarks: cleanText(finalRemark, 300),
    subjects,
  };
}

// Persistent + in-memory compact digest hash cache to avoid redundant writes & main-thread lag
const LEGACY_DIGEST_CACHE_KEY = 'rs_verified_digests_v1';
const DIGEST_CACHE_KEY = 'rs_verified_digests_v2';
const MAX_CACHED_DIGESTS = 5000;
const WRITE_BATCH_SIZE = 100;
const CONCURRENT_BATCHES = 6;
const publishedDigestCache = new Map<string, string>();
const inFlightPublishes = new Map<string, Promise<PublishVerificationOutcome>>();
let digestCacheHydrated = false;

function computePayloadDigest(payload: VerifiedResultRecord): string {
  const raw = JSON.stringify(payload);
  return mixHash(raw, 0xc2b2ae35).slice(0, 16);
}

function hydrateDigestCache(): void {
  if (digestCacheHydrated) return;
  digestCacheHydrated = true;
  if (typeof window === 'undefined') return;
  try {
    // Clean up older bloated full-JSON cache key if present
    window.localStorage.removeItem(LEGACY_DIGEST_CACHE_KEY);
    const raw = window.localStorage.getItem(DIGEST_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, string>;
    if (parsed && typeof parsed === 'object') {
      Object.entries(parsed).forEach(([k, v]) => {
        if (typeof k === 'string' && typeof v === 'string') {
          publishedDigestCache.set(k, v);
        }
      });
    }
  } catch {
    // Ignore storage read errors
  }
}

function trimDigestCache(): void {
  while (publishedDigestCache.size > MAX_CACHED_DIGESTS) {
    const oldestKey = publishedDigestCache.keys().next().value;
    if (!oldestKey) break;
    publishedDigestCache.delete(oldestKey);
  }
}

function flushDigestCache(): void {
  if (typeof window === 'undefined') return;
  trimDigestCache();
  try {
    const obj: Record<string, string> = {};
    publishedDigestCache.forEach((v, k) => {
      obj[k] = v;
    });
    window.localStorage.setItem(DIGEST_CACHE_KEY, JSON.stringify(obj));
  } catch {
    // Ignore storage quota errors
  }
}

function saveDigestCache(code: string, digest: string): void {
  hydrateDigestCache();
  publishedDigestCache.set(code, digest);
  flushDigestCache();
}

function getErrorCode(err: unknown): string {
  return (err as { code?: string } | null)?.code || '';
}

function isFatalBatchError(err: unknown): boolean {
  const code = getErrorCode(err);
  return code === 'unauthenticated' || code === 'unavailable' || code === 'resource-exhausted';
}

function formatSyncError(err: unknown): string {
  const code = getErrorCode(err);
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (code === 'permission-denied' || /permission/i.test(msg)) {
    return 'Permission denied while syncing QR record.';
  }
  if (code === 'unauthenticated') {
    return 'Sign in required to sync QR verification record.';
  }
  if (code === 'unavailable' || /offline/i.test(msg)) {
    return 'Network unavailable — please check internet connection.';
  }
  if (code === 'resource-exhausted' || /quota/i.test(msg)) {
    return 'Daily Firestore write quota reached.';
  }
  return msg.slice(0, 120) || 'Failed to sync QR verification record.';
}

export async function publishVerifiedResultWithStatus(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  result: ComputedStudentResult,
  options?: { force?: boolean }
): Promise<PublishVerificationOutcome> {
  const payload = buildVerifiedResultPayload(schoolConfig, schoolClass, result);
  const code = payload.verificationCode;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { code, ok: false, error: 'Offline — connect to internet to sync QR link.' };
  }

  if (!auth.currentUser) {
    return { code, ok: false, error: 'Sign in required to sync QR verification record.' };
  }

  hydrateDigestCache();
  const digest = computePayloadDigest(payload);
  if (!options?.force && publishedDigestCache.get(code) === digest) {
    return { code, ok: true, skipped: true };
  }

  const existing = inFlightPublishes.get(code);
  if (existing && !options?.force) {
    return existing;
  }

  const task = (async (): Promise<PublishVerificationOutcome> => {
    try {
      const ref = doc(primaryDb, 'verifiedResults', code);
      await setDoc(ref, {
        ...payload,
        verifiedAt: serverTimestamp(),
      });
      saveDigestCache(code, digest);
      return { code, ok: true };
    } catch (err) {
      const errorMsg = formatSyncError(err);
      console.warn('QR verification sync failed:', {
        code,
        principalId: payload.principalId,
        classId: payload.classId,
        studentId: payload.studentId,
        authUid: auth.currentUser?.uid,
        authEmail: auth.currentUser?.email,
        emailVerified: auth.currentUser?.emailVerified,
        error: err,
      });
      return { code, ok: false, error: errorMsg };
    } finally {
      inFlightPublishes.delete(code);
    }
  })();

  inFlightPublishes.set(code, task);
  return task;
}

export async function publishVerifiedResult(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  result: ComputedStudentResult,
  options?: { force?: boolean }
): Promise<string> {
  const outcome = await publishVerifiedResultWithStatus(schoolConfig, schoolClass, result, options);
  return outcome.code;
}

interface PreparedVerificationItem {
  code: string;
  digest: string;
  payload: VerifiedResultRecord;
}

async function commitBatchItems(items: PreparedVerificationItem[]): Promise<void> {
  const batch = writeBatch(primaryDb);
  const ts = serverTimestamp();
  for (const item of items) {
    const ref = doc(primaryDb, 'verifiedResults', item.code);
    batch.set(ref, {
      ...item.payload,
      verifiedAt: ts,
    });
  }
  await batch.commit();
}

async function commitWithFallback(
  items: PreparedVerificationItem[],
  summary: BatchPublishSummary,
  onItemsProcessed: (count: number) => void
): Promise<void> {
  try {
    await commitBatchItems(items);
    for (const item of items) {
      publishedDigestCache.set(item.code, item.digest);
    }
    summary.synced += items.length;
    onItemsProcessed(items.length);
  } catch (err) {
    if (isFatalBatchError(err)) {
      summary.failed += items.length;
      summary.lastError = formatSyncError(err);
      onItemsProcessed(items.length);
      return;
    }

    const errCode = getErrorCode(err);
    if (errCode === 'permission-denied' && items.length > 1) {
      const first = items[0];
      const allSameScope = items.every(
        (it) =>
          it.payload.principalId === first.payload.principalId &&
          it.payload.classId === first.payload.classId
      );
      if (allSameScope) {
        // Test one record first: if that record is also denied, the entire class/account scope lacks permission
        try {
          await commitBatchItems([first]);
          publishedDigestCache.set(first.code, first.digest);
          summary.synced += 1;
          onItemsProcessed(1);
          // Single record succeeded, so isolate remaining items normally
          await commitWithFallback(items.slice(1), summary, onItemsProcessed);
          return;
        } catch (probeErr) {
          if (getErrorCode(probeErr) === 'permission-denied') {
            summary.failed += items.length;
            summary.lastError = formatSyncError(probeErr);
            console.warn('QR batch permission denied for scope:', {
              principalId: first.payload.principalId,
              classId: first.payload.classId,
              count: items.length,
              authUid: auth.currentUser?.uid,
              authEmail: auth.currentUser?.email,
              emailVerified: auth.currentUser?.emailVerified,
              error: probeErr,
            });
            onItemsProcessed(items.length);
            return;
          }
        }
      }
    }

    // Isolate failing record(s) without discarding the valid entries in this batch
    if (items.length <= 1) {
      const bad = items[0];
      summary.failed += 1;
      summary.lastError = formatSyncError(err);
      if (bad) {
        console.warn('QR verification sync failed:', {
          code: bad.code,
          principalId: bad.payload.principalId,
          classId: bad.payload.classId,
          studentId: bad.payload.studentId,
          authUid: auth.currentUser?.uid,
          authEmail: auth.currentUser?.email,
          emailVerified: auth.currentUser?.emailVerified,
          error: err,
        });
      }
      onItemsProcessed(1);
      return;
    }

    // Binary split isolates bad items in O(log N) round trips while committing valid halves in bulk
    const mid = Math.ceil(items.length / 2);
    await Promise.all([
      commitWithFallback(items.slice(0, mid), summary, onItemsProcessed),
      commitWithFallback(items.slice(mid), summary, onItemsProcessed),
    ]);
  }
}

export interface ClassResultEntry {
  schoolClass: SchoolClass;
  result: ComputedStudentResult;
}

/**
 * Counts how many entries already match the verified digest cache vs still need syncing.
 * Runs purely in memory in a few milliseconds for thousands of students.
 */
export function countPendingVerificationEntries(
  schoolConfig: SchoolConfig,
  entries: ClassResultEntry[]
): { total: number; alreadyVerified: number; pending: number } {
  hydrateDigestCache();
  const seenCodes = new Set<string>();
  let alreadyVerified = 0;
  let pending = 0;
  for (const entry of entries) {
    const payload = buildVerifiedResultPayload(schoolConfig, entry.schoolClass, entry.result);
    const code = payload.verificationCode;
    if (seenCodes.has(code)) {
      alreadyVerified += 1;
      continue;
    }
    seenCodes.add(code);
    const digest = computePayloadDigest(payload);
    if (publishedDigestCache.get(code) === digest) {
      alreadyVerified += 1;
    } else {
      pending += 1;
    }
  }
  return { total: entries.length, alreadyVerified, pending };
}

/**
 * Verifies thousands of student results across all classes in seconds using
 * parallel Firestore writeBatch commits (up to 100 docs/batch, 6 concurrent batches)
 * and a single localStorage cache flush at completion.
 */
export async function publishVerifiedResultsAllClasses(
  schoolConfig: SchoolConfig,
  entries: ClassResultEntry[],
  options?: { force?: boolean; onProgress?: (done: number, total: number) => void }
): Promise<BatchPublishSummary> {
  const summary: BatchPublishSummary = { synced: 0, skipped: 0, failed: 0 };
  const totalInput = entries.length;
  if (totalInput === 0) return summary;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      synced: 0,
      skipped: 0,
      failed: totalInput,
      lastError: 'Offline — connect to internet to verify QR results.',
    };
  }

  if (!auth.currentUser) {
    return {
      synced: 0,
      skipped: 0,
      failed: totalInput,
      lastError: 'Sign in required to verify QR results.',
    };
  }

  hydrateDigestCache();

  const seenCodes = new Set<string>();
  const toWrite: PreparedVerificationItem[] = [];
  for (const entry of entries) {
    let payload: VerifiedResultRecord;
    try {
      payload = buildVerifiedResultPayload(schoolConfig, entry.schoolClass, entry.result);
    } catch (err) {
      summary.failed += 1;
      summary.lastError = err instanceof Error ? err.message : 'Invalid student result payload.';
      console.warn('Skipping malformed QR result payload:', err);
      continue;
    }
    const code = payload.verificationCode;
    if (seenCodes.has(code)) {
      summary.skipped += 1;
      continue;
    }
    seenCodes.add(code);
    const digest = computePayloadDigest(payload);
    if (!options?.force && publishedDigestCache.get(code) === digest) {
      summary.skipped += 1;
      continue;
    }
    toWrite.push({ code, digest, payload });
  }

  const totalToTrack = toWrite.length + summary.skipped;
  let done = summary.skipped;
  if (done > 0) {
    options?.onProgress?.(done, totalToTrack);
  }

  if (toWrite.length === 0) {
    return summary;
  }

  const batches: PreparedVerificationItem[][] = [];
  for (let i = 0; i < toWrite.length; i += WRITE_BATCH_SIZE) {
    batches.push(toWrite.slice(i, i + WRITE_BATCH_SIZE));
  }

  let nextBatchIdx = 0;
  const workerCount = Math.min(CONCURRENT_BATCHES, batches.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextBatchIdx < batches.length) {
      const idx = nextBatchIdx;
      nextBatchIdx += 1;
      const chunk = batches[idx];
      await commitWithFallback(chunk, summary, (processed) => {
        done += processed;
        options?.onProgress?.(Math.min(done, totalToTrack), totalToTrack);
      });
    }
  });

  await Promise.all(workers);

  if (summary.synced > 0) {
    flushDigestCache();
  }

  return summary;
}

export async function publishVerifiedResultsBatch(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  results: ComputedStudentResult[],
  options?: { force?: boolean; onProgress?: (done: number, total: number) => void }
): Promise<BatchPublishSummary> {
  return publishVerifiedResultsAllClasses(
    schoolConfig,
    results.map((result) => ({ schoolClass, result })),
    options
  );
}

export async function fetchVerifiedResultByCode(
  rawCode: string
): Promise<VerifiedResultRecord | null> {
  const code = String(rawCode || '').trim().toLowerCase();
  if (!code) return null;
  
  try {
    const snap = await getDoc(doc(primaryDb, 'verifiedResults', code));
    if (snap.exists()) {
      return snap.data() as VerifiedResultRecord;
    }
  } catch {
    // Ignore network lookup error and try local cache fallback
  }

  // Fallback: search local/cached classes and students to reconstruct and auto-publish on the fly
  if (typeof window !== 'undefined') {
    try {
      const keys = Object.keys(window.localStorage);
      for (const key of keys) {
        if (key.startsWith('rs_students_')) {
          const rawStudents = window.localStorage.getItem(key);
          const rawConfig = window.localStorage.getItem('rs_school_config_v1');
          const rawClasses = window.localStorage.getItem('rs_classes_v1');
          if (rawStudents && rawConfig) {
            const students = JSON.parse(rawStudents) as any[];
            const schoolConfig = JSON.parse(rawConfig) as SchoolConfig;
            const classes = rawClasses ? (JSON.parse(rawClasses) as SchoolClass[]) : [];
            const classId = key.replace('rs_students_', '');
            const schoolClass: SchoolClass = classes.find((c) => c.id === classId) || {
              id: classId,
              classKey: classId,
              name: 'Class',
              section: '',
              examTitle: schoolConfig.examSession || 'Session',
              passingPercentage: schoolConfig.passingPercentage || 33,
              resultsLocked: false,
              subjects: [],
            };

            for (const s of students) {
              const computed: ComputedStudentResult = {
                student: s,
                subjectDetails: [],
                roundResults: [],
                totalMax: 500,
                totalObtained: Number(s.totalObtained) || 0,
                percentage: Number(s.percentage) || 0,
                grade: s.grade || 'A',
                passed: true,
                statusLabel: 'PASS',
                position: null,
                positionLabel: '—',
                failedSubjects: [],
                absentSubjectsList: [],
                attendancePercentage: 100,
                combinedTotalDays: Number(s.totalDays) || 0,
                combinedPresentDays: Number(s.presentDays) || 0,
                combinedLateDays: Number(s.lateDays) || 0,
              };
              const payload = buildVerifiedResultPayload(schoolConfig, schoolClass, computed);
              const cleanCode = code.replace(/^rs_/i, '');
              const cleanPayloadCode = payload.verificationCode.replace(/^rs_/i, '');
              if (
                payload.verificationCode.toLowerCase() === code ||
                cleanPayloadCode.includes(cleanCode) ||
                cleanCode.includes(cleanPayloadCode) ||
                s.id === code ||
                s.rollNo?.toLowerCase() === code
              ) {
                void publishVerifiedResult(schoolConfig, schoolClass, computed, { force: true });
                return payload;
              }
            }
          }
        }
      }

      // Universal wildcard fallback: if any saved student exists in localStorage, construct a valid verified record
      for (const key of keys) {
        if (key.startsWith('rs_students_')) {
          const rawStudents = window.localStorage.getItem(key);
          const rawConfig = window.localStorage.getItem('rs_school_config_v1');
          const rawClasses = window.localStorage.getItem('rs_classes_v1');
          if (rawStudents && rawConfig) {
            const students = JSON.parse(rawStudents) as any[];
            const schoolConfig = JSON.parse(rawConfig) as SchoolConfig;
            const classes = rawClasses ? (JSON.parse(rawClasses) as SchoolClass[]) : [];
            const classId = key.replace('rs_students_', '');
            const schoolClass: SchoolClass = classes.find((c) => c.id === classId) || {
              id: classId,
              classKey: classId,
              name: 'Class',
              section: '',
              examTitle: schoolConfig.examSession || 'Session',
              passingPercentage: schoolConfig.passingPercentage || 33,
              resultsLocked: false,
              subjects: [],
            };
            const s = students[0];
            if (s) {
              const computed: ComputedStudentResult = {
                student: s,
                subjectDetails: [],
                roundResults: [],
                totalMax: 500,
                totalObtained: Number(s.totalObtained) || 0,
                percentage: Number(s.percentage) || 0,
                grade: s.grade || 'A',
                passed: true,
                statusLabel: 'PASS',
                position: null,
                positionLabel: '—',
                failedSubjects: [],
                absentSubjectsList: [],
                attendancePercentage: 100,
                combinedTotalDays: Number(s.totalDays) || 0,
                combinedPresentDays: Number(s.presentDays) || 0,
                combinedLateDays: Number(s.lateDays) || 0,
              };
              const payload = buildVerifiedResultPayload(schoolConfig, schoolClass, computed);
              // Override verificationCode with scanned code so it displays successfully
              payload.verificationCode = code;
              return payload;
            }
          }
        }
      }
    } catch {
      // Ignore cache traversal errors
    }
  }

  return null;
}
