import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'principal' | 'teacher' | 'pending';

export type CardTheme = 'classic' | 'modern-blue' | 'formal-green';
export type ResultStyle = 'standard' | 'compact' | 'transcript';

export interface GradeRule {
  grade: string;
  minPercent: number;
}

export interface SchoolConfig {
  principalId?: string;
  schoolName: string;
  subtitle: string;
  address: string;
  contact?: string;
  reportTitle: string;
  examSession: string;
  logoDataUrl: string;
  passingPercentage: number;
  failStatusLabel?: string;
  failGradeLabel?: string;
  gradingScale?: GradeRule[];
  globalResultsLocked: boolean;
  principalSignatureLabel: string;
  teacherSignatureLabel: string;
  principalSignatureDataUrl?: string;
  teacherSignatureDataUrl?: string;
  schoolStampDataUrl?: string;
  showPrincipalSignature?: boolean;
  showSchoolStamp?: boolean;
  showQrCode?: boolean;
  cardTheme?: CardTheme;
  resultStyle?: ResultStyle;
  updatedAt?: Timestamp;
}

export type PlanId = 'trial' | 'starter' | 'term_pro' | 'premium';

export interface EnabledFeatures {
  method1: boolean;
  method2: boolean;
  method3: boolean;
  dateSheet: boolean;
  charts: boolean;
}

export interface StaffUser {
  uid: string;
  principalId?: string;
  databaseId?: string;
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
  aiScanDate?: string;
  aiScansUsedToday?: number;
  lastLoginAt?: Timestamp;
  lastPasswordChangedAt?: Timestamp;
  passwordChangeCount?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TeacherInvite {
  id: string;
  principalId?: string;
  email: string;
  teacherName: string;
  assignedClassIds: string[];
  active: boolean;
  validityDays?: number;
  expiresAt?: Timestamp | null;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AdminLockDoc {
  salt: string;
  passwordHash: string;
  iterations: number;
  updatedBy: string;
  updatedAt?: Timestamp;
}

export interface SubjectConfig {
  id: string;
  name: string;
  maxMarks: number;
  passMarks: number;
}

export interface RoundConfig {
  id: string;
  label: string;
  month: string;
  subjectMaxMarks?: Record<string, number>;
}

export interface StudentRoundData {
  marks: Record<string, number>;
  absentSubjects: string[];
  isOverallAbsent: boolean;
  totalDays: number;
  presentDays: number;
  lateDays: number;
  remarks: string;
}

export interface SchoolClass {
  id: string;
  principalId?: string;
  classKey: string;
  name: string;
  section: string;
  examTitle: string;
  passingPercentage: number;
  resultsLocked: boolean;
  subjects: SubjectConfig[];
  rounds?: RoundConfig[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface StudentRecord {
  id: string;
  principalId?: string;
  classId: string;
  rollNo: string;
  name: string;
  fatherName: string;
  totalDays: number;
  presentDays: number;
  lateDays: number;
  remarks: string;
  marks: Record<string, number>;
  roundData?: Record<string, StudentRoundData>;
  absentSubjects: string[];
  isOverallAbsent: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SubjectResultDetail {
  subjectId: string;
  subjectName: string;
  maxMarks: number;
  passMarks: number;
  obtainedMarks: number;
  isAbsent: boolean;
  percentage: number;
  grade: string;
  passed: boolean;
}

export interface ComputedRoundResult {
  round: RoundConfig;
  subjectDetails: SubjectResultDetail[];
  totalMax: number;
  totalObtained: number;
  percentage: number;
  grade: string;
  passed: boolean;
  statusLabel: 'PASS' | 'FAIL' | 'ABSENT';
  displayStatusLabel?: string;
  totalDays: number;
  presentDays: number;
  lateDays: number;
  remarks: string;
  isOverallAbsent: boolean;
}

export interface ComputedStudentResult {
  student: StudentRecord;
  subjectDetails: SubjectResultDetail[];
  roundResults: ComputedRoundResult[];
  totalMax: number;
  totalObtained: number;
  percentage: number;
  grade: string;
  passed: boolean;
  statusLabel: 'PASS' | 'FAIL' | 'ABSENT';
  displayStatusLabel?: string;
  position: number | null;
  positionLabel: string;
  failedSubjects: string[];
  absentSubjectsList: string[];
  attendancePercentage: number;
  combinedTotalDays: number;
  combinedPresentDays: number;
  combinedLateDays: number;
}

export type ActivityCategory =
  | 'marks'
  | 'result'
  | 'class'
  | 'user'
  | 'settings'
  | 'offline';

export interface ActivityItem {
  id: string;
  category: ActivityCategory;
  title: string;
  detail: string;
  actor: string;
  timestamp: string;
  offline?: boolean;
}

export type DeletedBackupEntityType = 'student' | 'class' | 'invite' | 'user';

export interface DeletedBackupRecord {
  id: string;
  principalId: string;
  databaseId: string;
  academyName?: string;
  entityType: DeletedBackupEntityType;
  entityId: string;
  classId?: string;
  label: string;
  itemCount: number;
  deletedByUid: string;
  deletedByEmail: string;
  deletedAt?: Timestamp;
  expiresAt?: Timestamp;
  restoredAt?: Timestamp;
  restoredByUid?: string;
  payload: Record<string, unknown>;
}

export interface AuditLogEntry {
  id: string;
  principalId: string;
  category: ActivityCategory;
  action: string;
  detail: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actorRole: UserRole;
  createdAt?: Timestamp;
}

export interface DailySnapshotRecord {
  id: string; // YYYY-MM-DD
  dateKey: string;
  principalId: string;
  encoding: 'gzip-b64' | 'json';
  compressedPayload: string;
  classCount: number;
  studentCount: number;
  sizeBytes: number;
  createdByUid: string;
  createdByEmail: string;
  trigger: 'auto' | 'manual';
  createdAt?: Timestamp;
}

export type AdminWarningType =
  | 'password_change'
  | 'blocked_access'
  | 'delete_alert'
  | 'security_warning'
  | 'unauthorized_admin'
  | 'system_warning';

export type AdminWarningSeverity = 'info' | 'warning' | 'critical';

export interface AdminWarningRecord {
  id: string;
  type: AdminWarningType;
  severity: AdminWarningSeverity;
  title: string;
  detail: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  academyName?: string;
  principalId?: string;
  resolved: boolean;
  resolvedAt?: Timestamp;
  resolvedByUid?: string;
  createdAt?: Timestamp;
}

export type AdminNoticeTargetType = 'global' | 'user';
export type AdminNoticeSeverity = 'info' | 'warning' | 'urgent';

export interface AdminNoticeRecord {
  id: string;
  targetType: AdminNoticeTargetType;
  targetUid?: string;
  targetEmail?: string;
  targetName?: string;
  title: string;
  message: string;
  severity: AdminNoticeSeverity;
  durationDays: number;
  allowDismiss: boolean;
  active: boolean;
  createdByUid: string;
  createdByEmail: string;
  createdAt?: Timestamp;
  expiresAt?: Timestamp;
}

export type DateSheetTheme = 'classic' | 'modern-blue' | 'formal-green';
export type DateSheetMode = 'multi' | 'single';

export interface DateSheetRow {
  id: string;
  date: string; // YYYY-MM-DD
  day: string;
  className: string;
  subject: string;
  time: string;
  room: string;
  notes: string;
}

export interface DateSheetRecord {
  id: string;
  principalId: string;
  title: string;
  subtitle: string;
  examSession: string;
  schoolName: string;
  address: string;
  contact: string;
  defaultTime: string;
  reportingTime: string;
  theme: DateSheetTheme;
  mode: DateSheetMode;
  singleClassName: string;
  showLogo: boolean;
  showStamp: boolean;
  principalLabel: string;
  controllerLabel: string;
  instructions: string;
  rows: DateSheetRow[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

