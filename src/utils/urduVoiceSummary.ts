import type { ComputedStudentResult, SchoolClass, SchoolConfig } from '../types/school';
import type { VerifiedResultRecord } from './resultVerification';

export interface UrduVoiceInput {
  schoolName: string;
  studentName: string;
  fatherName?: string;
  className?: string;
  totalObtained: number;
  totalMax: number;
  percentage: number;
  grade?: string;
  statusLabel: 'PASS' | 'FAIL' | 'ABSENT';
  positionLabel?: string;
  failedSubjects?: string[];
  attendancePercentage?: number;
  totalDays?: number;
}

export interface UrduVoiceScript {
  urduText: string;
  romanUrduText: string;
}

const POSITION_ROMAN: Record<number, string> = {
  1: 'pehli',
  2: 'doosri',
  3: 'teesri',
  4: 'chauthi',
  5: 'paanchwi',
  6: 'chhatti',
  7: 'saatwi',
  8: 'aathwi',
  9: 'nauwi',
  10: 'daswi',
};

const POSITION_URDU: Record<number, string> = {
  1: 'پہلی',
  2: 'دوسری',
  3: 'تیسری',
  4: 'چوتھی',
  5: 'پانچویں',
  6: 'چھٹی',
  7: 'ساتویں',
  8: 'آٹھویں',
  9: 'نویں',
  10: 'دسویں',
};

function parsePositionNumber(positionLabel?: string): number | null {
  if (!positionLabel || positionLabel === '—') return null;
  const m = String(positionLabel).match(/(\d+)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function formatPositionRoman(positionLabel?: string): string {
  const n = parsePositionNumber(positionLabel);
  if (!n) return '';
  return POSITION_ROMAN[n] || `${n}th`;
}

function formatPositionUrdu(positionLabel?: string): string {
  const n = parsePositionNumber(positionLabel);
  if (!n) return '';
  return POSITION_URDU[n] || `${n}`;
}

export function buildUrduVoiceInputFromComputed(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  result: ComputedStudentResult
): UrduVoiceInput {
  const classLabel = `${schoolClass.name}${schoolClass.section ? ` ${schoolClass.section}` : ''}`;
  return {
    schoolName: schoolConfig.schoolName || 'School',
    studentName: result.student.name || 'Student',
    fatherName: result.student.fatherName || '',
    className: classLabel,
    totalObtained: result.totalObtained,
    totalMax: result.totalMax,
    percentage: result.percentage,
    grade: result.grade,
    statusLabel: result.statusLabel,
    positionLabel: result.positionLabel,
    failedSubjects: result.failedSubjects,
    attendancePercentage: result.attendancePercentage,
    totalDays: result.combinedTotalDays,
  };
}

export function buildUrduVoiceInputFromVerified(
  record: VerifiedResultRecord
): UrduVoiceInput {
  const failedSubjects = record.subjects
    .filter((s) => !s.passed)
    .map((s) => (s.isAbsent ? `${s.name} (Absent)` : s.name));
  return {
    schoolName: record.schoolName || 'School',
    studentName: record.studentName || 'Student',
    fatherName: record.fatherName || '',
    className: record.className,
    totalObtained: record.totalObtained,
    totalMax: record.totalMax,
    percentage: record.percentage,
    grade: record.grade,
    statusLabel: record.statusLabel,
    positionLabel: record.positionLabel,
    failedSubjects,
    attendancePercentage: record.attendancePercentage,
    totalDays: record.totalDays,
  };
}

export function generateUrduVoiceScript(input: UrduVoiceInput): UrduVoiceScript {
  const name = (input.studentName || 'Student').trim();
  const school = (input.schoolName || '').trim();
  const obt = Math.round(Number(input.totalObtained) || 0);
  const max = Math.round(Number(input.totalMax) || 0);
  const pct = Number(input.percentage || 0).toFixed(1).replace(/\.0$/, '');
  const grade = (input.grade || '').trim();
  const posRoman = formatPositionRoman(input.positionLabel);
  const posUrdu = formatPositionUrdu(input.positionLabel);
  const failedList = (input.failedSubjects || []).map((s) =>
    s.replace(/\s*\(ABS\/Low\)\s*/gi, '').replace(/\s*\(ABS\)\s*/gi, '').trim()
  ).filter(Boolean);

  if (input.statusLabel === 'ABSENT') {
    return {
      urduText: `السلام علیکم! ${school ? `${school} کی طرف سے اطلاع۔ ` : ''}آپ کے بچے ${name} امتحان میں غیر حاضر رہے ہیں۔ برائے مہربانی مزید معلومات کے لیے اسکول آفس سے رابطہ کریں۔ شکریہ۔`,
      romanUrduText: `Assalam-o-Alaikum! ${school ? `${school} ki taraf se ittila. ` : ''}Aap ke bache ${name} imtihan mein ghair hazir rahe hain. Barah-e-karam mazeed maloomat ke liye school office se raabta karein. Shukriya.`,
    };
  }

  const urduParts: string[] = [
    `السلام علیکم!`,
    school ? `${school} کے رزلٹ کی تفصیل۔` : '',
    `آپ کے بچے ${name} نے ${max} میں سے ${obt} نمبر حاصل کیے ہیں، اور ان کی فیصد ${pct} فیصد ہے`,
  ];

  const romanParts: string[] = [
    `Assalam-o-Alaikum!`,
    school ? `${school} ke result ki tafseel.` : '',
    `Aap ke bache ${name} ne ${max} mein se ${obt} number hasil kiye hain, aur un ki percentage ${pct} percent hai`,
  ];

  if (input.statusLabel === 'PASS') {
    if (grade && grade !== '—') {
      urduParts.push(`گریڈ ${grade} ہے۔`);
      romanParts.push(`Grade ${grade} hai.`);
    }
    if (posUrdu) {
      urduParts.push(`اور کلاس میں ${posUrdu} پوزیشن لی ہے۔`);
      romanParts.push(`aur class mein ${posRoman} position li hai.`);
    } else {
      urduParts.push(`اور بچے نے امتحان پاس کر لیا ہے۔`);
      romanParts.push(`aur bache ne imtihan pass kar liya hai.`);
    }

    if (input.percentage >= 80) {
      urduParts.push(`ماشاءاللہ، بہترین کارکردگی ہے، اسی طرح محنت جاری رکھیں۔`);
      romanParts.push(`MashaAllah, behtareen karkardagi hai, isi tarah mehnat jari rakhein.`);
    } else if (input.percentage >= 60) {
      urduParts.push(`اچھا نتیجہ ہے، تھوڑی اور توجہ سے مزید بہتر نمبر آ سکتے ہیں۔`);
      romanParts.push(`Acha nateeja hai, thori aur tawajjo se mazeed behtar number aa sakte hain.`);
    } else {
      urduParts.push(`پاس ہونے پر مبارکباد، لیکن مزید محنت کی ضرورت ہے۔`);
      romanParts.push(`Pass hone par mubarakbad, lekin mazeed mehnat ki zaroorat hai.`);
    }
  } else {
    // FAIL
    urduParts.push(`افسوس کے ساتھ بچہ اس امتحان میں پاس نہیں ہو سکا۔`);
    romanParts.push(`Afsos ke sath bacha is imtihan mein pass nahi ho saka.`);
    if (failedList.length > 0) {
      const joined = failedList.slice(0, 4).join('، ');
      const joinedRoman = failedList.slice(0, 4).join(', ');
      urduParts.push(`جن مضامین میں توجہ کی ضرورت ہے: ${joined}۔`);
      romanParts.push(`Jin subjects mein tawajjo ki zaroorat hai: ${joinedRoman}.`);
    }
    urduParts.push(`برائے مہربانی پڑھائی پر خصوصی توجہ دیں اور استاد سے رابطہ کریں۔`);
    romanParts.push(`Barah-e-karam parhai par khasoosi tawajjo dein aur school se raabta karein.`);
  }

  if (input.totalDays && input.totalDays > 0 && typeof input.attendancePercentage === 'number') {
    urduParts.push(`حاضری ${input.attendancePercentage} فیصد رہی۔`);
    romanParts.push(`Hazri ${input.attendancePercentage} percent rahi.`);
  }

  urduParts.push(`شکریہ۔`);
  romanParts.push(`Shukriya.`);

  return {
    urduText: urduParts.filter(Boolean).join(' '),
    romanUrduText: romanParts.filter(Boolean).join(' '),
  };
}

export function pickBestUrduVoice(voices: SpeechSynthesisVoice[]): {
  voice: SpeechSynthesisVoice | null;
  useUrduScript: boolean;
} {
  if (!voices || voices.length === 0) {
    return { voice: null, useUrduScript: false };
  }

  const urPk = voices.find((v) => /^ur-pk/i.test(v.lang));
  if (urPk) return { voice: urPk, useUrduScript: true };

  const anyUr = voices.find((v) => /^ur\b/i.test(v.lang) || /urdu/i.test(v.name));
  if (anyUr) return { voice: anyUr, useUrduScript: true };

  // Fallback to Hindi/Indian English/English voice reading clear Roman Urdu
  const hiIn = voices.find((v) => /^hi\b/i.test(v.lang));
  if (hiIn) return { voice: hiIn, useUrduScript: false };

  const enInPk = voices.find((v) => /^en-(pk|in)/i.test(v.lang));
  if (enInPk) return { voice: enInPk, useUrduScript: false };

  return { voice: voices[0] || null, useUrduScript: false };
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
}

export function stopUrduVoice(): void {
  if (isSpeechSynthesisSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore cancel errors
    }
  }
}
