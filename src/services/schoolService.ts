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
      schoolName: sanitizeText(config.schoolName, 120) || 'School Name',
      subtitle: sanitizeText(config.subtitle, 160),
      address: sanitizeText(config.address, 240),
      contact: sanitizeText(config.contact || '', 100),
      reportTitle: sanitizeText(config.reportTitle, 120) || 'Result Card',
      examSession: sanitizeText(config.examSession, 80),
      logoDataUrl: sanitizeLogoUrl(config.logoDataUrl, 80000),
      passingPercentage: sanitizeInt(config.passingPercentage, 1, 90, 33),
      globalResultsLocked: Boolean(config.globalResultsLocked),
      principalSignatureLabel:
        sanitizeText(config.principalSignatureLabel, 60) || 'Principal Signature',
      teacherSignatureLabel:
        sanitizeText(config.teacherSignatureLabel, 60) || 'Class Teacher Signature',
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
  const cleanName = sanitizeText(classData.name, 60) || 'Class';
  const cleanSection = sanitizeText(classData.section, 30);
  const slug = sanitizeId(`class_${cleanName}_${cleanSection || Date.now()}`).toLowerCase();
  const classId = `${slug}_${Date.now().toString(36)}`.slice(0, 64);
  const ref = doc(db, 'classes', classId);
  const cleanSubjects = sanitizeSubjects(classData.subjects, 15);
  const cleanRounds = sanitizeRounds(
    classData.rounds && classData.rounds.length > 0
      ? classData.rounds
      : [{ id: 'round_1', label: 'Round 1', month: 'July' }],
    12
  );
  const payload = {
    classKey: classId,
    name: cleanName,
    section: cleanSection,
    examTitle: sanitizeText(classData.examTitle, 100) || 'Monthly Report',
    passingPercentage: sanitizeInt(classData.passingPercentage, 1, 90, 33),
    resultsLocked: Boolean(classData.resultsLocked),
    subjects: cleanSubjects.length > 0 ? cleanSubjects : DEFAULT_ACADEMY_SUBJECTS,
    rounds: cleanRounds.length > 0 ? cleanRounds : [{ id: 'round_1', label: 'Round 1', month: 'July' }],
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
  const safeClassId = sanitizeId(classId);
  const ref = doc(db, 'classes', safeClassId);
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
  try {
    await updateDoc(ref, sanitized);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `classes/${safeClassId}`);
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
  const safeClassId = sanitizeId(classId);
  const studentId = `stu_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const ref = doc(db, 'classes', safeClassId, 'students', studentId);
  const cleanRoundData = sanitizeRoundData(student.roundData, 12);
  const payload: Record<string, unknown> = {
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

  try {
    await setDoc(ref, payload);
    const snap = await getDoc(ref);
    return { id: snap.id, ...(snap.data() as Omit<StudentRecord, 'id'>) };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `classes/${safeClassId}/students/${studentId}`);
  }
}

export async function addStudentsBatch(
  classId: string,
  studentsList: Array<Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>>
): Promise<StudentRecord[]> {
  if (studentsList.length === 0) return [];
  const safeClassId = sanitizeId(classId);
  const batch = writeBatch(db);
  const createdLocal: StudentRecord[] = [];
  const stamp = Date.now().toString(36);

  studentsList.slice(0, 120).forEach((student, idx) => {
    const studentId = `stu_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
    const ref = doc(db, 'classes', safeClassId, 'students', studentId);
    const cleanRoundData = sanitizeRoundData(student.roundData, 12);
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
    batch.set(ref, payload);
    createdLocal.push({
      id: studentId,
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
    });
  });

  try {
    await batch.commit();
    return createdLocal;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `classes/${safeClassId}/students`);
  }
}

export async function upsertStudentsForScanBatch(
  classId: string,
  items: Array<{
    existingId?: string;
    student: Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>;
  }>
): Promise<StudentRecord[]> {
  if (items.length === 0) return [];
  const safeClassId = sanitizeId(classId);
  const batch = writeBatch(db);
  const stamp = Date.now().toString(36);
  const resultList: StudentRecord[] = [];

  items.slice(0, 150).forEach((entry, idx) => {
    const s = entry.student;
    const isUpdate = Boolean(entry.existingId);
    const studentId = entry.existingId
      ? sanitizeId(entry.existingId)
      : `stu_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
    const ref = doc(db, 'classes', safeClassId, 'students', studentId);

    const cleanRoll = sanitizeText(s.rollNo, 30) || String(idx + 1);
    const cleanName = sanitizeText(s.name, 80) || 'Student';
    const cleanFather = sanitizeText(s.fatherName, 80);
    const cleanRemarks = sanitizeText(s.remarks, 300);
    const cleanMarks = sanitizeMarksMap(s.marks, 15, 1000);
    const cleanAbsent = sanitizeIdArray(s.absentSubjects, 15, 60);
    const cleanRoundData = sanitizeRoundData(s.roundData, 12);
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

    if (isUpdate) {
      batch.update(ref, payload);
    } else {
      batch.set(ref, {
        classId: safeClassId,
        ...payload,
        createdAt: serverTimestamp(),
      });
    }

    resultList.push({
      id: studentId,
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
    });
  });

  try {
    await batch.commit();
    return resultList;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `classes/${safeClassId}/students`);
  }
}

export async function saveStudentsBatch(
  classId: string,
  students: StudentRecord[]
): Promise<void> {
  if (students.length === 0) return;
  const safeClassId = sanitizeId(classId);
  try {
    const batch = writeBatch(db);
    for (const s of students) {
      const ref = doc(db, 'classes', safeClassId, 'students', sanitizeId(s.id));
      const cleanRoundData = sanitizeRoundData(s.roundData, 12);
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
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `classes/${safeClassId}/students`);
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
    email: sanitizeEmail(email, 120),
    teacherName: sanitizeText(teacherName, 80) || 'Teacher',
    assignedClassIds: sanitizeIdArray(assignedClassIds, 20, 64),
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
  const safeInviteId = sanitizeId(inviteId);
  const ref = doc(db, 'teacherInvites', safeInviteId);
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
    await updateDoc(ref, sanitized);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `teacherInvites/${safeInviteId}`);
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
  const cleanEmail = sanitizeEmail(params.email, 120);
  const cleanName = sanitizeText(params.displayName, 80) || cleanEmail.split('@')[0];
  const cleanAcademy = sanitizeText(params.academyName || '', 120);
  const validityDays = sanitizeInt(params.validityDays, 0, 3650, 0);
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
    assignedClassIds:
      params.role === 'principal' ? [] : sanitizeIdArray(params.assignedClassIds, 20, 64),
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
  const safeUid = sanitizeId(uid);
  const ref = doc(db, 'users', safeUid);
  const sanitized: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof updates.academyName === 'string') {
    sanitized.academyName = sanitizeText(updates.academyName, 120);
  }
  if (updates.role === 'principal' || updates.role === 'teacher' || updates.role === 'pending') {
    sanitized.role = updates.role;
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

export async function deleteStaffUserRecord(uid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
  }
}
