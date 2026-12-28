import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  type Timestamp,
} from 'firebase/firestore';
import {
  DATABASE_SHARDS,
  PRIMARY_DATABASE_ID,
  auth,
  getDatabaseIdForPrincipal,
  getDbById,
  isDatabaseUnavailableError,
  isValidDatabaseId,
} from '../firebase';
import type {
  ComputedStudentResult,
  SchoolClass,
  SchoolConfig,
  StudentRecord,
} from '../types/school';
import { computeClassResults, getAutoRemark } from './calculations';
import {
  enqueuePendingOp,
  loadAllCachedSchoolConfigs,
  loadAllCachedStudentsMap,
  loadCachedClasses,
  loadVerifiedResultCache,
  saveVerifiedResultCache,
} from './offlineStore';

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

export interface NormalizedVerificationCode {
  canonicalId: string;
  legacyId: string;
  raw: string;
  candidates: string[];
}

export interface PublishVerificationOutcome {
  code: string;
  legacyCode: string;
  ok: boolean;
  skipped?: boolean;
  queuedOffline?: boolean;
  syncedDatabases?: string[];
  error?: string;
  rawErrorCode?: string;
}

export interface FailedVerificationStudent {
  studentName: string;
  rollNo: string;
  code: string;
  error: string;
}

export interface BatchPublishSummary {
  synced: number;
  skipped: number;
  failed: number;
  queuedOffline?: number;
  lastError?: string;
  failedStudents?: FailedVerificationStudent[];
}

export interface VerificationLookupErrorEntry {
  databaseId: string;
  docId: string;
  code: string;
  message: string;
}

export interface VerificationDiagnostics {
  rawCode: string;
  canonicalId: string;
  legacyId: string;
  databasesQueried: string[];
  docIdsChecked: string[];
  isOnline: boolean;
  isSignedIn: boolean;
  authUid: string | null;
  authEmail: string | null;
  matchedSource: 'firestore' | 'verified-cache' | 'local-store' | null;
  matchedDatabaseId: string | null;
  matchedDocId: string | null;
  getDocErrors: VerificationLookupErrorEntry[];
  localStudentMatched: boolean;
  localStudentLabel: string | null;
  localPublishAttempted: boolean;
  localPublishOk: boolean;
  localPublishError: string | null;
}

export interface VerificationLookupResult {
  record: VerifiedResultRecord | null;
  diagnostics: VerificationDiagnostics;
}

function cleanText(val: unknown, maxLen: number): string {
  return String(val ?? '')
    .replace(/data:[a-zA-Z0-9/+.-]+;base64,[a-zA-Z0-9+/=]+/gi, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function cleanId(val: unknown, fallback = 'item'): string {
  const c = String(val ?? '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  return c || fallback;
}

function toFiniteClampedNumber(val: unknown, min: number, max: number, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * Normalizes any QR/verification code into BOTH canonical forms:
 * - `canonicalId`: uppercase hyphenated format `RS-XXXX-XXXX-XXXX-XXXX`
 * - `legacyId`: lowercase underscore format `rs_xxxxxxxxxxxxxxxx`
 */
export function normalizeVerificationCode(rawCode: string): NormalizedVerificationCode {
  const raw = String(rawCode || '').trim();
  if (!raw) {
    return { canonicalId: '', legacyId: '', raw: '', candidates: [] };
  }
  const stripped = raw
    .replace(/^rs[_-]?/i, '')
    .replace(/[^a-zA-Z0-9]/g, '');
  if (!stripped) {
    return { canonicalId: '', legacyId: '', raw, candidates: [raw] };
  }

  const upperBody = stripped.toUpperCase();
  const groups: string[] = [];
  for (let i = 0; i < upperBody.length; i += 4) {
    groups.push(upperBody.slice(i, i + 4));
  }
  const canonicalId = `RS-${groups.join('-')}`;
  const legacyId = `rs_${stripped.toLowerCase()}`;

  const candidates = Array.from(
    new Set(
      [canonicalId, legacyId, raw].filter((id) => /^[a-zA-Z0-9_-]{6,64}$/.test(id))
    )
  );

  return {
    canonicalId,
    legacyId,
    raw,
    candidates,
  };
}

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

export function getLegacyVerificationCode(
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

/**
 * Generates a deterministic canonical verification code (`RS-XXXX-XXXX-XXXX-XXXX`)
 * backed by the exact same underlying hash as legacy `rs_xxxxxxxxxxxxxxxx` codes.
 */
export function getVerificationCode(
  principalId: string | undefined | null,
  classId: string,
  studentId: string
): string {
  const legacy = getLegacyVerificationCode(principalId, classId, studentId);
  return normalizeVerificationCode(legacy).canonicalId;
}

export function formatVerificationCodeDisplay(code: string): string {
  const normalized = normalizeVerificationCode(code);
  return normalized.canonicalId || 'RS-VERIFY';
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
  const canonical = normalizeVerificationCode(code).canonicalId || String(code || '').trim();
  return `${base}/verify?code=${encodeURIComponent(canonical)}`;
}

let activeSessionVerificationPrincipalId = '';

export function setActiveVerificationPrincipalId(principalId?: string | null): void {
  activeSessionVerificationPrincipalId =
    principalId && principalId.trim() ? cleanId(principalId, '') : '';
}

export function getActiveVerificationPrincipalId(): string {
  return activeSessionVerificationPrincipalId;
}

export function resolveVerificationPrincipalId(
  studentPrincipalId?: string | null,
  classPrincipalId?: string | null,
  configPrincipalId?: string | null
): string {
  if (activeSessionVerificationPrincipalId) {
    return activeSessionVerificationPrincipalId;
  }
  if (auth.currentUser?.uid) {
    return cleanId(auth.currentUser.uid, 'school');
  }
  const candidate = configPrincipalId || classPrincipalId || studentPrincipalId;
  if (candidate && candidate.trim()) {
    return cleanId(candidate, 'school');
  }
  return 'school';
}

function getEnvDatabaseId(): string | null {
  try {
    const envVal = (import.meta as { env?: Record<string, string | undefined> }).env
      ?.VITE_FIREBASE_DATABASE_ID;
    if (envVal && isValidDatabaseId(envVal.trim())) {
      return envVal.trim();
    }
  } catch {
    // Ignore env access failures
  }
  return null;
}

export function getVerificationWriteDatabaseIds(principalId?: string | null): string[] {
  const activeDbId = getDatabaseIdForPrincipal(principalId);
  const envDbId = getEnvDatabaseId();
  return Array.from(
    new Set(
      [activeDbId, PRIMARY_DATABASE_ID, envDbId, '(default)'].filter(
        (id): id is string => Boolean(id && isValidDatabaseId(id))
      )
    )
  );
}

export function getVerificationQueryDatabaseIds(): string[] {
  const envDbId = getEnvDatabaseId();
  return Array.from(
    new Set(
      [PRIMARY_DATABASE_ID, envDbId, '(default)', ...DATABASE_SHARDS].filter(
        (id): id is string => Boolean(id && isValidDatabaseId(id))
      )
    )
  );
}

/**
 * Builds the exact 26-key verifiedResults document payload matching `firestore.rules`.
 */
export function buildVerifiedResultPayload(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  result: ComputedStudentResult,
  verificationCodeOverride?: string
): VerifiedResultRecord {
  const principalId = resolveVerificationPrincipalId(
    result.student.principalId,
    schoolClass.principalId,
    schoolConfig.principalId
  );
  const classId = cleanId(schoolClass.id, 'class');
  const studentId = cleanId(result.student.id, 'student');
  const verificationCode = verificationCodeOverride
    ? cleanId(verificationCodeOverride, 'RS-VERIFY')
    : getVerificationCode(principalId, classId, studentId);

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
  const mappedSubjects: VerifiedSubjectEntry[] = safeSubjectDetails
    .filter((sd) => Number(sd?.maxMarks) > 0)
    .slice(0, 15)
    .map((sd) => ({
      name: cleanText(sd.subjectName, 60) || 'Subject',
      maxMarks: toFiniteClampedNumber(sd.maxMarks, 1, 10000, 100),
      obtainedMarks: toFiniteClampedNumber(sd.obtainedMarks, 0, 10000, 0),
      isAbsent: Boolean(sd.isAbsent),
      passed: Boolean(sd.passed),
      grade: cleanText(sd.grade, 8) || '—',
    }));

  const safeTotalObtained = toFiniteClampedNumber(result.totalObtained, 0, 100000, 0);
  const safeTotalMax = toFiniteClampedNumber(result.totalMax, 1, 100000, 100);
  const safeStatus: 'PASS' | 'FAIL' | 'ABSENT' =
    result.statusLabel === 'PASS' || result.statusLabel === 'ABSENT' ? result.statusLabel : 'FAIL';
  const safeGrade = cleanText(result.grade, 10) || '—';

  const subjects: VerifiedSubjectEntry[] =
    mappedSubjects.length > 0
      ? mappedSubjects
      : [
          {
            name: 'General',
            maxMarks: Math.min(10000, Math.max(1, safeTotalMax)),
            obtainedMarks: Math.min(10000, Math.max(0, safeTotalObtained)),
            isAbsent: safeStatus === 'ABSENT',
            passed: safeStatus === 'PASS',
            grade: cleanText(safeGrade, 8) || '—',
          },
        ];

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
    rollNo: cleanText(result.student.rollNo, 30) || 'N/A',
    studentName: cleanText(result.student.name, 80) || 'Student',
    fatherName: cleanText(result.student.fatherName, 80),
    totalObtained: safeTotalObtained,
    totalMax: safeTotalMax,
    percentage: toFiniteClampedNumber(result.percentage, 0, 100, 0),
    grade: safeGrade,
    statusLabel: safeStatus,
    displayStatusLabel: cleanText(result.displayStatusLabel || safeStatus, 24) || safeStatus,
    positionLabel: cleanText(result.positionLabel, 20) || '—',
    passingPercentage: toFiniteClampedNumber(
      schoolClass.passingPercentage || schoolConfig.passingPercentage,
      1,
      90,
      33
    ),
    totalDays: toFiniteClampedNumber(result.combinedTotalDays, 0, 3660, 0),
    presentDays: toFiniteClampedNumber(result.combinedPresentDays, 0, 3660, 0),
    attendancePercentage: toFiniteClampedNumber(result.attendancePercentage, 0, 100, 0),
    remarks: cleanText(finalRemark, 300),
    subjects,
  };
}

const LEGACY_DIGEST_CACHE_KEY = 'rs_verified_digests_v1';
const DIGEST_CACHE_KEY = 'rs_verified_digests_v2';
const MAX_CACHED_DIGESTS = 5000;
const CONCURRENT_WRITES = 4;
const publishedDigestCache = new Map<string, string>();
const inFlightPublishes = new Map<string, Promise<PublishVerificationOutcome>>();
let digestCacheHydrated = false;

function computePayloadDigest(payload: VerifiedResultRecord): string {
  // Bump digest salt v2 so legacy entries without dual-write canonicalId re-sync once automatically
  const raw = `v2::${JSON.stringify(payload)}`;
  return mixHash(raw, 0xc2b2ae35).slice(0, 16);
}

function hydrateDigestCache(): void {
  if (digestCacheHydrated) return;
  digestCacheHydrated = true;
  if (typeof window === 'undefined') return;
  try {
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

function saveDigestCache(codes: string[], digest: string): void {
  hydrateDigestCache();
  for (const code of codes) {
    if (code) publishedDigestCache.set(code, digest);
  }
  flushDigestCache();
}

export function isCodeMarkedSyncedInSession(code: string): boolean {
  hydrateDigestCache();
  const norm = normalizeVerificationCode(code);
  return Boolean(
    (norm.canonicalId && publishedDigestCache.has(norm.canonicalId)) ||
      (norm.legacyId && publishedDigestCache.has(norm.legacyId))
  );
}

/**
 * Checks synchronously (with zero network requests) whether the exact current result payload
 * matches the last QR payload digest synced to Firestore in this browser.
 * Any edit to marks/fields changes the digest and immediately returns `false`.
 */
export function isStudentResultQrSynced(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  result: ComputedStudentResult
): boolean {
  hydrateDigestCache();
  const payload = buildVerifiedResultPayload(schoolConfig, schoolClass, result);
  const { canonicalId, legacyId, canonicalPayload } = buildDualPayloadsFromBase(payload);
  const digest = computePayloadDigest(canonicalPayload);
  return (
    publishedDigestCache.get(canonicalId) === digest &&
    publishedDigestCache.get(legacyId) === digest
  );
}

function getErrorCode(err: unknown): string {
  return (err as { code?: string } | null)?.code || '';
}

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err ?? '');
}

const SAFE_TEXT_DISALLOWED_RE =
  /(<\s*(script|iframe|object|embed|style|img|svg|link|meta)\b|\bon[a-z]+\s*=|\b(javascript|vbscript)\s*:|data\s*:\s*(text\/html|image\/svg))/i;

function isValidRuleId(val: unknown): boolean {
  return typeof val === 'string' && val.length >= 1 && val.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(val);
}

function isSafeRulePlainText(val: unknown, minLen: number, maxLen: number): boolean {
  return (
    typeof val === 'string' &&
    val.length >= minLen &&
    val.length <= maxLen &&
    !SAFE_TEXT_DISALLOWED_RE.test(val)
  );
}

/**
 * Validates every field locally against `firestore.rules` `isValidVerifiedResult`
 * so invalid payloads fail immediately with exact field diagnostics.
 */
export function validateVerifiedPayloadLocally(
  payload: VerifiedResultRecord,
  docId: string
): string[] {
  const issues: string[] = [];
  if (payload.verificationCode !== docId) {
    issues.push(`verificationCode ("${payload.verificationCode}") !== docId ("${docId}")`);
  }
  if (!isValidRuleId(payload.verificationCode)) issues.push('verificationCode invalid ID');
  if (!isValidRuleId(payload.principalId)) issues.push(`principalId invalid ("${payload.principalId}")`);
  if (!isValidRuleId(payload.classId)) issues.push(`classId invalid ("${payload.classId}")`);
  if (!isValidRuleId(payload.studentId)) issues.push(`studentId invalid ("${payload.studentId}")`);

  if (!isSafeRulePlainText(payload.schoolName, 1, 120)) issues.push('schoolName must be 1..120 safe chars');
  if (!isSafeRulePlainText(payload.subtitle, 0, 160)) issues.push('subtitle invalid (0..160 safe chars)');
  if (!isSafeRulePlainText(payload.reportTitle, 1, 120)) issues.push('reportTitle must be 1..120 safe chars');
  if (!isSafeRulePlainText(payload.examSession, 0, 80)) issues.push('examSession invalid (0..80 safe chars)');
  if (!isSafeRulePlainText(payload.className, 1, 80)) issues.push('className must be 1..80 safe chars');
  if (!isSafeRulePlainText(payload.rollNo, 1, 30)) issues.push('rollNo must be 1..30 safe chars');
  if (!isSafeRulePlainText(payload.studentName, 1, 80)) issues.push('studentName must be 1..80 safe chars');
  if (!isSafeRulePlainText(payload.fatherName, 0, 80)) issues.push('fatherName invalid (0..80 safe chars)');
  if (!isSafeRulePlainText(payload.grade, 0, 10)) issues.push('grade invalid (0..10 safe chars)');
  if (!['PASS', 'FAIL', 'ABSENT'].includes(payload.statusLabel)) issues.push('statusLabel invalid');
  if (!isSafeRulePlainText(payload.displayStatusLabel, 1, 24)) issues.push('displayStatusLabel must be 1..24 chars');
  if (!isSafeRulePlainText(payload.positionLabel, 0, 20)) issues.push('positionLabel invalid (0..20 chars)');
  if (!isSafeRulePlainText(payload.remarks, 0, 300)) issues.push('remarks invalid (0..300 safe chars)');

  if (typeof payload.totalObtained !== 'number' || !Number.isFinite(payload.totalObtained) || payload.totalObtained < 0 || payload.totalObtained > 100000) {
    issues.push(`totalObtained out of range (${String(payload.totalObtained)})`);
  }
  if (typeof payload.totalMax !== 'number' || !Number.isFinite(payload.totalMax) || payload.totalMax < 1 || payload.totalMax > 100000) {
    issues.push(`totalMax out of range (${String(payload.totalMax)})`);
  }
  if (typeof payload.percentage !== 'number' || !Number.isFinite(payload.percentage) || payload.percentage < 0 || payload.percentage > 100) {
    issues.push(`percentage out of range (${String(payload.percentage)})`);
  }
  if (typeof payload.passingPercentage !== 'number' || !Number.isFinite(payload.passingPercentage) || payload.passingPercentage < 1 || payload.passingPercentage > 90) {
    issues.push(`passingPercentage out of range (${String(payload.passingPercentage)})`);
  }
  if (typeof payload.totalDays !== 'number' || !Number.isFinite(payload.totalDays) || payload.totalDays < 0 || payload.totalDays > 3660) {
    issues.push(`totalDays out of range (${String(payload.totalDays)})`);
  }
  if (typeof payload.presentDays !== 'number' || !Number.isFinite(payload.presentDays) || payload.presentDays < 0 || payload.presentDays > 3660) {
    issues.push(`presentDays out of range (${String(payload.presentDays)})`);
  }
  if (typeof payload.attendancePercentage !== 'number' || !Number.isFinite(payload.attendancePercentage) || payload.attendancePercentage < 0 || payload.attendancePercentage > 100) {
    issues.push(`attendancePercentage out of range (${String(payload.attendancePercentage)})`);
  }

  if (!Array.isArray(payload.subjects) || payload.subjects.length < 1 || payload.subjects.length > 15) {
    issues.push(`subjects must have 1..15 entries (got ${Array.isArray(payload.subjects) ? payload.subjects.length : 'non-array'})`);
  } else {
    payload.subjects.forEach((s, idx) => {
      const keys = Object.keys(s as unknown as Record<string, unknown>);
      if (keys.length !== 6) {
        issues.push(`subjects[${idx}] has unexpected keys (${keys.join(',')})`);
      }
      if (!isSafeRulePlainText(s.name, 1, 60)) issues.push(`subjects[${idx}].name invalid`);
      if (typeof s.maxMarks !== 'number' || !Number.isFinite(s.maxMarks) || s.maxMarks < 1 || s.maxMarks > 10000) {
        issues.push(`subjects[${idx}].maxMarks out of range (${String(s.maxMarks)})`);
      }
      if (typeof s.obtainedMarks !== 'number' || !Number.isFinite(s.obtainedMarks) || s.obtainedMarks < 0 || s.obtainedMarks > 10000) {
        issues.push(`subjects[${idx}].obtainedMarks out of range (${String(s.obtainedMarks)})`);
      }
      if (typeof s.isAbsent !== 'boolean') issues.push(`subjects[${idx}].isAbsent not boolean`);
      if (typeof s.passed !== 'boolean') issues.push(`subjects[${idx}].passed not boolean`);
      if (!isSafeRulePlainText(s.grade, 0, 8)) issues.push(`subjects[${idx}].grade invalid`);
    });
  }
  return issues;
}

function formatSyncError(err: unknown, payloadPrincipalId?: string): string {
  const code = getErrorCode(err);
  const msg = getErrorMessage(err);
  if (code === 'permission-denied' || /permission/i.test(msg)) {
    const uid = auth.currentUser?.uid || 'none';
    const pid = payloadPrincipalId || 'none';
    const hint =
      uid !== 'none' && pid !== 'none' && uid !== pid
        ? ` [signed-in uid=${uid} vs payload.principalId=${pid}]`
        : ` [uid=${uid}, payload.principalId=${pid}]`;
    return `Permission denied (${code || 'permission-denied'})${hint}: ${msg.slice(0, 100)}`;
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
  return `${code ? `[${code}] ` : ''}${msg.slice(0, 120) || 'Failed to sync QR verification record.'}`;
}

function buildDualPayloadsFromBase(basePayload: VerifiedResultRecord): {
  canonicalId: string;
  legacyId: string;
  canonicalPayload: VerifiedResultRecord;
  legacyPayload: VerifiedResultRecord;
} {
  const activePrincipal = resolveVerificationPrincipalId(
    basePayload.principalId,
    basePayload.principalId,
    basePayload.principalId
  );
  const normalizedBase: VerifiedResultRecord = {
    ...basePayload,
    principalId: activePrincipal,
  };
  const norm = normalizeVerificationCode(normalizedBase.verificationCode);
  const canonicalId = norm.canonicalId || normalizedBase.verificationCode;
  const legacyId = norm.legacyId || normalizedBase.verificationCode.toLowerCase();
  return {
    canonicalId,
    legacyId,
    canonicalPayload: { ...normalizedBase, verificationCode: canonicalId },
    legacyPayload: { ...normalizedBase, verificationCode: legacyId },
  };
}

const DB_WRITE_TIMEOUT_MS = 10000;
const DB_READ_TIMEOUT_MS = 4000;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`);
      (err as { code?: string }).code = 'deadline-exceeded';
      reject(err);
    }, timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

async function writePairToDatabase(
  dbId: string,
  canonicalId: string,
  legacyId: string,
  canonicalWriteObj: Record<string, unknown>,
  legacyWriteObj: Record<string, unknown>
): Promise<void> {
  const targetDb = getDbById(dbId);
  console.log('[QR Sync Debug]', {
    authUid: auth.currentUser?.uid,
    docId: canonicalId,
    payloadPrincipalId: canonicalWriteObj.principalId,
    databaseId: dbId,
    projectId: targetDb.app.options.projectId,
  });
  const canonicalPromise = withTimeout(
    setDoc(doc(targetDb, 'verifiedResults', canonicalId), canonicalWriteObj),
    DB_WRITE_TIMEOUT_MS,
    `setDoc(${dbId}/verifiedResults/${canonicalId})`
  );

  if (legacyId && legacyId !== canonicalId) {
    console.log('[QR Sync Debug]', {
      authUid: auth.currentUser?.uid,
      docId: legacyId,
      payloadPrincipalId: legacyWriteObj.principalId,
      databaseId: dbId,
      projectId: targetDb.app.options.projectId,
    });
    const legacyPromise = withTimeout(
      setDoc(doc(targetDb, 'verifiedResults', legacyId), legacyWriteObj),
      DB_WRITE_TIMEOUT_MS,
      `setDoc(${dbId}/verifiedResults/${legacyId})`
    ).catch((legacyErr) => {
      console.warn(`[QR Verify] Legacy mirror setDoc failed on "${dbId}" (${legacyId}):`, {
        errorCode: getErrorCode(legacyErr),
        errorMessage: getErrorMessage(legacyErr),
      });
    });
    await Promise.all([canonicalPromise, legacyPromise]);
  } else {
    await canonicalPromise;
  }
}

/**
 * Publishes a pre-built VerifiedResultRecord (used by offline sync queue `publishVerified`).
 */
export async function publishDirectVerifiedPayload(
  basePayload: VerifiedResultRecord
): Promise<PublishVerificationOutcome> {
  const { canonicalId, legacyId, canonicalPayload, legacyPayload } =
    buildDualPayloadsFromBase(basePayload);

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      code: canonicalId,
      legacyCode: legacyId,
      ok: false,
      queuedOffline: true,
      error: 'Offline — connect to internet to sync QR link.',
    };
  }

  if (!auth.currentUser) {
    return {
      code: canonicalId,
      legacyCode: legacyId,
      ok: false,
      error: 'Sign in required to sync QR verification record.',
    };
  }

  const validationIssues = validateVerifiedPayloadLocally(canonicalPayload, canonicalId);
  if (validationIssues.length > 0) {
    const issueSummary = `Invalid payload fields: ${validationIssues.join('; ')}`;
    console.error('[QR Verify] Local payload validation failed before setDoc:', {
      canonicalId,
      issues: validationIssues,
      payload: canonicalPayload,
    });
    return {
      code: canonicalId,
      legacyCode: legacyId,
      ok: false,
      rawErrorCode: 'invalid-argument',
      error: issueSummary,
    };
  }

  const dbIds = getVerificationWriteDatabaseIds(canonicalPayload.principalId);
  const primaryTargetDbId = dbIds[0] || PRIMARY_DATABASE_ID;
  const secondaryDbIds = dbIds.filter((id) => id !== primaryTargetDbId);
  const syncedDatabases: string[] = [];
  let primaryError: unknown = null;

  const ts = serverTimestamp();
  const canonicalWriteObj = { ...canonicalPayload, verifiedAt: ts };
  const legacyWriteObj = { ...legacyPayload, verifiedAt: ts };

  console.info('[QR Verify] Publishing verifiedResults payload:', {
    primaryDbId: primaryTargetDbId,
    secondaryDbIds,
    canonicalId,
    legacyId,
    payloadPrincipalId: canonicalPayload.principalId,
    authUid: auth.currentUser?.uid || null,
    principalMatchesUid: auth.currentUser?.uid === canonicalPayload.principalId,
    keysCount: Object.keys(canonicalWriteObj).length,
  });

  // 1. Write to the primary named database first (10s hard timeout)
  try {
    await writePairToDatabase(
      primaryTargetDbId,
      canonicalId,
      legacyId,
      canonicalWriteObj,
      legacyWriteObj
    );
    syncedDatabases.push(primaryTargetDbId);
  } catch (err) {
    primaryError = err;
    console.error(`[QR Verify] setDoc failed on database "${primaryTargetDbId}":`, {
      databaseId: primaryTargetDbId,
      canonicalId,
      legacyId,
      errorCode: getErrorCode(err),
      errorMessage: getErrorMessage(err),
      authUid: auth.currentUser?.uid || null,
      authEmail: auth.currentUser?.email || null,
      emailVerified: Boolean(auth.currentUser?.emailVerified),
      payloadPrincipalId: canonicalPayload.principalId,
      principalMatchesAuthUid: auth.currentUser?.uid === canonicalPayload.principalId,
      classId: canonicalPayload.classId,
      studentId: canonicalPayload.studentId,
      subjectsCount: canonicalPayload.subjects.length,
      payloadKeys: Object.keys(canonicalWriteObj),
      payload: canonicalWriteObj,
    });
  }

  // 2. If primary succeeded, mirror to secondary DBs (`(default)` etc.) asynchronously
  //    via Promise.allSettled + 5s timeouts so a missing `(default)` DB NEVER hangs the UI.
  if (syncedDatabases.length > 0) {
    if (secondaryDbIds.length > 0) {
      void Promise.allSettled(
        secondaryDbIds.map((dbId) =>
          writePairToDatabase(dbId, canonicalId, legacyId, canonicalWriteObj, legacyWriteObj)
        )
      );
    }
    const digest = computePayloadDigest(canonicalPayload);
    saveDigestCache([canonicalId, legacyId], digest);
    saveVerifiedResultCache([canonicalId, legacyId], canonicalPayload);
    return {
      code: canonicalId,
      legacyCode: legacyId,
      ok: true,
      syncedDatabases,
    };
  }

  // 3. Primary failed: try secondary databases via Promise.allSettled (5s timeout each)
  if (secondaryDbIds.length > 0) {
    const settled = await Promise.allSettled(
      secondaryDbIds.map(async (dbId) => {
        await writePairToDatabase(dbId, canonicalId, legacyId, canonicalWriteObj, legacyWriteObj);
        return dbId;
      })
    );
    settled.forEach((res) => {
      if (res.status === 'fulfilled') {
        syncedDatabases.push(res.value);
      }
    });
    if (syncedDatabases.length > 0) {
      const digest = computePayloadDigest(canonicalPayload);
      saveDigestCache([canonicalId, legacyId], digest);
      saveVerifiedResultCache([canonicalId, legacyId], canonicalPayload);
      return {
        code: canonicalId,
        legacyCode: legacyId,
        ok: true,
        syncedDatabases,
      };
    }
  }

  return {
    code: canonicalId,
    legacyCode: legacyId,
    ok: false,
    rawErrorCode: getErrorCode(primaryError),
    error: formatSyncError(primaryError, canonicalPayload.principalId),
  };
}

export async function publishVerifiedResultWithStatus(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  result: ComputedStudentResult,
  options?: { force?: boolean; queueIfOffline?: boolean }
): Promise<PublishVerificationOutcome> {
  const canonicalPayload = buildVerifiedResultPayload(schoolConfig, schoolClass, result);
  const { canonicalId, legacyId } = buildDualPayloadsFromBase(canonicalPayload);

  // Always update local verified cache for instant local access
  saveVerifiedResultCache([canonicalId, legacyId], canonicalPayload);

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    if (options?.queueIfOffline === true) {
      enqueuePendingOp('publishVerified', canonicalPayload);
    }
    return {
      code: canonicalId,
      legacyCode: legacyId,
      ok: false,
      queuedOffline: options?.queueIfOffline === true,
      error: 'Offline — connect to internet and click Retry Sync to publish QR.',
    };
  }

  if (!auth.currentUser) {
    return {
      code: canonicalId,
      legacyCode: legacyId,
      ok: false,
      error: 'Sign in required to sync QR verification record.',
    };
  }

  hydrateDigestCache();
  const digest = computePayloadDigest(canonicalPayload);
  if (
    !options?.force &&
    publishedDigestCache.get(canonicalId) === digest &&
    publishedDigestCache.get(legacyId) === digest
  ) {
    return { code: canonicalId, legacyCode: legacyId, ok: true, skipped: true };
  }

  const existing = inFlightPublishes.get(canonicalId);
  if (existing && !options?.force) {
    return existing;
  }

  const task = publishDirectVerifiedPayload(canonicalPayload).finally(() => {
    inFlightPublishes.delete(canonicalId);
  });

  inFlightPublishes.set(canonicalId, task);
  return task;
}

export async function publishVerifiedResult(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  result: ComputedStudentResult,
  options?: { force?: boolean; queueIfOffline?: boolean }
): Promise<string> {
  const outcome = await publishVerifiedResultWithStatus(schoolConfig, schoolClass, result, options);
  return outcome.code;
}

interface PreparedVerificationItem {
  canonicalId: string;
  legacyId: string;
  digest: string;
  canonicalPayload: VerifiedResultRecord;
}

export interface ClassResultEntry {
  schoolClass: SchoolClass;
  result: ComputedStudentResult;
}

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
    const { canonicalId, legacyId } = buildDualPayloadsFromBase(payload);
    if (seenCodes.has(canonicalId)) {
      alreadyVerified += 1;
      continue;
    }
    seenCodes.add(canonicalId);
    const digest = computePayloadDigest(payload);
    if (
      publishedDigestCache.get(canonicalId) === digest &&
      publishedDigestCache.get(legacyId) === digest
    ) {
      alreadyVerified += 1;
    } else {
      pending += 1;
    }
  }
  return { total: entries.length, alreadyVerified, pending };
}

export async function publishVerifiedResultsAllClasses(
  schoolConfig: SchoolConfig,
  entries: ClassResultEntry[],
  options?: {
    force?: boolean;
    queueIfOffline?: boolean;
    onProgress?: (done: number, total: number) => void;
  }
): Promise<BatchPublishSummary> {
  const summary: BatchPublishSummary = { synced: 0, skipped: 0, failed: 0, queuedOffline: 0 };
  const totalInput = entries.length;
  if (totalInput === 0) return summary;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    if (options?.queueIfOffline) {
      for (const entry of entries) {
        const payload = buildVerifiedResultPayload(schoolConfig, entry.schoolClass, entry.result);
        const { canonicalId, legacyId } = buildDualPayloadsFromBase(payload);
        saveVerifiedResultCache([canonicalId, legacyId], payload);
        enqueuePendingOp('publishVerified', payload);
        summary.queuedOffline = (summary.queuedOffline || 0) + 1;
      }
    }
    return {
      synced: 0,
      skipped: 0,
      failed: totalInput,
      queuedOffline: summary.queuedOffline,
      lastError: 'Offline — queued in offline sync queue and will auto-publish when online.',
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
    let basePayload: VerifiedResultRecord;
    try {
      basePayload = buildVerifiedResultPayload(schoolConfig, entry.schoolClass, entry.result);
    } catch (err) {
      summary.failed += 1;
      summary.lastError = err instanceof Error ? err.message : 'Invalid student result payload.';
      console.warn('Skipping malformed QR result payload:', err);
      continue;
    }
    const { canonicalId, legacyId, canonicalPayload } = buildDualPayloadsFromBase(basePayload);
    if (seenCodes.has(canonicalId)) {
      summary.skipped += 1;
      continue;
    }
    seenCodes.add(canonicalId);
    const digest = computePayloadDigest(canonicalPayload);
    if (
      !options?.force &&
      publishedDigestCache.get(canonicalId) === digest &&
      publishedDigestCache.get(legacyId) === digest
    ) {
      summary.skipped += 1;
      continue;
    }
    toWrite.push({ canonicalId, legacyId, digest, canonicalPayload });
  }

  const totalToTrack = toWrite.length + summary.skipped;
  let done = summary.skipped;
  if (done > 0) {
    options?.onProgress?.(done, totalToTrack);
  }

  if (toWrite.length === 0) {
    return summary;
  }

  // Write per student individually using setDoc (10s timeout) so one failing student never blocks others
  let nextIdx = 0;
  const workerCount = Math.min(CONCURRENT_WRITES, toWrite.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIdx < toWrite.length) {
      const idx = nextIdx;
      nextIdx += 1;
      const item = toWrite[idx];
      try {
        const outcome = await publishDirectVerifiedPayload(item.canonicalPayload);
        if (outcome.ok) {
          summary.synced += 1;
          publishedDigestCache.set(item.canonicalId, item.digest);
          if (item.legacyId) publishedDigestCache.set(item.legacyId, item.digest);
        } else {
          const errText = outcome.error || 'Failed to sync QR verification record.';
          summary.failed += 1;
          summary.lastError = errText;
          if (!summary.failedStudents) summary.failedStudents = [];
          if (summary.failedStudents.length < 25) {
            summary.failedStudents.push({
              studentName: item.canonicalPayload.studentName,
              rollNo: item.canonicalPayload.rollNo,
              code: item.canonicalId,
              error: errText,
            });
          }
        }
      } catch (err) {
        const errText = formatSyncError(err, item.canonicalPayload.principalId);
        summary.failed += 1;
        summary.lastError = errText;
        if (!summary.failedStudents) summary.failedStudents = [];
        if (summary.failedStudents.length < 25) {
          summary.failedStudents.push({
            studentName: item.canonicalPayload.studentName,
            rollNo: item.canonicalPayload.rollNo,
            code: item.canonicalId,
            error: errText,
          });
        }
      } finally {
        done += 1;
        options?.onProgress?.(Math.min(done, totalToTrack), totalToTrack);
      }
    }
  });

  await Promise.allSettled(workers);

  if (summary.synced > 0) {
    flushDigestCache();
  }

  return summary;
}

export async function publishVerifiedResultsBatch(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  results: ComputedStudentResult[],
  options?: {
    force?: boolean;
    queueIfOffline?: boolean;
    onProgress?: (done: number, total: number) => void;
  }
): Promise<BatchPublishSummary> {
  return publishVerifiedResultsAllClasses(
    schoolConfig,
    results.map((result) => ({ schoolClass, result })),
    options
  );
}

/**
 * Checks whether a verification doc currently exists on the school's Firestore DB.
 */
export async function verifyCloudRecordExists(
  rawCode: string,
  principalId?: string | null
): Promise<{ exists: boolean; databaseId?: string; docId?: string; error?: string }> {
  const norm = normalizeVerificationCode(rawCode);
  if (norm.candidates.length === 0) {
    return { exists: false, error: 'Invalid verification code' };
  }
  const dbIds = getVerificationWriteDatabaseIds(principalId);
  const primaryDbId = dbIds[0] || PRIMARY_DATABASE_ID;

  // Probe primary database first with 4s timeout per doc
  const targetPrimary = getDbById(primaryDbId);
  for (const docId of norm.candidates) {
    try {
      const snap = await withTimeout(
        getDoc(doc(targetPrimary, 'verifiedResults', docId)),
        DB_READ_TIMEOUT_MS,
        `getDoc(${primaryDbId}/verifiedResults/${docId})`
      );
      if (snap.exists()) {
        return { exists: true, databaseId: primaryDbId, docId };
      }
    } catch (err) {
      if (!isDatabaseUnavailableError(err) && getErrorCode(err) !== 'deadline-exceeded') {
        return { exists: false, error: formatSyncError(err, principalId || undefined) };
      }
    }
  }

  // Parallel non-blocking probe on secondary databases
  const secondaryDbIds = dbIds.filter((id) => id !== primaryDbId);
  if (secondaryDbIds.length > 0) {
    const probes = await Promise.allSettled(
      secondaryDbIds.flatMap((dbId) =>
        norm.candidates.map(async (docId) => {
          const snap = await withTimeout(
            getDoc(doc(getDbById(dbId), 'verifiedResults', docId)),
            DB_READ_TIMEOUT_MS,
            `getDoc(${dbId}/verifiedResults/${docId})`
          );
          if (snap.exists()) return { dbId, docId };
          throw new Error('not-found');
        })
      )
    );
    const hit = probes.find((p) => p.status === 'fulfilled') as
      | PromiseFulfilledResult<{ dbId: string; docId: string }>
      | undefined;
    if (hit) {
      return { exists: true, databaseId: hit.value.dbId, docId: hit.value.docId };
    }
  }

  return { exists: false };
}

interface LocalStudentMatch {
  schoolConfig: SchoolConfig;
  schoolClass: SchoolClass;
  computedResult: ComputedStudentResult;
  canonicalId: string;
  legacyId: string;
  payload: VerifiedResultRecord;
}

function findExactStudentInOfflineStore(rawCode: string): LocalStudentMatch | null {
  if (typeof window === 'undefined') return null;
  const norm = normalizeVerificationCode(rawCode);
  const targetIds = new Set(norm.candidates.map((c) => c.toLowerCase()));
  if (targetIds.size === 0) return null;

  const configs = loadAllCachedSchoolConfigs();
  const classes = loadCachedClasses();
  const studentsByClass = loadAllCachedStudentsMap();
  if (Object.keys(studentsByClass).length === 0) return null;

  const defaultConfig: SchoolConfig = configs[0] || {
    schoolName: 'Result Studio School',
    subtitle: '',
    address: '',
    reportTitle: 'Student Personal Report',
    examSession: 'Session 2026',
    logoDataUrl: '',
    passingPercentage: 33,
    globalResultsLocked: false,
    principalSignatureLabel: 'Principal Signature',
    teacherSignatureLabel: 'Class Teacher Signature',
  };

  for (const [classId, studentList] of Object.entries(studentsByClass)) {
    if (!Array.isArray(studentList) || studentList.length === 0) continue;
    const schoolClass: SchoolClass = classes.find((c) => c.id === classId) || {
      id: classId,
      classKey: classId,
      name: 'Class',
      section: '',
      examTitle: defaultConfig.examSession || 'Result',
      passingPercentage: defaultConfig.passingPercentage || 33,
      resultsLocked: false,
      subjects: [],
    };
    const matchedConfig =
      configs.find(
        (cfg) => cfg.principalId && cfg.principalId === schoolClass.principalId
      ) || defaultConfig;

    const computedList = computeClassResults(
      schoolClass,
      studentList,
      schoolClass.passingPercentage || matchedConfig.passingPercentage || 33,
      undefined,
      {
        failStatusLabel: matchedConfig.failStatusLabel,
        failGradeLabel: matchedConfig.failGradeLabel,
        gradingScale: matchedConfig.gradingScale,
      }
    );

    for (const computed of computedList) {
      const stu = computed.student as StudentRecord & { verificationCode?: string };
      const principalCandidates = Array.from(
        new Set(
          [
            resolveVerificationPrincipalId(
              stu.principalId,
              schoolClass.principalId,
              matchedConfig.principalId
            ),
            stu.principalId,
            schoolClass.principalId,
            matchedConfig.principalId,
            auth.currentUser?.uid,
            'main',
            'school',
          ].filter((v): v is string => Boolean(v && v.trim()))
        )
      );

      for (const pid of principalCandidates) {
        const legacyCode = getLegacyVerificationCode(pid, schoolClass.id, stu.id);
        const canonicalCode = normalizeVerificationCode(legacyCode).canonicalId;
        const explicitCode = stu.verificationCode
          ? normalizeVerificationCode(stu.verificationCode)
          : null;

        const isExactMatch =
          targetIds.has(canonicalCode.toLowerCase()) ||
          targetIds.has(legacyCode.toLowerCase()) ||
          Boolean(
            explicitCode &&
              (targetIds.has(explicitCode.canonicalId.toLowerCase()) ||
                targetIds.has(explicitCode.legacyId.toLowerCase()))
          );

        if (isExactMatch) {
          const payload = buildVerifiedResultPayload(
            matchedConfig,
            schoolClass,
            computed,
            norm.canonicalId || canonicalCode
          );
          return {
            schoolConfig: matchedConfig,
            schoolClass,
            computedResult: computed,
            canonicalId: canonicalCode,
            legacyId: legacyCode,
            payload,
          };
        }
      }
    }
  }

  return null;
}

/**
 * Queries Firestore across all candidate databases (`primaryDb`, active shard, env DB, `(default)`)
 * and all normalized document IDs (`RS-XXXX-...`, `rs_...`, raw), returning full diagnostics.
 * Never returns another student's record on a code mismatch.
 */
export async function fetchVerifiedResultWithDiagnostics(
  rawCode: string
): Promise<VerificationLookupResult> {
  const norm = normalizeVerificationCode(rawCode);
  const dbIds = getVerificationQueryDatabaseIds();
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;

  const diagnostics: VerificationDiagnostics = {
    rawCode: norm.raw,
    canonicalId: norm.canonicalId,
    legacyId: norm.legacyId,
    databasesQueried: dbIds,
    docIdsChecked: norm.candidates,
    isOnline,
    isSignedIn: Boolean(auth.currentUser),
    authUid: auth.currentUser?.uid || null,
    authEmail: auth.currentUser?.email || null,
    matchedSource: null,
    matchedDatabaseId: null,
    matchedDocId: null,
    getDocErrors: [],
    localStudentMatched: false,
    localStudentLabel: null,
    localPublishAttempted: false,
    localPublishOk: false,
    localPublishError: null,
  };

  if (norm.candidates.length === 0) {
    return { record: null, diagnostics };
  }

  // 1. Query Firestore across all candidate databases & code formats via Promise.allSettled + 4s timeouts
  const readTasks = dbIds.map(async (dbId) => {
    const targetDb = getDbById(dbId);
    const localErrors: VerificationLookupErrorEntry[] = [];
    for (const docId of norm.candidates) {
      try {
        const snap = await withTimeout(
          getDoc(doc(targetDb, 'verifiedResults', docId)),
          DB_READ_TIMEOUT_MS,
          `getDoc(${dbId}/verifiedResults/${docId})`
        );
        if (snap.exists()) {
          return {
            found: true as const,
            dbId,
            docId,
            data: snap.data() as VerifiedResultRecord,
            errors: localErrors,
          };
        }
        localErrors.push({
          databaseId: dbId,
          docId,
          code: 'not-found',
          message: `Document verifiedResults/${docId} does not exist in "${dbId}"`,
        });
      } catch (err) {
        localErrors.push({
          databaseId: dbId,
          docId,
          code: getErrorCode(err) || 'error',
          message: getErrorMessage(err) || 'getDoc failed',
        });
      }
    }
    return { found: false as const, errors: localErrors };
  });

  const readSettled = await Promise.allSettled(readTasks);
  for (const outcome of readSettled) {
    if (outcome.status === 'fulfilled') {
      diagnostics.getDocErrors.push(...outcome.value.errors);
      if (outcome.value.found) {
        diagnostics.matchedSource = 'firestore';
        diagnostics.matchedDatabaseId = outcome.value.dbId;
        diagnostics.matchedDocId = outcome.value.docId;
        saveVerifiedResultCache(
          [norm.canonicalId, norm.legacyId, outcome.value.docId],
          outcome.value.data
        );
        return { record: outcome.value.data, diagnostics };
      }
    }
  }

  // 2. Offline fallback ONLY: exact local verified cache on this device (when offline)
  if (!isOnline) {
    const cachedRecord = loadVerifiedResultCache<VerifiedResultRecord>(norm.candidates);
    if (cachedRecord) {
      diagnostics.matchedSource = 'verified-cache';
      return { record: cachedRecord, diagnostics };
    }
  }

  // 3. Exact student match in local offline store (`ar_offline_students_by_class_v1`, etc.)
  const localMatch = findExactStudentInOfflineStore(rawCode);
  if (localMatch) {
    diagnostics.localStudentMatched = true;
    diagnostics.localStudentLabel = `${localMatch.payload.studentName} (Roll #${localMatch.payload.rollNo}, ${localMatch.payload.className})`;

    if (isOnline && auth.currentUser) {
      diagnostics.localPublishAttempted = true;
      const pubOutcome = await publishVerifiedResultWithStatus(
        localMatch.schoolConfig,
        localMatch.schoolClass,
        localMatch.computedResult,
        { force: true, queueIfOffline: false }
      );
      diagnostics.localPublishOk = pubOutcome.ok;
      if (!pubOutcome.ok) {
        diagnostics.localPublishError = pubOutcome.error || 'Unknown setDoc error';
      }
    } else if (!auth.currentUser) {
      diagnostics.localPublishError = 'Admin is not signed in on this browser session.';
    }

    diagnostics.matchedSource = 'local-store';
    saveVerifiedResultCache([norm.canonicalId, norm.legacyId], localMatch.payload);
    return { record: localMatch.payload, diagnostics };
  }

  // Check if offline/cached snapshot exists even if online but not in local students list
  const fallbackCache = loadVerifiedResultCache<VerifiedResultRecord>(norm.candidates);
  if (fallbackCache && !isOnline) {
    diagnostics.matchedSource = 'verified-cache';
    return { record: fallbackCache, diagnostics };
  }

  return { record: null, diagnostics };
}

export async function forcePublishFromLocalStore(
  rawCode: string
): Promise<PublishVerificationOutcome> {
  const localMatch = findExactStudentInOfflineStore(rawCode);
  if (!localMatch) {
    const norm = normalizeVerificationCode(rawCode);
    return {
      code: norm.canonicalId || rawCode,
      legacyCode: norm.legacyId,
      ok: false,
      error: 'No matching student found in localStorage offline store for this verification code.',
    };
  }
  return publishVerifiedResultWithStatus(
    localMatch.schoolConfig,
    localMatch.schoolClass,
    localMatch.computedResult,
    { force: true, queueIfOffline: true }
  );
}

export async function fetchVerifiedResultByCode(
  rawCode: string
): Promise<VerifiedResultRecord | null> {
  const { record } = await fetchVerifiedResultWithDiagnostics(rawCode);
  return record;
}
