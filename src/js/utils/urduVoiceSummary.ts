import type { ComputedStudentResult, SchoolClass, SchoolConfig } from '../types/school';
import type { VerifiedResultRecord } from './resultVerification';

export interface UrduVoiceSubjectMark {
  name: string;
  maxMarks: number;
  obtainedMarks: number;
  isAbsent?: boolean;
  passed?: boolean;
}

export interface UrduVoiceInput {
  schoolName: string;
  studentName: string;
  fatherName?: string;
  rollNo?: string;
  className?: string;
  totalObtained: number;
  totalMax: number;
  percentage: number;
  grade?: string;
  statusLabel: 'PASS' | 'FAIL' | 'ABSENT';
  positionLabel?: string;
  failedSubjects?: string[];
  subjects?: UrduVoiceSubjectMark[];
  attendancePercentage?: number;
  totalDays?: number;
  isVerifiedRecord?: boolean;
}

export interface UrduVoiceScript {
  urduText: string;
  chunks: string[];
}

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
  11: 'گیارہویں',
  12: 'بارہویں',
  13: 'تیرہویں',
  14: 'چودہویں',
  15: 'پندرہویں',
  16: 'سولہویں',
  17: 'سترہویں',
  18: 'اٹھارویں',
  19: 'انیسویں',
  20: 'بیسویں',
};

const SUBJECT_URDU_MAP: Array<[RegExp, string]> = [
  [/\b(?:eng(?:lish)?)\b/i, 'انگلش'],
  [/\b(?:urd(?:u)?)\b/i, 'اردو'],
  [/\b(?:g\.?\s*math(?:s|ematics)?|general\s+math(?:s|ematics)?)\b/i, 'جنرل ریاضی'],
  [/\b(?:math(?:s|ematics)?)\b/i, 'ریاضی'],
  [/\b(?:phy(?:sics)?)\b/i, 'فزکس'],
  [/\b(?:chem(?:istry)?)\b/i, 'کیمسٹری'],
  [/\b(?:bio(?:logy)?)\b/i, 'بائیولوجی'],
  [/\b(?:comp(?:uter)?(?:\s*science)?|cs|i\.?t\.?)\b/i, 'کمپیوٹر'],
  [/\b(?:isl(?:am(?:iat|iyat|ic\s+studies)?)?)\b/i, 'اسلامیات'],
  [/\b(?:pak(?:istan)?\s*st(?:udies)?|p\.?\s*s\.?\s*t?|mutalia\s*pakistan)\b/i, 'مطالعہ پاکستان'],
  [/\b(?:tarj(?:uma|ama)(?:[\s-]*tul[\s-]*quran)?|t\.?\s*q\.?|quran|nazra)\b/i, 'ترجمۃ القرآن'],
  [/\b(?:g\.?\s*sci(?:ence)?|general\s+sci(?:ence)?)\b/i, 'جنرل سائنس'],
  [/\b(?:sci(?:ence)?)\b/i, 'سائنس'],
  [/\b(?:s\.?\s*st|social\s+st(?:udies)?)\b/i, 'معاشرتی علوم'],
  [/\b(?:geo(?:graphy)?)\b/i, 'جغرافیہ'],
  [/\b(?:his(?:tory)?)\b/i, 'تاریخ'],
  [/\b(?:eco(?:nomics)?)\b/i, 'معاشیات'],
  [/\b(?:edu(?:cation)?)\b/i, 'تعلیم'],
  [/\b(?:civics)\b/i, 'شہریت'],
  [/\b(?:stat(?:istics)?)\b/i, 'شماریات'],
  [/\b(?:(?:principles\s+of\s+)?account(?:ing|ancy))\b/i, 'اکاؤنٹنگ'],
  [/\b(?:commerce)\b/i, 'کامرس'],
  [/\b(?:arabic)\b/i, 'عربی'],
  [/\b(?:persian|farsi)\b/i, 'فارسی'],
  [/\b(?:home\s+eco(?:nomics)?)\b/i, 'ہوم اکنامکس'],
  [/\b(?:ethics)\b/i, 'اخلاقیات'],
  [/\b(?:fine\s+arts?|art(?:s)?|drawing)\b/i, 'ڈرائنگ'],
  [/\b(?:g\.?\s*k\.?|general\s+knowledge)\b/i, 'جنرل نالج'],
];

const GRADE_URDU_MAP: Record<string, string> = {
  'A++': 'اے ڈبل پلس',
  'A+': 'اے پلس',
  'A-1': 'اے ون',
  A1: 'اے ون',
  A: 'اے',
  'A-': 'اے مائنس',
  'B+': 'بی پلس',
  B: 'بی',
  'B-': 'بی مائنس',
  'C+': 'سی پلس',
  C: 'سی',
  'C-': 'سی مائنس',
  'D+': 'ڈی پلس',
  D: 'ڈی',
  E: 'ای',
  F: 'ایف',
};

const CLASS_ORDINAL_MAP: Record<string, string> = {
  '1': 'اول',
  '1st': 'اول',
  '2': 'دوم',
  '2nd': 'دوم',
  '3': 'سوم',
  '3rd': 'سوم',
  '4': 'چہارم',
  '4th': 'چہارم',
  '5': 'پنجم',
  '5th': 'پنجم',
  '6': 'ششم',
  '6th': 'ششم',
  '7': 'ہفتم',
  '7th': 'ہفتم',
  '8': 'ہشتم',
  '8th': 'ہشتم',
  '9': 'نہم',
  '9th': 'نہم',
  '10': 'دہم',
  '10th': 'دہم',
  '11': 'گیارہویں',
  '11th': 'گیارہویں',
  '12': 'بارہویں',
  '12th': 'بارہویں',
};

function cleanNumberString(val: number): string {
  const num = Number(val);
  if (!Number.isFinite(num)) return '0';
  if (Math.abs(num - Math.round(num)) < 0.001) {
    return String(Math.round(num));
  }
  return num.toFixed(1).replace(/\.0$/, '');
}

function parsePositionNumber(positionLabel?: string): number | null {
  if (!positionLabel || positionLabel === '—') return null;
  const m = String(positionLabel).match(/(\d+)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function formatPositionUrdu(positionLabel?: string): string {
  const n = parsePositionNumber(positionLabel);
  if (!n) return '';
  return POSITION_URDU[n] || `${n} ویں`;
}

export function normalizeSubjectToUrdu(rawSubject: string): string {
  const cleaned = String(rawSubject || '')
    .replace(/\s*\((?:ABS\/Low|ABS|Absent)\)\s*/gi, '')
    .trim();
  if (!cleaned) return '';

  for (const [pattern, urduName] of SUBJECT_URDU_MAP) {
    if (pattern.test(cleaned)) {
      return urduName;
    }
  }

  return normalizeUrduSpeechText(cleaned);
}

export function normalizeGradeToUrdu(rawGrade?: string): string {
  const g = String(rawGrade || '').trim();
  if (!g || g === '—' || g === '-') return '';
  const upper = g.toUpperCase().replace(/\s+/g, '');
  if (GRADE_URDU_MAP[upper]) return GRADE_URDU_MAP[upper];

  return upper
    .replace(/A\+/g, 'اے پلس')
    .replace(/B\+/g, 'بی پلس')
    .replace(/C\+/g, 'سی پلس')
    .replace(/D\+/g, 'ڈی پلس')
    .replace(/\+/g, ' پلس')
    .replace(/\bA\b/g, 'اے')
    .replace(/\bB\b/g, 'بی')
    .replace(/\bC\b/g, 'سی')
    .replace(/\bD\b/g, 'ڈی')
    .replace(/\bE\b/g, 'ای')
    .replace(/\bF\b/g, 'ایف');
}

export function normalizeClassToUrdu(rawClass?: string): string {
  let text = String(rawClass || '').trim();
  if (!text) return '';

  text = text
    .replace(/\bclass\b/gi, '')
    .replace(/\bgrade\b/gi, '')
    .replace(/\bplay\s*group\b|\bpg\b/gi, 'پلے گروپ')
    .replace(/\bnursery\b/gi, 'نرسری')
    .replace(/\bprep\b/gi, 'پریپ')
    .replace(/\bk\.?\s*g\.?\b/gi, 'کے جی')
    .replace(/\b1st\s*year\b/gi, 'فرسٹ ایئر')
    .replace(/\b2nd\s*year\b/gi, 'سیکنڈ ایئر')
    .replace(/\bics\b/gi, 'آئی سی ایس')
    .replace(/\bf\.?\s*sc\b/gi, 'ایف ایس سی')
    .replace(/\bf\.?\s*a\b/gi, 'ایف اے')
    .replace(/\bi\.?\s*com\b/gi, 'آئی کام')
    .replace(/\bmatric\b/gi, 'میٹرک')
    .trim();

  text = text.replace(/\b(1[0-2]|[1-9])(?:st|nd|rd|th)?\b/gi, (match) => {
    const key = match.toLowerCase();
    return CLASS_ORDINAL_MAP[key] || match;
  });

  return normalizeUrduSpeechText(text);
}

export function normalizeRollNoForSpeech(rawRollNo?: string): string {
  const cleaned = String(rawRollNo || '').trim();
  if (!cleaned || cleaned === '—') return '';
  return cleaned
    .replace(/\broll\s*(?:no\.?|number|#)?\s*:?\s*/gi, '')
    .replace(/[-_/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeUrduSpeechText(raw: string): string {
  return String(raw || '')
    .replace(/\b(?:obt|obtained)\.?\b/gi, 'حاصل کردہ')
    .replace(/\b(?:max|maximum)\.?\b/gi, 'کل')
    .replace(/\b(?:pos|position)\.?\b/gi, 'پوزیشن')
    .replace(/\b(?:roll\s*no\.?|roll\s*number)\b/gi, 'رول نمبر')
    .replace(/\b(?:sr\.?\s*no\.?)\b/gi, 'سیریل نمبر')
    .replace(/\b(?:abs|absent)\b/gi, 'غیر حاضر')
    .replace(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/g, '$2 میں سے $1 نمبر')
    .replace(/\s*\/\s*/g, ' میں سے ')
    .replace(/%/g, ' فیصد')
    .replace(/&/g, ' اور ')
    .replace(/\s*,\s*/g, '، ')
    .replace(/\s*\.\s*/g, '۔ ')
    .replace(/(\d+)\s*۔\s*(\d+)/g, '$1.$2')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildUrduVoiceInputFromComputed(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  result: ComputedStudentResult
): UrduVoiceInput {
  const classLabel = `${schoolClass.name}${schoolClass.section ? ` ${schoolClass.section}` : ''}`;
  return {
    schoolName: schoolConfig.schoolName || '',
    studentName: result.student.name || 'طالب علم',
    fatherName: result.student.fatherName || '',
    rollNo: result.student.rollNo || '',
    className: classLabel,
    totalObtained: result.totalObtained,
    totalMax: result.totalMax,
    percentage: result.percentage,
    grade: result.grade,
    statusLabel: result.statusLabel,
    positionLabel: result.positionLabel,
    failedSubjects: result.failedSubjects,
    subjects: result.subjectDetails
      .filter((s) => s.maxMarks > 0)
      .map((s) => ({
        name: s.subjectName,
        maxMarks: s.maxMarks,
        obtainedMarks: s.obtainedMarks,
        isAbsent: s.isAbsent,
        passed: s.passed,
      })),
    attendancePercentage: result.attendancePercentage,
    totalDays: result.combinedTotalDays,
    isVerifiedRecord: false,
  };
}

export function buildUrduVoiceInputFromVerified(
  record: VerifiedResultRecord
): UrduVoiceInput {
  const failedSubjects = record.subjects
    .filter((s) => !s.passed)
    .map((s) => (s.isAbsent ? `${s.name} (Absent)` : s.name));
  return {
    schoolName: record.schoolName || '',
    studentName: record.studentName || 'طالب علم',
    fatherName: record.fatherName || '',
    rollNo: record.rollNo || '',
    className: record.className,
    totalObtained: record.totalObtained,
    totalMax: record.totalMax,
    percentage: record.percentage,
    grade: record.grade,
    statusLabel: record.statusLabel,
    positionLabel: record.positionLabel,
    failedSubjects,
    subjects: record.subjects
      .filter((s) => s.maxMarks > 0)
      .map((s) => ({
        name: s.name,
        maxMarks: s.maxMarks,
        obtainedMarks: s.obtainedMarks,
        isAbsent: s.isAbsent,
        passed: s.passed,
      })),
    attendancePercentage: record.attendancePercentage,
    totalDays: record.totalDays,
    isVerifiedRecord: true,
  };
}

function splitLongUrduSentence(sentence: string, maxLen = 165): string[] {
  const clean = sentence.trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const out: string[] = [];
  // Split at Urdu/English commas or spaces cleanly
  const commaParts = clean.split(/(?<=،)\s*/).filter(Boolean);
  let buffer = '';

  const flushBuffer = () => {
    if (buffer.trim()) {
      out.push(buffer.trim());
      buffer = '';
    }
  };

  for (const seg of commaParts) {
    if (seg.length > maxLen) {
      flushBuffer();
      const words = seg.split(/\s+/).filter(Boolean);
      for (const w of words) {
        const candidate = buffer ? `${buffer} ${w}` : w;
        if (candidate.length <= maxLen) {
          buffer = candidate;
        } else {
          flushBuffer();
          buffer = w.length > maxLen ? w.slice(0, maxLen) : w;
        }
      }
      flushBuffer();
    } else {
      const candidate = buffer ? `${buffer} ${seg}` : seg;
      if (candidate.length <= maxLen) {
        buffer = candidate;
      } else {
        flushBuffer();
        buffer = seg;
      }
    }
  }
  flushBuffer();
  return out;
}

function packUrduSegmentsIntoChunks(segments: string[], maxLen = 165): string[] {
  const expanded = segments
    .map((s) => normalizeUrduSpeechText(s))
    .filter(Boolean)
    .flatMap((s) => splitLongUrduSentence(s, maxLen));

  const chunks: string[] = [];
  let current = '';

  for (const item of expanded) {
    const candidate = current ? `${current} ${item}` : item;
    if (candidate.length <= maxLen) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      current = item;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function generateUrduVoiceScript(input: UrduVoiceInput): UrduVoiceScript {
  const name = normalizeUrduSpeechText((input.studentName || 'طالب علم').trim());
  const rollNo = normalizeRollNoForSpeech(input.rollNo);
  const classUrdu = normalizeClassToUrdu(input.className);
  const obt = cleanNumberString(input.totalObtained);
  const max = cleanNumberString(input.totalMax);
  const pct = cleanNumberString(Number(input.percentage || 0));
  const gradeUrdu = normalizeGradeToUrdu(input.grade);
  const posUrdu = formatPositionUrdu(input.positionLabel);

  const failedListUrdu = (input.failedSubjects || [])
    .map((s) => normalizeSubjectToUrdu(s))
    .filter(Boolean);

  const intro = input.isVerifiedRecord
    ? 'السلام علیکم! رزلٹ اسٹوڈیو کی جانب سے تصدیق شدہ نتیجہ پیشِ خدمت ہے۔'
    : 'السلام علیکم! رزلٹ اسٹوڈیو کی جانب سے طالب علم کا نتیجہ پیشِ خدمت ہے۔';

  const identityParts = [`طالب علم کا نام: ${name}`];
  if (rollNo) identityParts.push(`رول نمبر: ${rollNo}`);
  if (classUrdu) identityParts.push(`کلاس: ${classUrdu}`);
  const identitySentence = `${identityParts.join('، ')}۔`;

  if (input.statusLabel === 'ABSENT') {
    const absentSegments = [
      intro,
      identitySentence,
      'طالب علم امتحان میں غیر حاضر رہے ہیں۔',
      'برائے مہربانی مزید معلومات کے لیے اسکول آفس سے رابطہ کریں۔ شکریہ۔',
    ];
    return {
      urduText: normalizeUrduSpeechText(absentSegments.join(' ')),
      chunks: packUrduSegmentsIntoChunks(absentSegments),
    };
  }

  // Group 1: Greeting + Student Identity
  const greetingChunkGroup = packUrduSegmentsIntoChunks([intro, identitySentence]);

  // Group 2: Subject-wise Marks
  const subjectSegments: string[] = [];
  const activeSubjects = (input.subjects || []).filter((s) => s.maxMarks > 0);
  if (activeSubjects.length > 0) {
    const subjectChunks = activeSubjects.map((sub) => {
      const subUrdu = normalizeSubjectToUrdu(sub.name) || sub.name;
      if (sub.isAbsent) {
        return `${subUrdu} میں غیر حاضر`;
      }
      return `${subUrdu} میں ${cleanNumberString(sub.maxMarks)} میں سے ${cleanNumberString(sub.obtainedMarks)} نمبر`;
    });
    subjectSegments.push(`مضامین کے نمبر کچھ یوں ہیں: ${subjectChunks.join('، ')}۔`);
  }
  const subjectChunkGroup = packUrduSegmentsIntoChunks(subjectSegments);

  // Group 3: Total + Percentage + Grade + Position + Closing
  const summarySegments: string[] = [
    `مجموعی طور پر ${max} میں سے ${obt} نمبر حاصل کیے ہیں، اور فیصد ${pct} فیصد ہے۔`,
  ];

  if (gradeUrdu && posUrdu) {
    summarySegments.push(`گریڈ ${gradeUrdu} اور کلاس میں پوزیشن ${posUrdu} ہے۔`);
  } else if (gradeUrdu) {
    summarySegments.push(`گریڈ ${gradeUrdu} ہے۔`);
  } else if (posUrdu) {
    summarySegments.push(`کلاس میں پوزیشن ${posUrdu} ہے۔`);
  }

  if (input.statusLabel === 'PASS') {
    if (input.percentage >= 80) {
      summarySegments.push('ماشاءاللہ، شاندار کامیابی پر دل سے مبارک ہو!');
    } else if (input.percentage >= 60) {
      summarySegments.push('اچھے نتیجے پر مبارک ہو! اسی طرح محنت جاری رکھیں۔');
    } else {
      summarySegments.push('کامیابی پر مبارک ہو! آئندہ مزید بہتر نمبروں کے لیے محنت جاری رکھیں۔');
    }
  } else {
    summarySegments.push('طالب علم اس امتحان میں کامیاب نہیں ہو سکا۔');
    if (failedListUrdu.length > 0) {
      summarySegments.push(
        `ان مضامین میں خصوصی توجہ کی ضرورت ہے: ${failedListUrdu.slice(0, 5).join('، ')}۔`
      );
    }
    summarySegments.push(
      'ہمت نہ ہاریں، باقاعدہ محنت اور استاد کی رہنمائی سے آئندہ امتحان میں ضرور کامیابی حاصل ہوگی۔'
    );
  }

  if (input.totalDays && input.totalDays > 0 && typeof input.attendancePercentage === 'number') {
    summarySegments.push(`حاضری ${cleanNumberString(input.attendancePercentage)} فیصد رہی۔`);
  }

  summarySegments.push('شکریہ۔');

  const summaryChunkGroup = packUrduSegmentsIntoChunks(summarySegments);
  const allSegments = [intro, identitySentence, ...subjectSegments, ...summarySegments];

  return {
    urduText: normalizeUrduSpeechText(allSegments.join(' ')),
    chunks: [...greetingChunkGroup, ...subjectChunkGroup, ...summaryChunkGroup],
  };
}

function scoreUrduVoice(voice: SpeechSynthesisVoice): number {
  const lang = (voice.lang || '').toLowerCase().replace('_', '-');
  const name = (voice.name || '').toLowerCase();

  let score = 0;
  if (lang === 'ur-pk') score += 100;
  else if (lang === 'ur-in') score += 75;
  else if (lang.startsWith('ur')) score += 60;
  else if (/urdu|اردو/i.test(name)) score += 50;
  else return -1;

  if (/uzma|asad|salman|gul|natural|neural|online/i.test(name)) score += 25;
  if (/google/i.test(name)) score += 18;
  if (/microsoft/i.test(name)) score += 15;
  if (!voice.localService) score += 5;

  return score;
}

export function pickBestUrduVoice(voices: SpeechSynthesisVoice[]): {
  voice: SpeechSynthesisVoice | null;
  isAuthenticUrdu: boolean;
} {
  if (!voices || voices.length === 0) {
    return { voice: null, isAuthenticUrdu: false };
  }

  let bestVoice: SpeechSynthesisVoice | null = null;
  let bestScore = -1;

  for (const v of voices) {
    const sc = scoreUrduVoice(v);
    if (sc > bestScore) {
      bestScore = sc;
      bestVoice = v;
    }
  }

  return {
    voice: bestVoice,
    isAuthenticUrdu: bestScore >= 50,
  };
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    'SpeechSynthesisUtterance' in window
  );
}

export async function waitForSpeechVoices(timeoutMs = 700): Promise<SpeechSynthesisVoice[]> {
  if (!isSpeechSynthesisSupported()) return [];
  const synth = window.speechSynthesis;
  const initial = synth.getVoices();
  if (initial && initial.length > 0) return initial;

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      try {
        synth.removeEventListener?.('voiceschanged', onVoicesChanged);
      } catch {
        // Ignore cleanup errors on older mobile browsers
      }
      clearTimeout(timer);
      try {
        resolve(synth.getVoices() || []);
      } catch {
        resolve([]);
      }
    };

    const onVoicesChanged = () => {
      const list = synth.getVoices();
      if (list && list.length > 0) finish();
    };

    try {
      synth.addEventListener?.('voiceschanged', onVoicesChanged);
    } catch {
      // Fallback to timer if addEventListener is unavailable
    }

    const timer = setTimeout(finish, timeoutMs);
  });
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
