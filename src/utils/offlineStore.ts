import type {
  ActivityCategory,
  ActivityItem,
  SchoolClass,
  SchoolConfig,
  StaffUser,
  StudentRecord,
  TeacherInvite,
} from '../types/school';

const STORAGE_KEYS = {
  config: 'ar_offline_school_config_v1',
  configByPrincipal: 'ar_offline_school_config_by_principal_v1',
  classes: 'ar_offline_classes_v1',
  studentsByClass: 'ar_offline_students_by_class_v1',
  invites: 'ar_offline_teacher_invites_v1',
  staffUsers: 'ar_offline_staff_users_v1',
  lastUser: 'ar_offline_last_user_v1',
  activities: 'ar_offline_activities_v1',
  pendingOps: 'ar_offline_pending_ops_v1',
  lastSyncedAt: 'ar_offline_last_synced_v1',
  ownerUid: 'ar_offline_owner_uid_v1',
  unsyncedStudentIds: 'ar_offline_unsynced_students_v1',
  unsyncedClassIds: 'ar_offline_unsynced_classes_v1',
  activeClassId: 'ar_offline_active_class_id_v1',
  selectedStudentId: 'ar_offline_selected_student_id_v1',
};

export const SCHOOL_CONFIG_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

interface CachedSchoolConfigEntry {
  cachedAt: number;
  config: SchoolConfig;
}

export interface OfflineBackupPayload {
  version: 1;
  exportedAt: string;
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  activities: ActivityItem[];
}

export interface PendingOfflineOp {
  id: string;
  type:
    | 'saveConfig'
    | 'createClass'
    | 'updateClass'
    | 'deleteClass'
    | 'addStudent'
    | 'saveStudents'
    | 'deleteStudent'
    | 'publishVerified';
  payload: unknown;
  createdAt: string;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors gracefully
  }
}

// Strip Firestore Timestamp instances so JSON serialization is clean
function stripTimestamps<T>(val: T): T {
  return JSON.parse(JSON.stringify(val));
}

export function cacheSchoolConfig(cfg: SchoolConfig): void {
  writeJson(STORAGE_KEYS.config, stripTimestamps(cfg));
  if (cfg.principalId) {
    cacheSchoolConfigForPrincipal(cfg.principalId, cfg);
  }
}

export function loadCachedSchoolConfig(): SchoolConfig | null {
  return readJson<SchoolConfig | null>(STORAGE_KEYS.config, null);
}

export function cacheSchoolConfigForPrincipal(principalId: string, cfg: SchoolConfig): void {
  if (!principalId) return;
  const map = readJson<Record<string, CachedSchoolConfigEntry>>(STORAGE_KEYS.configByPrincipal, {});
  // Keep at most 10 school profiles cached locally to avoid filling localStorage
  const keys = Object.keys(map);
  if (keys.length >= 10 && !map[principalId]) {
    const oldestKey = keys.sort((a, b) => (map[a]?.cachedAt || 0) - (map[b]?.cachedAt || 0))[0];
    if (oldestKey) delete map[oldestKey];
  }
  map[principalId] = {
    cachedAt: Date.now(),
    config: stripTimestamps(cfg),
  };
  writeJson(STORAGE_KEYS.configByPrincipal, map);
}

export function loadCachedSchoolConfigForPrincipal(
  principalId: string,
  maxAgeMs = SCHOOL_CONFIG_CACHE_TTL_MS
): SchoolConfig | null {
  if (!principalId) return null;
  const map = readJson<Record<string, CachedSchoolConfigEntry>>(STORAGE_KEYS.configByPrincipal, {});
  const entry = map[principalId];
  if (!entry?.config) return null;
  if (maxAgeMs > 0 && Date.now() - entry.cachedAt > maxAgeMs) return null;
  return entry.config;
}

export function invalidateSchoolConfigCacheForPrincipal(principalId: string): void {
  if (!principalId) return;
  const map = readJson<Record<string, CachedSchoolConfigEntry>>(STORAGE_KEYS.configByPrincipal, {});
  if (map[principalId]) {
    delete map[principalId];
    writeJson(STORAGE_KEYS.configByPrincipal, map);
  }
}

export function loadAllCachedSchoolConfigs(): SchoolConfig[] {
  const out: SchoolConfig[] = [];
  const mainCfg = loadCachedSchoolConfig();
  if (mainCfg) out.push(mainCfg);
  const byPrincipal = readJson<Record<string, CachedSchoolConfigEntry>>(
    STORAGE_KEYS.configByPrincipal,
    {}
  );
  Object.values(byPrincipal).forEach((entry) => {
    if (entry?.config) out.push(entry.config);
  });
  return out;
}

const VERIFIED_CACHE_PREFIX = 'verified_cache_';

export function saveVerifiedResultCache(codes: string[], payload: unknown): void {
  if (typeof window === 'undefined') return;
  const cleanPayload = stripTimestamps(payload);
  for (const raw of codes) {
    const code = String(raw || '').trim();
    if (!code) continue;
    writeJson(`${VERIFIED_CACHE_PREFIX}${code}`, cleanPayload);
  }
}

export function loadVerifiedResultCache<T>(codes: string[]): T | null {
  if (typeof window === 'undefined') return null;
  for (const raw of codes) {
    const code = String(raw || '').trim();
    if (!code) continue;
    const hit = readJson<T | null>(`${VERIFIED_CACHE_PREFIX}${code}`, null);
    if (hit) return hit;
  }
  return null;
}

export function cacheClasses(classes: SchoolClass[]): void {
  writeJson(STORAGE_KEYS.classes, stripTimestamps(classes));
}

export function loadCachedClasses(): SchoolClass[] {
  return readJson<SchoolClass[]>(STORAGE_KEYS.classes, []);
}

export function cacheStudentsForClass(classId: string, students: StudentRecord[]): void {
  const map = readJson<Record<string, StudentRecord[]>>(STORAGE_KEYS.studentsByClass, {});
  map[classId] = stripTimestamps(students);
  writeJson(STORAGE_KEYS.studentsByClass, map);
}

export function cacheAllStudentsMap(map: Record<string, StudentRecord[]>): void {
  writeJson(STORAGE_KEYS.studentsByClass, stripTimestamps(map));
}

export function loadCachedStudentsForClass(classId: string): StudentRecord[] {
  const map = readJson<Record<string, StudentRecord[]>>(STORAGE_KEYS.studentsByClass, {});
  return map[classId] || [];
}

export function loadAllCachedStudentsMap(): Record<string, StudentRecord[]> {
  return readJson<Record<string, StudentRecord[]>>(STORAGE_KEYS.studentsByClass, {});
}

export function deleteCachedClass(classId: string): void {
  const classes = loadCachedClasses().filter((c) => c.id !== classId);
  cacheClasses(classes);
  const map = loadAllCachedStudentsMap();
  delete map[classId];
  cacheAllStudentsMap(map);
}

export function cacheTeacherInvites(invites: TeacherInvite[]): void {
  writeJson(STORAGE_KEYS.invites, stripTimestamps(invites));
}

export function loadCachedTeacherInvites(): TeacherInvite[] {
  return readJson<TeacherInvite[]>(STORAGE_KEYS.invites, []);
}

export function cacheStaffUsers(users: StaffUser[]): void {
  writeJson(STORAGE_KEYS.staffUsers, stripTimestamps(users));
}

export function loadCachedStaffUsers(): StaffUser[] {
  return readJson<StaffUser[]>(STORAGE_KEYS.staffUsers, []);
}

export function cacheLastSignedInUser(user: StaffUser): void {
  writeJson(STORAGE_KEYS.lastUser, stripTimestamps(user));
}

export function loadLastSignedInUser(): StaffUser | null {
  return readJson<StaffUser | null>(STORAGE_KEYS.lastUser, null);
}

export function markLastSyncedNow(): string {
  const iso = new Date().toISOString();
  try {
    localStorage.setItem(STORAGE_KEYS.lastSyncedAt, iso);
  } catch {
    // ignore
  }
  return iso;
}

export function loadLastSyncedAt(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEYS.lastSyncedAt);
  } catch {
    return null;
  }
}

export function loadActivities(): ActivityItem[] {
  return readJson<ActivityItem[]>(STORAGE_KEYS.activities, []);
}

export function appendActivity(
  category: ActivityCategory,
  title: string,
  detail: string,
  actor: string,
  offline = false
): ActivityItem[] {
  const current = loadActivities();
  const item: ActivityItem = {
    id: `act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    category,
    title,
    detail,
    actor,
    timestamp: new Date().toISOString(),
    offline,
  };
  const next = [item, ...current].slice(0, 150);
  writeJson(STORAGE_KEYS.activities, next);
  return next;
}

export function clearActivities(): void {
  writeJson(STORAGE_KEYS.activities, []);
}

export function loadPendingOps(): PendingOfflineOp[] {
  return readJson<PendingOfflineOp[]>(STORAGE_KEYS.pendingOps, []);
}

export function enqueuePendingOp(
  type: PendingOfflineOp['type'],
  payload: unknown
): PendingOfflineOp[] {
  const current = loadPendingOps();
  const next: PendingOfflineOp[] = [
    ...current,
    {
      id: `op_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      payload: stripTimestamps(payload),
      createdAt: new Date().toISOString(),
    },
  ];
  writeJson(STORAGE_KEYS.pendingOps, next);
  return next;
}

export function savePendingOps(ops: PendingOfflineOp[]): void {
  writeJson(STORAGE_KEYS.pendingOps, ops);
}

export function buildOfflineBackup(
  schoolConfig: SchoolConfig,
  classes: SchoolClass[],
  studentsByClass: Record<string, StudentRecord[]>
): OfflineBackupPayload {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    schoolConfig: stripTimestamps(schoolConfig),
    classes: stripTimestamps(classes),
    studentsByClass: stripTimestamps(studentsByClass),
    activities: loadActivities(),
  };
}

export function downloadJsonBackup(backup: OfflineBackupPayload): void {
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateTag = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `school_result_backup_${dateTag}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function restoreBackupToLocalCache(backup: OfflineBackupPayload): void {
  if (backup.schoolConfig) cacheSchoolConfig(backup.schoolConfig);
  if (Array.isArray(backup.classes)) cacheClasses(backup.classes);
  if (backup.studentsByClass && typeof backup.studentsByClass === 'object') {
    cacheAllStudentsMap(backup.studentsByClass);
  }
  if (Array.isArray(backup.activities)) {
    writeJson(STORAGE_KEYS.activities, backup.activities.slice(0, 150));
  }
}

export function getOfflineStorageSummary() {
  const classes = loadCachedClasses();
  const studentsMap = loadAllCachedStudentsMap();
  const totalStudents = Object.values(studentsMap).reduce((sum, list) => sum + list.length, 0);
  const activities = loadActivities();
  const pendingOps = loadPendingOps();
  const lastSyncedAt = loadLastSyncedAt();
  return {
    classCount: classes.length,
    studentCount: totalStudents,
    activityCount: activities.length,
    pendingCount: pendingOps.length,
    lastSyncedAt,
  };
}

export function cacheOwnerUid(uid: string): void {
  try {
    localStorage.setItem(STORAGE_KEYS.ownerUid, uid);
  } catch {
    // ignore
  }
}

export function loadCachedOwnerUid(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEYS.ownerUid);
  } catch {
    return null;
  }
}

export function clearOfflineCacheIfOwnerChanged(nextUid: string): boolean {
  const prevUid = loadCachedOwnerUid();
  if (prevUid && prevUid !== nextUid) {
    clearOfflineCache();
    cacheOwnerUid(nextUid);
    return true;
  }
  cacheOwnerUid(nextUid);
  return false;
}

export function loadLocalUnsyncedStudentIds(): Set<string> {
  const arr = readJson<string[]>(STORAGE_KEYS.unsyncedStudentIds, []);
  return new Set(Array.isArray(arr) ? arr.filter((id) => typeof id === 'string' && id) : []);
}

export function markLocalUnsyncedStudents(ids: string[]): void {
  if (!ids || ids.length === 0) return;
  const set = loadLocalUnsyncedStudentIds();
  let changed = false;
  for (const id of ids) {
    if (id && !set.has(id)) {
      set.add(id);
      changed = true;
    }
  }
  if (changed) writeJson(STORAGE_KEYS.unsyncedStudentIds, Array.from(set));
}

export function clearLocalUnsyncedStudents(ids: string[]): void {
  if (!ids || ids.length === 0) return;
  const set = loadLocalUnsyncedStudentIds();
  let changed = false;
  for (const id of ids) {
    if (set.delete(id)) changed = true;
  }
  if (changed) writeJson(STORAGE_KEYS.unsyncedStudentIds, Array.from(set));
}

export function loadLocalUnsyncedClassIds(): Set<string> {
  const arr = readJson<string[]>(STORAGE_KEYS.unsyncedClassIds, []);
  return new Set(Array.isArray(arr) ? arr.filter((id) => typeof id === 'string' && id) : []);
}

export function markLocalUnsyncedClass(id: string): void {
  if (!id) return;
  const set = loadLocalUnsyncedClassIds();
  if (!set.has(id)) {
    set.add(id);
    writeJson(STORAGE_KEYS.unsyncedClassIds, Array.from(set));
  }
}

export function clearLocalUnsyncedClass(id: string): void {
  if (!id) return;
  const set = loadLocalUnsyncedClassIds();
  if (set.delete(id)) {
    writeJson(STORAGE_KEYS.unsyncedClassIds, Array.from(set));
  }
}

export function saveActiveClassIdCache(classId: string): void {
  try {
    if (classId) localStorage.setItem(STORAGE_KEYS.activeClassId, classId);
    else localStorage.removeItem(STORAGE_KEYS.activeClassId);
  } catch {
    // ignore
  }
}

export function loadActiveClassIdCache(): string {
  try {
    return localStorage.getItem(STORAGE_KEYS.activeClassId) || '';
  } catch {
    return '';
  }
}

export function saveSelectedStudentIdCache(studentId: string | null): void {
  try {
    if (studentId) localStorage.setItem(STORAGE_KEYS.selectedStudentId, studentId);
    else localStorage.removeItem(STORAGE_KEYS.selectedStudentId);
  } catch {
    // ignore
  }
}

export function loadSelectedStudentIdCache(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEYS.selectedStudentId) || null;
  } catch {
    return null;
  }
}

export function clearOfflineCache(): void {
  Object.values(STORAGE_KEYS).forEach((k) => {
    try {
      localStorage.removeItem(k);
    } catch {
      // ignore
    }
  });
}
