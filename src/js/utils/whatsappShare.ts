import type { ComputedStudentResult, SchoolClass, SchoolConfig } from '../types/school';
import { getAutoRemark } from './calculations';
import {
  getVerificationCode,
  getVerificationUrl,
  resolveVerificationPrincipalId,
} from './resultVerification';

const PARENT_PHONE_STORAGE_KEY = 'ar_parent_phones_v1';

type PhoneStore = Record<string, string>;

function readPhoneStore(): PhoneStore {
  try {
    const raw = window.localStorage.getItem(PARENT_PHONE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as PhoneStore)
      : {};
  } catch {
    return {};
  }
}

function writePhoneStore(store: PhoneStore): void {
  try {
    window.localStorage.setItem(PARENT_PHONE_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

function makeRollKey(classId: string, rollNo: string): string {
  const cleanRoll = String(rollNo || '').trim().toLowerCase().replace(/\s+/g, '');
  return `roll:${classId}:${cleanRoll}`;
}

function makeStudentKey(classId: string, studentId: string): string {
  return `stu:${classId}:${studentId}`;
}

export function getSavedParentPhone(
  classId: string,
  studentId?: string,
  rollNo?: string
): string {
  const store = readPhoneStore();
  if (studentId && store[makeStudentKey(classId, studentId)]) {
    return store[makeStudentKey(classId, studentId)];
  }
  if (rollNo && store[makeRollKey(classId, rollNo)]) {
    return store[makeRollKey(classId, rollNo)];
  }
  return '';
}

export function saveParentPhone(
  classId: string,
  phone: string,
  studentId?: string,
  rollNo?: string
): void {
  const clean = String(phone || '').trim().slice(0, 24);
  const store = readPhoneStore();
  if (studentId) {
    if (clean) store[makeStudentKey(classId, studentId)] = clean;
    else delete store[makeStudentKey(classId, studentId)];
  }
  if (rollNo) {
    if (clean) store[makeRollKey(classId, rollNo)] = clean;
    else delete store[makeRollKey(classId, rollNo)];
  }
  writePhoneStore(store);
}

/**
 * Normalizes Pakistani & international numbers for https://wa.me/{number} links.
 * Examples:
 * - "0300-1234567" -> "923001234567"
 * - "+92 300 1234567" -> "923001234567"
 * - "3001234567" -> "923001234567"
 */
export function normalizeWhatsAppPhone(raw: string): string {
  let digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('03')) {
    return `92${digits.slice(1)}`;
  }
  if (digits.length === 10 && digits.startsWith('3')) {
    return `92${digits}`;
  }
  return digits;
}

export function buildWhatsAppResultMessage(params: {
  schoolConfig: SchoolConfig;
  schoolClass: SchoolClass;
  result: ComputedStudentResult;
}): string {
  const { schoolConfig, schoolClass, result } = params;
  const s = result.student;
  const classLabel = `Class ${schoolClass.name}${schoolClass.section ? ` (${schoolClass.section})` : ''}`;
  const session = schoolConfig.examSession || schoolClass.examTitle || '';
  const manualRemark =
    [...result.roundResults]
      .reverse()
      .find((rr) => rr.remarks.trim().length > 0)?.remarks ||
    s.remarks ||
    '';
  const remark = manualRemark.trim() || getAutoRemark(result, 'english');

  const lines: string[] = [
    `*${schoolConfig.schoolName}*`,
    schoolConfig.reportTitle ? `_${schoolConfig.reportTitle}_` : '_Student Result Report_',
    session ? `Session: ${session}` : '',
    '━━━━━━━━━━━━━━━━',
    `👤 *Student:* ${s.name}`,
    s.fatherName ? `👨 *Father Name:* ${s.fatherName}` : '',
    `🎓 *Class:* ${classLabel} | *Roll #:* ${s.rollNo}`,
    '━━━━━━━━━━━━━━━━',
    '*Subject Marks:*',
  ];

  result.subjectDetails.forEach((sd) => {
    if (sd.maxMarks <= 0) return;
    const scoreText = sd.isAbsent ? 'ABS' : `${sd.obtainedMarks}/${sd.maxMarks}`;
    const markFlag = sd.passed ? '✅' : '⚠️';
    lines.push(`• ${sd.subjectName}: ${scoreText} ${markFlag}`);
  });

  lines.push('━━━━━━━━━━━━━━━━');
  lines.push(`📊 *Total:* ${result.totalObtained} / ${result.totalMax} (${result.percentage.toFixed(1)}%)`);
  lines.push(
    `🏅 *Grade:* ${result.grade} | *Status:* ${result.displayStatusLabel || result.statusLabel}`
  );
  if (result.positionLabel && result.positionLabel !== '—') {
    lines.push(`🏆 *Position:* ${result.positionLabel}`);
  }
  if (result.combinedTotalDays > 0) {
    lines.push(
      `📅 *Attendance:* ${result.combinedPresentDays}/${result.combinedTotalDays} days (${result.attendancePercentage}%)`
    );
  }
  lines.push(`💬 *Remarks:* ${remark}`);
  if (schoolConfig.showQrCode !== false) {
    const verifyCode = getVerificationCode(
      resolveVerificationPrincipalId(s.principalId, schoolClass.principalId, schoolConfig.principalId),
      schoolClass.id,
      s.id
    );
    const verifyUrl = getVerificationUrl(verifyCode);
    lines.push('');
    lines.push(`🔒 *Verify Result & 🔊 Urdu Audio Suniye:* ${verifyUrl}`);
  } else {
    lines.push('');
  }
  lines.push('Generated via Result Studio (https://resultstudio.web.app)');

  return lines.filter((line, idx, arr) => line !== '' || arr[idx - 1] !== '').join('\n');
}

export function buildWhatsAppPtmInviteMessage(params: {
  schoolConfig: SchoolConfig;
  schoolClass: SchoolClass;
  result: ComputedStudentResult;
  ptmDate?: string;
  ptmTime?: string;
  ptmNote?: string;
}): string {
  const { schoolConfig, schoolClass, result, ptmDate, ptmTime, ptmNote } = params;
  const s = result.student;
  const classLabel = `Class ${schoolClass.name}${schoolClass.section ? ` (${schoolClass.section})` : ''}`;
  const failedText = s.isOverallAbsent
    ? 'Absent from exam'
    : result.failedSubjects.length > 0
      ? result.failedSubjects.join(', ')
      : `Low overall percentage (${result.percentage.toFixed(1)}%)`;

  const lines: string[] = [
    `*Assalam-o-Alaikum!*`,
    `*${schoolConfig.schoolName}* — *PTM Invitation*`,
    '━━━━━━━━━━━━━━━━',
    `Mohtaram Walidain,`,
    `Aap ke bachay *${s.name}*${s.fatherName ? ` (S/O ${s.fatherName})` : ''}, ${classLabel}, Roll #${s.rollNo} ki haliya performance par zaroori mashware ke liye aap ko *Parent-Teacher Meeting (PTM)* mein tashreef lanay ki guzarish ki jati hai.`,
    '',
    `📊 *Marks:* ${result.totalObtained}/${result.totalMax} (${result.percentage.toFixed(1)}%) — ${result.displayStatusLabel || result.statusLabel}`,
    `⚠️ *Kamzor / Failed Subjects:* ${failedText}`,
  ];

  if (ptmDate?.trim()) lines.push(`📅 *PTM Date:* ${ptmDate.trim()}`);
  if (ptmTime?.trim()) lines.push(`⏰ *Time:* ${ptmTime.trim()}`);
  if (ptmNote?.trim()) lines.push(`📝 *Note:* ${ptmNote.trim()}`);

  lines.push('');
  lines.push(`Aap ki haziri aur tawajjo bachay ke mustaqbil ke liye nihayat zaroori hai.`);
  lines.push(`Shukriya — ${schoolConfig.schoolName}`);

  return lines.join('\n');
}

export function buildWhatsAppShareUrl(phone: string, message: string): string {
  const digits = normalizeWhatsAppPhone(phone);
  const encoded = encodeURIComponent(message);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}
