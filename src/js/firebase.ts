import { getApps, initializeApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { SchoolConfig, SubjectConfig } from './types/school';

const app = initializeApp(firebaseConfig);

export const PRIMARY_DATABASE_ID: string =
  firebaseConfig.firestoreDatabaseId || 'ai-studio-f8a9a899-7dc0-45db-bf09-87e8462c2176';
export const DATABASE_SHARDS: readonly string[] = Array.from(
  new Set([PRIMARY_DATABASE_ID, 'shard-2', 'shard-3'])
);
export const SHARD_SCHOOL_CAPACITY = 30;

const PRINCIPAL_DB_MAP_KEY = 'nl_principal_db_map_v1';
const FAILOVER_EVENTS_KEY = 'nl_db_failover_events_v1';
const ACTIVE_FAILOVER_SHARD_KEY = 'nl_active_signup_shard_v1';

const dbInstanceCache = new Map<string, Firestore>();
const principalDbMemoryMap = new Map<string, string>();

export interface FailoverEvent {
  id: string;
  timestamp: string;
  fromDatabaseId: string;
  toDatabaseId: string;
  reason: 'quota-exceeded' | 'shard-missing';
  operation: string;
  message: string;
}

function hydratePrincipalDbMap(): void {
  try {
    const raw = localStorage.getItem(PRINCIPAL_DB_MAP_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, string>;
    Object.entries(parsed).forEach(([pid, dbId]) => {
      if (pid && typeof dbId === 'string' && isValidDatabaseId(dbId)) {
        principalDbMemoryMap.set(pid, dbId);
      }
    });
  } catch {
    // Ignore storage read errors
  }
}

hydratePrincipalDbMap();

export function isValidDatabaseId(dbId?: string | null): dbId is string {
  return Boolean(dbId && /^[a-zA-Z0-9_\-()]{1,100}$/.test(dbId));
}

export function normalizeDatabaseId(dbId?: string | null): string {
  if (isValidDatabaseId(dbId) && DATABASE_SHARDS.includes(dbId)) {
    return dbId;
  }
  return PRIMARY_DATABASE_ID;
}

/**
 * Returns a persistent-cache + long-polling Firestore instance for any named database.
 * experimentalForceLongPolling avoids WebChannel 10s connection hangs in restricted browsers/iframes.
 */
export function getDbById(databaseId?: string | null): Firestore {
  const targetId = isValidDatabaseId(databaseId) ? databaseId : PRIMARY_DATABASE_ID;
  const cached = dbInstanceCache.get(targetId);
  if (cached) return cached;

  let instance: Firestore;
  try {
    instance = initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      targetId
    );
  } catch {
    try {
      instance = initializeFirestore(
        app,
        {
          experimentalForceLongPolling: true,
        },
        targetId
      );
    } catch {
      instance = getFirestore(app, targetId);
    }
  }
  dbInstanceCache.set(targetId, instance);
  return instance;
}

// Primary database holds global identity/routing (`users/{uid}`, `securityConfig/adminLock`)
export const primaryDb: Firestore = getDbById(PRIMARY_DATABASE_ID);
export const db: Firestore = primaryDb;
export const auth = getAuth(app);

export function registerPrincipalDatabase(principalId: string, databaseId?: string | null): string {
  const cleanDbId = normalizeDatabaseId(databaseId);
  if (!principalId) return cleanDbId;
  principalDbMemoryMap.set(principalId, cleanDbId);
  try {
    const obj: Record<string, string> = {};
    principalDbMemoryMap.forEach((v, k) => {
      obj[k] = v;
    });
    localStorage.setItem(PRINCIPAL_DB_MAP_KEY, JSON.stringify(obj));
  } catch {
    // Ignore storage quota errors
  }
  return cleanDbId;
}

export function getDatabaseIdForPrincipal(principalId?: string | null): string {
  if (!principalId) return PRIMARY_DATABASE_ID;
  const fromMemory = principalDbMemoryMap.get(principalId);
  if (fromMemory) return normalizeDatabaseId(fromMemory);
  return PRIMARY_DATABASE_ID;
}

/**
 * Dynamic database router: connects directly to the Principal's assigned Firestore database.
 */
export function getDbForPrincipal(principalId?: string | null): Firestore {
  return getDbById(getDatabaseIdForPrincipal(principalId));
}

export function clearPrincipalDatabaseCache(): void {
  principalDbMemoryMap.clear();
  try {
    localStorage.removeItem(PRINCIPAL_DB_MAP_KEY);
  } catch {
    // Ignore
  }
}

// --- Self-Healing Quota Failover Helpers ---

export function isQuotaExhaustedError(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const code = (error as { code?: string } | null)?.code || '';
  return (
    code === 'resource-exhausted' ||
    /resource-exhausted|quota exceeded|free daily .* units/i.test(raw)
  );
}

export function isDatabaseUnavailableError(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const code = (error as { code?: string } | null)?.code || '';
  return (
    code === 'not-found' ||
    /database .* does not exist|database not found|failed-precondition.*database/i.test(raw)
  );
}

export function loadFailoverEvents(): FailoverEvent[] {
  try {
    const raw = localStorage.getItem(FAILOVER_EVENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 25) : [];
  } catch {
    return [];
  }
}

export function recordFailoverEvent(event: Omit<FailoverEvent, 'id' | 'timestamp'>): void {
  try {
    const prev = loadFailoverEvents();
    const next: FailoverEvent[] = [
      {
        ...event,
        id: `fo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        timestamp: new Date().toISOString(),
      },
      ...prev,
    ].slice(0, 25);
    localStorage.setItem(FAILOVER_EVENTS_KEY, JSON.stringify(next));
    if (event.reason === 'quota-exceeded' && DATABASE_SHARDS.includes(event.toDatabaseId)) {
      localStorage.setItem(ACTIVE_FAILOVER_SHARD_KEY, event.toDatabaseId);
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearFailoverEvents(): void {
  try {
    localStorage.removeItem(FAILOVER_EVENTS_KEY);
    localStorage.removeItem(ACTIVE_FAILOVER_SHARD_KEY);
  } catch {
    // Ignore
  }
}

export function getNextShardId(currentDbId: string): string | null {
  const idx = DATABASE_SHARDS.indexOf(normalizeDatabaseId(currentDbId));
  if (idx === -1) return DATABASE_SHARDS[1] || null;
  for (let i = idx + 1; i < DATABASE_SHARDS.length; i += 1) {
    return DATABASE_SHARDS[i];
  }
  return null;
}

/**
 * Picks the active databaseId for newly created Principal accounts:
 * - Respects any active quota-failover override first
 * - Switches automatically to "shard-2" once a database reaches 30 schools, then "shard-3"
 */
export function selectTargetDatabaseForNewPrincipal(
  schoolCountsByDb: Record<string, number>
): string {
  try {
    const failoverOverride = localStorage.getItem(ACTIVE_FAILOVER_SHARD_KEY);
    if (failoverOverride && DATABASE_SHARDS.includes(failoverOverride)) {
      const count = schoolCountsByDb[failoverOverride] || 0;
      if (count < SHARD_SCHOOL_CAPACITY) return failoverOverride;
    }
  } catch {
    // Ignore
  }

  for (const shard of DATABASE_SHARDS) {
    const count = schoolCountsByDb[shard] || 0;
    if (count < SHARD_SCHOOL_CAPACITY) {
      return shard;
    }
  }
  return DATABASE_SHARDS[DATABASE_SHARDS.length - 1];
}

/**
 * Executes a Firestore operation on the Principal's assigned database with automatic
 * self-healing failover if a shard hits `resource-exhausted` or is not yet provisioned.
 */
export async function runWithQuotaFailover<T>(
  options: {
    principalId?: string | null;
    databaseId?: string | null;
    operation: string;
    allowShardFallback?: boolean;
  },
  fn: (targetDb: Firestore, activeDbId: string) => Promise<T>
): Promise<T> {
  const initialDbId = options.databaseId
    ? normalizeDatabaseId(options.databaseId)
    : getDatabaseIdForPrincipal(options.principalId);
  const initialDb = getDbById(initialDbId);

  try {
    return await fn(initialDb, initialDbId);
  } catch (error) {
    const isQuota = isQuotaExhaustedError(error);
    const isMissingShard =
      initialDbId !== PRIMARY_DATABASE_ID && isDatabaseUnavailableError(error);

    if (isMissingShard) {
      recordFailoverEvent({
        fromDatabaseId: initialDbId,
        toDatabaseId: PRIMARY_DATABASE_ID,
        reason: 'shard-missing',
        operation: options.operation,
        message: `Named database "${initialDbId}" abhi Firebase Console mein create nahi hui — primary database par fallback kar diya gaya.`,
      });
      if (options.principalId) {
        registerPrincipalDatabase(options.principalId, PRIMARY_DATABASE_ID);
      }
      return fn(primaryDb, PRIMARY_DATABASE_ID);
    }

    if (isQuota && options.allowShardFallback !== false) {
      const nextShard = getNextShardId(initialDbId);
      if (nextShard) {
        recordFailoverEvent({
          fromDatabaseId: initialDbId,
          toDatabaseId: nextShard,
          reason: 'quota-exceeded',
          operation: options.operation,
          message: `Database "${initialDbId}" ne daily quota limit (resource-exhausted) hit kar li — naye writes "${nextShard}" par route ho rahe hain.`,
        });
        try {
          const nextDb = getDbById(nextShard);
          const result = await fn(nextDb, nextShard);
          if (options.principalId) {
            registerPrincipalDatabase(options.principalId, nextShard);
          }
          return result;
        } catch (retryError) {
          if (isDatabaseUnavailableError(retryError)) {
            recordFailoverEvent({
              fromDatabaseId: nextShard,
              toDatabaseId: PRIMARY_DATABASE_ID,
              reason: 'shard-missing',
              operation: options.operation,
              message: `Failover database "${nextShard}" abhi Firebase Console mein create nahi hui. Owner Admin Panel mein dekh kar "${nextShard}" banayein.`,
            });
          }
          throw retryError;
        }
      }
    }

    throw error;
  }
}

export async function probeShardAvailability(databaseId: string): Promise<{
  databaseId: string;
  reachable: boolean;
  status: 'online' | 'missing' | 'quota' | 'error';
  detail: string;
}> {
  const safeDbId = normalizeDatabaseId(databaseId);
  try {
    const targetDb = getDbById(safeDbId);
    await getDocFromServer(doc(targetDb, 'test', 'connection'));
    return {
      databaseId: safeDbId,
      reachable: true,
      status: 'online',
      detail: 'Connected & ready',
    };
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      return {
        databaseId: safeDbId,
        reachable: false,
        status: 'quota',
        detail: 'Daily quota exhausted',
      };
    }
    if (isDatabaseUnavailableError(error)) {
      return {
        databaseId: safeDbId,
        reachable: false,
        status: 'missing',
        detail: 'Not created in Firebase Console yet',
      };
    }
    const msg = error instanceof Error ? error.message : String(error);
    // Permission denied means the database EXISTS and security rules are active!
    if (/permission|insufficient/i.test(msg)) {
      return {
        databaseId: safeDbId,
        reachable: true,
        status: 'online',
        detail: 'Online (rules active)',
      };
    }
    return {
      databaseId: safeDbId,
      reachable: false,
      status: 'error',
      detail: msg.slice(0, 80),
    };
  }
}

// Secondary Firebase App strictly for creating staff Email/Password accounts
// without signing out the currently active Admin session.
const CREATOR_APP_NAME = 'admin_account_creator';
export function getSecondaryCreatorAuth(): Auth {
  const existing = getApps().find((a) => a.name === CREATOR_APP_NAME);
  const creatorApp = existing || initializeApp(firebaseConfig, CREATOR_APP_NAME);
  return getAuth(creatorApp);
}

export const BOOTSTRAPPED_PRINCIPAL_EMAIL = 'hbontop01@gmail.com';
export const DEFAULT_CREST_PATH = '/src/assets/images/school_crest_emblem_1797571706661.jpg';

export function isWebsiteOwnerEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase() === BOOTSTRAPPED_PRINCIPAL_EMAIL.toLowerCase());
}

export function isWebsiteOwnerUser(
  user?: { email?: string | null; emailVerified?: boolean | null } | null
): boolean {
  return Boolean(user && isWebsiteOwnerEmail(user.email) && user.emailVerified === true);
}

export const DEFAULT_SCHOOL_CONFIG: Omit<SchoolConfig, 'updatedAt'> = {
  schoolName: 'New Lahore Science Academy',
  subtitle: 'Secondary Project UMS School',
  address: 'Naya Pull, Chaman Park, Qartab Street near Asif Store, Lahore',
  contact: '0323-8484699, 0309-942713',
  reportTitle: 'Monthly Student Personal Report',
  examSession: 'Session 2026',
  logoDataUrl: '',
  passingPercentage: 33,
  failStatusLabel: 'FAIL',
  failGradeLabel: 'F',
  gradingScale: [
    { grade: 'A+', minPercent: 80 },
    { grade: 'A', minPercent: 70 },
    { grade: 'B', minPercent: 60 },
    { grade: 'C', minPercent: 50 },
    { grade: 'D', minPercent: 40 },
    { grade: 'E', minPercent: 33 },
  ],
  globalResultsLocked: false,
  principalSignatureLabel: 'Principal Signature',
  teacherSignatureLabel: 'Class Teacher Signature',
  principalSignatureDataUrl: '',
  teacherSignatureDataUrl: '',
  schoolStampDataUrl: '',
  showPrincipalSignature: true,
  showSchoolStamp: true,
  showQrCode: true,
  cardTheme: 'classic',
  resultStyle: 'standard',
};

export const DEFAULT_ACADEMY_SUBJECTS: SubjectConfig[] = [
  { id: 'islamiat', name: 'Islamiat', maxMarks: 30, passMarks: 10 },
  { id: 'urdu', name: 'Urdu', maxMarks: 50, passMarks: 17 },
  { id: 'english', name: 'English', maxMarks: 50, passMarks: 17 },
  { id: 'pak_study', name: 'Pak Study', maxMarks: 30, passMarks: 10 },
  { id: 'tarjama_quran', name: 'Tarjama Quran', maxMarks: 30, passMarks: 10 },
  { id: 'math', name: 'Math / G. Math', maxMarks: 50, passMarks: 17 },
  { id: 'che_sci', name: 'Che / Sci', maxMarks: 50, passMarks: 17 },
  { id: 'phy_edu', name: 'Phy / Edu', maxMarks: 50, passMarks: 17 },
  { id: 'bio_com_art', name: 'Bio / Com / Art', maxMarks: 50, passMarks: 17 },
];

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }
  try {
    await getDocFromServer(doc(primaryDb, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

function scheduleConnectionProbe(): void {
  if (typeof window === 'undefined') return;
  const run = () => {
    const ric = (window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    }).requestIdleCallback;
    if (typeof ric === 'function') {
      ric(() => {
        void testConnection();
      }, { timeout: 4000 });
    } else {
      globalThis.setTimeout(() => {
        void testConnection();
      }, 2000);
    }
  };
  if (document.readyState === 'complete') {
    run();
  } else {
    window.addEventListener('load', run, { once: true });
  }
}

scheduleConnectionProbe();
