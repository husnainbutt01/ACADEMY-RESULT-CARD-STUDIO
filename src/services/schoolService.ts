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
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_PRINCIPAL_EMAIL,
  DEFAULT_ACADEMY_SUBJECTS,
  DEFAULT_SCHOOL_CONFIG,
  OperationType,
  db,
  getSecondaryCreatorAuth,
  handleFirestoreError,
} from '../firebase';
import type {
  AdminLockDoc,
  SchoolClass,
  SchoolConfig,
  StaffUser,
  StudentRecord,
  TeacherInvite,
  UserRole,
} from '../types/school';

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

export function isStaffAccountDeactivated(user: StaffUser): boolean {
  return user.accountActive === false;
}

export function isStaffAccountExpired(user: StaffUser): boolean {
  if (user.email.toLowerCase() === BOOTSTRAPPED_PRINCIPAL_EMAIL.toLowerCase()) return false;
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

export async function syncStaffUser(firebaseUser: User): Promise<StaffUser> {
  const email = (firebaseUser.email || '').toLowerCase().trim();
  const uid = firebaseUser.uid;
  const displayName = (firebaseUser.displayName || email.split('@')[0] || 'Staff').slice(0, 80);
  const userRef = doc(db, 'users', uid);

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }

  const isBootstrapped =
    email === BOOTSTRAPPED_PRINCIPAL_EMAIL.toLowerCase() && firebaseUser.emailVerified;

  // Check if an active, unexpired teacher invite exists for this email
  let matchingInvite: TeacherInvite | null = null;
  if (!isBootstrapped) {
    try {
      const inviteQuery = query(
        collection(db, 'teacherInvites'),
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
    const role = isBootstrapped ? 'principal' : matchingInvite ? 'teacher' : 'pending';
    const assignedClassIds = matchingInvite ? matchingInvite.assignedClassIds : [];
    const payload: Record<string, unknown> = {
      uid,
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
      return created.data() as StaffUser;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${uid}`);
    }
  }

  const existingUser = existingSnap.data() as StaffUser;

  // Keep principal role intact; upgrade bootstrap principal once verified
  if (existingUser.role === 'principal' || isBootstrapped) {
    if (existingUser.role !== 'principal') {
      try {
        await updateDoc(userRef, {
          role: 'principal',
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
      }
      return { ...existingUser, role: 'principal' };
    }
    return existingUser;
  }

  // If account was manually deactivated or expired by Admin, return as-is so UI shows lockout screen
  if (isStaffAccountDeactivated(existingUser) || isStaffAccountExpired(existingUser)) {
    return existingUser;
  }

  if (matchingInvite) {
    const sameInvite = existingUser.inviteId === matchingInvite.id;
    const sameClasses =
      JSON.stringify(existingUser.assignedClassIds) ===
      JSON.stringify(matchingInvite.assignedClassIds);
    const sameExpiry =
      timestampToMillis(existingUser.expiresAt) === timestampToMillis(matchingInvite.expiresAt);

    if (existingUser.role !== 'teacher' || !sameInvite || !sameClasses || !sameExpiry) {
      try {
        const updates: Record<string, unknown> = {
          displayName,
          role: 'teacher',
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
          inviteId: matchingInvite.id,
          assignedClassIds: matchingInvite.assignedClassIds,
          expiresAt: matchingInvite.expiresAt ?? existingUser.expiresAt,
          validityDays: matchingInvite.validityDays ?? existingUser.validityDays,
        };
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
      }
    }
    return existingUser;
  }

  return existingUser;
}

export async function fetchSchoolConfig(): Promise<SchoolConfig> {
  const ref = doc(db, 'schoolConfig', 'main');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as SchoolConfig;
    }
    return { ...DEFAULT_SCHOOL_CONFIG };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'schoolConfig/main');
  }
}

export async function saveSchoolConfig(config: Omit<SchoolConfig, 'updatedAt'>): Promise<void> {
  const ref = doc(db, 'schoolConfig', 'main');
  try {
    await setDoc(ref, {
      schoolName: config.schoolName.trim().slice(0, 120) || 'School Name',
      subtitle: config.subtitle.trim().slice(0, 160),
      address: config.address.trim().slice(0, 240),
      contact: (config.contact || '').trim().slice(0, 100),
      reportTitle: config.reportTitle.trim().slice(0, 120) || 'Result Card',
      examSession: config.examSession.trim().slice(0, 80),
      logoDataUrl: config.logoDataUrl.slice(0, 80000),
      passingPercentage: Math.min(90, Math.max(1, Number(config.passingPercentage) || 33)),
      globalResultsLocked: Boolean(config.globalResultsLocked),
      principalSignatureLabel:
        config.principalSignatureLabel.trim().slice(0, 60) || 'Principal Signature',
      teacherSignatureLabel:
        config.teacherSignatureLabel.trim().slice(0, 60) || 'Class Teacher Signature',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'schoolConfig/main');
  }
}

export async function ensureInitialAcademySeed(user: StaffUser): Promise<boolean> {
  if (user.role !== 'principal') return false;

  const configRef = doc(db, 'schoolConfig', 'main');
  let configSnap;
  try {
    configSnap = await getDoc(configRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'schoolConfig/main');
  }

  if (configSnap.exists()) return false;

  // First-time Principal setup: save New Lahore Science Academy default config + Class 10th + sample student from card
  await saveSchoolConfig(DEFAULT_SCHOOL_CONFIG);

  const classId = 'class_10th';
  const classRef = doc(db, 'classes', classId);
  try {
    const classSnap = await getDoc(classRef);
    if (!classSnap.exists()) {
      await setDoc(classRef, {
        classKey: classId,
        name: '10th',
        section: 'Science',
        examTitle: 'Monthly Student Personal Report',
        passingPercentage: 33,
        resultsLocked: false,
        subjects: DEFAULT_ACADEMY_SUBJECTS,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const sampleStudentRef = doc(db, 'classes', classId, 'students', 'stu_saqlain');
      await setDoc(sampleStudentRef, {
        classId,
        rollNo: '101',
        name: 'Saqlain',
        fatherName: '',
        totalDays: 26,
        presentDays: 24,
        lateDays: 1,
        remarks: 'Good effort in science subjects. Focus on English & Math.',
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
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `classes/${classId}`);
  }

  return true;
}

export async function fetchClassesForUser(user: StaffUser): Promise<SchoolClass[]> {
  if (user.role === 'principal') {
    try {
      const q = query(collection(db, 'classes'), orderBy('name', 'asc'), limit(50));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) }));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'classes');
    }
  }

  if (user.role === 'teacher' && user.assignedClassIds.length > 0) {
    const results: SchoolClass[] = [];
    for (const cid of user.assignedClassIds.slice(0, 20)) {
      const safeId = sanitizeId(cid);
      try {
        const snap = await getDoc(doc(db, 'classes', safeId));
        if (snap.exists()) {
          results.push({ id: snap.id, ...(snap.data() as Omit<SchoolClass, 'id'>) });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, `classes/${safeId}`);
      }
    }
    return results.sort((a, b) => a.name.localeCompare(b.name));
  }

  return [];
}

export async function createClass(
  classData: Omit<SchoolClass, 'id' | 'classKey' | 'createdAt' | 'updatedAt'>
): Promise<SchoolClass> {
  const slug = sanitizeId(`class_${classData.name}_${classData.section || Date.now()}`).toLowerCase();
  const classId = `${slug}_${Date.now().toString(36)}`.slice(0, 64);
  const ref = doc(db, 'classes', classId);
  const payload = {
    classKey: classId,
    name: classData.name.trim().slice(0, 60),
    section: classData.section.trim().slice(0, 30),
    examTitle: classData.examTitle.trim().slice(0, 100),
    passingPercentage: Math.min(90, Math.max(1, Number(classData.passingPercentage) || 33)),
    resultsLocked: Boolean(classData.resultsLocked),
    subjects: classData.subjects.slice(0, 15),
    rounds: (classData.rounds && classData.rounds.length > 0
      ? classData.rounds
      : [{ id: 'round_1', label: 'Round 1', month: 'July' }]
    ).slice(0, 12),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, payload);
    const snap = await getDoc(ref);
    return { id: snap.id, ...(snap.data() as Omit<SchoolClass, 'id'>) };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `classes/${classId}`);
  }
}

export async function updateClass(
  classId: string,
  updates: Partial<
    Pick<
      SchoolClass,
      'name' | 'section' | 'examTitle' | 'passingPercentage' | 'resultsLocked' | 'subjects' | 'rounds'
    >
  >
): Promise<void> {
  const ref = doc(db, 'classes', classId);
  try {
    await updateDoc(ref, {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `classes/${classId}`);
  }
}

export async function deleteClass(classId: string): Promise<void> {
  try {
    const studentsSnap = await getDocs(query(collection(db, 'classes', classId, 'students'), limit(200)));
    const batch = writeBatch(db);
    studentsSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'classes', classId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `classes/${classId}`);
  }
}

export async function fetchStudents(classId: string): Promise<StudentRecord[]> {
  const path = `classes/${classId}/students`;
  try {
    const q = query(collection(db, 'classes', classId, 'students'), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<StudentRecord, 'id'>) }))
      .sort((a, b) => a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addStudent(
  classId: string,
  student: Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>
): Promise<StudentRecord> {
  const studentId = `stu_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const ref = doc(db, 'classes', classId, 'students', studentId);
  const payload: Record<string, unknown> = {
    classId,
    rollNo: student.rollNo.trim().slice(0, 30),
    name: student.name.trim().slice(0, 80),
    fatherName: student.fatherName.trim().slice(0, 80),
    totalDays: Math.min(366, Math.max(0, Number(student.totalDays) || 0)),
    presentDays: Math.min(366, Math.max(0, Number(student.presentDays) || 0)),
    lateDays: Math.min(366, Math.max(0, Number(student.lateDays) || 0)),
    remarks: student.remarks.trim().slice(0, 300),
    marks: student.marks,
    absentSubjects: student.absentSubjects.slice(0, 15),
    isOverallAbsent: Boolean(student.isOverallAbsent),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (student.roundData) {
    payload.roundData = student.roundData;
  }

  try {
    await setDoc(ref, payload);
    const snap = await getDoc(ref);
    return { id: snap.id, ...(snap.data() as Omit<StudentRecord, 'id'>) };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `classes/${classId}/students/${studentId}`);
  }
}

export async function addStudentsBatch(
  classId: string,
  studentsList: Array<Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>>
): Promise<StudentRecord[]> {
  if (studentsList.length === 0) return [];
  const batch = writeBatch(db);
  const createdLocal: StudentRecord[] = [];
  const stamp = Date.now().toString(36);

  studentsList.slice(0, 120).forEach((student, idx) => {
    const studentId = `stu_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
    const ref = doc(db, 'classes', classId, 'students', studentId);
    const payload: Record<string, unknown> = {
      classId,
      rollNo: student.rollNo.trim().slice(0, 30),
      name: student.name.trim().slice(0, 80),
      fatherName: student.fatherName.trim().slice(0, 80),
      totalDays: Math.min(366, Math.max(0, Number(student.totalDays) || 0)),
      presentDays: Math.min(366, Math.max(0, Number(student.presentDays) || 0)),
      lateDays: Math.min(366, Math.max(0, Number(student.lateDays) || 0)),
      remarks: student.remarks.trim().slice(0, 300),
      marks: student.marks,
      absentSubjects: student.absentSubjects.slice(0, 15),
      isOverallAbsent: Boolean(student.isOverallAbsent),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (student.roundData) {
      payload.roundData = student.roundData;
    }
    batch.set(ref, payload);
    createdLocal.push({
      ...student,
      id: studentId,
      classId,
    });
  });

  try {
    await batch.commit();
    return createdLocal;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `classes/${classId}/students`);
  }
}

export async function saveStudentsBatch(
  classId: string,
  students: StudentRecord[]
): Promise<void> {
  if (students.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const s of students) {
      const ref = doc(db, 'classes', classId, 'students', s.id);
      const updatePayload: Record<string, unknown> = {
        rollNo: s.rollNo.trim().slice(0, 30) || '—',
        name: s.name.trim().slice(0, 80) || 'Student',
        fatherName: s.fatherName.trim().slice(0, 80),
        totalDays: Math.min(366, Math.max(0, Number(s.totalDays) || 0)),
        presentDays: Math.min(366, Math.max(0, Number(s.presentDays) || 0)),
        lateDays: Math.min(366, Math.max(0, Number(s.lateDays) || 0)),
        remarks: s.remarks.trim().slice(0, 300),
        marks: s.marks,
        absentSubjects: s.absentSubjects.slice(0, 15),
        isOverallAbsent: Boolean(s.isOverallAbsent),
        updatedAt: serverTimestamp(),
      };
      if (s.roundData) {
        updatePayload.roundData = s.roundData;
      }
      batch.update(ref, updatePayload);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `classes/${classId}/students`);
  }
}

export async function deleteStudent(classId: string, studentId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'classes', classId, 'students', studentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `classes/${classId}/students/${studentId}`);
  }
}

export async function fetchTeacherInvites(): Promise<TeacherInvite[]> {
  try {
    const snap = await getDocs(query(collection(db, 'teacherInvites'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TeacherInvite, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'teacherInvites');
  }
}

export async function createTeacherInvite(
  email: string,
  teacherName: string,
  assignedClassIds: string[]
): Promise<TeacherInvite> {
  const inviteId = `inv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const ref = doc(db, 'teacherInvites', inviteId);
  const payload = {
    email: email.toLowerCase().trim().slice(0, 120),
    teacherName: teacherName.trim().slice(0, 80),
    assignedClassIds: assignedClassIds.slice(0, 20),
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, payload);
    const snap = await getDoc(ref);
    return { id: snap.id, ...(snap.data() as Omit<TeacherInvite, 'id'>) };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `teacherInvites/${inviteId}`);
  }
}

export async function updateTeacherInvite(
  inviteId: string,
  updates: Partial<Pick<TeacherInvite, 'email' | 'teacherName' | 'assignedClassIds' | 'active'>>
): Promise<void> {
  const ref = doc(db, 'teacherInvites', inviteId);
  try {
    await updateDoc(ref, {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `teacherInvites/${inviteId}`);
  }
}

export async function deleteTeacherInvite(inviteId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'teacherInvites', inviteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `teacherInvites/${inviteId}`);
  }
}

export async function fetchAllStaffUsers(): Promise<StaffUser[]> {
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(100)));
    return snap.docs.map((d) => d.data() as StaffUser);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

// --- Hidden Admin Panel Lock (PBKDF2 salted hash in Firestore) ---

export async function fetchAdminLock(): Promise<AdminLockDoc | null> {
  const ref = doc(db, 'securityConfig', 'adminLock');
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
  const ref = doc(db, 'securityConfig', 'adminLock');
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

// --- Provision Email/Password Account with Days Limit (keeps Admin logged in) ---

export async function provisionStaffAccountWithExpiry(params: {
  email: string;
  password: string;
  displayName: string;
  academyName?: string;
  role: Extract<UserRole, 'teacher' | 'principal'>;
  assignedClassIds: string[];
  validityDays: number;
}): Promise<StaffUser> {
  const cleanEmail = params.email.toLowerCase().trim().slice(0, 120);
  const cleanName = params.displayName.trim().slice(0, 80) || cleanEmail.split('@')[0];
  const cleanAcademy = (params.academyName || '').trim().slice(0, 120);
  const validityDays = Math.min(3650, Math.max(0, Math.floor(params.validityDays || 0)));
  const expiresAt = computeExpiresAtFromDays(validityDays);

  const creatorAuth = getSecondaryCreatorAuth();
  let newUid = '';
  try {
    const cred = await createUserWithEmailAndPassword(creatorAuth, cleanEmail, params.password);
    newUid = cred.user.uid;
    try {
      await updateProfile(cred.user, { displayName: cleanName });
    } catch {
      // Optional profile display name sync
    }
  } finally {
    try {
      await firebaseSignOut(creatorAuth);
    } catch {
      // Ignore cleanup signout error
    }
  }

  const userRef = doc(db, 'users', newUid);
  const payload: Record<string, unknown> = {
    uid: newUid,
    email: cleanEmail,
    displayName: cleanName,
    role: params.role,
    assignedClassIds: params.role === 'principal' ? [] : params.assignedClassIds.slice(0, 20),
    accountActive: true,
    validityDays,
    expiresAt,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (cleanAcademy) {
    payload.academyName = cleanAcademy;
  }

  try {
    await setDoc(userRef, payload);
    const snap = await getDoc(userRef);
    return snap.data() as StaffUser;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${newUid}`);
  }
}

export async function updateStaffAccountAccess(
  uid: string,
  updates: {
    academyName?: string;
    role?: UserRole;
    assignedClassIds?: string[];
    accountActive?: boolean;
    validityDays?: number;
    expiresAt?: Timestamp | null;
  }
): Promise<void> {
  const ref = doc(db, 'users', uid);
  const sanitized: Record<string, unknown> = {
    ...updates,
    updatedAt: serverTimestamp(),
  };
  if (typeof updates.academyName === 'string') {
    sanitized.academyName = updates.academyName.trim().slice(0, 120);
  }
  try {
    await updateDoc(ref, sanitized);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function deleteStaffUserRecord(uid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
  }
}
