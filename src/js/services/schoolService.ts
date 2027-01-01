import {
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Firestore,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_PRINCIPAL_EMAIL,
  DATABASE_SHARDS,
  DEFAULT_ACADEMY_SUBJECTS,
  DEFAULT_SCHOOL_CONFIG,
  OperationType,
  PRIMARY_DATABASE_ID,
  auth,
  getDatabaseIdForPrincipal,
  getDbById,
  getSecondaryCreatorAuth,
  handleFirestoreError,
  isWebsiteOwnerEmail,
  normalizeDatabaseId,
  primaryDb,
  registerPrincipalDatabase,
  runWithQuotaFailover,
  selectTargetDatabaseForNewPrincipal,
} from '../firebase';
import type {
  ActivityCategory,
  AdminLockDoc,
  AdminNoticeRecord,
  AdminNoticeSeverity,
  AdminNoticeTargetType,
  AdminWarningRecord,
  AdminWarningSeverity,
  AdminWarningType,
  AuditLogEntry,
  DailySnapshotRecord,
  DateSheetMode,
  DateSheetRecord,
  DateSheetRow,
  DateSheetTheme,
  DeletedBackupEntityType,
  DeletedBackupRecord,
  EnabledFeatures,
  PlanId,
  SchoolClass,
  SchoolConfig,
  StaffUser,
  StudentRecord,
  StudentRoundData,
  SubjectConfig,
  TeacherInvite,
  UserRole,
} from '../types/school';
import { getTodayScanDateKey, sanitizeEnabledFeatures } from '../utils/plans';
import {
  compressSnapshotJson,
  decompressSnapshotJson,
  formatSnapshotDateKey,
} from '../utils/snapshotCompress';
import type {
  AcademyBackupPayload,
  AllAcademiesBackupPayload,
} from '../utils/backupCrypto';
import {
  getFailGradeLabel,
  getFailStatusLabel,
  normalizeGradingScale,
} from '../utils/calculations';
import {
  cacheSchoolConfigForPrincipal,
  loadCachedSchoolConfigForPrincipal,
} from '../utils/offlineStore';
import {
  sanitizeEmail,
  sanitizeIdArray,
  sanitizeInt,
  sanitizeLogoUrl,
  sanitizeMarksMap,
  sanitizeRoundData,
  sanitizeRounds,
  sanitizeSubjects,
  sanitizeText,
} from '../utils/sanitize';

const MAX_BATCH_OPS = 450;

// Tracks active signed-in principal ID so legacy 1-arg helpers route to the right shard automatically
let activeSessionPrincipalId = '';

export function setActiveSessionPrincipalId(principalId: string): void {
  activeSessionPrincipalId = principalId ? sanitizeId(principalId) : '';
}

export function clearSessionTenantRouting(): void {
  activeSessionPrincipalId = '';
}

function resolveTenantPrincipalId(explicit?: string): string {
  if (explicit && explicit.trim()) return sanitizeId(explicit);
  return activeSessionPrincipalId;
}

type BatchOp = (batch: ReturnType<typeof writeBatch>) => void;

function commitOpsInBatches(targetDb: Firestore, ops: BatchOp[]): Promise<void> {
  if (ops.length === 0) return Promise.resolve();
  const commits: Promise<void>[] = [];
  for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
    const chunk = ops.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(targetDb);
    chunk.forEach((op) => op(batch));
    commits.push(batch.commit());
  }
  return Promise.all(commits).then(() => undefined);
}

// Dispatches a Firestore write into IndexedDB cache immediately without blocking UI.
// With persistentLocalCache, writes apply optimistically in-app and auto-sync when online.
function dispatchBackgroundWrite(
  task: () => Promise<void>,
  operationType: OperationType,
  path: string
): void {
  void task().catch((error) => {
    const raw = error instanceof Error ? error.message : String(error ?? '');
    if (/offline|unavailable|network/i.test(raw)) {
      return;
    }
    try {
      handleFirestoreError(error, operationType, path);
    } catch {
      // Already logged inside handleFirestoreError; never throw unhandled rejection
    }
  });
}

export function timestampToMillis(val: unknown): number | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'object' && val !== null) {
    const obj = val as { seconds?: number; nanoseconds?: number; toMillis?: () => number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') {
      return obj.seconds * 1000 + Math.floor((obj.nanoseconds || 0) / 1e6);
    }
  }
  return null;
}

function areMarksEqual(a?: Record<string, number>, b?: Record<string, number>): boolean {
  const ka = Object.keys(a || {});
  const kb = Object.keys(b || {});
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Number(a?.[k] ?? 0) === Number(b?.[k] ?? 0));
}

function areStringArraysEqual(a?: string[], b?: string[]): boolean {
  const aa = a || [];
  const bb = b || [];
  if (aa.length !== bb.length) return false;
  return aa.every((v, i) => v === bb[i]);
}

// Cuts Firestore student document storage size by ~50% on single-round classes
// (getStudentRoundEntry reads top-level marks/attendance/remarks automatically for round 1)
function compactRoundDataForStorage(
  student: Pick<
    StudentRecord,
    'marks' | 'absentSubjects' | 'isOverallAbsent' | 'totalDays' | 'presentDays' | 'lateDays' | 'remarks' | 'roundData'
  >
): StudentRecord['roundData'] | undefined {
  if (!student.roundData || typeof student.roundData !== 'object') return undefined;
  const entries = Object.entries(student.roundData);
  if (entries.length === 0) return undefined;

  const nonEmptyEntries = entries.filter(([, rd], idx) => {
    if (idx === 0) return true;
    const hasMarks = rd.marks && Object.keys(rd.marks).length > 0;
    const hasAbsent = (rd.absentSubjects && rd.absentSubjects.length > 0) || Boolean(rd.isOverallAbsent);
    const hasAttendance =
      (Number(rd.totalDays) || 0) > 0 || (Number(rd.presentDays) || 0) > 0 || (Number(rd.lateDays) || 0) > 0;
    const hasRemarks = Boolean((rd.remarks || '').trim());
    return hasMarks || hasAbsent || hasAttendance || hasRemarks;
  });

  if (nonEmptyEntries.length === 1) {
    const [, only] = nonEmptyEntries[0];
    const matchesTopLevel =
      areMarksEqual(only.marks, student.marks) &&
      areStringArraysEqual(only.absentSubjects, student.absentSubjects) &&
      Boolean(only.isOverallAbsent) === Boolean(student.isOverallAbsent) &&
      (Number(only.totalDays) || 0) === (Number(student.totalDays) || 0) &&
      (Number(only.presentDays) || 0) === (Number(student.presentDays) || 0) &&
      (Number(only.lateDays) || 0) === (Number(student.lateDays) || 0) &&
      (only.remarks || '') === (student.remarks || '');
    if (matchesTopLevel) {
      return undefined;
    }
  }

  return Object.fromEntries(nonEmptyEntries);
}

export function isStaffAccountDeactivated(user: StaffUser): boolean {
  return user.accountActive === false;
}

export function isStaffAccountExpired(user: StaffUser): boolean {
  if (isWebsiteOwnerEmail(user.email)) return false;
  const ms = timestampToMillis(user.expiresAt);
  if (ms === null) return false;
  return ms <= Date.now();
}

export function getRemainingDays(expiresAt: unknown): number | null {
  const ms = timestampToMillis(expiresAt);
  if (ms === null) return null;
  const diffMs = ms - Date.now();
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

export function computeExpiresAtFromDays(days: number): Timestamp | null {
  const clean = Math.floor(Number(days) || 0);
  if (clean <= 0) return null;
  const clamped = Math.min(3650, clean);
  return Timestamp.fromMillis(Date.now() + clamped * 24 * 60 * 60 * 1000);
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
  return cleaned || `id_${Date.now()}`;
}

export function getEffectivePrincipalId(user: StaffUser | null | undefined): string {
  if (!user) return '';
  if (user.role === 'principal') return user.uid;
  return user.principalId || '';
}

export function getPrincipalCountsByShard(users: StaffUser[]): Record<string, number> {
  const counts: Record<string, number> = {};
  DATABASE_SHARDS.forEach((s) => {
    counts[s] = 0;
  });
  users
    .filter((u) => u.role === 'principal')
    .forEach((u) => {
      const dbId = normalizeDatabaseId(u.databaseId);
      counts[dbId] = (counts[dbId] || 0) + 1;
    });
  return counts;
}

// Mirrors a lightweight RBAC user profile doc onto a non-primary shard so
// security rules (`/databases/$(database)/documents/users/{uid}`) evaluate identically.
async function mirrorUserProfileToShard(
  userData: {
    uid: string;
    principalId: string;
    databaseId: string;
    email: string;
    displayName: string;
    academyName?: string;
    role: UserRole;
    inviteId?: string;
    assignedClassIds: string[];
    accountActive?: boolean;
    validityDays?: number;
    expiresAt?: Timestamp | null;
    planId?: PlanId;
    customDailyScanLimit?: number | null;
    enabledFeatures?: EnabledFeatures;
  },
  targetDatabaseId: string
): Promise<void> {
  const safeDbId = normalizeDatabaseId(targetDatabaseId);
  if (safeDbId === PRIMARY_DATABASE_ID) return;
  const targetDb = getDbById(safeDbId);
  const safeUid = sanitizeId(userData.uid);
  const payload: Record<string, unknown> = {
    uid: safeUid,
    principalId: sanitizeId(userData.principalId),
    databaseId: safeDbId,
    email: sanitizeEmail(userData.email, 120),
    displayName: sanitizeText(userData.displayName, 80) || 'Staff',
    role: userData.role,
    assignedClassIds: sanitizeIdArray(userData.assignedClassIds, 20, 64),
    accountActive: userData.accountActive !== false,
    validityDays: sanitizeInt(userData.validityDays ?? 0, 0, 3650, 0),
    expiresAt: userData.expiresAt ?? null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (userData.academyName) {
    payload.academyName = sanitizeText(userData.academyName, 120);
  }
  if (userData.inviteId) {
    payload.inviteId = sanitizeId(userData.inviteId);
  }
  if (userData.planId) {
    payload.planId = userData.planId;
  }
  if (
    typeof userData.customDailyScanLimit === 'number' &&
    Number.isFinite(userData.customDailyScanLimit) &&
    userData.customDailyScanLimit >= 1
  ) {
    payload.customDailyScanLimit = Math.min(1000, Math.floor(userData.customDailyScanLimit));
  }
  if (userData.enabledFeatures) {
    payload.enabledFeatures = sanitizeEnabledFeatures(userData.enabledFeatures);
  }
  await setDoc(doc(targetDb, 'users', safeUid), payload);
}

export async function syncStaffUser(firebaseUser: User): Promise<StaffUser> {
  const email = (firebaseUser.email || '').toLowerCase().trim();
  const uid = firebaseUser.uid;
  const displayName = (firebaseUser.displayName || email.split('@')[0] || 'Staff').slice(0, 80);
  const userRef = doc(primaryDb, 'users', uid);

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }

  const isBootstrapped =
    email === BOOTSTRAPPED_PRINCIPAL_EMAIL.toLowerCase() && firebaseUser.emailVerified;

  const existingUserForInviteCheck = existingSnap.exists()
    ? (existingSnap.data() as StaffUser)
    : null;
  const skipInviteLookup =
    isBootstrapped ||
    existingUserForInviteCheck?.role === 'principal' ||
    (existingUserForInviteCheck !== null &&
      (isStaffAccountDeactivated(existingUserForInviteCheck) ||
        isStaffAccountExpired(existingUserForInviteCheck)));

  // Skip teacherInvites query for existing Principals and inactive accounts to save Firestore reads
  let matchingInvite: TeacherInvite | null = null;
  if (!skipInviteLookup && email) {
    try {
      const inviteQuery = query(
        collection(primaryDb, 'teacherInvites'),
        where('email', '==', email),
        limit(5)
      );
      const inviteSnap = await getDocs(inviteQuery);
      for (const d of inviteSnap.docs) {
        const data = d.data() as Omit<TeacherInvite, 'id'>;
        const expMs = timestampToMillis(data.expiresAt);
        const notExpired = expMs === null || expMs > Date.now();
        if (data.active && notExpired) {
          matchingInvite = { id: d.id, ...data };
          break;
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'teacherInvites');
    }
  }

  if (!existingSnap.exists()) {
    const role: UserRole = isBootstrapped ? 'principal' : matchingInvite ? 'teacher' : 'pending';
    const assignedClassIds = matchingInvite ? matchingInvite.assignedClassIds : [];
    const ownerPrincipalId =
      role === 'teacher' && matchingInvite?.principalId ? matchingInvite.principalId : uid;

    const payload: Record<string, unknown> = {
      uid,
      principalId: ownerPrincipalId,
      databaseId: PRIMARY_DATABASE_ID,
      email,
      displayName,
      role,
      assignedClassIds,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (matchingInvite) {
      payload.inviteId = matchingInvite.id;
      if (matchingInvite.expiresAt !== undefined) {
        payload.expiresAt = matchingInvite.expiresAt;
      }
      if (typeof matchingInvite.validityDays === 'number') {
        payload.validityDays = matchingInvite.validityDays;
      }
    }

    try {
      await setDoc(userRef, payload);
      const created = await getDoc(userRef);
      const createdUser = created.data() as StaffUser;
      const effPid = getEffectivePrincipalId(createdUser);
      setActiveSessionPrincipalId(effPid);
      registerPrincipalDatabase(effPid, createdUser.databaseId || PRIMARY_DATABASE_ID);
      return createdUser;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${uid}`);
    }
  }

  const existingUser = existingSnap.data() as StaffUser;
  const resolvedDbId = normalizeDatabaseId(existingUser.databaseId);

  // Register principal -> databaseId mapping immediately for dynamic routing
  const effectivePid =
    existingUser.role === 'principal' || isBootstrapped
      ? uid
      : existingUser.principalId || uid;
  setActiveSessionPrincipalId(effectivePid);
  registerPrincipalDatabase(effectivePid, resolvedDbId);

  if (existingUser.role === 'principal' || isBootstrapped) {
    const needsRoleUpgrade = existingUser.role !== 'principal';
    const needsPrincipalId = !existingUser.principalId;
    if (needsRoleUpgrade || needsPrincipalId) {
      const updates: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (needsRoleUpgrade) updates.role = 'principal';
      if (needsPrincipalId) updates.principalId = uid;
      try {
        await updateDoc(userRef, updates);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
      }
      return {
        ...existingUser,
        role: 'principal',
        principalId: existingUser.principalId || uid,
        databaseId: resolvedDbId,
      };
    }
    return { ...existingUser, databaseId: resolvedDbId };
  }

  if (isStaffAccountDeactivated(existingUser) || isStaffAccountExpired(existingUser)) {
    return { ...existingUser, databaseId: resolvedDbId };
  }

  if (matchingInvite) {
    const invitePrincipalId = matchingInvite.principalId || existingUser.principalId || uid;
    setActiveSessionPrincipalId(invitePrincipalId);
    const sameInvite = existingUser.inviteId === matchingInvite.id;
    const samePrincipal = existingUser.principalId === invitePrincipalId;
    const sameClasses =
      JSON.stringify(existingUser.assignedClassIds) ===
      JSON.stringify(matchingInvite.assignedClassIds);
    const sameExpiry =
      timestampToMillis(existingUser.expiresAt) === timestampToMillis(matchingInvite.expiresAt);

    if (
      existingUser.role !== 'teacher' ||
      !sameInvite ||
      !samePrincipal ||
      !sameClasses ||
      !sameExpiry
    ) {
      try {
        const updates: Record<string, unknown> = {
          displayName,
          role: 'teacher',
          principalId: invitePrincipalId,
          inviteId: matchingInvite.id,
          assignedClassIds: matchingInvite.assignedClassIds,
          updatedAt: serverTimestamp(),
        };
        if (matchingInvite.expiresAt !== undefined) {
          updates.expiresAt = matchingInvite.expiresAt;
        }
        if (typeof matchingInvite.validityDays === 'number') {
          updates.validityDays = matchingInvite.validityDays;
        }
        await updateDoc(userRef, updates);
        return {
          ...existingUser,
          displayName,
          role: 'teacher',
          principalId: invitePrincipalId,
          databaseId: resolvedDbId,
          inviteId: matchingInvite.id,
          assignedClassIds: matchingInvite.assignedClassIds,
          expiresAt: matchingInvite.expiresAt ?? existingUser.expiresAt,
          validityDays: matchingInvite.validityDays ?? existingUser.validityDays,
        };
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
      }
    }
    return { ...existingUser, databaseId: resolvedDbId };
  }

  if (!existingUser.principalId) {
    try {
      await updateDoc(userRef, {
        principalId: uid,
        updatedAt: serverTimestamp(),
      });
      return { ...existingUser, principalId: uid, databaseId: resolvedDbId };
    } catch {
      return { ...existingUser, databaseId: resolvedDbId };
    }
  }

  return { ...existingUser, databaseId: resolvedDbId };
}

export async function fetchSchoolConfig(
  principalId: string,
  options?: {
    allowLegacyOwnerFallback?: boolean;
    academyNameFallback?: string;
    databaseId?: string;
    skipCache?: boolean;
  }
): Promise<SchoolConfig> {
  const safePrincipalId = sanitizeId(principalId);

  // Serve static school profile (name, logo, branding, settings) from tenant-scoped local cache
  if (!options?.skipCache) {
    const cached = loadCachedSchoolConfigForPrincipal(safePrincipalId);
    if (cached) {
      return cached;
    }
  }

  try {
    return await runWithQuotaFailover(
      {
        principalId: safePrincipalId,
        databaseId: options?.databaseId,
        operation: `get schoolConfig/${safePrincipalId}`,
      },
      async (targetDb) => {
        const ref = doc(targetDb, 'schoolConfig', safePrincipalId);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          const cfg = snap.data() as SchoolConfig;
          cacheSchoolConfigForPrincipal(safePrincipalId, cfg);
          return cfg;
        }

        if (options?.allowLegacyOwnerFallback) {
          try {
            const legacySnap = await getDoc(doc(primaryDb, 'schoolConfig', 'main'));
            if (legacySnap.exists()) {
              const legacyCfg: SchoolConfig = {
                ...(legacySnap.data() as SchoolConfig),
                principalId: safePrincipalId,
              };
              cacheSchoolConfigForPrincipal(safePrincipalId, legacyCfg);
              return legacyCfg;
            }
          } catch {
            // Ignore legacy fallback read error gracefully
          }
        }

        return {
          ...DEFAULT_SCHOOL_CONFIG,
          principalId: safePrincipalId,
          schoolName: options?.academyNameFallback?.trim() || DEFAULT_SCHOOL_CONFIG.schoolName,
        };
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `schoolConfig/${safePrincipalId}`);
  }
}

export async function saveSchoolConfig(
  config: Omit<SchoolConfig, 'updatedAt'>,
  principalId: string,
  databaseIdOverride?: string
): Promise<void> {
  const safePrincipalId = sanitizeId(principalId);
  const payload = {
    principalId: safePrincipalId,
    schoolName: sanitizeText(config.schoolName, 120) || 'School Name',
    subtitle: sanitizeText(config.subtitle, 160),
    address: sanitizeText(config.address, 240),
    contact: sanitizeText(config.contact || '', 100),
    reportTitle: sanitizeText(config.reportTitle, 120) || 'Result Card',
    examSession: sanitizeText(config.examSession, 80),
    logoDataUrl: sanitizeLogoUrl(config.logoDataUrl, 80000),
    passingPercentage: sanitizeInt(config.passingPercentage, 1, 90, 33),
    failStatusLabel: getFailStatusLabel(config.failStatusLabel),
    failGradeLabel: getFailGradeLabel(config.failGradeLabel),
    gradingScale: normalizeGradingScale(config.gradingScale).map((r) => ({
      grade: sanitizeText(r.grade, 8) || 'E',
      minPercent: sanitizeInt(r.minPercent, 0, 100, 33),
    })),
    globalResultsLocked: Boolean(config.globalResultsLocked),
    principalSignatureLabel:
      sanitizeText(config.principalSignatureLabel, 60) || 'Principal Signature',
    teacherSignatureLabel:
      sanitizeText(config.teacherSignatureLabel, 60) || 'Class Teacher Signature',
    principalSignatureDataUrl: sanitizeLogoUrl(config.principalSignatureDataUrl || '', 60000),
    teacherSignatureDataUrl: sanitizeLogoUrl(config.teacherSignatureDataUrl || '', 60000),
    schoolStampDataUrl: sanitizeLogoUrl(config.schoolStampDataUrl || '', 60000),
    showPrincipalSignature: config.showPrincipalSignature !== false,
    showSchoolStamp: config.showSchoolStamp !== false,
    showQrCode: config.showQrCode !== false,
    cardTheme:
      config.cardTheme === 'modern-blue' || config.cardTheme === 'formal-green'
        ? config.cardTheme
        : 'classic',
    resultStyle: 'standard',
    updatedAt: serverTimestamp(),
  };

  // Cache immediately so UI and offline reloads reflect changes instantly
  cacheSchoolConfigForPrincipal(safePrincipalId, {
    ...config,
    principalId: safePrincipalId,
  } as SchoolConfig);

  dispatchBackgroundWrite(
    () =>
      runWithQuotaFailover(
        {
          principalId: safePrincipalId,
          databaseId: databaseIdOverride,
          operation: `write schoolConfig/${safePrincipalId}`,
        },
        (targetDb) => setDoc(doc(targetDb, 'schoolConfig', safePrincipalId), payload)
      ),
    OperationType.WRITE,
    `schoolConfig/${safePrincipalId}`
  );
}

export function subscribeSchoolConfig(
  principalId: string,
  onData: (cfg: SchoolConfig) => void,
  onError?: (err: unknown) => void,
  options?: {
    academyNameFallback?: string;
    databaseId?: string;
  }
): Unsubscribe {
  const safePrincipalId = sanitizeId(principalId);
  const dbId = options?.databaseId
    ? normalizeDatabaseId(options.databaseId)
    : getDatabaseIdForPrincipal(safePrincipalId);
  const targetDb = getDbById(dbId);
  const ref = doc(targetDb, 'schoolConfig', safePrincipalId);

  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        const raw = (snap.data() || {}) as Record<string, unknown>;
        const cfg: SchoolConfig = {
          ...DEFAULT_SCHOOL_CONFIG,
          ...(raw as Partial<SchoolConfig>),
          principalId: sanitizeId(String(raw.principalId || safePrincipalId)),
          schoolName:
            sanitizeText(raw.schoolName, 120) ||
            options?.academyNameFallback?.trim() ||
            DEFAULT_SCHOOL_CONFIG.schoolName,
          subtitle: sanitizeText(raw.subtitle, 160),
          address: sanitizeText(raw.address, 240),
          contact: raw.contact ? sanitizeText(raw.contact, 100) : '',
          reportTitle: sanitizeText(raw.reportTitle, 120) || DEFAULT_SCHOOL_CONFIG.reportTitle,
          examSession: sanitizeText(raw.examSession, 80),
          logoDataUrl: sanitizeLogoUrl(raw.logoDataUrl, 80000),
          principalSignatureDataUrl: sanitizeLogoUrl(raw.principalSignatureDataUrl, 60000),
          teacherSignatureDataUrl: sanitizeLogoUrl(raw.teacherSignatureDataUrl, 60000),
          schoolStampDataUrl: sanitizeLogoUrl(raw.schoolStampDataUrl, 60000),
          passingPercentage: sanitizeInt(
            raw.passingPercentage,
            1,
            90,
            DEFAULT_SCHOOL_CONFIG.passingPercentage
          ),
          failStatusLabel: getFailStatusLabel(
            typeof raw.failStatusLabel === 'string' ? raw.failStatusLabel : undefined
          ),
          failGradeLabel: getFailGradeLabel(
            typeof raw.failGradeLabel === 'string' ? raw.failGradeLabel : undefined
          ),
          gradingScale: normalizeGradingScale(
            Array.isArray(raw.gradingScale) ? (raw.gradingScale as SchoolConfig['gradingScale']) : undefined
          ),
          globalResultsLocked: Boolean(raw.globalResultsLocked),
          principalSignatureLabel:
            sanitizeText(raw.principalSignatureLabel, 60) ||
            DEFAULT_SCHOOL_CONFIG.principalSignatureLabel,
          teacherSignatureLabel:
            sanitizeText(raw.teacherSignatureLabel, 60) ||
            DEFAULT_SCHOOL_CONFIG.teacherSignatureLabel,
          showPrincipalSignature: raw.showPrincipalSignature !== false,
          showSchoolStamp: raw.showSchoolStamp !== false,
          showQrCode: raw.showQrCode !== false,
        };
        cacheSchoolConfigForPrincipal(safePrincipalId, cfg);
        onData(cfg);
      } else {
        const cached = loadCachedSchoolConfigForPrincipal(safePrincipalId);
        if (cached) {
          onData(cached);
        } else {
          onData({
            ...DEFAULT_SCHOOL_CONFIG,
            principalId: safePrincipalId,
            schoolName: options?.academyNameFallback?.trim() || DEFAULT_SCHOOL_CONFIG.schoolName,
          });
        }
      }
    },
    (error) => {
      if (onError) onError(error);
      else console.error('schoolConfig snapshot error:', error);
    }
  );
}

export async function ensureInitialAcademySeed(user: StaffUser): Promise<boolean> {
  if (user.role !== 'principal') return false;
  const safePrincipalId = sanitizeId(user.uid);
  const isOwner = isWebsiteOwnerEmail(user.email);

  let configExists = false;
  try {
    configExists = await runWithQuotaFailover(
      { principalId: safePrincipalId, databaseId: user.databaseId, operation: `seed check schoolConfig/${safePrincipalId}` },
      async (targetDb) => {
        const snap = await getDoc(doc(targetDb, 'schoolConfig', safePrincipalId));
        return snap.exists();
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `schoolConfig/${safePrincipalId}`);
  }

  if (configExists) return false;

  if (isOwner) {
    try {
      const legacySnap = await getDoc(doc(primaryDb, 'schoolConfig', 'main'));
      if (legacySnap.exists()) {
        const legacyData = legacySnap.data() as SchoolConfig;
        await saveSchoolConfig(legacyData, safePrincipalId, user.databaseId);
        return true;
      }
    } catch {
      // Proceed with clean default seed below
    }
  }

  const academyTitle = (user.academyName || '').trim() || DEFAULT_SCHOOL_CONFIG.schoolName;
  await saveSchoolConfig(
    {
      ...DEFAULT_SCHOOL_CONFIG,
      schoolName: academyTitle,
      subtitle: isOwner ? DEFAULT_SCHOOL_CONFIG.subtitle : 'Academic Progress Management',
      address: isOwner ? DEFAULT_SCHOOL_CONFIG.address : '',
      contact: isOwner ? DEFAULT_SCHOOL_CONFIG.contact : '',
    },
    safePrincipalId,
    user.databaseId
  );

  const classId = sanitizeId(`class_10th_${safePrincipalId.slice(0, 8)}`).toLowerCase();
  try {
    await runWithQuotaFailover(
      { principalId: safePrincipalId, databaseId: user.databaseId, operation: `seed class ${classId}` },
      async (targetDb) => {
        const existingClassesSnap = await getDocs(
          query(
            collection(targetDb, 'classes'),
            where('principalId', '==', safePrincipalId),
            limit(1)
          )
        );
        if (!existingClassesSnap.empty) return;

        const classRef = doc(targetDb, 'classes', classId);
        const batch = writeBatch(targetDb);
        batch.set(classRef, {
          principalId: safePrincipalId,
          classKey: classId,
          name: '10th',
          section: 'Science',
          examTitle: 'Monthly Student Personal Report',
          passingPercentage: 33,
          resultsLocked: false,
          subjects: DEFAULT_ACADEMY_SUBJECTS,
          rounds: [{ id: 'round_1', label: 'Round 1', month: 'July' }],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(targetDb, 'classes', classId, 'students', 'stu_sample_101'), {
          principalId: safePrincipalId,
          classId,
          rollNo: '101',
          name: 'Sample Student',
          fatherName: '',
          totalDays: 26,
          presentDays: 24,
          lateDays: 1,
          remarks: 'Sample record — edit or delete anytime.',
          marks: {
            islamiat: 24,
            urdu: 35,
            english: 42,
            pak_study: 22,
            tarjama_quran: 24,
            math: 38,
            che_sci: 36,
            phy_edu: 35,
            bio_com_art: 34,
          },
          absentSubjects: [],
          isOverallAbsent: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `classes/${classId}`);
  }

  return true;
}

export async function fetchClassesForUser(user: StaffUser): Promise<SchoolClass[]> {
  const tenantPrincipalId = getEffectivePrincipalId(user);
  if (user.databaseId) {
    registerPrincipalDatabase(tenantPrincipalId, user.databaseId);
  }

  if (user.role === 'principal') {
    const safePrincipalId = sanitizeId(user.uid);
    try {
      return await runWithQuotaFailover(
        { principalId: safePrincipalId, databaseId: user.databaseId, operation: 'list classes' },
        async (targetDb) => {
          const q = query(
            collection(targetDb, 'classes'),
            where('principalId', '==', safePrincipalId),
            limit(50)
          );
          const snap = await getDocs(q);
          return snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) }))
            .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        }
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'classes');
    }
  }

  if (user.role === 'teacher' && user.assignedClassIds.length > 0) {
    const results: SchoolClass[] = [];
    for (const cid of user.assignedClassIds.slice(0, 20)) {
      const safeId = sanitizeId(cid);
      try {
        const cls = await runWithQuotaFailover(
          { principalId: tenantPrincipalId, databaseId: user.databaseId, operation: `get classes/${safeId}` },
          async (targetDb) => {
            const snap = await getDoc(doc(targetDb, 'classes', safeId));
            if (!snap.exists()) return null;
            return { id: snap.id, ...(snap.data() as Omit<SchoolClass, 'id'>) };
          }
        );
        if (cls && (!user.principalId || !cls.principalId || cls.principalId === user.principalId)) {
          results.push(cls);
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, `classes/${safeId}`);
      }
    }
    return results.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }

  return [];
}

export function subscribeClassesForUser(
  user: StaffUser,
  onData: (classes: SchoolClass[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const tenantPrincipalId = getEffectivePrincipalId(user);
  if (user.databaseId) {
    registerPrincipalDatabase(tenantPrincipalId, user.databaseId);
  }
  const dbId = user.databaseId
    ? normalizeDatabaseId(user.databaseId)
    : getDatabaseIdForPrincipal(tenantPrincipalId);
  const targetDb = getDbById(dbId);

  const normalizeClassSnap = (docId: string, rawInput: unknown): SchoolClass => {
    const raw = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Record<string, unknown>;
    const safeSubjects = sanitizeSubjects(raw.subjects, 15);
    const safeRounds = sanitizeRounds(raw.rounds, 12);
    return {
      id: docId,
      principalId: raw.principalId ? sanitizeId(String(raw.principalId)) : tenantPrincipalId,
      classKey: raw.classKey ? sanitizeId(String(raw.classKey)) : docId,
      name: sanitizeText(raw.name, 60) || 'Class',
      section: sanitizeText(raw.section, 30),
      examTitle: sanitizeText(raw.examTitle, 100) || 'Result',
      passingPercentage: sanitizeInt(raw.passingPercentage, 1, 90, 33),
      resultsLocked: Boolean(raw.resultsLocked),
      subjects: safeSubjects.length > 0 ? safeSubjects : DEFAULT_ACADEMY_SUBJECTS,
      ...(safeRounds.length > 0 ? { rounds: safeRounds } : {}),
      createdAt: raw.createdAt instanceof Timestamp ? raw.createdAt : undefined,
      updatedAt: raw.updatedAt instanceof Timestamp ? raw.updatedAt : undefined,
    };
  };

  if (user.role === 'principal') {
    const safePrincipalId = sanitizeId(user.uid);
    const q = query(
      collection(targetDb, 'classes'),
      where('principalId', '==', safePrincipalId),
      limit(50)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => normalizeClassSnap(d.id, d.data()))
          .sort((a, b) =>
            String(a?.name || '').localeCompare(String(b?.name || ''), undefined, { numeric: true })
          );
        onData(list);
      },
      (error) => {
        if (onError) onError(error);
        else console.error('classes snapshot error:', error);
      }
    );
  }

  if (user.role === 'teacher' && Array.isArray(user.assignedClassIds) && user.assignedClassIds.length > 0) {
    const classMap = new Map<string, SchoolClass>();
    const unsubs: Unsubscribe[] = [];
    const ids = user.assignedClassIds.slice(0, 20).map((cid) => sanitizeId(cid));

    const emit = () => {
      const list = Array.from(classMap.values()).sort((a, b) =>
        String(a?.name || '').localeCompare(String(b?.name || ''), undefined, { numeric: true })
      );
      onData(list);
    };

    for (const safeId of ids) {
      const unsub = onSnapshot(
        doc(targetDb, 'classes', safeId),
        (snap) => {
          if (snap.exists()) {
            const cls = normalizeClassSnap(snap.id, snap.data());
            if (!user.principalId || !cls.principalId || cls.principalId === user.principalId) {
              classMap.set(safeId, cls);
            } else {
              classMap.delete(safeId);
            }
          } else {
            classMap.delete(safeId);
          }
          emit();
        },
        (error) => {
          if (onError) onError(error);
          else console.error(`classes/${safeId} snapshot error:`, error);
        }
      );
      unsubs.push(unsub);
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }

  onData([]);
  return () => {};
}

// Website Owner Admin Panel helper: loads ONE specific academy's isolated records from its assigned shard
export async function fetchClassesAndStudentsForAdminBackup(
  targetPrincipalId: string,
  databaseIdOverride?: string
): Promise<{
  databaseId: string;
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  teacherInvites: TeacherInvite[];
}> {
  const safePrincipalId = sanitizeId(targetPrincipalId);
  const resolvedDbId = normalizeDatabaseId(
    databaseIdOverride || getDatabaseIdForPrincipal(safePrincipalId)
  );
  const targetDb = getDbById(resolvedDbId);

  const [schoolConfig, classesSnap, invitesSnap] = await Promise.all([
    fetchSchoolConfig(safePrincipalId, { databaseId: resolvedDbId }),
    getDocs(
      query(collection(targetDb, 'classes'), where('principalId', '==', safePrincipalId), limit(50))
    ),
    getDocs(
      query(
        collection(targetDb, 'teacherInvites'),
        where('principalId', '==', safePrincipalId),
        limit(100)
      )
    ).catch(() => null),
  ]);

  const classes = classesSnap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  const studentsByClass: Record<string, StudentRecord[]> = {};
  await Promise.all(
    classes.map(async (cls) => {
      try {
        studentsByClass[cls.id] = await fetchStudents(cls.id, safePrincipalId, resolvedDbId);
      } catch {
        studentsByClass[cls.id] = [];
      }
    })
  );

  const teacherInvites: TeacherInvite[] = invitesSnap
    ? invitesSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TeacherInvite, 'id'>) }))
    : [];

  return { databaseId: resolvedDbId, schoolConfig, classes, studentsByClass, teacherInvites };
}

export async function createClass(
  classData: Omit<SchoolClass, 'id' | 'classKey' | 'createdAt' | 'updatedAt'>,
  principalId: string
): Promise<SchoolClass> {
  const safePrincipalId = sanitizeId(principalId);
  const cleanName = sanitizeText(classData.name, 60) || 'Class';
  const cleanSection = sanitizeText(classData.section, 30);
  const slug = sanitizeId(
    `class_${safePrincipalId.slice(0, 6)}_${cleanName}_${cleanSection || Date.now()}`
  ).toLowerCase();
  const classId = `${slug}_${Date.now().toString(36)}`.slice(0, 64);
  const cleanSubjects = sanitizeSubjects(classData.subjects, 15);
  const cleanRounds = sanitizeRounds(
    classData.rounds && classData.rounds.length > 0
      ? classData.rounds
      : [{ id: 'round_1', label: 'Round 1', month: 'July' }],
    12
  );
  const payload = {
    principalId: safePrincipalId,
    classKey: classId,
    name: cleanName,
    section: cleanSection,
    examTitle: sanitizeText(classData.examTitle, 100) || 'Monthly Report',
    passingPercentage: sanitizeInt(classData.passingPercentage, 1, 90, 33),
    resultsLocked: Boolean(classData.resultsLocked),
    subjects: cleanSubjects.length > 0 ? cleanSubjects : DEFAULT_ACADEMY_SUBJECTS,
    rounds:
      cleanRounds.length > 0 ? cleanRounds : [{ id: 'round_1', label: 'Round 1', month: 'July' }],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const localCreated: SchoolClass = {
    id: classId,
    principalId: safePrincipalId,
    classKey: classId,
    name: payload.name,
    section: payload.section,
    examTitle: payload.examTitle,
    passingPercentage: payload.passingPercentage,
    resultsLocked: payload.resultsLocked,
    subjects: payload.subjects,
    rounds: payload.rounds,
  };

  dispatchBackgroundWrite(
    () =>
      runWithQuotaFailover(
        { principalId: safePrincipalId, operation: `create classes/${classId}` },
        (targetDb) => setDoc(doc(targetDb, 'classes', classId), payload)
      ),
    OperationType.CREATE,
    `classes/${classId}`
  );

  return localCreated;
}

export async function updateClass(
  classId: string,
  updates: Partial<
    Pick<
      SchoolClass,
      'name' | 'section' | 'examTitle' | 'passingPercentage' | 'resultsLocked' | 'subjects' | 'rounds'
    >
  >,
  principalId?: string
): Promise<void> {
  const safeClassId = sanitizeId(classId);
  const tenantId = resolveTenantPrincipalId(principalId);
  const sanitized: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof updates.name === 'string') {
    sanitized.name = sanitizeText(updates.name, 60) || 'Class';
  }
  if (typeof updates.section === 'string') {
    sanitized.section = sanitizeText(updates.section, 30);
  }
  if (typeof updates.examTitle === 'string') {
    sanitized.examTitle = sanitizeText(updates.examTitle, 100) || 'Monthly Report';
  }
  if (updates.passingPercentage !== undefined) {
    sanitized.passingPercentage = sanitizeInt(updates.passingPercentage, 1, 90, 33);
  }
  if (typeof updates.resultsLocked === 'boolean') {
    sanitized.resultsLocked = updates.resultsLocked;
  }
  if (updates.subjects !== undefined) {
    const cleanSubs = sanitizeSubjects(updates.subjects, 15);
    if (cleanSubs.length > 0) sanitized.subjects = cleanSubs;
  }
  if (updates.rounds !== undefined) {
    sanitized.rounds = sanitizeRounds(updates.rounds, 12);
  }

  dispatchBackgroundWrite(
    () =>
      runWithQuotaFailover(
        { principalId: tenantId, operation: `update classes/${safeClassId}` },
        (targetDb) => updateDoc(doc(targetDb, 'classes', safeClassId), sanitized)
      ),
    OperationType.UPDATE,
    `classes/${safeClassId}`
  );
}

export interface DeleteArchiveContext {
  academyName?: string;
  className?: string;
}

export const SCHOOL_TRASH_RETENTION_DAYS = 7;
export const ADMIN_VAULT_EXTRA_DAYS = 30;
export const DELETED_BACKUP_RETENTION_DAYS =
  SCHOOL_TRASH_RETENTION_DAYS + ADMIN_VAULT_EXTRA_DAYS; // 37 days total

function stripFirestoreValuesForArchive(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripFirestoreValuesForArchive(item));
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.toMillis === 'function' && typeof obj.seconds === 'number') {
      return new Date((obj.toMillis as () => number)()).toISOString();
    }
    const out: Record<string, unknown> = {};
    Object.entries(obj).forEach(([k, v]) => {
      if (v !== undefined) {
        out[k] = stripFirestoreValuesForArchive(v);
      }
    });
    return out;
  }
  return value;
}

function getBackupExpiryTimestamp(): Timestamp {
  return Timestamp.fromMillis(Date.now() + DELETED_BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

function makeBackupDocId(entityType: DeletedBackupEntityType, entityId: string): string {
  const safeSuffix = sanitizeId(entityId).slice(0, 32);
  return `bk_${entityType}_${Date.now().toString(36)}_${safeSuffix}_${Math.random().toString(36).slice(2, 5)}`.slice(
    0,
    120
  );
}

export async function deleteClass(
  classId: string,
  principalId: string,
  context?: DeleteArchiveContext
): Promise<void> {
  const safeClassId = sanitizeId(classId);
  const safePrincipalId = sanitizeId(principalId);
  dispatchBackgroundWrite(
    () =>
      runWithQuotaFailover(
        { principalId: safePrincipalId, operation: `delete classes/${safeClassId}` },
        async (targetDb, activeDbId) => {
          const classRef = doc(targetDb, 'classes', safeClassId);
          const [classSnap, studentsSnap] = await Promise.all([
            getDoc(classRef),
            getDocs(
              query(
                collection(targetDb, 'classes', safeClassId, 'students'),
                where('principalId', '==', safePrincipalId),
                limit(300)
              )
            ),
          ]);

          // Strict client-side tenant ownership check before archiving or deleting
          if (classSnap.exists()) {
            const existingOwner = String((classSnap.data() as Record<string, unknown>).principalId || '');
            if (existingOwner && existingOwner !== safePrincipalId) {
              throw new Error('Access denied: Cannot delete another school class.');
            }
          }

          if (classSnap.exists() && auth.currentUser && navigator.onLine) {
            const classData = classSnap.data() as Record<string, unknown>;
            const backupId = makeBackupDocId('class', safeClassId);
            const expiresAt = getBackupExpiryTimestamp();
            const clsLabelName = sanitizeText(String(classData.name || safeClassId), 60);
            const clsSection = sanitizeText(String(classData.section || ''), 30);
            const archivePayload = stripFirestoreValuesForArchive({
              ...classData,
              id: safeClassId,
            }) as Record<string, unknown>;
            const label = `Class ${clsLabelName}${clsSection ? ` (${clsSection})` : ''} · ${studentsSnap.docs.length} students`.slice(
              0,
              160
            );

            const archiveOps: BatchOp[] = [
              (b) =>
                b.set(doc(primaryDb, 'deletedBackups', backupId), {
                  principalId: safePrincipalId,
                  databaseId: normalizeDatabaseId(activeDbId),
                  ...(context?.academyName ? { academyName: sanitizeText(context.academyName, 120) } : {}),
                  entityType: 'class',
                  entityId: safeClassId,
                  classId: safeClassId,
                  label,
                  itemCount: studentsSnap.docs.length,
                  deletedByUid: auth.currentUser!.uid,
                  deletedByEmail: sanitizeEmail(auth.currentUser!.email || 'unknown', 120),
                  deletedAt: serverTimestamp(),
                  expiresAt,
                  payload: archivePayload,
                }),
              ...studentsSnap.docs.map((stuDoc) => (b: ReturnType<typeof writeBatch>) => {
                const stuData = stripFirestoreValuesForArchive(stuDoc.data()) as Record<string, unknown>;
                b.set(doc(primaryDb, 'deletedBackups', backupId, 'students', stuDoc.id), {
                  principalId: safePrincipalId,
                  classId: safeClassId,
                  studentId: stuDoc.id,
                  deletedAt: serverTimestamp(),
                  expiresAt,
                  payload: stuData,
                });
              }),
            ];
            void commitOpsInBatches(primaryDb, archiveOps).catch(() => {});

            if (!isWebsiteOwnerEmail(auth.currentUser.email || '')) {
              recordAdminWarning({
                type: 'delete_alert',
                severity: 'warning',
                title: 'Class Deleted',
                detail: `${label} was deleted by ${auth.currentUser.email || auth.currentUser.uid}. Backup saved in Trash.`,
                actorUid: auth.currentUser.uid,
                actorEmail: auth.currentUser.email || '',
                actorName: auth.currentUser.displayName || '',
                academyName: context?.academyName,
                principalId: safePrincipalId,
              });
            }
          }

          const ops: BatchOp[] = [
            ...studentsSnap.docs.map((d) => (b: ReturnType<typeof writeBatch>) => b.delete(d.ref)),
            (b) => b.delete(classRef),
          ];
          await commitOpsInBatches(targetDb, ops);
        }
      ),
    OperationType.DELETE,
    `classes/${safeClassId}`
  );
}

export async function deleteAllResultsForAccount(
  classEntries: Array<{ id: string; principalId?: string; name?: string }>,
  fallbackPrincipalId: string,
  context?: DeleteArchiveContext
): Promise<{ deletedClassesCount: number; deletedStudentsCount: number }> {
  const safeFallbackPrincipal = sanitizeId(fallbackPrincipalId);
  let deletedClassesCount = 0;
  let deletedStudentsCount = 0;

  // Deduplicate by class id and strictly enforce tenant ownership
  const seenClasses = new Set<string>();
  const targets = classEntries.filter((entry) => {
    const id = sanitizeId(entry.id);
    if (!id || seenClasses.has(id)) return false;
    const owner = entry.principalId ? sanitizeId(entry.principalId) : safeFallbackPrincipal;
    if (owner !== safeFallbackPrincipal) return false;
    seenClasses.add(id);
    return true;
  });

  if (targets.length === 0) {
    return { deletedClassesCount: 0, deletedStudentsCount: 0 };
  }

  try {
    await runWithQuotaFailover(
      {
        principalId: safeFallbackPrincipal,
        operation: `delete all results (${targets.length} classes)`,
      },
      async (targetDb, activeDbId) => {
        for (const entry of targets) {
          const safeClassId = sanitizeId(entry.id);
          const classRef = doc(targetDb, 'classes', safeClassId);
          const classSnap = await getDoc(classRef);

          if (classSnap.exists()) {
            const existingOwner = String(
              (classSnap.data() as Record<string, unknown>).principalId || ''
            );
            if (existingOwner && existingOwner !== safeFallbackPrincipal) {
              continue;
            }
          }

          const backupId = makeBackupDocId('class', safeClassId);
          const expiresAt = getBackupExpiryTimestamp();
          const classData = classSnap.exists()
            ? (classSnap.data() as Record<string, unknown>)
            : null;
          const clsLabelName = sanitizeText(
            String(classData?.name || entry.name || safeClassId),
            60
          );
          const clsSection = sanitizeText(String(classData?.section || ''), 30);
          const archivePayload = classData
            ? (stripFirestoreValuesForArchive({
                ...classData,
                id: safeClassId,
              }) as Record<string, unknown>)
            : null;

          let classStudentCount = 0;
          let backupCreated = false;
          const seenStudentIds = new Set<string>();

          // Archive & delete students in bounded chunks of 300
          for (let chunkIdx = 0; chunkIdx < 25; chunkIdx += 1) {
            const studentsSnap = await getDocs(
              query(
                collection(targetDb, 'classes', safeClassId, 'students'),
                where('principalId', '==', safeFallbackPrincipal),
                limit(300)
              )
            );
            if (studentsSnap.empty) break;

            const freshDocs = studentsSnap.docs.filter((d) => !seenStudentIds.has(d.id));
            if (freshDocs.length === 0) break;
            freshDocs.forEach((d) => seenStudentIds.add(d.id));

            classStudentCount += freshDocs.length;

            if (classData && archivePayload && auth.currentUser && navigator.onLine) {
              const chunkBackupId =
                chunkIdx === 0 ? backupId : makeBackupDocId('class', `${safeClassId}_p${chunkIdx + 1}`);
              const chunkSuffix = chunkIdx > 0 ? ` · Part ${chunkIdx + 1}` : '';
              const label = `Class ${clsLabelName}${clsSection ? ` (${clsSection})` : ''} · ${freshDocs.length} students${chunkSuffix} (Bulk Delete)`.slice(
                0,
                160
              );
              const archiveOps: BatchOp[] = [
                (b) =>
                  b.set(doc(primaryDb, 'deletedBackups', chunkBackupId), {
                    principalId: safeFallbackPrincipal,
                    databaseId: normalizeDatabaseId(activeDbId),
                    ...(context?.academyName
                      ? { academyName: sanitizeText(context.academyName, 120) }
                      : {}),
                    entityType: 'class',
                    entityId: safeClassId,
                    classId: safeClassId,
                    label,
                    itemCount: Math.min(freshDocs.length, 300),
                    deletedByUid: auth.currentUser!.uid,
                    deletedByEmail: sanitizeEmail(auth.currentUser!.email || 'unknown', 120),
                    deletedAt: serverTimestamp(),
                    expiresAt,
                    payload: archivePayload,
                  }),
                ...freshDocs.map((stuDoc) => (b: ReturnType<typeof writeBatch>) => {
                  const stuData = stripFirestoreValuesForArchive(stuDoc.data()) as Record<
                    string,
                    unknown
                  >;
                  b.set(doc(primaryDb, 'deletedBackups', chunkBackupId, 'students', stuDoc.id), {
                    principalId: safeFallbackPrincipal,
                    classId: safeClassId,
                    studentId: stuDoc.id,
                    deletedAt: serverTimestamp(),
                    expiresAt,
                    payload: stuData,
                  });
                }),
              ];
              await commitOpsInBatches(primaryDb, archiveOps).catch(() => {});
              backupCreated = true;
            }

            const deleteStudentOps: BatchOp[] = freshDocs.map(
              (d) => (b: ReturnType<typeof writeBatch>) => b.delete(d.ref)
            );
            await commitOpsInBatches(targetDb, deleteStudentOps);
            deletedStudentsCount += freshDocs.length;
          }

          // Archive class metadata if it had zero students
          if (!backupCreated && classData && archivePayload && auth.currentUser && navigator.onLine) {
            const label = `Class ${clsLabelName}${clsSection ? ` (${clsSection})` : ''} · 0 students (Bulk Delete)`.slice(
              0,
              160
            );
            await commitOpsInBatches(primaryDb, [
              (b) =>
                b.set(doc(primaryDb, 'deletedBackups', backupId), {
                  principalId: safeFallbackPrincipal,
                  databaseId: normalizeDatabaseId(activeDbId),
                  ...(context?.academyName
                    ? { academyName: sanitizeText(context.academyName, 120) }
                    : {}),
                  entityType: 'class',
                  entityId: safeClassId,
                  classId: safeClassId,
                  label,
                  itemCount: 0,
                  deletedByUid: auth.currentUser!.uid,
                  deletedByEmail: sanitizeEmail(auth.currentUser!.email || 'unknown', 120),
                  deletedAt: serverTimestamp(),
                  expiresAt,
                  payload: archivePayload,
                }),
            ]).catch(() => {});
          }

          if (classSnap.exists()) {
            await commitOpsInBatches(targetDb, [(b) => b.delete(classRef)]);
            deletedClassesCount += 1;
          }
        }
      }
    );

    if (
      auth.currentUser &&
      !isWebsiteOwnerEmail(auth.currentUser.email || '') &&
      (deletedClassesCount > 0 || deletedStudentsCount > 0)
    ) {
      recordAdminWarning({
        type: 'delete_alert',
        severity: 'warning',
        title: 'All Saved Results Deleted',
        detail: `${deletedClassesCount} classes and ${deletedStudentsCount} student results were deleted by ${auth.currentUser.email || auth.currentUser.uid}. Backup saved in Trash.`,
        actorUid: auth.currentUser.uid,
        actorEmail: auth.currentUser.email || '',
        actorName: auth.currentUser.displayName || '',
        academyName: context?.academyName,
        principalId: safeFallbackPrincipal,
      });
    }

    return { deletedClassesCount, deletedStudentsCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'classes');
    throw error;
  }
}

export async function fetchStudents(
  classId: string,
  principalId: string,
  databaseIdOverride?: string
): Promise<StudentRecord[]> {
  const safeClassId = sanitizeId(classId);
  const safePrincipalId = sanitizeId(principalId);
  const path = `classes/${safeClassId}/students`;
  try {
    return await runWithQuotaFailover(
      {
        principalId: safePrincipalId,
        databaseId: databaseIdOverride,
        operation: `list ${path}`,
      },
      async (targetDb) => {
        const q = query(
          collection(targetDb, 'classes', safeClassId, 'students'),
          where('principalId', '==', safePrincipalId),
          limit(300)
        );
        const snap = await getDocs(q);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<StudentRecord, 'id'>) }))
          .sort((a, b) => a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true }));
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeStudents(
  classId: string,
  principalId: string,
  onData: (students: StudentRecord[]) => void,
  onError?: (err: unknown) => void,
  databaseIdOverride?: string
): Unsubscribe {
  const safeClassId = sanitizeId(classId);
  const safePrincipalId = sanitizeId(principalId);
  const dbId = databaseIdOverride
    ? normalizeDatabaseId(databaseIdOverride)
    : getDatabaseIdForPrincipal(safePrincipalId);
  const targetDb = getDbById(dbId);

  const q = query(
    collection(targetDb, 'classes', safeClassId, 'students'),
    where('principalId', '==', safePrincipalId),
    limit(300)
  );

  return onSnapshot(
    q,
    (snap) => {
      const list: StudentRecord[] = snap.docs
        .map((d) => {
          const raw = (d.data() || {}) as Record<string, unknown>;
          const cleanRoundData = sanitizeRoundData(raw.roundData, 12);
          return {
            id: d.id,
            principalId: raw.principalId ? sanitizeId(String(raw.principalId)) : safePrincipalId,
            classId: raw.classId ? sanitizeId(String(raw.classId)) : safeClassId,
            rollNo: sanitizeText(raw.rollNo, 30) || 'N/A',
            name: sanitizeText(raw.name, 80) || 'Unnamed Student',
            fatherName: sanitizeText(raw.fatherName, 80),
            totalDays: sanitizeInt(raw.totalDays, 0, 366, 0),
            presentDays: sanitizeInt(raw.presentDays, 0, 366, 0),
            lateDays: sanitizeInt(raw.lateDays, 0, 366, 0),
            remarks: sanitizeText(raw.remarks, 300),
            marks: sanitizeMarksMap(raw.marks, 15, 1000),
            ...(cleanRoundData ? { roundData: cleanRoundData } : {}),
            absentSubjects: sanitizeIdArray(raw.absentSubjects, 15, 60),
            isOverallAbsent: Boolean(raw.isOverallAbsent),
            createdAt: raw.createdAt instanceof Timestamp ? raw.createdAt : undefined,
            updatedAt: raw.updatedAt instanceof Timestamp ? raw.updatedAt : undefined,
          };
        })
        .sort((a, b) =>
          String(a?.rollNo || '').localeCompare(String(b?.rollNo || ''), undefined, { numeric: true })
        );
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else console.error(`students snapshot error (${safeClassId}):`, error);
    }
  );
}

export interface PaginatedStudentsResult {
  students: StudentRecord[];
  lastCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

/**
 * Cursor-paginated student loader strictly scoped by principalId (schoolId).
 * Uses deterministic (rollNo, documentId) ordering for Firestore Enterprise free-tier efficiency.
 */
export async function fetchStudentsPage(
  classId: string,
  principalId: string,
  options?: {
    pageSize?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
    databaseIdOverride?: string;
  }
): Promise<PaginatedStudentsResult> {
  const safeClassId = sanitizeId(classId);
  const safePrincipalId = sanitizeId(principalId);
  const pageSize = Math.max(10, Math.min(100, options?.pageSize ?? 50));
  const path = `classes/${safeClassId}/students`;
  try {
    return await runWithQuotaFailover(
      {
        principalId: safePrincipalId,
        databaseId: options?.databaseIdOverride,
        operation: `page ${path}`,
      },
      async (targetDb) => {
        const baseConstraints = [
          where('principalId', '==', safePrincipalId),
          orderBy('rollNo'),
          orderBy(documentId()),
        ];
        const q = options?.cursor
          ? query(
              collection(targetDb, 'classes', safeClassId, 'students'),
              ...baseConstraints,
              startAfter(options.cursor),
              limit(pageSize + 1)
            )
          : query(
              collection(targetDb, 'classes', safeClassId, 'students'),
              ...baseConstraints,
              limit(pageSize + 1)
            );
        const snap = await getDocs(q);
        const hasMore = snap.docs.length > pageSize;
        const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
        return {
          students: pageDocs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudentRecord, 'id'>) })),
          lastCursor: pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null,
          hasMore,
        };
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addStudent(
  classId: string,
  student: Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>,
  principalId: string
): Promise<StudentRecord> {
  const safeClassId = sanitizeId(classId);
  const safePrincipalId = sanitizeId(principalId);
  const studentId = `stu_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const cleanRoundData = sanitizeRoundData(compactRoundDataForStorage(student), 12);
  const payload: Record<string, unknown> = {
    principalId: safePrincipalId,
    classId: safeClassId,
    rollNo: sanitizeText(student.rollNo, 30) || '—',
    name: sanitizeText(student.name, 80) || 'Student',
    fatherName: sanitizeText(student.fatherName, 80),
    totalDays: sanitizeInt(student.totalDays, 0, 366, 0),
    presentDays: sanitizeInt(student.presentDays, 0, 366, 0),
    lateDays: sanitizeInt(student.lateDays, 0, 366, 0),
    remarks: sanitizeText(student.remarks, 300),
    marks: sanitizeMarksMap(student.marks, 15, 1000),
    absentSubjects: sanitizeIdArray(student.absentSubjects, 15, 60),
    isOverallAbsent: Boolean(student.isOverallAbsent),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (cleanRoundData) {
    payload.roundData = cleanRoundData;
  }

  const localCreated: StudentRecord = {
    id: studentId,
    principalId: safePrincipalId,
    classId: safeClassId,
    rollNo: payload.rollNo as string,
    name: payload.name as string,
    fatherName: payload.fatherName as string,
    totalDays: payload.totalDays as number,
    presentDays: payload.presentDays as number,
    lateDays: payload.lateDays as number,
    remarks: payload.remarks as string,
    marks: payload.marks as Record<string, number>,
    absentSubjects: payload.absentSubjects as string[],
    isOverallAbsent: Boolean(payload.isOverallAbsent),
    ...(cleanRoundData ? { roundData: cleanRoundData } : {}),
  };

  dispatchBackgroundWrite(
    () =>
      runWithQuotaFailover(
        { principalId: safePrincipalId, operation: `add student ${safeClassId}/${studentId}` },
        (targetDb) => setDoc(doc(targetDb, 'classes', safeClassId, 'students', studentId), payload)
      ),
    OperationType.CREATE,
    `classes/${safeClassId}/students/${studentId}`
  );

  return localCreated;
}

export async function addStudentsBatch(
  classId: string,
  studentsList: Array<Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>>,
  principalId: string
): Promise<StudentRecord[]> {
  if (studentsList.length === 0) return [];
  const safeClassId = sanitizeId(classId);
  const safePrincipalId = sanitizeId(principalId);
  const stamp = Date.now().toString(36);

  const prepared = studentsList.slice(0, 300).map((student, idx) => {
    const studentId = `stu_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
    const cleanRoundData = sanitizeRoundData(compactRoundDataForStorage(student), 12);
    const cleanRoll = sanitizeText(student.rollNo, 30) || String(idx + 1);
    const cleanName = sanitizeText(student.name, 80) || 'Student';
    const cleanFather = sanitizeText(student.fatherName, 80);
    const cleanRemarks = sanitizeText(student.remarks, 300);
    const cleanMarks = sanitizeMarksMap(student.marks, 15, 1000);
    const cleanAbsent = sanitizeIdArray(student.absentSubjects, 15, 60);
    const totalDays = sanitizeInt(student.totalDays, 0, 366, 0);
    const presentDays = sanitizeInt(student.presentDays, 0, 366, 0);
    const lateDays = sanitizeInt(student.lateDays, 0, 366, 0);
    const payload: Record<string, unknown> = {
      principalId: safePrincipalId,
      classId: safeClassId,
      rollNo: cleanRoll,
      name: cleanName,
      fatherName: cleanFather,
      totalDays,
      presentDays,
      lateDays,
      remarks: cleanRemarks,
      marks: cleanMarks,
      absentSubjects: cleanAbsent,
      isOverallAbsent: Boolean(student.isOverallAbsent),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanRoundData) {
      payload.roundData = cleanRoundData;
    }
    const local: StudentRecord = {
      id: studentId,
      principalId: safePrincipalId,
      classId: safeClassId,
      rollNo: cleanRoll,
      name: cleanName,
      fatherName: cleanFather,
      totalDays,
      presentDays,
      lateDays,
      remarks: cleanRemarks,
      marks: cleanMarks,
      absentSubjects: cleanAbsent,
      isOverallAbsent: Boolean(student.isOverallAbsent),
      ...(cleanRoundData ? { roundData: cleanRoundData } : {}),
    };
    return { studentId, payload, local };
  });

  dispatchBackgroundWrite(
    () =>
      runWithQuotaFailover(
        { principalId: safePrincipalId, operation: `batch add ${prepared.length} students` },
        async (targetDb) => {
          const ops: BatchOp[] = prepared.map((item) => (batch) => {
            batch.set(doc(targetDb, 'classes', safeClassId, 'students', item.studentId), item.payload);
          });
          await commitOpsInBatches(targetDb, ops);
        }
      ),
    OperationType.CREATE,
    `classes/${safeClassId}/students`
  );
  return prepared.map((p) => p.local);
}

export interface MoveStudentsOptions {
  mode?: 'move' | 'copy';
  resetMarks?: boolean;
  sourceSubjects?: SubjectConfig[];
  targetSubjects?: SubjectConfig[];
}

export function mapStudentForTargetClass(
  student: StudentRecord,
  options?: Pick<MoveStudentsOptions, 'resetMarks' | 'sourceSubjects' | 'targetSubjects'>
): Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'> {
  if (options?.resetMarks) {
    return {
      rollNo: student.rollNo,
      name: student.name,
      fatherName: student.fatherName,
      totalDays: 0,
      presentDays: 0,
      lateDays: 0,
      remarks: '',
      marks: {},
      absentSubjects: [],
      isOverallAbsent: false,
    };
  }

  const sourceSubjects = options?.sourceSubjects || [];
  const targetSubjects = options?.targetSubjects || [];
  const targetIds = new Set(targetSubjects.map((s) => s.id));
  const targetByName = new Map(
    targetSubjects.map((s) => [s.name.trim().toLowerCase(), s.id])
  );
  const sourceById = new Map(sourceSubjects.map((s) => [s.id, s]));

  const resolveSubjectId = (rawId: string): string | null => {
    if (targetSubjects.length === 0) return rawId;
    if (targetIds.has(rawId)) return rawId;
    const src = sourceById.get(rawId);
    if (src) {
      const matched = targetByName.get(src.name.trim().toLowerCase());
      if (matched) return matched;
    }
    return null;
  };

  const mapMarks = (rawMarks: Record<string, number> | undefined): Record<string, number> => {
    const out: Record<string, number> = {};
    if (!rawMarks) return out;
    for (const [k, v] of Object.entries(rawMarks)) {
      const nextId = resolveSubjectId(k);
      if (nextId) out[nextId] = v;
    }
    return out;
  };

  const mapAbsent = (rawAbsent: string[] | undefined): string[] => {
    if (!rawAbsent || rawAbsent.length === 0) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const rawId of rawAbsent) {
      const nextId = resolveSubjectId(rawId);
      if (nextId && !seen.has(nextId)) {
        seen.add(nextId);
        out.push(nextId);
      }
    }
    return out;
  };

  const mappedRoundData: Record<string, StudentRoundData> | undefined = student.roundData
    ? Object.fromEntries(
        Object.entries(student.roundData).map(([roundId, rd]) => [
          roundId,
          {
            ...rd,
            marks: mapMarks(rd.marks),
            absentSubjects: mapAbsent(rd.absentSubjects),
          },
        ])
      )
    : undefined;

  return {
    rollNo: student.rollNo,
    name: student.name,
    fatherName: student.fatherName,
    totalDays: student.totalDays,
    presentDays: student.presentDays,
    lateDays: student.lateDays,
    remarks: student.remarks,
    marks: mapMarks(student.marks),
    absentSubjects: mapAbsent(student.absentSubjects),
    isOverallAbsent: Boolean(student.isOverallAbsent),
    ...(mappedRoundData && Object.keys(mappedRoundData).length > 0
      ? { roundData: mappedRoundData }
      : {}),
  };
}

export async function moveStudentsBetweenClasses(
  sourceClassId: string,
  targetClassId: string,
  studentsToMove: StudentRecord[],
  principalId: string,
  options?: MoveStudentsOptions
): Promise<{ movedStudents: StudentRecord[]; removedIds: string[] }> {
  const safeSourceId = sanitizeId(sourceClassId);
  const safeTargetId = sanitizeId(targetClassId);
  const safePrincipalId = sanitizeId(principalId);
  const mode = options?.mode === 'copy' ? 'copy' : 'move';

  if (!safeSourceId || !safeTargetId || safeSourceId === safeTargetId) {
    throw new Error('Please select two different classes.');
  }
  if (studentsToMove.length === 0) {
    return { movedStudents: [], removedIds: [] };
  }

  const stamp = Date.now().toString(36);
  const prepared = studentsToMove.slice(0, 300).map((student, idx) => {
    const mapped = mapStudentForTargetClass(student, options);
    const newStudentId = `stu_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
    const cleanRoundData = sanitizeRoundData(compactRoundDataForStorage(mapped), 12);
    const cleanRoll = sanitizeText(mapped.rollNo, 30) || String(idx + 1);
    const cleanName = sanitizeText(mapped.name, 80) || 'Student';
    const cleanFather = sanitizeText(mapped.fatherName, 80);
    const cleanRemarks = sanitizeText(mapped.remarks, 300);
    const cleanMarks = sanitizeMarksMap(mapped.marks, 15, 1000);
    const cleanAbsent = sanitizeIdArray(mapped.absentSubjects, 15, 60);
    const totalDays = sanitizeInt(mapped.totalDays, 0, 366, 0);
    const presentDays = sanitizeInt(mapped.presentDays, 0, 366, 0);
    const lateDays = sanitizeInt(mapped.lateDays, 0, 366, 0);

    const payload: Record<string, unknown> = {
      principalId: safePrincipalId,
      classId: safeTargetId,
      rollNo: cleanRoll,
      name: cleanName,
      fatherName: cleanFather,
      totalDays,
      presentDays,
      lateDays,
      remarks: cleanRemarks,
      marks: cleanMarks,
      absentSubjects: cleanAbsent,
      isOverallAbsent: Boolean(mapped.isOverallAbsent),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanRoundData) {
      payload.roundData = cleanRoundData;
    }

    const local: StudentRecord = {
      id: newStudentId,
      principalId: safePrincipalId,
      classId: safeTargetId,
      rollNo: cleanRoll,
      name: cleanName,
      fatherName: cleanFather,
      totalDays,
      presentDays,
      lateDays,
      remarks: cleanRemarks,
      marks: cleanMarks,
      absentSubjects: cleanAbsent,
      isOverallAbsent: Boolean(mapped.isOverallAbsent),
      ...(cleanRoundData ? { roundData: cleanRoundData } : {}),
    };

    return { oldStudentId: sanitizeId(student.id), newStudentId, payload, local };
  });

  try {
    await runWithQuotaFailover(
      {
        principalId: safePrincipalId,
        operation: `${mode} ${prepared.length} students ${safeSourceId} -> ${safeTargetId}`,
      },
      async (targetDb) => {
        const [sourceSnap, targetSnap] = await Promise.all([
          getDoc(doc(targetDb, 'classes', safeSourceId)),
          getDoc(doc(targetDb, 'classes', safeTargetId)),
        ]);

        if (!sourceSnap.exists() || !targetSnap.exists()) {
          throw new Error('Selected source or target class no longer exists.');
        }

        const srcOwner = String((sourceSnap.data() as Record<string, unknown>).principalId || '');
        const tgtOwner = String((targetSnap.data() as Record<string, unknown>).principalId || '');
        if (
          (srcOwner && srcOwner !== safePrincipalId) ||
          (tgtOwner && tgtOwner !== safePrincipalId)
        ) {
          throw new Error('Access denied: Cannot move students across different accounts.');
        }

        const createOps: BatchOp[] = prepared.map((item) => (batch) => {
          batch.set(
            doc(targetDb, 'classes', safeTargetId, 'students', item.newStudentId),
            item.payload
          );
        });
        await commitOpsInBatches(targetDb, createOps);

        if (mode === 'move') {
          const deleteOps: BatchOp[] = prepared.map((item) => (batch) => {
            batch.delete(
              doc(targetDb, 'classes', safeSourceId, 'students', item.oldStudentId)
            );
          });
          await commitOpsInBatches(targetDb, deleteOps);
        }
      }
    );

    return {
      movedStudents: prepared.map((p) => p.local),
      removedIds: mode === 'move' ? prepared.map((p) => p.oldStudentId) : [],
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `classes/${safeTargetId}/students`);
    throw error;
  }
}

export async function upsertStudentsForScanBatch(
  classId: string,
  items: Array<{
    existingId?: string;
    preassignedId?: string;
    student: Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>;
  }>,
  principalId: string
): Promise<StudentRecord[]> {
  if (items.length === 0) return [];
  const safeClassId = sanitizeId(classId);
  const safePrincipalId = sanitizeId(principalId);
  const stamp = Date.now().toString(36);

  const prepared = items.slice(0, 300).map((entry, idx) => {
    const s = entry.student;
    const isUpdate = Boolean(entry.existingId);
    const studentId = entry.existingId
      ? sanitizeId(entry.existingId)
      : entry.preassignedId
        ? sanitizeId(entry.preassignedId)
        : `stu_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`;

    const cleanRoll = sanitizeText(s.rollNo, 30) || String(idx + 1);
    const cleanName = sanitizeText(s.name, 80) || 'Student';
    const cleanFather = sanitizeText(s.fatherName, 80);
    const cleanRemarks = sanitizeText(s.remarks, 300);
    const cleanMarks = sanitizeMarksMap(s.marks, 15, 1000);
    const cleanAbsent = sanitizeIdArray(s.absentSubjects, 15, 60);
    const cleanRoundData = sanitizeRoundData(compactRoundDataForStorage(s), 12);
    const totalDays = sanitizeInt(s.totalDays, 0, 366, 0);
    const presentDays = sanitizeInt(s.presentDays, 0, 366, 0);
    const lateDays = sanitizeInt(s.lateDays, 0, 366, 0);

    const payload: Record<string, unknown> = {
      rollNo: cleanRoll,
      name: cleanName,
      fatherName: cleanFather,
      totalDays,
      presentDays,
      lateDays,
      remarks: cleanRemarks,
      marks: cleanMarks,
      absentSubjects: cleanAbsent,
      isOverallAbsent: Boolean(s.isOverallAbsent),
      updatedAt: serverTimestamp(),
    };
    if (cleanRoundData) {
      payload.roundData = cleanRoundData;
    }

    const local: StudentRecord = {
      id: studentId,
      principalId: safePrincipalId,
      classId: safeClassId,
      rollNo: cleanRoll,
      name: cleanName,
      fatherName: cleanFather,
      totalDays,
      presentDays,
      lateDays,
      remarks: cleanRemarks,
      marks: cleanMarks,
      absentSubjects: cleanAbsent,
      isOverallAbsent: Boolean(s.isOverallAbsent),
      ...(cleanRoundData ? { roundData: cleanRoundData } : {}),
    };

    return { studentId, isUpdate, payload, local };
  });

  dispatchBackgroundWrite(
    () =>
      runWithQuotaFailover(
        { principalId: safePrincipalId, operation: `batch upsert ${prepared.length} scan students` },
        async (targetDb) => {
          const ops: BatchOp[] = prepared.map((item) => (batch) => {
            const ref = doc(targetDb, 'classes', safeClassId, 'students', item.studentId);
            if (item.isUpdate) {
              batch.update(ref, item.payload);
            } else {
              batch.set(ref, {
                principalId: safePrincipalId,
                classId: safeClassId,
                ...item.payload,
                createdAt: serverTimestamp(),
              });
            }
          });
          await commitOpsInBatches(targetDb, ops);
        }
      ),
    OperationType.WRITE,
    `classes/${safeClassId}/students`
  );
  return prepared.map((p) => p.local);
}

export async function saveStudentsBatch(
  classId: string,
  students: StudentRecord[],
  principalId?: string
): Promise<void> {
  if (students.length === 0) return;
  const safeClassId = sanitizeId(classId);
  const tenantId = resolveTenantPrincipalId(principalId || students[0]?.principalId);
  dispatchBackgroundWrite(
    () =>
      runWithQuotaFailover(
        { principalId: tenantId, operation: `batch save ${students.length} students` },
        async (targetDb) => {
          const ops: BatchOp[] = students.map((s) => (batch) => {
            const ref = doc(targetDb, 'classes', safeClassId, 'students', sanitizeId(s.id));
            const cleanRoundData = sanitizeRoundData(compactRoundDataForStorage(s), 12);
            const updatePayload: Record<string, unknown> = {
              rollNo: sanitizeText(s.rollNo, 30) || '—',
              name: sanitizeText(s.name, 80) || 'Student',
              fatherName: sanitizeText(s.fatherName, 80),
              totalDays: sanitizeInt(s.totalDays, 0, 366, 0),
              presentDays: sanitizeInt(s.presentDays, 0, 366, 0),
              lateDays: sanitizeInt(s.lateDays, 0, 366, 0),
              remarks: sanitizeText(s.remarks, 300),
              marks: sanitizeMarksMap(s.marks, 15, 1000),
              absentSubjects: sanitizeIdArray(s.absentSubjects, 15, 60),
              isOverallAbsent: Boolean(s.isOverallAbsent),
              updatedAt: serverTimestamp(),
            };
            if (cleanRoundData) {
              updatePayload.roundData = cleanRoundData;
            }
            batch.update(ref, updatePayload);
          });
          await commitOpsInBatches(targetDb, ops);
        }
      ),
    OperationType.WRITE,
    `classes/${safeClassId}/students`
  );
}

export async function deleteStudent(
  classId: string,
  studentId: string,
  principalId?: string,
  context?: DeleteArchiveContext
): Promise<void> {
  const safeClassId = sanitizeId(classId);
  const safeStudentId = sanitizeId(studentId);
  const tenantId = resolveTenantPrincipalId(principalId);
  dispatchBackgroundWrite(
    () =>
      runWithQuotaFailover(
        { principalId: tenantId, operation: `delete student ${safeStudentId}` },
        async (targetDb, activeDbId) => {
          const stuRef = doc(targetDb, 'classes', safeClassId, 'students', safeStudentId);
          // Archive backup in the background when online without blocking deletion
          if (navigator.onLine && auth.currentUser) {
            void getDoc(stuRef)
              .then((stuSnap) => {
                if (!stuSnap.exists() || !auth.currentUser) return;
                const stuData = stuSnap.data() as Record<string, unknown>;
                const ownerPrincipalId = sanitizeId(String(stuData.principalId || tenantId));
                if (tenantId && ownerPrincipalId !== tenantId) return;
                const backupId = makeBackupDocId('student', safeStudentId);
                const rollNo = sanitizeText(String(stuData.rollNo || '—'), 30);
                const name = sanitizeText(String(stuData.name || 'Student'), 80);
                const clsLabel = context?.className
                  ? ` (${sanitizeText(context.className, 40)})`
                  : '';
                return setDoc(doc(primaryDb, 'deletedBackups', backupId), {
                  principalId: ownerPrincipalId,
                  databaseId: normalizeDatabaseId(activeDbId),
                  ...(context?.academyName
                    ? { academyName: sanitizeText(context.academyName, 120) }
                    : {}),
                  entityType: 'student',
                  entityId: safeStudentId,
                  classId: safeClassId,
                  label: `Roll ${rollNo} · ${name}${clsLabel}`.slice(0, 160),
                  itemCount: 1,
                  deletedByUid: auth.currentUser.uid,
                  deletedByEmail: sanitizeEmail(auth.currentUser.email || 'unknown', 120),
                  deletedAt: serverTimestamp(),
                  expiresAt: getBackupExpiryTimestamp(),
                  payload: stripFirestoreValuesForArchive({ ...stuData, id: safeStudentId }),
                });
              })
              .catch(() => {});
          }
          await deleteDoc(stuRef);
        }
      ),
    OperationType.DELETE,
    `classes/${safeClassId}/students/${safeStudentId}`
  );
}

export async function fetchTeacherInvites(principalId: string): Promise<TeacherInvite[]> {
  const safePrincipalId = sanitizeId(principalId);
  try {
    return await runWithQuotaFailover(
      { principalId: safePrincipalId, operation: 'list teacherInvites' },
      async (targetDb) => {
        const snap = await getDocs(
          query(
            collection(targetDb, 'teacherInvites'),
            where('principalId', '==', safePrincipalId),
            limit(100)
          )
        );
        return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TeacherInvite, 'id'>) }));
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'teacherInvites');
  }
}

export async function createTeacherInvite(
  email: string,
  teacherName: string,
  assignedClassIds: string[],
  principalId: string
): Promise<TeacherInvite> {
  const safePrincipalId = sanitizeId(principalId);
  const inviteId = `inv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const payload = {
    principalId: safePrincipalId,
    email: sanitizeEmail(email, 120),
    teacherName: sanitizeText(teacherName, 80) || 'Teacher',
    assignedClassIds: sanitizeIdArray(assignedClassIds, 20, 64),
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    return await runWithQuotaFailover(
      { principalId: safePrincipalId, operation: `create teacherInvites/${inviteId}` },
      async (targetDb) => {
        const ref = doc(targetDb, 'teacherInvites', inviteId);
        await setDoc(ref, payload);
        const snap = await getDoc(ref);
        return { id: snap.id, ...(snap.data() as Omit<TeacherInvite, 'id'>) };
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `teacherInvites/${inviteId}`);
  }
}

export async function updateTeacherInvite(
  inviteId: string,
  updates: Partial<Pick<TeacherInvite, 'email' | 'teacherName' | 'assignedClassIds' | 'active'>>,
  principalId?: string
): Promise<void> {
  const safeInviteId = sanitizeId(inviteId);
  const tenantId = resolveTenantPrincipalId(principalId);
  const sanitized: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof updates.email === 'string') sanitized.email = sanitizeEmail(updates.email, 120);
  if (typeof updates.teacherName === 'string')
    sanitized.teacherName = sanitizeText(updates.teacherName, 80) || 'Teacher';
  if (Array.isArray(updates.assignedClassIds))
    sanitized.assignedClassIds = sanitizeIdArray(updates.assignedClassIds, 20, 64);
  if (typeof updates.active === 'boolean') sanitized.active = updates.active;
  try {
    await runWithQuotaFailover(
      { principalId: tenantId, operation: `update teacherInvites/${safeInviteId}` },
      async (targetDb) => {
        await updateDoc(doc(targetDb, 'teacherInvites', safeInviteId), sanitized);
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `teacherInvites/${safeInviteId}`);
  }
}

export async function deleteTeacherInvite(
  inviteId: string,
  principalId?: string,
  context?: DeleteArchiveContext
): Promise<void> {
  const safeInviteId = sanitizeId(inviteId);
  const tenantId = resolveTenantPrincipalId(principalId);
  try {
    await runWithQuotaFailover(
      { principalId: tenantId, operation: `delete teacherInvites/${safeInviteId}` },
      async (targetDb, activeDbId) => {
        const invRef = doc(targetDb, 'teacherInvites', safeInviteId);
        const invSnap = await getDoc(invRef);
        if (invSnap.exists() && auth.currentUser) {
          const invData = invSnap.data() as Record<string, unknown>;
          const ownerPrincipalId = sanitizeId(String(invData.principalId || tenantId));
          const backupId = makeBackupDocId('invite', safeInviteId);
          const tName = sanitizeText(String(invData.teacherName || 'Teacher'), 80);
          const tEmail = sanitizeEmail(String(invData.email || ''), 120);
          await setDoc(doc(primaryDb, 'deletedBackups', backupId), {
            principalId: ownerPrincipalId,
            databaseId: normalizeDatabaseId(activeDbId),
            ...(context?.academyName ? { academyName: sanitizeText(context.academyName, 120) } : {}),
            entityType: 'invite',
            entityId: safeInviteId,
            label: `Invite · ${tName} (${tEmail})`.slice(0, 160),
            itemCount: 1,
            deletedByUid: auth.currentUser.uid,
            deletedByEmail: sanitizeEmail(auth.currentUser.email || 'unknown', 120),
            deletedAt: serverTimestamp(),
            expiresAt: getBackupExpiryTimestamp(),
            payload: stripFirestoreValuesForArchive({ ...invData, id: safeInviteId }),
          });
        }
        await deleteDoc(invRef);
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `teacherInvites/${safeInviteId}`);
  }
}

// Regular Principal staff query: strictly scoped to their own principalId on primaryDb
export async function fetchStaffUsersForPrincipal(principalId: string): Promise<StaffUser[]> {
  const safePrincipalId = sanitizeId(principalId);
  try {
    const snap = await getDocs(
      query(collection(primaryDb, 'users'), where('principalId', '==', safePrincipalId), limit(100))
    );
    return snap.docs.map((d) => d.data() as StaffUser);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

// Strictly for Website Owner Admin Panel only
export async function fetchAllStaffUsers(): Promise<StaffUser[]> {
  try {
    const snap = await getDocs(query(collection(primaryDb, 'users'), limit(200)));
    return snap.docs.map((d) => d.data() as StaffUser);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}


export async function fetchAdminLock(): Promise<AdminLockDoc | null> {
  const ref = doc(primaryDb, 'securityConfig', 'adminLock');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    return snap.data() as AdminLockDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'securityConfig/adminLock');
  }
}

export async function saveAdminLock(lock: {
  salt: string;
  passwordHash: string;
  iterations: number;
  updatedBy: string;
}): Promise<void> {
  const ref = doc(primaryDb, 'securityConfig', 'adminLock');
  try {
    await setDoc(ref, {
      salt: lock.salt,
      passwordHash: lock.passwordHash,
      iterations: lock.iterations,
      updatedBy: lock.updatedBy,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'securityConfig/adminLock');
  }
}


export async function provisionStaffAccountWithExpiry(params: {
  email: string;
  password: string;
  displayName: string;
  academyName?: string;
  role: Extract<UserRole, 'teacher' | 'principal'>;
  ownerPrincipalId?: string;
  assignedClassIds: string[];
  validityDays: number;
  planId?: PlanId;
  customDailyScanLimit?: number | null;
  enabledFeatures?: EnabledFeatures;
  existingUsersForSharding?: StaffUser[];
}): Promise<StaffUser> {
  const cleanEmail = sanitizeEmail(params.email, 120);
  const cleanName = sanitizeText(params.displayName, 80) || cleanEmail.split('@')[0];
  const cleanAcademy = sanitizeText(params.academyName || '', 120);
  const validityDays = sanitizeInt(params.validityDays, 0, 3650, 0);
  const expiresAt = computeExpiresAtFromDays(validityDays);
  const resolvedPlanId: PlanId = params.planId || 'starter';
  const resolvedCustomLimit =
    typeof params.customDailyScanLimit === 'number' &&
    Number.isFinite(params.customDailyScanLimit) &&
    params.customDailyScanLimit >= 1
      ? Math.min(1000, Math.floor(params.customDailyScanLimit))
      : null;
  const resolvedFeatures =
    params.enabledFeatures !== undefined ? sanitizeEnabledFeatures(params.enabledFeatures) : undefined;

  // Determine optimal target databaseId automatically (30 schools/shard or quota failover)
  let assignedDatabaseId = PRIMARY_DATABASE_ID;
  if (params.role === 'principal') {
    const existingList =
      params.existingUsersForSharding || (await fetchAllStaffUsers().catch(() => []));
    const counts = getPrincipalCountsByShard(existingList);
    assignedDatabaseId = selectTargetDatabaseForNewPrincipal(counts);
  } else if (params.ownerPrincipalId) {
    const ownerSnap = await getDoc(doc(primaryDb, 'users', sanitizeId(params.ownerPrincipalId))).catch(
      () => null
    );
    const ownerDbId = ownerSnap?.exists() ? (ownerSnap.data() as StaffUser).databaseId : undefined;
    assignedDatabaseId = normalizeDatabaseId(ownerDbId);
  }

  const creatorAuth = getSecondaryCreatorAuth();
  let newUid = '';
  let createdAuthUser: User | null = null;
  try {
    const cred = await createUserWithEmailAndPassword(creatorAuth, cleanEmail, params.password);
    createdAuthUser = cred.user;
    newUid = cred.user.uid;
    try {
      await updateProfile(cred.user, { displayName: cleanName });
    } catch {
      // Optional display name update
    }

    const resolvedPrincipalId =
      params.role === 'principal' ? newUid : sanitizeId(params.ownerPrincipalId || newUid);
    const resolvedClassIds =
      params.role === 'principal' ? [] : sanitizeIdArray(params.assignedClassIds, 20, 64);

    const userRef = doc(primaryDb, 'users', newUid);
    const payload: Record<string, unknown> = {
      uid: newUid,
      principalId: resolvedPrincipalId,
      databaseId: assignedDatabaseId,
      email: cleanEmail,
      displayName: cleanName,
      role: params.role,
      assignedClassIds: resolvedClassIds,
      accountActive: true,
      validityDays,
      expiresAt,
      planId: resolvedPlanId,
      ...(resolvedFeatures ? { enabledFeatures: resolvedFeatures } : {}),
      ...(resolvedCustomLimit !== null ? { customDailyScanLimit: resolvedCustomLimit } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanAcademy) {
      payload.academyName = cleanAcademy;
    }

    try {
      await setDoc(userRef, payload);
    } catch (firestoreErr) {
      // Roll back the newly created Auth user so retrying the same email doesn't hit auth/email-already-in-use
      if (createdAuthUser) {
        await createdAuthUser.delete().catch(() => undefined);
      }
      handleFirestoreError(firestoreErr, OperationType.CREATE, `users/${newUid}`);
    }

    // Mirror user profile to target shard so identical security rules allow RBAC access there
    if (assignedDatabaseId !== PRIMARY_DATABASE_ID) {
      await mirrorUserProfileToShard(
        {
          uid: newUid,
          principalId: resolvedPrincipalId,
          databaseId: assignedDatabaseId,
          email: cleanEmail,
          displayName: cleanName,
          academyName: cleanAcademy || undefined,
          role: params.role,
          assignedClassIds: resolvedClassIds,
          accountActive: true,
          validityDays,
          expiresAt,
          planId: resolvedPlanId,
          ...(resolvedFeatures ? { enabledFeatures: resolvedFeatures } : {}),
          ...(resolvedCustomLimit !== null ? { customDailyScanLimit: resolvedCustomLimit } : {}),
        },
        assignedDatabaseId
      ).catch(() => {
        // Gracefully note if shard isn't provisioned in Firebase Console yet; login still works on primary
      });
    }

    const nowTs = Timestamp.now();
    return {
      uid: newUid,
      principalId: resolvedPrincipalId,
      databaseId: assignedDatabaseId,
      email: cleanEmail,
      displayName: cleanName,
      ...(cleanAcademy ? { academyName: cleanAcademy } : {}),
      role: params.role,
      assignedClassIds: resolvedClassIds,
      accountActive: true,
      validityDays,
      expiresAt,
      planId: resolvedPlanId,
      ...(resolvedFeatures ? { enabledFeatures: resolvedFeatures } : {}),
      ...(resolvedCustomLimit !== null ? { customDailyScanLimit: resolvedCustomLimit } : {}),
      createdAt: nowTs,
      updatedAt: nowTs,
    };
  } finally {
    try {
      await firebaseSignOut(creatorAuth);
    } catch {
      // Ignore cleanup signout error
    }
  }
}

export async function updateStaffAccountAccess(
  uid: string,
  updates: {
    academyName?: string;
    role?: UserRole;
    principalId?: string;
    databaseId?: string;
    assignedClassIds?: string[];
    accountActive?: boolean;
    validityDays?: number;
    expiresAt?: Timestamp | null;
  }
): Promise<void> {
  const safeUid = sanitizeId(uid);
  const ref = doc(primaryDb, 'users', safeUid);
  const sanitized: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof updates.academyName === 'string') {
    sanitized.academyName = sanitizeText(updates.academyName, 120);
  }
  if (updates.role === 'principal' || updates.role === 'teacher' || updates.role === 'pending') {
    sanitized.role = updates.role;
  }
  if (typeof updates.principalId === 'string' && updates.principalId.trim()) {
    sanitized.principalId = sanitizeId(updates.principalId);
  }
  if (typeof updates.databaseId === 'string' && updates.databaseId.trim()) {
    sanitized.databaseId = normalizeDatabaseId(updates.databaseId);
  }
  if (Array.isArray(updates.assignedClassIds)) {
    sanitized.assignedClassIds = sanitizeIdArray(updates.assignedClassIds, 20, 64);
  }
  if (typeof updates.accountActive === 'boolean') {
    sanitized.accountActive = updates.accountActive;
  }
  if (updates.validityDays !== undefined) {
    sanitized.validityDays = sanitizeInt(updates.validityDays, 0, 3650, 0);
  }
  if (updates.expiresAt !== undefined) {
    sanitized.expiresAt = updates.expiresAt;
  }
  try {
    await updateDoc(ref, sanitized);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${safeUid}`);
  }
}

export async function updateStaffPlanAndLimits(
  uid: string,
  updates: {
    planId?: PlanId;
    customDailyScanLimit?: number | null;
    enabledFeatures?: EnabledFeatures;
    syncFeaturesToTeachers?: boolean;
    validityDays?: number;
    expiresAt?: Timestamp | null;
  }
): Promise<number> {
  const safeUid = sanitizeId(uid);
  const ref = doc(primaryDb, 'users', safeUid);
  const sanitized: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (
    updates.planId === 'trial' ||
    updates.planId === 'starter' ||
    updates.planId === 'term_pro' ||
    updates.planId === 'premium'
  ) {
    sanitized.planId = updates.planId;
  }
  if (updates.customDailyScanLimit !== undefined) {
    if (updates.customDailyScanLimit === null) {
      sanitized.customDailyScanLimit = null;
    } else if (
      typeof updates.customDailyScanLimit === 'number' &&
      Number.isFinite(updates.customDailyScanLimit) &&
      updates.customDailyScanLimit >= 1
    ) {
      sanitized.customDailyScanLimit = Math.min(1000, Math.floor(updates.customDailyScanLimit));
    }
  }
  const cleanFeatures = updates.enabledFeatures
    ? sanitizeEnabledFeatures(updates.enabledFeatures)
    : undefined;
  if (cleanFeatures) {
    sanitized.enabledFeatures = cleanFeatures;
  }
  if (updates.validityDays !== undefined) {
    sanitized.validityDays = sanitizeInt(updates.validityDays, 0, 3650, 0);
  }
  if (updates.expiresAt !== undefined) {
    sanitized.expiresAt = updates.expiresAt;
  }
  let syncedTeacherCount = 0;
  try {
    await updateDoc(ref, sanitized);
    if (cleanFeatures && updates.syncFeaturesToTeachers) {
      const teachersSnap = await getDocs(
        query(collection(primaryDb, 'users'), where('principalId', '==', safeUid), limit(50))
      );
      const ops: BatchOp[] = [];
      teachersSnap.docs.forEach((d) => {
        if (d.id === safeUid) return;
        const data = d.data() as Record<string, unknown>;
        if (data.role !== 'principal') {
          ops.push((batch) =>
            batch.update(d.ref, {
              enabledFeatures: cleanFeatures,
              updatedAt: serverTimestamp(),
            })
          );
        }
      });
      if (ops.length > 0) {
        await commitOpsInBatches(primaryDb, ops);
        syncedTeacherCount = ops.length;
      }
    }
    return syncedTeacherCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${safeUid}`);
    return 0;
  }
}

export async function consumeDailyAiScan(
  staffUser: StaffUser
): Promise<{ aiScanDate: string; aiScansUsedToday: number }> {
  const today = getTodayScanDateKey();
  if (isWebsiteOwnerEmail(staffUser.email)) {
    const prevUsed = staffUser.aiScanDate === today ? staffUser.aiScansUsedToday || 0 : 0;
    return { aiScanDate: today, aiScansUsedToday: prevUsed + 1 };
  }
  const safeUid = sanitizeId(staffUser.uid);
  const ref = doc(primaryDb, 'users', safeUid);
  try {
    const snap = await getDoc(ref);
    const data = snap.exists() ? (snap.data() as Record<string, unknown>) : {};
    const prevDate = typeof data.aiScanDate === 'string' ? data.aiScanDate : '';
    const prevCount =
      typeof data.aiScansUsedToday === 'number' && Number.isFinite(data.aiScansUsedToday)
        ? Math.max(0, Math.floor(data.aiScansUsedToday))
        : 0;
    const nextCount = prevDate === today ? prevCount + 1 : 1;
    await updateDoc(ref, {
      aiScanDate: today,
      aiScansUsedToday: nextCount,
      updatedAt: serverTimestamp(),
    });
    return { aiScanDate: today, aiScansUsedToday: nextCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${safeUid}`);
  }
}

export async function deleteStaffUserRecord(
  uid: string,
  context?: DeleteArchiveContext
): Promise<void> {
  const safeUid = sanitizeId(uid);
  try {
    const userRef = doc(primaryDb, 'users', safeUid);
    const snap = await getDoc(userRef);
    if (snap.exists() && auth.currentUser) {
      const uData = snap.data() as Record<string, unknown>;
      const ownerPrincipalId = sanitizeId(String(uData.principalId || safeUid));
      const userDbId = normalizeDatabaseId(typeof uData.databaseId === 'string' ? uData.databaseId : undefined);
      const academyName =
        context?.academyName ||
        (typeof uData.academyName === 'string' ? uData.academyName : undefined);
      const backupId = makeBackupDocId('user', safeUid);
      const uName = sanitizeText(String(uData.displayName || 'User'), 80);
      const uEmail = sanitizeEmail(String(uData.email || ''), 120);
      const uRole = String(uData.role || 'user');
      await setDoc(doc(primaryDb, 'deletedBackups', backupId), {
        principalId: ownerPrincipalId,
        databaseId: userDbId,
        ...(academyName ? { academyName: sanitizeText(academyName, 120) } : {}),
        entityType: 'user',
        entityId: safeUid,
        label: `Account (${uRole}) · ${uName} (${uEmail})`.slice(0, 160),
        itemCount: 1,
        deletedByUid: auth.currentUser.uid,
        deletedByEmail: sanitizeEmail(auth.currentUser.email || 'unknown', 120),
        deletedAt: serverTimestamp(),
        expiresAt: getBackupExpiryTimestamp(),
        payload: stripFirestoreValuesForArchive({ ...uData, uid: safeUid }),
      });

      if (!isWebsiteOwnerEmail(auth.currentUser.email || '')) {
        recordAdminWarning({
          type: 'delete_alert',
          severity: 'critical',
          title: 'Account Record Deleted',
          detail: `Account ${uName} (${uEmail}) [${uRole}] was deleted by ${auth.currentUser.email || auth.currentUser.uid}.`,
          actorUid: auth.currentUser.uid,
          actorEmail: auth.currentUser.email || '',
          actorName: auth.currentUser.displayName || '',
          academyName,
          principalId: ownerPrincipalId,
        });
      }
    }
    await deleteDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${safeUid}`);
  }
}


export async function buildAcademyBackupPayload(
  targetPrincipalId: string,
  academyNameFallback?: string,
  databaseIdOverride?: string
): Promise<AcademyBackupPayload> {
  const safePrincipalId = sanitizeId(targetPrincipalId);
  const data = await fetchClassesAndStudentsForAdminBackup(safePrincipalId, databaseIdOverride);
  const { updatedAt: _u, ...cleanConfig } = data.schoolConfig;

  const cleanClasses = data.classes.map(({ createdAt: _c, updatedAt: _cu, ...rest }) => rest);
  const cleanStudentsByClass: AcademyBackupPayload['studentsByClass'] = {};
  Object.entries(data.studentsByClass).forEach(([cid, list]) => {
    cleanStudentsByClass[cid] = list.map(({ createdAt: _sc, updatedAt: _su, ...rest }) => rest);
  });
  const cleanInvites = data.teacherInvites.map(
    ({ createdAt: _ic, updatedAt: _iu, ...rest }) => rest
  );

  return {
    format: 'nl-academy-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    principalId: safePrincipalId,
    sourceDatabaseId: data.databaseId,
    academyName: academyNameFallback?.trim() || cleanConfig.schoolName || 'Academy',
    schoolConfig: cleanConfig,
    classes: cleanClasses,
    studentsByClass: cleanStudentsByClass,
    teacherInvites: cleanInvites,
  };
}

export async function restoreAcademyFromBackup(
  payload: AcademyBackupPayload,
  targetPrincipalId: string,
  targetDatabaseId: string
): Promise<{
  databaseId: string;
  classesRestored: number;
  studentsRestored: number;
  invitesRestored: number;
}> {
  const safePrincipalId = sanitizeId(targetPrincipalId);
  const safeDbId = normalizeDatabaseId(targetDatabaseId);
  const targetDb = getDbById(safeDbId);

  if (safeDbId !== PRIMARY_DATABASE_ID) {
    const tenantUsersSnap = await getDocs(
      query(collection(primaryDb, 'users'), where('principalId', '==', safePrincipalId), limit(100))
    ).catch(() => null);
    if (tenantUsersSnap) {
      for (const uDoc of tenantUsersSnap.docs) {
        const u = uDoc.data() as StaffUser;
        await mirrorUserProfileToShard(
          {
            uid: u.uid || uDoc.id,
            principalId: safePrincipalId,
            databaseId: safeDbId,
            email: u.email,
            displayName: u.displayName,
            academyName: u.academyName,
            role: u.role,
            inviteId: u.inviteId,
            assignedClassIds: u.assignedClassIds || [],
            accountActive: u.accountActive,
            validityDays: u.validityDays,
            expiresAt: u.expiresAt ?? null,
          },
          safeDbId
        );
      }
    }
  }

  await saveSchoolConfig(payload.schoolConfig, safePrincipalId, safeDbId);

  const ops: BatchOp[] = [];
  let classesRestored = 0;
  let studentsRestored = 0;
  let invitesRestored = 0;

  for (const cls of payload.classes) {
    const safeClassId = sanitizeId(cls.id || cls.classKey);
    const cleanSubjects = sanitizeSubjects(cls.subjects, 15);
    const cleanRounds = sanitizeRounds(
      cls.rounds && cls.rounds.length > 0
        ? cls.rounds
        : [{ id: 'round_1', label: 'Round 1', month: 'July' }],
      12
    );
    ops.push((batch) => {
      batch.set(doc(targetDb, 'classes', safeClassId), {
        principalId: safePrincipalId,
        classKey: safeClassId,
        name: sanitizeText(cls.name, 60) || 'Class',
        section: sanitizeText(cls.section, 30),
        examTitle: sanitizeText(cls.examTitle, 100) || 'Monthly Report',
        passingPercentage: sanitizeInt(cls.passingPercentage, 1, 90, 33),
        resultsLocked: Boolean(cls.resultsLocked),
        subjects: cleanSubjects.length > 0 ? cleanSubjects : DEFAULT_ACADEMY_SUBJECTS,
        rounds: cleanRounds,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    classesRestored += 1;

    const stuList = payload.studentsByClass[cls.id] || payload.studentsByClass[safeClassId] || [];
    for (const s of stuList.slice(0, 300)) {
      const safeStuId = sanitizeId(s.id || `stu_${studentsRestored + 1}`);
      const cleanRoundData = sanitizeRoundData(compactRoundDataForStorage(s), 12);
      const stuPayload: Record<string, unknown> = {
        principalId: safePrincipalId,
        classId: safeClassId,
        rollNo: sanitizeText(s.rollNo, 30) || '—',
        name: sanitizeText(s.name, 80) || 'Student',
        fatherName: sanitizeText(s.fatherName, 80),
        totalDays: sanitizeInt(s.totalDays, 0, 366, 0),
        presentDays: sanitizeInt(s.presentDays, 0, 366, 0),
        lateDays: sanitizeInt(s.lateDays, 0, 366, 0),
        remarks: sanitizeText(s.remarks, 300),
        marks: sanitizeMarksMap(s.marks, 15, 1000),
        absentSubjects: sanitizeIdArray(s.absentSubjects, 15, 60),
        isOverallAbsent: Boolean(s.isOverallAbsent),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (cleanRoundData) {
        stuPayload.roundData = cleanRoundData;
      }
      ops.push((batch) => {
        batch.set(doc(targetDb, 'classes', safeClassId, 'students', safeStuId), stuPayload);
      });
      studentsRestored += 1;
    }
  }

  for (const inv of payload.teacherInvites || []) {
    const safeInvId = sanitizeId(inv.id || `inv_${invitesRestored + 1}`);
    ops.push((batch) => {
      batch.set(doc(targetDb, 'teacherInvites', safeInvId), {
        principalId: safePrincipalId,
        email: sanitizeEmail(inv.email, 120),
        teacherName: sanitizeText(inv.teacherName, 80) || 'Teacher',
        assignedClassIds: sanitizeIdArray(inv.assignedClassIds, 20, 64),
        active: Boolean(inv.active),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    invitesRestored += 1;
  }

  await commitOpsInBatches(targetDb, ops);

  const usersSnap = await getDocs(
    query(collection(primaryDb, 'users'), where('principalId', '==', safePrincipalId), limit(100))
  ).catch(() => null);
  if (usersSnap && usersSnap.docs.length > 0) {
    const routeOps: BatchOp[] = usersSnap.docs.map((d) => (batch) => {
      batch.update(d.ref, { databaseId: safeDbId, updatedAt: serverTimestamp() });
    });
    await commitOpsInBatches(primaryDb, routeOps);
  }
  registerPrincipalDatabase(safePrincipalId, safeDbId);

  return { databaseId: safeDbId, classesRestored, studentsRestored, invitesRestored };
}

export async function migrateAcademyBetweenDatabases(
  principalId: string,
  targetDatabaseId: string,
  sourceDatabaseId?: string
): Promise<{
  fromDatabaseId: string;
  toDatabaseId: string;
  classesMoved: number;
  studentsMoved: number;
  invitesMoved: number;
}> {
  const safePrincipalId = sanitizeId(principalId);
  const toDbId = normalizeDatabaseId(targetDatabaseId);
  const payload = await buildAcademyBackupPayload(safePrincipalId, undefined, sourceDatabaseId);
  const result = await restoreAcademyFromBackup(payload, safePrincipalId, toDbId);
  return {
    fromDatabaseId: payload.sourceDatabaseId,
    toDatabaseId: result.databaseId,
    classesMoved: result.classesRestored,
    studentsMoved: result.studentsRestored,
    invitesMoved: result.invitesRestored,
  };
}

// One-click Website Owner helper: stamps principalId onto legacy unowned docs on primaryDb
export async function migrateLegacyDocsToOwner(ownerUid: string): Promise<{
  schoolConfigMigrated: boolean;
  classesUpdated: number;
  studentsUpdated: number;
  invitesUpdated: number;
  usersUpdated: number;
}> {
  const safeOwnerUid = sanitizeId(ownerUid);
  let schoolConfigMigrated = false;
  let classesUpdated = 0;
  let studentsUpdated = 0;
  let invitesUpdated = 0;
  let usersUpdated = 0;

  const ownerConfigRef = doc(primaryDb, 'schoolConfig', safeOwnerUid);
  const ownerConfigSnap = await getDoc(ownerConfigRef);
  if (!ownerConfigSnap.exists()) {
    const mainSnap = await getDoc(doc(primaryDb, 'schoolConfig', 'main'));
    if (mainSnap.exists()) {
      await saveSchoolConfig(mainSnap.data() as Omit<SchoolConfig, 'updatedAt'>, safeOwnerUid, PRIMARY_DATABASE_ID);
      schoolConfigMigrated = true;
    }
  } else if (!ownerConfigSnap.data()?.principalId) {
    await updateDoc(ownerConfigRef, {
      principalId: safeOwnerUid,
      updatedAt: serverTimestamp(),
    });
    schoolConfigMigrated = true;
  }

  const classesSnap = await getDocs(query(collection(primaryDb, 'classes'), limit(100)));
  for (const clsDoc of classesSnap.docs) {
    const clsData = clsDoc.data() as SchoolClass;
    const targetOwner = clsData.principalId || safeOwnerUid;
    if (!clsData.principalId) {
      await updateDoc(clsDoc.ref, {
        principalId: targetOwner,
        updatedAt: serverTimestamp(),
      });
      classesUpdated += 1;
    }
    const stuSnap = await getDocs(
      query(collection(primaryDb, 'classes', clsDoc.id, 'students'), limit(300))
    );
    const unownedStudents = stuSnap.docs.filter((s) => !s.data()?.principalId);
    if (unownedStudents.length > 0) {
      await commitOpsInBatches(
        primaryDb,
        unownedStudents.map((s) => (batch) => {
          batch.update(s.ref, { principalId: targetOwner, updatedAt: serverTimestamp() });
        })
      );
      studentsUpdated += unownedStudents.length;
    }
  }

  const invitesSnap = await getDocs(query(collection(primaryDb, 'teacherInvites'), limit(100)));
  for (const invDoc of invitesSnap.docs) {
    if (!invDoc.data()?.principalId) {
      await updateDoc(invDoc.ref, {
        principalId: safeOwnerUid,
        updatedAt: serverTimestamp(),
      });
      invitesUpdated += 1;
    }
  }

  const usersSnap = await getDocs(query(collection(primaryDb, 'users'), limit(200)));
  for (const uDoc of usersSnap.docs) {
    const uData = uDoc.data() as StaffUser;
    if (!uData.principalId || !uData.databaseId) {
      const assignedPrincipalId =
        uData.role === 'teacher' ? safeOwnerUid : uData.uid || uDoc.id;
      await updateDoc(uDoc.ref, {
        principalId: uData.principalId || assignedPrincipalId,
        databaseId: uData.databaseId || PRIMARY_DATABASE_ID,
        updatedAt: serverTimestamp(),
      });
      usersUpdated += 1;
    }
  }

  return {
    schoolConfigMigrated,
    classesUpdated,
    studentsUpdated,
    invitesUpdated,
    usersUpdated,
  };
}


export function getSchoolTrashStatus(record: Pick<DeletedBackupRecord, 'deletedAt' | 'expiresAt' | 'restoredAt'>): {
  inSchoolTrash: boolean;
  schoolExpired: boolean;
  schoolLabel: string;
  stage: 'restored' | 'school-trash' | 'admin-vault' | 'expired';
  adminRemaining: { expired: boolean; label: string };
} {
  const adminRemaining = getBackupRemainingText(record.expiresAt);
  const deletedMs = timestampToMillis(record.deletedAt);
  const schoolWindowMs = SCHOOL_TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const schoolExpMs = deletedMs ? deletedMs + schoolWindowMs : 0;
  const diffSchoolMs = schoolExpMs ? schoolExpMs - Date.now() : 0;
  const schoolExpired = !deletedMs ? false : diffSchoolMs <= 0;

  let schoolLabel = `${SCHOOL_TRASH_RETENTION_DAYS}d`;
  if (deletedMs) {
    if (diffSchoolMs <= 0) {
      schoolLabel = 'Moved to Admin Vault';
    } else {
      const totalHours = Math.ceil(diffSchoolMs / (1000 * 60 * 60));
      const days = Math.floor(totalHours / 24);
      const hours = totalHours % 24;
      schoolLabel = days >= 1 ? `${days}d ${hours}h left` : `${Math.max(1, hours)}h left`;
    }
  }

  let stage: 'restored' | 'school-trash' | 'admin-vault' | 'expired' = 'school-trash';
  if (record.restoredAt) {
    stage = 'restored';
  } else if (adminRemaining.expired) {
    stage = 'expired';
  } else if (schoolExpired) {
    stage = 'admin-vault';
  }

  const inSchoolTrash = !record.restoredAt && !schoolExpired && !adminRemaining.expired;
  return { inSchoolTrash, schoolExpired, schoolLabel, stage, adminRemaining };
}

export function subscribeSchoolTrashBin(
  staffUser: StaffUser,
  onData: (records: DeletedBackupRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const safePrincipalId = sanitizeId(staffUser.principalId || staffUser.uid);
  const colRef = collection(primaryDb, 'deletedBackups');
  const q =
    staffUser.role === 'teacher'
      ? query(
          colRef,
          where('principalId', '==', safePrincipalId),
          where('deletedByUid', '==', sanitizeId(staffUser.uid)),
          limit(150)
        )
      : query(colRef, where('principalId', '==', safePrincipalId), limit(150));

  return onSnapshot(
    q,
    (snap) => {
      const records = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<DeletedBackupRecord, 'id'>) }))
        .filter((rec) => {
          if (rec.entityType === 'user') return false;
          if (staffUser.role === 'teacher' && rec.entityType !== 'student') return false;
          return getSchoolTrashStatus(rec).inSchoolTrash;
        })
        .sort((a, b) => (timestampToMillis(b.deletedAt) || 0) - (timestampToMillis(a.deletedAt) || 0));
      onData(records);
    },
    (error) => {
      if (onError) onError(error);
      else console.error('School trash snapshot error:', error);
    }
  );
}

export async function fetchDeletedBackups(): Promise<DeletedBackupRecord[]> {
  try {
    const snap = await getDocs(query(collection(primaryDb, 'deletedBackups'), limit(200)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<DeletedBackupRecord, 'id'>) }))
      .sort((a, b) => (timestampToMillis(b.deletedAt) || 0) - (timestampToMillis(a.deletedAt) || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'deletedBackups');
  }
}

export function getBackupRemainingText(expiresAt: unknown): {
  expired: boolean;
  label: string;
} {
  const expMs = timestampToMillis(expiresAt);
  if (!expMs) return { expired: false, label: `${DELETED_BACKUP_RETENTION_DAYS}d` };
  const diffMs = expMs - Date.now();
  if (diffMs <= 0) return { expired: true, label: 'Expired' };
  const totalHours = Math.ceil(diffMs / (1000 * 60 * 60));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days >= 1) return { expired: false, label: `${days}d ${hours}h left` };
  return { expired: false, label: `${Math.max(1, hours)}h left` };
}

export async function permanentlyDeleteBackup(backupId: string): Promise<void> {
  const safeBackupId = sanitizeId(backupId);
  try {
    const subSnap = await getDocs(
      query(collection(primaryDb, 'deletedBackups', safeBackupId, 'students'), limit(300))
    );
    const ops: BatchOp[] = [
      ...subSnap.docs.map((d) => (b: ReturnType<typeof writeBatch>) => b.delete(d.ref)),
      (b) => b.delete(doc(primaryDb, 'deletedBackups', safeBackupId)),
    ];
    await commitOpsInBatches(primaryDb, ops);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `deletedBackups/${safeBackupId}`);
  }
}

export async function purgeExpiredDeletedBackups(
  records: DeletedBackupRecord[]
): Promise<number> {
  const expired = records.filter((r) => getBackupRemainingText(r.expiresAt).expired);
  for (const rec of expired) {
    await permanentlyDeleteBackup(rec.id);
  }
  return expired.length;
}

export async function restoreDeletedBackup(
  record: DeletedBackupRecord,
  options?: { keepInAdminVault?: boolean; restoredByUid?: string }
): Promise<{
  restoredCount: number;
  message: string;
}> {
  const finalizeBackupAfterRestore = async () => {
    if (options?.keepInAdminVault && options?.restoredByUid) {
      await updateDoc(doc(primaryDb, 'deletedBackups', record.id), {
        restoredAt: serverTimestamp(),
        restoredByUid: sanitizeId(options.restoredByUid),
      });
    } else {
      await permanentlyDeleteBackup(record.id);
    }
  };
  const safePrincipalId = sanitizeId(record.principalId);
  const safeDbId = normalizeDatabaseId(record.databaseId);
  const targetDb = getDbById(safeDbId);
  const p = record.payload || {};

  if (record.entityType === 'student') {
    const safeClassId = sanitizeId(record.classId || String(p.classId || ''));
    const safeStudentId = sanitizeId(record.entityId);
    const classSnap = await getDoc(doc(targetDb, 'classes', safeClassId));
    if (!classSnap.exists()) {
      throw new Error(
        `Is student ki parent class "${safeClassId}" maujood nahi hai. Pehle deleted class restore karein.`
      );
    }
    const cleanRoundData = sanitizeRoundData(
      compactRoundDataForStorage({
        marks: (p.marks as Record<string, number>) || {},
        roundData: p.roundData as StudentRecord['roundData'],
      } as StudentRecord),
      12
    );
    const stuPayload: Record<string, unknown> = {
      principalId: safePrincipalId,
      classId: safeClassId,
      rollNo: sanitizeText(String(p.rollNo || '—'), 30) || '—',
      name: sanitizeText(String(p.name || 'Student'), 80) || 'Student',
      fatherName: sanitizeText(String(p.fatherName || ''), 80),
      totalDays: sanitizeInt(p.totalDays, 0, 366, 0),
      presentDays: sanitizeInt(p.presentDays, 0, 366, 0),
      lateDays: sanitizeInt(p.lateDays, 0, 366, 0),
      remarks: sanitizeText(String(p.remarks || ''), 300),
      marks: sanitizeMarksMap((p.marks as Record<string, number>) || {}, 15, 1000),
      absentSubjects: sanitizeIdArray(p.absentSubjects as string[], 15, 60),
      isOverallAbsent: Boolean(p.isOverallAbsent),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanRoundData) stuPayload.roundData = cleanRoundData;
    await setDoc(doc(targetDb, 'classes', safeClassId, 'students', safeStudentId), stuPayload);
    await finalizeBackupAfterRestore();
    return { restoredCount: 1, message: `Student "${stuPayload.name}" wapas restore ho gaya!` };
  }

  if (record.entityType === 'class') {
    const safeClassId = sanitizeId(record.entityId);
    const subSnap = await getDocs(
      query(collection(primaryDb, 'deletedBackups', record.id, 'students'), limit(300))
    );
    const cleanSubjects = sanitizeSubjects(p.subjects as SchoolClass['subjects'], 15);
    const cleanRounds = sanitizeRounds(
      Array.isArray(p.rounds) && p.rounds.length > 0
        ? (p.rounds as SchoolClass['rounds'])
        : [{ id: 'round_1', label: 'Round 1', month: 'July' }],
      12
    );
    const ops: BatchOp[] = [
      (batch) =>
        batch.set(doc(targetDb, 'classes', safeClassId), {
          principalId: safePrincipalId,
          classKey: safeClassId,
          name: sanitizeText(String(p.name || 'Class'), 60) || 'Class',
          section: sanitizeText(String(p.section || ''), 30),
          examTitle: sanitizeText(String(p.examTitle || 'Monthly Report'), 100) || 'Monthly Report',
          passingPercentage: sanitizeInt(p.passingPercentage, 1, 90, 33),
          resultsLocked: Boolean(p.resultsLocked),
          subjects: cleanSubjects.length > 0 ? cleanSubjects : DEFAULT_ACADEMY_SUBJECTS,
          rounds: cleanRounds,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
    ];

    let stuCount = 0;
    subSnap.docs.forEach((stuDoc) => {
      const sd = (stuDoc.data()?.payload || {}) as Record<string, unknown>;
      const safeStuId = sanitizeId(stuDoc.id);
      const cleanRoundData = sanitizeRoundData(
        compactRoundDataForStorage({
          marks: (sd.marks as Record<string, number>) || {},
          roundData: sd.roundData as StudentRecord['roundData'],
        } as StudentRecord),
        12
      );
      const stuPayload: Record<string, unknown> = {
        principalId: safePrincipalId,
        classId: safeClassId,
        rollNo: sanitizeText(String(sd.rollNo || '—'), 30) || '—',
        name: sanitizeText(String(sd.name || 'Student'), 80) || 'Student',
        fatherName: sanitizeText(String(sd.fatherName || ''), 80),
        totalDays: sanitizeInt(sd.totalDays, 0, 366, 0),
        presentDays: sanitizeInt(sd.presentDays, 0, 366, 0),
        lateDays: sanitizeInt(sd.lateDays, 0, 366, 0),
        remarks: sanitizeText(String(sd.remarks || ''), 300),
        marks: sanitizeMarksMap((sd.marks as Record<string, number>) || {}, 15, 1000),
        absentSubjects: sanitizeIdArray(sd.absentSubjects as string[], 15, 60),
        isOverallAbsent: Boolean(sd.isOverallAbsent),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (cleanRoundData) stuPayload.roundData = cleanRoundData;
      ops.push((batch) => {
        batch.set(doc(targetDb, 'classes', safeClassId, 'students', safeStuId), stuPayload);
      });
      stuCount += 1;
    });

    await commitOpsInBatches(targetDb, ops);
    await finalizeBackupAfterRestore();
    return {
      restoredCount: 1 + stuCount,
      message: `Class "${String(p.name || safeClassId)}" (${stuCount} students ke sath) restore ho gayi!`,
    };
  }

  if (record.entityType === 'invite') {
    const safeInviteId = sanitizeId(record.entityId);
    await setDoc(doc(targetDb, 'teacherInvites', safeInviteId), {
      principalId: safePrincipalId,
      email: sanitizeEmail(String(p.email || ''), 120),
      teacherName: sanitizeText(String(p.teacherName || 'Teacher'), 80) || 'Teacher',
      assignedClassIds: sanitizeIdArray(p.assignedClassIds as string[], 20, 64),
      active: Boolean(p.active ?? true),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await finalizeBackupAfterRestore();
    return { restoredCount: 1, message: `Teacher invite "${String(p.email || safeInviteId)}" restore ho gaya!` };
  }

  // entityType === 'user'
  const safeUid = sanitizeId(record.entityId);
  const userPayload: Record<string, unknown> = {
    uid: safeUid,
    principalId: safePrincipalId,
    databaseId: safeDbId,
    email: sanitizeEmail(String(p.email || ''), 120),
    displayName: sanitizeText(String(p.displayName || 'User'), 80) || 'User',
    role:
      p.role === 'principal' || p.role === 'teacher' || p.role === 'pending' ? p.role : 'pending',
    assignedClassIds: sanitizeIdArray(p.assignedClassIds as string[], 20, 64),
    accountActive: typeof p.accountActive === 'boolean' ? p.accountActive : true,
    validityDays: sanitizeInt(p.validityDays, 0, 3650, 0),
    expiresAt:
      typeof p.expiresAt === 'string' && !Number.isNaN(Date.parse(p.expiresAt))
        ? Timestamp.fromMillis(Date.parse(p.expiresAt))
        : null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (typeof p.academyName === 'string' && p.academyName.trim()) {
    userPayload.academyName = sanitizeText(p.academyName, 120);
  }
  await setDoc(doc(primaryDb, 'users', safeUid), userPayload);
  await finalizeBackupAfterRestore();
  return {
    restoredCount: 1,
    message: `Account record "${String(p.email || safeUid)}" wapas restore ho gaya!`,
  };
}


export async function buildAllAcademiesBackupPayload(
  allUsers: StaffUser[],
  ownerFallback?: {
    uid: string;
    schoolConfig: SchoolConfig;
    classes: SchoolClass[];
    studentsByClass: Record<string, StudentRecord[]>;
  }
): Promise<AllAcademiesBackupPayload> {
  const uniquePrincipals = new Map<string, StaffUser>();
  allUsers.forEach((u) => {
    if (u.role === 'principal' && u.uid) {
      uniquePrincipals.set(u.uid, u);
    }
  });
  if (ownerFallback?.uid && !uniquePrincipals.has(ownerFallback.uid)) {
    uniquePrincipals.set(ownerFallback.uid, {
      uid: ownerFallback.uid,
      principalId: ownerFallback.uid,
      databaseId: PRIMARY_DATABASE_ID,
      email: BOOTSTRAPPED_PRINCIPAL_EMAIL,
      displayName: ownerFallback.schoolConfig.schoolName,
      academyName: ownerFallback.schoolConfig.schoolName,
      role: 'principal',
      assignedClassIds: [],
    });
  }

  const academies: AcademyBackupPayload[] = [];
  for (const [pid, principal] of uniquePrincipals.entries()) {
    try {
      const payload = await buildAcademyBackupPayload(
        pid,
        principal.academyName || principal.displayName,
        principal.databaseId
      );
      academies.push(payload);
    } catch {
      if (ownerFallback && pid === ownerFallback.uid) {
        const { updatedAt: _u, ...cleanConfig } = ownerFallback.schoolConfig;
        const cleanStudentsByClass: AcademyBackupPayload['studentsByClass'] = {};
        Object.entries(ownerFallback.studentsByClass).forEach(([cid, list]) => {
          cleanStudentsByClass[cid] = list.map(
            ({ createdAt: _sc, updatedAt: _su, ...rest }) => rest
          );
        });
        academies.push({
          format: 'nl-academy-backup',
          version: 1,
          exportedAt: new Date().toISOString(),
          principalId: pid,
          sourceDatabaseId: PRIMARY_DATABASE_ID,
          academyName: cleanConfig.schoolName || 'Owner Academy',
          schoolConfig: cleanConfig,
          classes: ownerFallback.classes.map(
            ({ createdAt: _c, updatedAt: _cu, ...rest }) => rest
          ),
          studentsByClass: cleanStudentsByClass,
          teacherInvites: [],
        });
      }
    }
  }

  return {
    format: 'nl-all-academies-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    academyCount: academies.length,
    academies,
  };
}

export async function restoreAllAcademiesFromBackup(
  payload: AllAcademiesBackupPayload
): Promise<{
  academiesRestored: number;
  classesRestored: number;
  studentsRestored: number;
  invitesRestored: number;
}> {
  let academiesRestored = 0;
  let classesRestored = 0;
  let studentsRestored = 0;
  let invitesRestored = 0;

  for (const ac of payload.academies) {
    if (!ac.principalId) continue;
    const targetDbId = normalizeDatabaseId(ac.sourceDatabaseId || PRIMARY_DATABASE_ID);
    const res = await restoreAcademyFromBackup(ac, ac.principalId, targetDbId);
    academiesRestored += 1;
    classesRestored += res.classesRestored;
    studentsRestored += res.studentsRestored;
    invitesRestored += res.invitesRestored;
  }

  return { academiesRestored, classesRestored, studentsRestored, invitesRestored };
}

// ============================================================================
// Activity Audit Log (Multi-User Real-Time Cloud Sync: "Kisne Kab Kya Badla?")
// ============================================================================

function sanitizeAuditText(raw: string, maxLen: number, fallback: string): string {
  const cleaned = sanitizeText(raw, maxLen).replace(/<\s*(script|iframe|object|embed|style)\b/gi, '');
  return cleaned || fallback;
}

export function recordAuditLog(
  staffUser: StaffUser | null | undefined,
  entry: {
    category: ActivityCategory;
    action: string;
    detail: string;
  }
): void {
  if (!staffUser?.uid) return;
  if (auth.currentUser && auth.currentUser.uid !== staffUser.uid) return;

  const principalId = getEffectivePrincipalId(staffUser);
  if (!principalId) return;
  const safePrincipalId = sanitizeId(principalId);
  const safeActorUid = sanitizeId(staffUser.uid);
  const logId = sanitizeId(
    `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
  );
  const safeAction = sanitizeAuditText(entry.action, 100, 'Activity').slice(0, 100);
  const safeDetail = sanitizeAuditText(entry.detail, 400, safeAction).slice(0, 400);
  const safeActorName = sanitizeAuditText(staffUser.displayName || '', 100, '').slice(0, 100);
  const safeActorEmail = sanitizeEmail(staffUser.email || '', 120);
  const safeRole: UserRole =
    staffUser.role === 'principal' || staffUser.role === 'teacher' ? staffUser.role : 'pending';

  const path = `schoolConfig/${safePrincipalId}/auditLogs/${logId}`;
  dispatchBackgroundWrite(
    () =>
      runWithQuotaFailover(
        { principalId: safePrincipalId, databaseId: staffUser.databaseId, operation: `create ${path}` },
        (targetDb) =>
          setDoc(doc(targetDb, 'schoolConfig', safePrincipalId, 'auditLogs', logId), {
            principalId: safePrincipalId,
            category: entry.category,
            action: safeAction,
            detail: safeDetail,
            actorUid: safeActorUid,
            actorName: safeActorName,
            actorEmail: safeActorEmail,
            actorRole: safeRole,
            createdAt: serverTimestamp(),
          })
      ),
    OperationType.CREATE,
    path
  );
}

export function subscribeAuditLogs(
  staffUser: StaffUser,
  onData: (logs: AuditLogEntry[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const principalId = getEffectivePrincipalId(staffUser);
  if (!principalId) {
    onData([]);
    return () => {};
  }
  const safePrincipalId = sanitizeId(principalId);
  const dbId = staffUser.databaseId
    ? normalizeDatabaseId(staffUser.databaseId)
    : getDatabaseIdForPrincipal(safePrincipalId);
  const targetDb = getDbById(dbId);
  const colRef = collection(targetDb, 'schoolConfig', safePrincipalId, 'auditLogs');

  // Principals & website owner see all school logs; teachers see only their own logs (matches rules)
  const q =
    staffUser.role === 'teacher' && !isWebsiteOwnerEmail(staffUser.email)
      ? query(colRef, where('actorUid', '==', sanitizeId(staffUser.uid)), limit(120))
      : query(colRef, limit(120));

  return onSnapshot(
    q,
    (snap) => {
      const list: AuditLogEntry[] = snap.docs
        .map((d) => {
          const raw = (d.data() || {}) as Record<string, unknown>;
          const catRaw = String(raw.category || 'marks');
          const category: ActivityCategory =
            catRaw === 'marks' ||
            catRaw === 'result' ||
            catRaw === 'class' ||
            catRaw === 'user' ||
            catRaw === 'settings' ||
            catRaw === 'offline'
              ? catRaw
              : 'marks';
          const roleRaw = String(raw.actorRole || 'teacher');
          const actorRole: UserRole =
            roleRaw === 'principal' || roleRaw === 'teacher' || roleRaw === 'pending'
              ? roleRaw
              : 'teacher';
          return {
            id: d.id,
            principalId: sanitizeId(String(raw.principalId || safePrincipalId)),
            category,
            action: sanitizeText(raw.action, 100) || 'Activity',
            detail: sanitizeText(raw.detail, 400) || '',
            actorUid: sanitizeId(String(raw.actorUid || '')),
            actorName: sanitizeText(raw.actorName, 100) || '',
            actorEmail: sanitizeEmail(String(raw.actorEmail || ''), 120),
            actorRole,
            createdAt: raw.createdAt instanceof Timestamp ? raw.createdAt : undefined,
          };
        })
        .sort((a, b) => (timestampToMillis(b.createdAt) || 0) - (timestampToMillis(a.createdAt) || 0));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
      else console.error('auditLogs snapshot error:', err);
    }
  );
}

// ============================================================================
// Automated Daily Cloud Backup Snapshots (Compressed, 24h auto + 1-click restore)
// ============================================================================

export { formatSnapshotDateKey };
export const DAILY_SNAPSHOT_KEEP_COUNT = 14;
const MAX_SNAPSHOT_PAYLOAD_CHARS = 700_000;

export interface DailySnapshotPayload {
  version: 1;
  createdAtIso: string;
  schoolConfigMeta: Omit<
    SchoolConfig,
    'updatedAt' | 'logoDataUrl' | 'principalSignatureDataUrl' | 'teacherSignatureDataUrl' | 'schoolStampDataUrl'
  >;
  classes: Array<Omit<SchoolClass, 'createdAt' | 'updatedAt'>>;
  studentsByClass: Record<string, Array<Omit<StudentRecord, 'createdAt' | 'updatedAt'>>>;
}

function getLastSnapshotStorageKey(principalId: string): string {
  return `rc_last_snap_${sanitizeId(principalId)}`;
}

function buildCompactSnapshotPayload(
  schoolConfig: SchoolConfig,
  classes: SchoolClass[],
  studentsByClass: Record<string, StudentRecord[]>
): { payload: DailySnapshotPayload; classCount: number; studentCount: number } {
  const {
    updatedAt: _cfgUpdated,
    logoDataUrl: _logo,
    principalSignatureDataUrl: _pSig,
    teacherSignatureDataUrl: _tSig,
    schoolStampDataUrl: _stamp,
    ...schoolConfigMeta
  } = schoolConfig;

  const cleanClasses = classes.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest);
  const cleanStudentsByClass: DailySnapshotPayload['studentsByClass'] = {};
  let studentCount = 0;

  for (const cls of classes) {
    const list = Array.isArray(studentsByClass[cls.id]) ? studentsByClass[cls.id] : [];
    cleanStudentsByClass[cls.id] = list.map(({ createdAt: _sc, updatedAt: _su, ...rest }) => rest);
    studentCount += list.length;
  }

  return {
    payload: {
      version: 1,
      createdAtIso: new Date().toISOString(),
      schoolConfigMeta,
      classes: cleanClasses,
      studentsByClass: cleanStudentsByClass,
    },
    classCount: cleanClasses.length,
    studentCount,
  };
}

export async function createDailyCloudSnapshot(params: {
  principalId: string;
  staffUser: StaffUser;
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  trigger: 'auto' | 'manual';
  dateKey?: string;
}): Promise<DailySnapshotRecord> {
  const safePrincipalId = sanitizeId(params.principalId);
  const dateKey = params.dateKey && /^\d{4}-\d{2}-\d{2}$/.test(params.dateKey)
    ? params.dateKey
    : formatSnapshotDateKey();

  const { payload, classCount, studentCount } = buildCompactSnapshotPayload(
    params.schoolConfig,
    params.classes,
    params.studentsByClass
  );
  const { encoding, compressedPayload, sizeBytes } = await compressSnapshotJson(payload);

  if (compressedPayload.length > MAX_SNAPSHOT_PAYLOAD_CHARS) {
    throw new Error(
      `Snapshot size bohot bara hai (${Math.round(compressedPayload.length / 1024)} KB). Device JSON backup use karein.`
    );
  }

  const recordData = {
    dateKey,
    principalId: safePrincipalId,
    encoding,
    compressedPayload,
    classCount: Math.min(100, Math.max(0, classCount)),
    studentCount: Math.min(5000, Math.max(0, studentCount)),
    sizeBytes: Math.min(MAX_SNAPSHOT_PAYLOAD_CHARS, Math.max(0, sizeBytes)),
    createdByUid: sanitizeId(params.staffUser.uid),
    createdByEmail: sanitizeEmail(params.staffUser.email || '', 120),
    trigger: params.trigger,
    createdAt: serverTimestamp(),
  };

  const path = `schoolConfig/${safePrincipalId}/dailySnapshots/${dateKey}`;
  await runWithQuotaFailover(
    {
      principalId: safePrincipalId,
      databaseId: params.staffUser.databaseId,
      operation: `write ${path}`,
    },
    async (targetDb) => {
      await setDoc(doc(targetDb, 'schoolConfig', safePrincipalId, 'dailySnapshots', dateKey), recordData);

      // Best-effort prune of snapshots older than DAILY_SNAPSHOT_KEEP_COUNT (14 days)
      try {
        const snapList = await getDocs(
          query(collection(targetDb, 'schoolConfig', safePrincipalId, 'dailySnapshots'), limit(40))
        );
        const sortedIds = snapList.docs
          .map((d) => d.id)
          .sort((a, b) => b.localeCompare(a));
        const toDelete = sortedIds.slice(DAILY_SNAPSHOT_KEEP_COUNT);
        await Promise.all(
          toDelete.map((oldKey) =>
            deleteDoc(doc(targetDb, 'schoolConfig', safePrincipalId, 'dailySnapshots', oldKey)).catch(() => {})
          )
        );
      } catch {
        // Non-fatal prune failure
      }
    }
  );

  try {
    localStorage.setItem(getLastSnapshotStorageKey(safePrincipalId), dateKey);
  } catch {
    // Ignore storage quota errors
  }

  recordAuditLog(params.staffUser, {
    category: 'settings',
    action: params.trigger === 'auto' ? 'Auto Daily Cloud Backup' : 'Manual Cloud Backup',
    detail: `Saved compressed snapshot ${dateKey} (${classCount} classes, ${studentCount} students, ${(sizeBytes / 1024).toFixed(1)} KB)`,
  });

  return {
    id: dateKey,
    dateKey,
    principalId: safePrincipalId,
    encoding,
    compressedPayload,
    classCount,
    studentCount,
    sizeBytes,
    createdByUid: recordData.createdByUid,
    createdByEmail: recordData.createdByEmail,
    trigger: params.trigger,
  };
}

export async function ensureDailyCloudSnapshotIfNeeded(params: {
  principalId: string;
  staffUser: StaffUser;
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
}): Promise<DailySnapshotRecord | null> {
  if (params.staffUser.role !== 'principal' && !isWebsiteOwnerEmail(params.staffUser.email)) {
    return null;
  }
  if (!params.classes || params.classes.length === 0) return null;

  const safePrincipalId = sanitizeId(params.principalId);
  const todayKey = formatSnapshotDateKey();
  const storageKey = getLastSnapshotStorageKey(safePrincipalId);

  try {
    if (localStorage.getItem(storageKey) === todayKey) {
      return null;
    }
  } catch {
    // Continue to Firestore existence check
  }

  const dbId = params.staffUser.databaseId
    ? normalizeDatabaseId(params.staffUser.databaseId)
    : getDatabaseIdForPrincipal(safePrincipalId);
  const targetDb = getDbById(dbId);

  try {
    const existing = await getDoc(
      doc(targetDb, 'schoolConfig', safePrincipalId, 'dailySnapshots', todayKey)
    );
    if (existing.exists()) {
      try {
        localStorage.setItem(storageKey, todayKey);
      } catch {
        // Ignore
      }
      return null;
    }
  } catch {
    return null;
  }

  try {
    return await createDailyCloudSnapshot({
      ...params,
      trigger: 'auto',
      dateKey: todayKey,
    });
  } catch {
    return null;
  }
}

export function subscribeDailySnapshots(
  principalId: string,
  onData: (snapshots: DailySnapshotRecord[]) => void,
  onError?: (err: unknown) => void,
  databaseIdOverride?: string
): Unsubscribe {
  if (!principalId) {
    onData([]);
    return () => {};
  }
  const safePrincipalId = sanitizeId(principalId);
  const dbId = databaseIdOverride
    ? normalizeDatabaseId(databaseIdOverride)
    : getDatabaseIdForPrincipal(safePrincipalId);
  const targetDb = getDbById(dbId);

  const q = query(
    collection(targetDb, 'schoolConfig', safePrincipalId, 'dailySnapshots'),
    limit(30)
  );

  return onSnapshot(
    q,
    (snap) => {
      const list: DailySnapshotRecord[] = snap.docs
        .map((d) => {
          const raw = (d.data() || {}) as Record<string, unknown>;
          const encoding: 'gzip-b64' | 'json' = raw.encoding === 'json' ? 'json' : 'gzip-b64';
          const trigger: 'auto' | 'manual' = raw.trigger === 'manual' ? 'manual' : 'auto';
          return {
            id: d.id,
            dateKey: String(raw.dateKey || d.id),
            principalId: sanitizeId(String(raw.principalId || safePrincipalId)),
            encoding,
            compressedPayload: typeof raw.compressedPayload === 'string' ? raw.compressedPayload : '',
            classCount: Number(raw.classCount) || 0,
            studentCount: Number(raw.studentCount) || 0,
            sizeBytes: Number(raw.sizeBytes) || 0,
            createdByUid: sanitizeId(String(raw.createdByUid || '')),
            createdByEmail: sanitizeEmail(String(raw.createdByEmail || ''), 120),
            trigger,
            createdAt: raw.createdAt instanceof Timestamp ? raw.createdAt : undefined,
          };
        })
        .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
      else console.error('dailySnapshots snapshot error:', err);
    }
  );
}

export async function restoreFromDailySnapshot(
  principalId: string,
  snapshot: DailySnapshotRecord,
  staffUser: StaffUser
): Promise<{ classesRestored: number; studentsRestored: number }> {
  const safePrincipalId = sanitizeId(principalId);
  const payload = await decompressSnapshotJson<DailySnapshotPayload>(
    snapshot.encoding,
    snapshot.compressedPayload
  );

  if (!payload || !Array.isArray(payload.classes)) {
    throw new Error('Snapshot format invalid hai.');
  }

  const ops: BatchOp[] = [];
  let classesRestored = 0;
  let studentsRestored = 0;

  await runWithQuotaFailover(
    {
      principalId: safePrincipalId,
      databaseId: staffUser.databaseId,
      operation: `restore snapshot ${snapshot.dateKey}`,
    },
    async (targetDb) => {
      for (const cls of payload.classes) {
        if (!cls?.id) continue;
        const safeClassId = sanitizeId(cls.id);
        const cleanSubjects = sanitizeSubjects(cls.subjects, 15);
        const cleanRounds = sanitizeRounds(cls.rounds, 12);
        const classDocData: Record<string, unknown> = {
          principalId: safePrincipalId,
          classKey: safeClassId,
          name: sanitizeText(cls.name, 60) || 'Class',
          section: sanitizeText(cls.section, 30),
          examTitle: sanitizeText(cls.examTitle, 100) || 'Monthly Report',
          passingPercentage: sanitizeInt(cls.passingPercentage, 1, 90, 33),
          resultsLocked: Boolean(cls.resultsLocked),
          subjects: cleanSubjects.length > 0 ? cleanSubjects : DEFAULT_ACADEMY_SUBJECTS,
          ...(cleanRounds.length > 0 ? { rounds: cleanRounds } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        ops.push((b) => b.set(doc(targetDb, 'classes', safeClassId), classDocData));
        classesRestored += 1;

        const stuList = Array.isArray(payload.studentsByClass?.[cls.id])
          ? payload.studentsByClass[cls.id]
          : [];
        for (const stu of stuList) {
          if (!stu?.id) continue;
          const safeStuId = sanitizeId(stu.id);
          const cleanMarks = sanitizeMarksMap(stu.marks, 15);
          const cleanAbsent = sanitizeIdArray(stu.absentSubjects, 15, 64);
          const rawRoundData = sanitizeRoundData(stu.roundData, 12);
          const stuPayload: Record<string, unknown> = {
            principalId: safePrincipalId,
            classId: safeClassId,
            rollNo: sanitizeText(stu.rollNo, 30) || '0',
            name: sanitizeText(stu.name, 80) || 'Student',
            fatherName: sanitizeText(stu.fatherName, 80),
            totalDays: sanitizeInt(stu.totalDays, 0, 366, 0),
            presentDays: sanitizeInt(stu.presentDays, 0, 366, 0),
            lateDays: sanitizeInt(stu.lateDays, 0, 366, 0),
            remarks: sanitizeText(stu.remarks, 300),
            marks: cleanMarks,
            absentSubjects: cleanAbsent,
            isOverallAbsent: Boolean(stu.isOverallAbsent),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (rawRoundData && Object.keys(rawRoundData).length > 0) {
            stuPayload.roundData = rawRoundData;
          }
          ops.push((b) =>
            b.set(doc(targetDb, 'classes', safeClassId, 'students', safeStuId), stuPayload)
          );
          studentsRestored += 1;
        }
      }

      await commitOpsInBatches(targetDb, ops);
    }
  );

  recordAuditLog(staffUser, {
    category: 'settings',
    action: 'Restored Daily Cloud Snapshot',
    detail: `Restored ${classesRestored} classes & ${studentsRestored} students from ${snapshot.dateKey}`,
  });

  return { classesRestored, studentsRestored };
}

export async function deleteDailySnapshot(
  principalId: string,
  dateKey: string,
  databaseIdOverride?: string
): Promise<void> {
  const safePrincipalId = sanitizeId(principalId);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    throw new Error('Invalid snapshot date.');
  }
  await runWithQuotaFailover(
    {
      principalId: safePrincipalId,
      databaseId: databaseIdOverride,
      operation: `delete dailySnapshots/${dateKey}`,
    },
    (targetDb) => deleteDoc(doc(targetDb, 'schoolConfig', safePrincipalId, 'dailySnapshots', dateKey))
  );
  try {
    const storageKey = getLastSnapshotStorageKey(safePrincipalId);
    if (localStorage.getItem(storageKey) === dateKey) {
      localStorage.removeItem(storageKey);
    }
  } catch {
    // Ignore
  }
}

// ============================================================================
// Admin Monitoring: Login Tracking, Password Change Alerts, Warnings & Notices
// ============================================================================

const LAST_LOGIN_PING_PREFIX = 'rs_login_ping_';

export async function recordLastLoginAt(staffUser: StaffUser | null | undefined): Promise<void> {
  if (!staffUser?.uid || !auth.currentUser || auth.currentUser.uid !== staffUser.uid) return;
  if (!navigator.onLine) return;
  if (isStaffAccountDeactivated(staffUser) || isStaffAccountExpired(staffUser)) return;
  const sessionKey = `${LAST_LOGIN_PING_PREFIX}${staffUser.uid}`;
  try {
    if (sessionStorage.getItem(sessionKey) === '1') return;
    sessionStorage.setItem(sessionKey, '1');
  } catch {
    // Proceed even if sessionStorage is unavailable
  }
  try {
    await updateDoc(doc(primaryDb, 'users', sanitizeId(staffUser.uid)), {
      lastLoginAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    try {
      sessionStorage.removeItem(sessionKey);
    } catch {
      // Ignore
    }
  }
}

export async function recordPasswordChanged(
  staffUser: StaffUser
): Promise<{ lastPasswordChangedAt: Timestamp; passwordChangeCount: number }> {
  if (!staffUser?.uid || !auth.currentUser || auth.currentUser.uid !== staffUser.uid) {
    throw new Error('Authentication session mismatch.');
  }
  const safeUid = sanitizeId(staffUser.uid);
  const userRef = doc(primaryDb, 'users', safeUid);
  const currentSnap = await getDoc(userRef);
  const currentData = currentSnap.exists() ? (currentSnap.data() as Record<string, unknown>) : {};
  const prevCount =
    typeof currentData.passwordChangeCount === 'number' && Number.isFinite(currentData.passwordChangeCount)
      ? Math.max(0, Math.floor(currentData.passwordChangeCount))
      : 0;
  const nextCount = Math.min(10000, prevCount + 1);

  await updateDoc(userRef, {
    lastPasswordChangedAt: serverTimestamp(),
    passwordChangeCount: nextCount,
    updatedAt: serverTimestamp(),
  });

  recordAuditLog(staffUser, {
    category: 'user',
    action: 'Password Changed',
    detail: `${staffUser.displayName || staffUser.email} changed their account password in-app (total changes: ${nextCount}).`,
  });

  recordAdminWarning({
    type: 'password_change',
    severity: 'warning',
    title: 'User Changed Password',
    detail: `${staffUser.displayName || staffUser.email} (${staffUser.role}) changed their login password in-app (Change #${nextCount}).`,
    actorUid: safeUid,
    actorEmail: staffUser.email,
    actorName: staffUser.displayName || '',
    academyName: staffUser.academyName,
    principalId: getEffectivePrincipalId(staffUser) || safeUid,
  });

  return {
    lastPasswordChangedAt: Timestamp.now(),
    passwordChangeCount: nextCount,
  };
}

export function recordAdminWarning(input: {
  type: AdminWarningType;
  severity: AdminWarningSeverity;
  title: string;
  detail: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  academyName?: string;
  principalId?: string;
}): void {
  if (!auth.currentUser || auth.currentUser.uid !== input.actorUid) return;
  if (!navigator.onLine) return;

  const warningId = sanitizeId(
    `warn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
  );
  const safeActorUid = sanitizeId(input.actorUid);
  const payload: Record<string, unknown> = {
    type: input.type,
    severity: input.severity,
    title: sanitizeAuditText(input.title, 100, 'Security Alert'),
    detail: sanitizeAuditText(input.detail, 400, 'Activity alert recorded'),
    actorUid: safeActorUid,
    actorEmail: sanitizeEmail(input.actorEmail || '', 120),
    actorName: sanitizeAuditText(input.actorName || '', 100, ''),
    resolved: false,
    createdAt: serverTimestamp(),
  };
  if (input.academyName?.trim()) {
    payload.academyName = sanitizeAuditText(input.academyName, 120, '');
  }
  if (input.principalId?.trim()) {
    payload.principalId = sanitizeId(input.principalId);
  }

  dispatchBackgroundWrite(
    () => setDoc(doc(primaryDb, 'adminWarnings', warningId), payload),
    OperationType.CREATE,
    `adminWarnings/${warningId}`
  );
}

export async function fetchAdminWarnings(maxItems = 150): Promise<AdminWarningRecord[]> {
  try {
    const snap = await getDocs(query(collection(primaryDb, 'adminWarnings'), limit(maxItems)));
    return snap.docs
      .map((d) => {
        const raw = (d.data() || {}) as Record<string, unknown>;
        return {
          id: d.id,
          type: (raw.type as AdminWarningType) || 'security_warning',
          severity: (raw.severity as AdminWarningSeverity) || 'warning',
          title: sanitizeText(raw.title, 100) || 'Warning',
          detail: sanitizeText(raw.detail, 400) || '',
          actorUid: sanitizeId(String(raw.actorUid || '')),
          actorEmail: sanitizeEmail(String(raw.actorEmail || ''), 120),
          actorName: sanitizeText(raw.actorName, 100) || '',
          academyName: typeof raw.academyName === 'string' ? sanitizeText(raw.academyName, 120) : undefined,
          principalId: typeof raw.principalId === 'string' ? sanitizeId(raw.principalId) : undefined,
          resolved: Boolean(raw.resolved),
          resolvedAt: raw.resolvedAt instanceof Timestamp ? raw.resolvedAt : undefined,
          resolvedByUid: typeof raw.resolvedByUid === 'string' ? sanitizeId(raw.resolvedByUid) : undefined,
          createdAt: raw.createdAt instanceof Timestamp ? raw.createdAt : undefined,
        } satisfies AdminWarningRecord;
      })
      .sort((a, b) => (timestampToMillis(b.createdAt) || 0) - (timestampToMillis(a.createdAt) || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'adminWarnings');
  }
}

export async function resolveAdminWarning(warningId: string, resolverUid: string): Promise<void> {
  const safeId = sanitizeId(warningId);
  try {
    await updateDoc(doc(primaryDb, 'adminWarnings', safeId), {
      resolved: true,
      resolvedAt: serverTimestamp(),
      resolvedByUid: sanitizeId(resolverUid),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `adminWarnings/${safeId}`);
  }
}

export async function deleteAdminWarning(warningId: string): Promise<void> {
  const safeId = sanitizeId(warningId);
  try {
    await deleteDoc(doc(primaryDb, 'adminWarnings', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `adminWarnings/${safeId}`);
  }
}

export async function createAdminNotice(params: {
  targetType: AdminNoticeTargetType;
  targetUser?: StaffUser | null;
  title: string;
  message: string;
  severity: AdminNoticeSeverity;
  durationDays: number;
  allowDismiss: boolean;
  createdBy: StaffUser;
}): Promise<string> {
  const safeDays = Math.max(1, Math.min(365, Math.floor(params.durationDays || 1)));
  if (params.targetType === 'user' && !params.targetUser?.uid) {
    throw new Error('Specific user notice ke liye user select karein.');
  }
  const noticeId = sanitizeId(
    `ntc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
  );
  const expiresAt = Timestamp.fromMillis(Date.now() + safeDays * 24 * 60 * 60 * 1000);
  const payload: Record<string, unknown> = {
    targetType: params.targetType,
    title: sanitizeAuditText(params.title, 120, 'Important Notice'),
    message: sanitizeAuditText(params.message, 600, ''),
    severity: params.severity,
    durationDays: safeDays,
    allowDismiss: Boolean(params.allowDismiss),
    active: true,
    createdByUid: sanitizeId(params.createdBy.uid),
    createdByEmail: sanitizeEmail(params.createdBy.email || '', 120),
    createdAt: serverTimestamp(),
    expiresAt,
  };
  if (params.targetType === 'user' && params.targetUser) {
    payload.targetUid = sanitizeId(params.targetUser.uid);
    payload.targetEmail = sanitizeEmail(params.targetUser.email || '', 120);
    payload.targetName = sanitizeAuditText(
      params.targetUser.displayName || params.targetUser.academyName || params.targetUser.email,
      100,
      'User'
    );
  }
  try {
    await setDoc(doc(primaryDb, 'adminNotices', noticeId), payload);
    return noticeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `adminNotices/${noticeId}`);
  }
}

function parseAdminNoticeDoc(id: string, raw: Record<string, unknown>): AdminNoticeRecord {
  const targetType: AdminNoticeTargetType = raw.targetType === 'user' ? 'user' : 'global';
  const severity: AdminNoticeSeverity =
    raw.severity === 'warning' || raw.severity === 'urgent' ? raw.severity : 'info';
  return {
    id,
    targetType,
    targetUid: typeof raw.targetUid === 'string' ? sanitizeId(raw.targetUid) : undefined,
    targetEmail: typeof raw.targetEmail === 'string' ? sanitizeEmail(raw.targetEmail, 120) : undefined,
    targetName: typeof raw.targetName === 'string' ? sanitizeText(raw.targetName, 100) : undefined,
    title: sanitizeText(raw.title, 120) || 'Notice',
    message: sanitizeText(raw.message, 600) || '',
    severity,
    durationDays: typeof raw.durationDays === 'number' ? raw.durationDays : 1,
    allowDismiss: raw.allowDismiss !== false,
    active: raw.active !== false,
    createdByUid: sanitizeId(String(raw.createdByUid || '')),
    createdByEmail: sanitizeEmail(String(raw.createdByEmail || ''), 120),
    createdAt: raw.createdAt instanceof Timestamp ? raw.createdAt : undefined,
    expiresAt: raw.expiresAt instanceof Timestamp ? raw.expiresAt : undefined,
  };
}

export async function fetchAllAdminNotices(maxItems = 100): Promise<AdminNoticeRecord[]> {
  try {
    const snap = await getDocs(query(collection(primaryDb, 'adminNotices'), limit(maxItems)));
    return snap.docs
      .map((d) => parseAdminNoticeDoc(d.id, (d.data() || {}) as Record<string, unknown>))
      .sort((a, b) => (timestampToMillis(b.createdAt) || 0) - (timestampToMillis(a.createdAt) || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'adminNotices');
  }
}

export async function toggleAdminNoticeActive(noticeId: string, active: boolean): Promise<void> {
  const safeId = sanitizeId(noticeId);
  try {
    await updateDoc(doc(primaryDb, 'adminNotices', safeId), { active });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `adminNotices/${safeId}`);
  }
}

export async function deleteAdminNotice(noticeId: string): Promise<void> {
  const safeId = sanitizeId(noticeId);
  try {
    await deleteDoc(doc(primaryDb, 'adminNotices', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `adminNotices/${safeId}`);
  }
}

export function subscribeActiveNoticesForUser(
  staffUser: StaffUser,
  onData: (notices: AdminNoticeRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const safeUid = sanitizeId(staffUser.uid);
  const colRef = collection(primaryDb, 'adminNotices');
  const globalMap = new Map<string, AdminNoticeRecord>();
  const userMap = new Map<string, AdminNoticeRecord>();

  const emitMerged = () => {
    const now = Date.now();
    const combined = new Map<string, AdminNoticeRecord>();
    globalMap.forEach((v, k) => combined.set(k, v));
    userMap.forEach((v, k) => combined.set(k, v));
    const active = Array.from(combined.values())
      .filter((n) => {
        if (!n.active) return false;
        const expMs = timestampToMillis(n.expiresAt);
        return expMs !== null && expMs > now;
      })
      .sort((a, b) => {
        const rank = (s: AdminNoticeSeverity) => (s === 'urgent' ? 3 : s === 'warning' ? 2 : 1);
        const diff = rank(b.severity) - rank(a.severity);
        if (diff !== 0) return diff;
        return (timestampToMillis(b.createdAt) || 0) - (timestampToMillis(a.createdAt) || 0);
      });
    onData(active);
  };

  const unsubGlobal = onSnapshot(
    query(colRef, where('targetType', '==', 'global'), limit(20)),
    (snap) => {
      globalMap.clear();
      snap.docs.forEach((d) => {
        globalMap.set(d.id, parseAdminNoticeDoc(d.id, (d.data() || {}) as Record<string, unknown>));
      });
      emitMerged();
    },
    (err) => {
      if (onError) onError(err);
    }
  );

  const unsubUser = onSnapshot(
    query(colRef, where('targetUid', '==', safeUid), limit(20)),
    (snap) => {
      userMap.clear();
      snap.docs.forEach((d) => {
        userMap.set(d.id, parseAdminNoticeDoc(d.id, (d.data() || {}) as Record<string, unknown>));
      });
      emitMerged();
    },
    (err) => {
      if (onError) onError(err);
    }
  );

  return () => {
    unsubGlobal();
    unsubUser();
  };
}

export interface CrossAcademyAuditLogItem extends AuditLogEntry {
  academyName: string;
  databaseId: string;
}

export async function fetchCrossAcademyAuditLogs(
  users: StaffUser[],
  perAcademyLimit = 40
): Promise<{ logs: CrossAcademyAuditLogItem[]; failedCount: number }> {
  const tenantMap = new Map<string, { principalId: string; databaseId: string; academyName: string }>();
  users.forEach((u) => {
    const pid = sanitizeId(u.role === 'principal' ? u.uid : u.principalId || u.uid);
    const dbId = normalizeDatabaseId(u.databaseId || getDatabaseIdForPrincipal(pid));
    const existing = tenantMap.get(pid);
    if (!existing) {
      tenantMap.set(pid, {
        principalId: pid,
        databaseId: dbId,
        academyName: u.academyName || (u.role === 'principal' ? u.displayName : '') || u.email,
      });
    } else if (u.role === 'principal' && u.academyName) {
      existing.academyName = u.academyName;
    }
  });

  const tenants = Array.from(tenantMap.values());
  const results = await Promise.allSettled(
    tenants.map(async (tenant) => {
      const targetDb = getDbById(tenant.databaseId);
      const snap = await getDocs(
        query(
          collection(targetDb, 'schoolConfig', tenant.principalId, 'auditLogs'),
          limit(perAcademyLimit)
        )
      );
      return snap.docs.map((d) => {
        const raw = (d.data() || {}) as Record<string, unknown>;
        const catRaw = String(raw.category || 'marks');
        const category: ActivityCategory =
          catRaw === 'marks' ||
          catRaw === 'result' ||
          catRaw === 'class' ||
          catRaw === 'user' ||
          catRaw === 'settings' ||
          catRaw === 'offline'
            ? catRaw
            : 'marks';
        const roleRaw = String(raw.actorRole || 'teacher');
        const actorRole: UserRole =
          roleRaw === 'principal' || roleRaw === 'teacher' || roleRaw === 'pending'
            ? roleRaw
            : 'teacher';
        return {
          id: `${tenant.principalId}_${d.id}`,
          principalId: tenant.principalId,
          academyName: tenant.academyName,
          databaseId: tenant.databaseId,
          category,
          action: sanitizeText(raw.action, 100) || 'Activity',
          detail: sanitizeText(raw.detail, 400) || '',
          actorUid: sanitizeId(String(raw.actorUid || '')),
          actorName: sanitizeText(raw.actorName, 100) || '',
          actorEmail: sanitizeEmail(String(raw.actorEmail || ''), 120),
          actorRole,
          createdAt: raw.createdAt instanceof Timestamp ? raw.createdAt : undefined,
        } satisfies CrossAcademyAuditLogItem;
      });
    })
  );

  const logs: CrossAcademyAuditLogItem[] = [];
  let failedCount = 0;
  results.forEach((res) => {
    if (res.status === 'fulfilled') {
      logs.push(...res.value);
    } else {
      failedCount += 1;
    }
  });

  logs.sort((a, b) => (timestampToMillis(b.createdAt) || 0) - (timestampToMillis(a.createdAt) || 0));
  return { logs, failedCount };
}

/* =========================================================
   Date Sheet Maker — Cloud Persistence + Local Fallback
   Path: /schoolConfig/{principalId}/dateSheets/{sheetId}
   ========================================================= */

const DATE_SHEETS_CACHE_PREFIX = 'rs_datesheets_v1_';

function sanitizeDateSheetTheme(raw: unknown): DateSheetTheme {
  if (raw === 'modern-blue' || raw === 'formal-green') return raw;
  return 'classic';
}

function sanitizeDateSheetMode(raw: unknown): DateSheetMode {
  return raw === 'single' ? 'single' : 'multi';
}

function sanitizeDateSheetRows(raw: unknown): DateSheetRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 60).map((item, idx) => {
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    return {
      id: sanitizeId(String(obj.id || `row_${idx + 1}`)) || `row_${idx + 1}`,
      date: sanitizeText(obj.date, 20),
      day: sanitizeText(obj.day, 20),
      className: sanitizeText(obj.className, 60),
      subject: sanitizeText(obj.subject, 80),
      time: sanitizeText(obj.time, 60),
      room: sanitizeText(obj.room, 40),
      notes: sanitizeText(obj.notes, 120),
    };
  });
}

function mapDateSheetDoc(id: string, principalId: string, raw: Record<string, unknown>): DateSheetRecord {
  return {
    id: sanitizeId(id) || id,
    principalId: sanitizeId(String(raw.principalId || principalId)) || principalId,
    title: sanitizeText(raw.title, 120) || 'Exam Date Sheet',
    subtitle: sanitizeText(raw.subtitle, 120),
    examSession: sanitizeText(raw.examSession, 60),
    schoolName: sanitizeText(raw.schoolName, 120) || 'School',
    address: sanitizeText(raw.address, 180),
    contact: sanitizeText(raw.contact, 80),
    defaultTime: sanitizeText(raw.defaultTime, 60),
    reportingTime: sanitizeText(raw.reportingTime, 60),
    theme: sanitizeDateSheetTheme(raw.theme),
    mode: sanitizeDateSheetMode(raw.mode),
    singleClassName: sanitizeText(raw.singleClassName, 60),
    showLogo: raw.showLogo !== false,
    showStamp: raw.showStamp !== false,
    principalLabel: sanitizeText(raw.principalLabel, 60) || 'Principal',
    controllerLabel: sanitizeText(raw.controllerLabel, 60) || 'Controller of Examinations',
    instructions: sanitizeText(raw.instructions, 1200),
    rows: sanitizeDateSheetRows(raw.rows),
    createdAt: raw.createdAt instanceof Timestamp ? raw.createdAt : undefined,
    updatedAt: raw.updatedAt instanceof Timestamp ? raw.updatedAt : undefined,
  };
}

export function loadCachedDateSheets(principalId: string): DateSheetRecord[] {
  if (typeof window === 'undefined') return [];
  const safePrincipalId = sanitizeId(principalId) || 'local';
  try {
    const raw = window.localStorage.getItem(`${DATE_SHEETS_CACHE_PREFIX}${safePrincipalId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .slice(0, 50)
      .map((item) => {
        const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        const id = sanitizeId(String(obj.id || '')) || `ds_${Date.now()}`;
        return mapDateSheetDoc(id, safePrincipalId, obj);
      });
  } catch {
    return [];
  }
}

export function cacheDateSheets(principalId: string, sheets: DateSheetRecord[]): void {
  if (typeof window === 'undefined') return;
  const safePrincipalId = sanitizeId(principalId) || 'local';
  try {
    const compact = sheets.slice(0, 50).map((s) => ({
      id: s.id,
      principalId: s.principalId,
      title: s.title,
      subtitle: s.subtitle,
      examSession: s.examSession,
      schoolName: s.schoolName,
      address: s.address,
      contact: s.contact,
      defaultTime: s.defaultTime,
      reportingTime: s.reportingTime,
      theme: s.theme,
      mode: s.mode,
      singleClassName: s.singleClassName,
      showLogo: s.showLogo,
      showStamp: s.showStamp,
      principalLabel: s.principalLabel,
      controllerLabel: s.controllerLabel,
      instructions: s.instructions,
      rows: s.rows.slice(0, 60),
    }));
    window.localStorage.setItem(`${DATE_SHEETS_CACHE_PREFIX}${safePrincipalId}`, JSON.stringify(compact));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export async function fetchDateSheets(
  principalId: string,
  databaseId?: string
): Promise<DateSheetRecord[]> {
  const safePrincipalId = resolveTenantPrincipalId(principalId);
  if (!safePrincipalId) return [];
  const path = `schoolConfig/${safePrincipalId}/dateSheets`;
  try {
    const snap = await runWithQuotaFailover(
      {
        principalId: safePrincipalId,
        databaseId,
        operation: `list ${path}`,
      },
      (targetDb) =>
        getDocs(
          query(collection(targetDb, 'schoolConfig', safePrincipalId, 'dateSheets'), limit(50))
        )
    );
    const items = snap.docs.map((d) =>
      mapDateSheetDoc(d.id, safePrincipalId, (d.data() || {}) as Record<string, unknown>)
    );
    items.sort((a, b) => (timestampToMillis(b.updatedAt) || 0) - (timestampToMillis(a.updatedAt) || 0));
    cacheDateSheets(safePrincipalId, items);
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
    return loadCachedDateSheets(safePrincipalId);
  }
}

export async function saveDateSheet(
  principalId: string,
  sheet: DateSheetRecord,
  options?: { isNew?: boolean; databaseId?: string }
): Promise<DateSheetRecord> {
  const safePrincipalId = resolveTenantPrincipalId(principalId);
  if (!safePrincipalId) throw new Error('Missing school account ID.');
  const safeId = sanitizeId(sheet.id) || `ds_${Date.now()}`;
  const path = `schoolConfig/${safePrincipalId}/dateSheets/${safeId}`;

  const cleanRows = sanitizeDateSheetRows(sheet.rows);
  const payload: Record<string, unknown> = {
    principalId: safePrincipalId,
    title: sanitizeText(sheet.title, 120) || 'Exam Date Sheet',
    subtitle: sanitizeText(sheet.subtitle, 120),
    examSession: sanitizeText(sheet.examSession, 60),
    schoolName: sanitizeText(sheet.schoolName, 120) || 'School',
    address: sanitizeText(sheet.address, 180),
    contact: sanitizeText(sheet.contact, 80),
    defaultTime: sanitizeText(sheet.defaultTime, 60),
    reportingTime: sanitizeText(sheet.reportingTime, 60),
    theme: sanitizeDateSheetTheme(sheet.theme),
    mode: sanitizeDateSheetMode(sheet.mode),
    singleClassName: sanitizeText(sheet.singleClassName, 60),
    showLogo: sheet.showLogo !== false,
    showStamp: sheet.showStamp !== false,
    principalLabel: sanitizeText(sheet.principalLabel, 60) || 'Principal',
    controllerLabel: sanitizeText(sheet.controllerLabel, 60) || 'Controller of Examinations',
    instructions: sanitizeText(sheet.instructions, 1200),
    rows: cleanRows,
    updatedAt: serverTimestamp(),
  };

  if (options?.isNew) {
    payload.createdAt = serverTimestamp();
  }

  try {
    await runWithQuotaFailover(
      {
        principalId: safePrincipalId,
        databaseId: options?.databaseId,
        operation: `write ${path}`,
      },
      (targetDb) =>
        setDoc(doc(targetDb, 'schoolConfig', safePrincipalId, 'dateSheets', safeId), payload, {
          merge: !options?.isNew,
        })
    );
  } catch (error) {
    handleFirestoreError(error, options?.isNew ? OperationType.CREATE : OperationType.UPDATE, path);
    throw error;
  }

  return {
    ...sheet,
    id: safeId,
    principalId: safePrincipalId,
    title: String(payload.title),
    subtitle: String(payload.subtitle),
    examSession: String(payload.examSession),
    schoolName: String(payload.schoolName),
    address: String(payload.address),
    contact: String(payload.contact),
    defaultTime: String(payload.defaultTime),
    reportingTime: String(payload.reportingTime),
    theme: payload.theme as DateSheetTheme,
    mode: payload.mode as DateSheetMode,
    singleClassName: String(payload.singleClassName),
    showLogo: Boolean(payload.showLogo),
    showStamp: Boolean(payload.showStamp),
    principalLabel: String(payload.principalLabel),
    controllerLabel: String(payload.controllerLabel),
    instructions: String(payload.instructions),
    rows: cleanRows,
  };
}

export async function deleteDateSheet(
  principalId: string,
  sheetId: string,
  databaseId?: string
): Promise<void> {
  const safePrincipalId = resolveTenantPrincipalId(principalId);
  const safeId = sanitizeId(sheetId);
  if (!safePrincipalId || !safeId) return;
  const path = `schoolConfig/${safePrincipalId}/dateSheets/${safeId}`;
  try {
    await runWithQuotaFailover(
      {
        principalId: safePrincipalId,
        databaseId,
        operation: `delete ${path}`,
      },
      (targetDb) => deleteDoc(doc(targetDb, 'schoolConfig', safePrincipalId, 'dateSheets', safeId))
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
    throw error;
  }
}




