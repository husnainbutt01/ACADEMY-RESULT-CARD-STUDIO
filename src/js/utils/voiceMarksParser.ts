import type { RoundConfig, SchoolClass, StudentRecord, SubjectConfig } from '../types/school';
import { getClassRounds } from './calculations';

export type VoiceEntryStatus = 'ok' | 'warning' | 'error';

export type VoiceIssueCode =
  | 'low_confidence_name'
  | 'missing_student'
  | 'missing_obtained'
  | 'missing_total'
  | 'missing_marks'
  | 'exceeds_total'
  | 'negative_marks'
  | 'missing_subject'
  | 'duplicate_entry';

export interface VoiceStudentCandidate {
  studentId: string;
  name: string;
  rollNo: string;
  score: number; // 0..1
}

export interface ParsedVoiceRow {
  rowId: string;
  rawText: string;
  spokenName: string;
  studentId: string | null;
  matchedName: string;
  matchedRollNo: string;
  confidence: number; // 0..1
  candidates: VoiceStudentCandidate[];
  subjectId: string | null;
  subjectName: string;
  obtainedMarks: number | null;
  totalMarks: number | null;
  isAbsent: boolean;
  status: VoiceEntryStatus;
  issues: VoiceIssueCode[];
  warningMessage: string;
}

export interface UnmatchedVoiceSegment {
  id: string;
  rawText: string;
  reason: string;
  detectedObtained: number | null;
  detectedTotal: number | null;
  detectedSubjectId: string | null;
  detectedSubjectName: string;
}

export interface VoiceSessionContext {
  classId: string | null;
  roundId: string | null;
  subjectId: string | null;
  defaultTotalMarks: number | null;
}

export interface VoiceParseResult {
  rows: ParsedVoiceRow[];
  unmatchedSegments: UnmatchedVoiceSegment[];
  detectedContext: VoiceSessionContext;
  contextChanged: {
    classChanged: boolean;
    subjectChanged: boolean;
    totalChanged: boolean;
  };
  parseTimeMs: number;
}

// ---------- Number-Word Conversion (English + Roman Urdu + Arabic/Urdu digits) ----------

const URDU_DIGIT_MAP: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

const SINGLE_NUMBER_WORDS: Record<string, number> = {
  // English 0..19
  zero: 0, nil: 0, null: 0, sifar: 0, sifr: 0, cipher: 0,
  one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  // English tens
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  // Roman Urdu 1..100 (common phonetic spellings)
  ek: 1, aik: 1, ik: 1,
  do: 2, doo: 2,
  teen: 3, tin: 3,
  char: 4, chaar: 4,
  paanch: 5, panch: 5,
  chhe: 6, che: 6, chay: 6, chey: 6,
  saat: 7, sat: 7,
  aath: 8, ath: 8,
  nau: 9, no: 9,
  das: 10, duss: 10,
  gyarah: 11, giarah: 11,
  barah: 12, baarah: 12,
  terah: 13, tairah: 13,
  chaudah: 14, chodah: 14,
  pandrah: 15, pandra: 15,
  solah: 16, sola: 16,
  satrah: 17, satra: 17,
  atharah: 18, athara: 18,
  unnees: 19, unnis: 19, unees: 19,
  bees: 20, bis: 20,
  ikkees: 21, ikkis: 21, ekees: 21,
  baees: 22, bais: 22, bayees: 22,
  teees: 23, teis: 23, tayees: 23,
  chaubees: 24, chobis: 24, chobees: 24,
  pachees: 25, pachis: 25, pachchees: 25, puchis: 25,
  chabees: 26, chhabbees: 26, chhabbis: 26, chabis: 26,
  sataees: 27, sattais: 27, satayees: 27,
  athaees: 28, athais: 28, atthais: 28,
  untees: 29, untis: 29,
  tees: 30, tis: 30,
  iktees: 31, ikattis: 31,
  battees: 32, battis: 32,
  taintees: 33, tentis: 33, tentees: 33,
  chauntees: 34, chontis: 34, chountis: 34,
  paintees: 35, pentis: 35, pentees: 35,
  chhatees: 36, chattis: 36, chatees: 36,
  saintees: 37, sentis: 37, sentees: 37,
  artees: 38, adtis: 38, athis: 38,
  untaalees: 39, untalis: 39, unchalis: 39,
  chaalees: 40, chalis: 40,
  iktaalees: 41, iktalis: 41,
  bayaalees: 42, bayalis: 42,
  taintaalees: 43, tentalis: 43,
  chawaalees: 44, chawalis: 44, chovalis: 44,
  paintaalees: 45, pentalis: 45,
  chiyaalees: 46, chiyalis: 46, chalis_6: 46,
  saintaalees: 47, sentalis: 47,
  artaalees: 48, adtalis: 48,
  unchaas: 49, unchas: 49,
  pachaas: 50, pachas: 50,
  ikyaawan: 51, ikyawan: 51, ikawan: 51,
  baawan: 52, bawan: 52,
  tirpan: 53,
  chawpan: 54, chauwan: 54, chawan: 54,
  pachpan: 55,
  chhappan: 56, chappan: 56,
  sattawan: 57, satawan: 57,
  atthawan: 58, athawan: 58,
  unsath: 59,
  saath: 60, sath: 60,
  iksath: 61,
  baasath: 62, basath: 62,
  tirsath: 63,
  chaunsath: 64, chonsath: 64,
  painsath: 65, pensath: 65,
  chhiyasath: 66, chiyasath: 66,
  sarsath: 67,
  arsath: 68, adsath: 68,
  unhattar: 69,
  sattar: 70, satar: 70,
  ikhattar: 71,
  bahattar: 72,
  tihattar: 73,
  chauhattar: 74, chohattar: 74,
  pachhattar: 75, pachatar: 75,
  chhihattar: 76, chihattar: 76,
  sathattar: 77,
  athhattar: 78,
  unassi: 79, unaasi: 79,
  assi: 80, aasi: 80,
  ikyaasi: 81, ikasi: 81,
  bayaasi: 82, bayasi: 82,
  tiraasi: 83, tirasi: 83,
  chauraasi: 84, chorasi: 84,
  pachaasi: 85, pachasi: 85,
  chiyaasi: 86, chiyasi: 86,
  sataasi: 87, satasi: 87,
  athaasi: 88, athasi: 88,
  nawaasi: 89, nawasi: 89,
  nabbe: 90, nawe: 90, nawwe: 90,
  ikyaanwe: 91, ikanwe: 91,
  baanwe: 92, banwe: 92,
  tiraanwe: 93, tiranwe: 93,
  chauraanwe: 94, choranwe: 94,
  pachaanwe: 95, pachanwe: 95,
  chiyaanwe: 96, chiyanwe: 96,
  sataanwe: 97, satanwe: 97,
  athaanwe: 98, athanwe: 98,
  ninaanwe: 99, ninanwe: 99,
  sau: 100, hundred: 100,
  // Urdu script common numbers
  'صفر': 0, 'ایک': 1, 'دو': 2, 'تین': 3, 'چار': 4, 'پانچ': 5,
  'چھ': 6, 'سات': 7, 'آٹھ': 8, 'نو': 9, 'دس': 10,
  'بیس': 20, 'پچیس': 25, 'تیس': 30, 'چالیس': 40, 'پچاس': 50,
  'ساٹھ': 60, 'ستر': 70, 'اسی': 80, 'نوے': 90, 'سو': 100,
};

const TENS_WORDS = new Set([
  'twenty', 'thirty', 'forty', 'fourty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety',
]);
const UNIT_WORDS = new Set([
  'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
]);

const SUBJECT_SYNONYMS: Array<{ canonical: string; aliases: string[] }> = [
  { canonical: 'mathematics', aliases: ['math', 'maths', 'mathematics', 'riazi', 'riaazi', 'hisab', 'hisaaab', 'algebra', 'geometry'] },
  { canonical: 'physics', aliases: ['physics', 'phy', 'physic', 'tabiyat', 'tabiat', 'fysics', 'fizzix'] },
  { canonical: 'chemistry', aliases: ['chemistry', 'chem', 'kimiya', 'kemistry', 'chemsitry'] },
  { canonical: 'biology', aliases: ['biology', 'bio', 'hayatiat', 'hayatiyat'] },
  { canonical: 'english', aliases: ['english', 'eng', 'angrezi', 'inglish'] },
  { canonical: 'urdu', aliases: ['urdu', 'urdo', 'ordoo'] },
  { canonical: 'islamiat', aliases: ['islamiat', 'islamiyat', 'islamic', 'islamic studies', 'islam', 'deenyat', 'diniyat'] },
  { canonical: 'pakistan studies', aliases: ['pak studies', 'pak study', 'pakistan studies', 'pst', 'mutalia pakistan', 'mutalia'] },
  { canonical: 'computer', aliases: ['computer', 'computer science', 'comp', 'cs', 'it', 'ict'] },
  { canonical: 'science', aliases: ['science', 'general science', 'sci', 'g science', 'gscience'] },
  { canonical: 'economics', aliases: ['economics', 'eco', 'econ', 'maashiyat'] },
  { canonical: 'accounting', aliases: ['accounting', 'accounts', 'acc'] },
  { canonical: 'history', aliases: ['history', 'tarikh', 'tareekh'] },
  { canonical: 'geography', aliases: ['geography', 'geo', 'jographia'] },
  { canonical: 'tarjuma tul quran', aliases: ['quran', 'tarjuma', 'tarjuma tul quran', 'nazra', 'hifz'] },
  { canonical: 'social studies', aliases: ['social studies', 'sst', 'social'] },
  { canonical: 'general knowledge', aliases: ['general knowledge', 'gk'] },
];

const STOP_WORDS_FOR_NAME = new Set([
  'class', 'grade', 'section', 'sec', 'subject', 'sub', 'roll', 'number', 'no', 'num',
  'total', 'marks', 'mark', 'score', 'scored', 'got', 'obtain', 'obtained',
  'out', 'of', 'from', 'in', 'mein', 'me', 'main', 'se', 'sy', 'say', 'ka', 'ki', 'ke',
  'hai', 'hain', 'by', 'over', 'per', 'on', 'for', 'and', 'aur', 'plus', 'next', 'then',
  'absent', 'ab', 'abs', 'ghair', 'hazir', 'gair', 'minus', 'negative', 'point', 'dot',
  'round', 'month', 'test', 'exam', 'paper', 'please', 'ok', 'okay', 'um', 'uh',
  'st', 'nd', 'rd', 'th', 'bhi', 'ko', 'ne', 'wala', 'wali', 'result', 'entry',
]);

const ABSENT_PATTERN = /\b(?:absent|ghair\s+hazir|gair\s+hazir|abs|a\.b\.?)\b/i;

function normalizeUrduDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (ch) => URDU_DIGIT_MAP[ch] ?? ch);
}

/**
 * Converts spoken English & Roman Urdu number words to numeric strings.
 * Preserves decimals like "twenty five point five" -> "25.5" and
 * compounds like "one hundred twenty five" -> "125".
 */
export function convertSpokenNumbers(raw: string): string {
  let text = normalizeUrduDigits(raw).toLowerCase();
  // Protect decimal dot between digits and normalize negative indicator
  text = text.replace(/\b(?:minus|negative)\s+/g, ' -');
  text = text.replace(/\b(?:point|dot|ashariya|ishariya)\b/g, ' . ');
  // Normalize slashes so tokens separate cleanly
  text = text.replace(/\s*\/\s*/g, ' / ');
  // Replace hyphens in word-numbers ("twenty-five" -> "twenty five")
  text = text.replace(/([a-z])-([a-z])/g, '$1 $2');

  const rawTokens = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];

  for (let i = 0; i < rawTokens.length; i++) {
    const tok = rawTokens[i];
    const cleanTok = tok.replace(/^[.,;:!?]+|[.,;:!?]+$/g, '');

    if (cleanTok === 'no') {
      // Avoid turning "roll no" or "no marks" into number 9 ("no" in Urdu is 9)
      const prev = out[out.length - 1]?.toLowerCase() || '';
      const next = (rawTokens[i + 1] || '').toLowerCase();
      if (prev === 'roll' || next === 'marks' || next === 'data' || next === 'student') {
        out.push(tok);
        continue;
      }
      // Only treat "no" as 9 if directly next to marks connectors
      if (!/^(?:out|mein|me|main|se|\/|marks)$/.test(next) && !/^(?:se|of|scored|got|\/)$/.test(prev)) {
        out.push(tok);
        continue;
      }
    }

    if (cleanTok === 'ek' || cleanTok === 'one') {
      const next = (rawTokens[i + 1] || '').toLowerCase().replace(/[^a-z]/g, '');
      if (next === 'hundred' || next === 'sau') {
        let val = 100;
        let consumed = 1;
        const afterH = (rawTokens[i + 2] || '').toLowerCase().replace(/[^a-z]/g, '');
        if (afterH === 'and' && SINGLE_NUMBER_WORDS[(rawTokens[i + 3] || '').replace(/[^a-z]/g, '')] !== undefined) {
          consumed++;
        }
        const n1 = (rawTokens[i + consumed + 1] || '').toLowerCase().replace(/[^a-z]/g, '');
        if (TENS_WORDS.has(n1)) {
          val += SINGLE_NUMBER_WORDS[n1];
          consumed++;
          const n2 = (rawTokens[i + consumed + 1] || '').toLowerCase().replace(/[^a-z]/g, '');
          if (UNIT_WORDS.has(n2)) {
            val += SINGLE_NUMBER_WORDS[n2];
            consumed++;
          }
        } else if (n1 && SINGLE_NUMBER_WORDS[n1] !== undefined && SINGLE_NUMBER_WORDS[n1] < 100) {
          val += SINGLE_NUMBER_WORDS[n1];
          consumed++;
        }
        out.push(String(val));
        i += consumed;
        continue;
      }
    }

    if (TENS_WORDS.has(cleanTok)) {
      let val = SINGLE_NUMBER_WORDS[cleanTok];
      const nextTok = (rawTokens[i + 1] || '').toLowerCase().replace(/[^a-z]/g, '');
      if (UNIT_WORDS.has(nextTok)) {
        val += SINGLE_NUMBER_WORDS[nextTok];
        i++;
      }
      out.push(String(val));
      continue;
    }

    if (cleanTok === 'hundred' || cleanTok === 'sau') {
      const prevNum = out.length > 0 ? Number(out[out.length - 1]) : NaN;
      if (Number.isFinite(prevNum) && prevNum >= 1 && prevNum <= 9) {
        let val = prevNum * 100;
        let consumed = 0;
        const n1 = (rawTokens[i + 1] || '').toLowerCase().replace(/[^a-z]/g, '');
        if (n1 === 'and') consumed++;
        const n2 = (rawTokens[i + consumed + 1] || '').toLowerCase().replace(/[^a-z]/g, '');
        if (TENS_WORDS.has(n2)) {
          val += SINGLE_NUMBER_WORDS[n2];
          consumed++;
          const n3 = (rawTokens[i + consumed + 1] || '').toLowerCase().replace(/[^a-z]/g, '');
          if (UNIT_WORDS.has(n3)) {
            val += SINGLE_NUMBER_WORDS[n3];
            consumed++;
          }
        } else if (n2 && SINGLE_NUMBER_WORDS[n2] !== undefined && SINGLE_NUMBER_WORDS[n2] < 100) {
          val += SINGLE_NUMBER_WORDS[n2];
          consumed++;
        }
        out[out.length - 1] = String(val);
        i += consumed;
        continue;
      }
    }

    if (cleanTok && Object.prototype.hasOwnProperty.call(SINGLE_NUMBER_WORDS, cleanTok)) {
      // Preserve trailing punctuation such as commas
      const trailing = tok.match(/[.,;:!?]+$/)?.[0] ?? '';
      out.push(String(SINGLE_NUMBER_WORDS[cleanTok]) + trailing);
      continue;
    }

    out.push(tok);
  }

  // Merge decimal point patterns: "25 . 5" -> "25.5" and "- 5" -> "-5"
  return out
    .join(' ')
    .replace(/(\d+)\s+\.\s+(\d+)/g, '$1.$2')
    .replace(/(^|\s)-\s+(\d+(?:\.\d+)?)/g, '$1-$2')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------- Lightweight Levenshtein + South-Asian Phonetic Fuzzy Matcher ----------

function phoneticNormalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/ph/g, 'f')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/zh/g, 'z')
    .replace(/sh/g, 's')
    .replace(/ch/g, 'c')
    .replace(/q/g, 'k')
    .replace(/w/g, 'v')
    .replace(/ee|ie|ey|y/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/aa/g, 'a')
    .replace(/([a-z])\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const chA = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = chA === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

export function computeNameSimilarity(spoken: string, target: string): number {
  const sRaw = spoken.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const tRaw = target.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!sRaw || !tRaw) return 0;
  if (sRaw === tRaw) return 1;

  const sPhon = phoneticNormalize(sRaw);
  const tPhon = phoneticNormalize(tRaw);
  if (sPhon && sPhon === tPhon) return 0.96;

  // Whole-string Levenshtein (raw and phonetic)
  const rawSim = 1 - levenshteinDistance(sRaw, tRaw) / Math.max(sRaw.length, tRaw.length);
  const phonSim =
    sPhon && tPhon
      ? 1 - levenshteinDistance(sPhon, tPhon) / Math.max(sPhon.length, tPhon.length)
      : 0;

  // Token-level best alignment (handles first-name only e.g. "Hasnain" -> "Husnain Butt")
  const sTokens = sRaw.split(' ').filter(Boolean);
  const tTokens = tRaw.split(' ').filter(Boolean);
  let tokenSum = 0;
  let exactTokenHits = 0;

  for (const st of sTokens) {
    const stP = phoneticNormalize(st);
    let best = 0;
    for (const tt of tTokens) {
      const ttP = phoneticNormalize(tt);
      const rS = 1 - levenshteinDistance(st, tt) / Math.max(st.length, tt.length);
      const pS = stP && ttP ? 1 - levenshteinDistance(stP, ttP) / Math.max(stP.length, ttP.length) : 0;
      const sc = Math.max(rS, pS * 0.97);
      if (sc > best) best = sc;
    }
    if (best >= 0.85) exactTokenHits++;
    tokenSum += best;
  }

  const avgTokenSim = sTokens.length > 0 ? tokenSum / sTokens.length : 0;
  // Partial first-name match caps at 0.78 when student has multiple words and only 1 was spoken
  const coveragePenalty =
    sTokens.length < tTokens.length && exactTokenHits === sTokens.length ? 0.78 : 1;
  const weightedToken = avgTokenSim * (tTokens.length > 1 && sTokens.length === 1 ? Math.min(coveragePenalty, 0.78) : 1);

  return Math.max(rawSim, phonSim * 0.96, weightedToken * (sTokens.length === tTokens.length ? 0.99 : 1));
}

export function rankStudentCandidates(
  spokenName: string,
  students: StudentRecord[],
  rollNoHint?: string | null
): VoiceStudentCandidate[] {
  if (!students.length) return [];

  if (rollNoHint) {
    const cleanRoll = rollNoHint.trim().toLowerCase().replace(/^0+/, '') || rollNoHint.trim().toLowerCase();
    const rollMatch = students.find(
      (s) => (s.rollNo.trim().toLowerCase().replace(/^0+/, '') || s.rollNo.trim().toLowerCase()) === cleanRoll
    );
    if (rollMatch) {
      return [
        {
          studentId: rollMatch.id,
          name: rollMatch.name,
          rollNo: rollMatch.rollNo,
          score: 0.98,
        },
        ...students
          .filter((s) => s.id !== rollMatch.id)
          .slice(0, 4)
          .map((s) => ({
            studentId: s.id,
            name: s.name,
            rollNo: s.rollNo,
            score: spokenName ? computeNameSimilarity(spokenName, s.name) : 0,
          })),
      ];
    }
  }

  if (!spokenName.trim()) return [];

  return students
    .map((s) => ({
      studentId: s.id,
      name: s.name,
      rollNo: s.rollNo,
      score: computeNameSimilarity(spokenName, s.name),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

// ---------- Class & Subject Matching ----------

function normalizeClassToken(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b(first|1st)\b/g, '1')
    .replace(/\b(second|2nd)\b/g, '2')
    .replace(/\b(third|3rd)\b/g, '3')
    .replace(/\b(fourth|4th)\b/g, '4')
    .replace(/\b(fifth|5th)\b/g, '5')
    .replace(/\b(sixth|6th)\b/g, '6')
    .replace(/\b(seventh|7th)\b/g, '7')
    .replace(/\b(eighth|8th)\b/g, '8')
    .replace(/\b(ninth|9th)\b/g, '9')
    .replace(/\b(tenth|10th)\b/g, '10')
    .replace(/\b(eleventh|11th)\b/g, '11')
    .replace(/\b(twelfth|12th)\b/g, '12')
    .replace(/(\d+)(?:st|nd|rd|th)\b/g, '$1')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectClassInText(
  text: string,
  classes: SchoolClass[]
): { matchedClass: SchoolClass | null; strippedText: string } {
  if (!classes.length) return { matchedClass: null, strippedText: text };

  // Pattern: "class 10th", "grade 9", "class 10 a", "10th class"
  const pattern = /\b(?:class|grade)\s+([a-z0-9]+(?:\s+(?:a|b|c|d|blue|green|red|boys|girls|sec\s*[a-z]))?)|\b(\d{1,2}(?:st|nd|rd|th))\s+(?:class|grade)\b/i;
  const match = text.match(pattern);
  if (!match) return { matchedClass: null, strippedText: text };

  const spokenSpec = normalizeClassToken(match[1] || match[2] || '');
  let bestClass: SchoolClass | null = null;
  let bestScore = 0;

  for (const cls of classes) {
    const labelFull = normalizeClassToken(`${cls.name} ${cls.section || ''}`);
    const labelName = normalizeClassToken(cls.name);
    if (spokenSpec === labelFull) {
      bestClass = cls;
      bestScore = 1;
      break;
    }
    if (spokenSpec === labelName && bestScore < 0.95) {
      bestClass = cls;
      bestScore = 0.95;
      continue;
    }
    const clsDigits = labelName.match(/\d+/)?.[0];
    const spokenDigits = spokenSpec.match(/\d+/)?.[0];
    if (clsDigits && spokenDigits && clsDigits === spokenDigits && bestScore < 0.9) {
      bestClass = cls;
      bestScore = 0.9;
      continue;
    }
    const sim = Math.max(
      computeNameSimilarity(spokenSpec, labelFull),
      computeNameSimilarity(spokenSpec, labelName)
    );
    if (sim > bestScore && sim >= 0.7) {
      bestClass = cls;
      bestScore = sim;
    }
  }

  const strippedText = bestClass ? text.replace(match[0], ' ').replace(/\s+/g, ' ').trim() : text;
  return { matchedClass: bestClass, strippedText };
}

function resolveSubjectCandidates(subjects: SubjectConfig[]): Array<{ subject: SubjectConfig; terms: string[] }> {
  return subjects.map((sub) => {
    const base = sub.name.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const terms = new Set<string>([base]);
    for (const syn of SUBJECT_SYNONYMS) {
      if (syn.aliases.some((a) => a === base || base.includes(a) || a.includes(base))) {
        syn.aliases.forEach((a) => terms.add(a));
      }
    }
    return { subject: sub, terms: Array.from(terms).sort((a, b) => b.length - a.length) };
  });
}

function detectSubjectInText(
  text: string,
  subjects: SubjectConfig[]
): { subject: SubjectConfig | null; strippedText: string } {
  if (!subjects.length) return { subject: null, strippedText: text };

  const lower = ` ${text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()} `;
  const candidates = resolveSubjectCandidates(subjects);

  // 1. Exact alias substring match (longest first)
  let bestSub: SubjectConfig | null = null;
  let bestTerm = '';
  for (const cand of candidates) {
    for (const term of cand.terms) {
      if (term.length < 2) continue;
      if (lower.includes(` ${term} `) && term.length > bestTerm.length) {
        bestSub = cand.subject;
        bestTerm = term;
      }
    }
  }

  if (bestSub && bestTerm) {
    const escaped = bestTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const stripped = text
      .replace(new RegExp(`\\b(?:in|for|subject|of)?\\s*${escaped}\\b`, 'i'), ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { subject: bestSub, strippedText: stripped };
  }

  // 2. Fuzzy word match against subject names & aliases (>= 0.80)
  const words = text.split(/\s+/).filter(Boolean);
  let bestFuzzyScore = 0;
  let bestFuzzyIdx = -1;
  let bestFuzzySub: SubjectConfig | null = null;

  for (let i = 0; i < words.length; i++) {
    const w = words[i].toLowerCase().replace(/[^a-z]/g, '');
    if (w.length < 3 || STOP_WORDS_FOR_NAME.has(w)) continue;
    for (const cand of candidates) {
      for (const term of cand.terms) {
        if (term.includes(' ') || term.length < 3) continue;
        const sim = computeNameSimilarity(w, term);
        if (sim > bestFuzzyScore && sim >= 0.8) {
          bestFuzzyScore = sim;
          bestFuzzyIdx = i;
          bestFuzzySub = cand.subject;
        }
      }
    }
  }

  if (bestFuzzySub && bestFuzzyIdx >= 0) {
    const nextWords = [...words];
    nextWords.splice(bestFuzzyIdx, 1);
    return {
      subject: bestFuzzySub,
      strippedText: nextWords.join(' ').replace(/\b(?:in|for|subject)\s*$/i, '').trim(),
    };
  }

  return { subject: null, strippedText: text };
}

// ---------- Validation Engine (Reused on Initial Parse + Live Inline Edits) ----------

export function getEffectiveSubjectMaxForRound(
  cls: SchoolClass | null | undefined,
  round: RoundConfig | null | undefined,
  subjectId: string | null | undefined
): number | null {
  if (!cls || !subjectId) return null;
  const override = round?.subjectMaxMarks?.[subjectId];
  if (typeof override === 'number' && Number.isFinite(override) && override > 0) {
    return override;
  }
  const sub = cls.subjects.find((s) => s.id === subjectId);
  if (sub && Number.isFinite(sub.maxMarks) && sub.maxMarks > 0) {
    return sub.maxMarks;
  }
  return null;
}

export function validateParsedRow(
  row: ParsedVoiceRow,
  allRows: ParsedVoiceRow[]
): ParsedVoiceRow {
  const issues: VoiceIssueCode[] = [];
  const messages: string[] = [];

  if (!row.studentId) {
    issues.push('missing_student');
    messages.push('Double Check: Select a student');
  } else if (row.confidence > 0 && row.confidence < 0.8) {
    issues.push('low_confidence_name');
    messages.push(`Double Check: Did you mean ${row.matchedName}?`);
  }

  if (!row.subjectId) {
    issues.push('missing_subject');
    messages.push('Double Check: Select a subject');
  }

  if (!row.isAbsent) {
    if (row.obtainedMarks === null && row.totalMarks === null) {
      issues.push('missing_marks');
      messages.push('Double Check: Marks missing or unclear');
    } else if (row.obtainedMarks === null) {
      issues.push('missing_obtained');
      messages.push('Double Check: Obtained marks missing');
    } else if (row.totalMarks === null || row.totalMarks <= 0) {
      issues.push('missing_total');
      messages.push('Double Check: Total marks missing');
    } else {
      if (row.obtainedMarks < 0 || row.totalMarks < 0) {
        issues.push('negative_marks');
        messages.push('Double Check: Negative marks not allowed');
      } else if (row.obtainedMarks > row.totalMarks) {
        issues.push('exceeds_total');
        messages.push('Double Check: Obtained marks exceed total marks');
      }
    }
  }

  if (row.studentId && row.subjectId) {
    const dupCount = allRows.filter(
      (r) => r.rowId !== row.rowId && r.studentId === row.studentId && r.subjectId === row.subjectId
    ).length;
    if (dupCount > 0) {
      issues.push('duplicate_entry');
      messages.push('Duplicate student & subject in this list');
    }
  }

  const hasError = issues.some((code) => code === 'exceeds_total' || code === 'negative_marks');
  const status: VoiceEntryStatus = hasError
    ? 'error'
    : issues.length > 0
      ? 'warning'
      : 'ok';

  return {
    ...row,
    issues,
    status,
    warningMessage: messages.join(' · '),
  };
}

export function revalidateAllVoiceRows(rows: ParsedVoiceRow[]): ParsedVoiceRow[] {
  return rows.map((row) => validateParsedRow(row, rows));
}

// ---------- Segment Marks Extraction ----------

interface ExtractedMarks {
  obtained: number | null;
  total: number | null;
  isAbsent: boolean;
  remainder: string;
  hasMarksKeyword: boolean;
}

function extractMarksFromSegment(segment: string): ExtractedMarks {
  let working = segment.trim();
  let obtained: number | null = null;
  let total: number | null = null;
  let isAbsent = false;
  let hasMarksKeyword = false;

  if (ABSENT_PATTERN.test(working)) {
    isAbsent = true;
    hasMarksKeyword = true;
    working = working.replace(ABSENT_PATTERN, ' ');
  }

  // Pattern A: "total 30 mein se 25" OR "30 mein se 25" (Urdu order: total first, obtained second)
  const urduPairMatch = working.match(
    /(?:\btotal\s+)?(-?\d+(?:\.\d+)?)\s+(?:mein|me|main)\s+(?:se|sy|say)\s+(-?\d+(?:\.\d+)?)/i
  );
  if (urduPairMatch) {
    total = Number(urduPairMatch[1]);
    obtained = Number(urduPairMatch[2]);
    hasMarksKeyword = true;
    working = working.replace(urduPairMatch[0], ' ');
  }

  // Pattern B: Incomplete Urdu order "total 30 mein se..."
  if (obtained === null && total === null) {
    const urduIncomplete = working.match(/(?:\btotal\s+)?(-?\d+(?:\.\d+)?)\s+(?:mein|me|main)\s+(?:se|sy|say)\b/i);
    if (urduIncomplete) {
      total = Number(urduIncomplete[1]);
      hasMarksKeyword = true;
      working = working.replace(urduIncomplete[0], ' ');
    }
  }

  // Pattern C: "25 out of 30" / "25 / 30" / "25 over 30" / "25 from 30" / "25 by 30"
  if (obtained === null && total === null) {
    const engPairMatch = working.match(
      /(-?\d+(?:\.\d+)?)\s*(?:out\s+of|from|over|by|\/)\s*(-?\d+(?:\.\d+)?)/i
    );
    if (engPairMatch) {
      obtained = Number(engPairMatch[1]);
      total = Number(engPairMatch[2]);
      hasMarksKeyword = true;
      working = working.replace(engPairMatch[0], ' ');
    }
  }

  // Pattern D: Incomplete English order "out of 30" or "total 30"
  if (total === null) {
    const outOfOnly = working.match(/(?:out\s+of|total(?:\s+marks)?)\s+(-?\d+(?:\.\d+)?)/i);
    if (outOfOnly) {
      total = Number(outOfOnly[1]);
      hasMarksKeyword = true;
      working = working.replace(outOfOnly[0], ' ');
    }
  }

  // Pattern E: Explicit obtained mark keyword "marks 25", "scored 25", "got 25", "number 25"
  if (obtained === null && !isAbsent) {
    const scoredMatch = working.match(/(?:marks?|scored|got|obtained|number)\s+(-?\d+(?:\.\d+)?)/i);
    if (scoredMatch) {
      obtained = Number(scoredMatch[1]);
      hasMarksKeyword = true;
      working = working.replace(scoredMatch[0], ' ');
    }
  }

  // Pattern F: Single standalone number left (e.g., "Ali Raza 24" when subject/total carry over)
  if (obtained === null && !isAbsent) {
    const nums = Array.from(working.matchAll(/(^|\s)(-?\d+(?:\.\d+)?)(?=\s|$)/g));
    if (nums.length >= 1) {
      const last = nums[nums.length - 1];
      const val = Number(last[2]);
      if (Number.isFinite(val)) {
        obtained = val;
        if (total === null && nums.length >= 2) {
          // If teacher said "Ali Raza 25 30" without connector
          const prevVal = Number(nums[nums.length - 2][2]);
          if (Number.isFinite(prevVal) && prevVal > 0 && val > 0 && prevVal < val) {
            obtained = prevVal;
            total = val;
            working = working.replace(nums[nums.length - 2][0], ' ');
          }
        }
        working = working.replace(last[0], ' ');
      }
    }
  }

  // Clean leftover connectors & ellipsis
  const remainder = working
    .replace(/[.…,;:!?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return { obtained, total, isAbsent, remainder, hasMarksKeyword };
}

function cleanSpokenNameTokens(text: string): { cleanedName: string; rollNoHint: string | null } {
  let working = text;
  let rollNoHint: string | null = null;

  const rollMatch = working.match(/\broll(?:\s+(?:number|no|#))?\s*(\d{1,5})\b/i);
  if (rollMatch) {
    rollNoHint = rollMatch[1];
    working = working.replace(rollMatch[0], ' ');
  }

  const tokens = working
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .filter((tok) => {
      const low = tok.toLowerCase();
      if (STOP_WORDS_FOR_NAME.has(low)) return false;
      if (/^\d+(?:\.\d+)?$/.test(tok)) return false;
      return true;
    });

  return {
    cleanedName: tokens.join(' ').trim(),
    rollNoHint,
  };
}

/**
 * Splits a continuous speech stream into individual student segments.
 * Handles commas, semicolons, newlines, "and"/"aur", and trailing shared subject ("... in Physics").
 */
function splitTranscriptSegments(normalized: string): {
  segments: string[];
  trailingSharedContext: string;
} {
  let text = normalized.replace(/\r?\n/g, ' , ').trim();
  let trailingSharedContext = '';

  // Extract trailing shared phrase like "..., Zoya Khan 20 out of 30 in Physics"
  // ONLY apply to the whole stream if there are multiple segments
  const roughCommaParts = text.split(/[,;|]+/).map((p) => p.trim()).filter(Boolean);
  if (roughCommaParts.length >= 2) {
    const lastPart = roughCommaParts[roughCommaParts.length - 1];
    const trailingSubMatch = lastPart.match(/\s+(?:in|for|subject)\s+([a-z][a-z\s]{1,22})$/i);
    if (trailingSubMatch) {
      trailingSharedContext = trailingSubMatch[1].trim();
      roughCommaParts[roughCommaParts.length - 1] = lastPart
        .slice(0, lastPart.length - trailingSubMatch[0].length)
        .trim();
    }
    text = roughCommaParts.join(' , ');
  }

  // Split on explicit delimiters first
  const primaryParts = text
    .split(/\s*(?:,|;|\||\n|\band\b|\baur\b|\bnext\b|\bthen\b)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);

  // Secondary split: if a single segment contains multiple "out of" / "mein se" / "/" marks entries
  const finalSegments: string[] = [];
  for (const part of primaryParts) {
    const boundaryMatches = Array.from(
      part.matchAll(/(?:(?:\btotal\s+)?-?\d+(?:\.\d+)?\s+(?:mein|me|main)\s+(?:se|sy|say)\s+-?\d+(?:\.\d+)?|-?\d+(?:\.\d+)?\s*(?:out\s+of|from|over|\/)\s*-?\d+(?:\.\d+)?)/gi)
    );
    if (boundaryMatches.length <= 1) {
      // Split on period only if not between digits
      const dotParts = part.split(/(?<!\d)\.(?!\d)\s+/).map((s) => s.trim()).filter(Boolean);
      finalSegments.push(...dotParts);
      continue;
    }

    let cursor = 0;
    for (let i = 0; i < boundaryMatches.length; i++) {
      const m = boundaryMatches[i];
      const endIdx = (m.index ?? 0) + m[0].length;
      if (i < boundaryMatches.length - 1) {
        finalSegments.push(part.slice(cursor, endIdx).trim());
        cursor = endIdx;
      } else {
        finalSegments.push(part.slice(cursor).trim());
      }
    }
  }

  return {
    segments: finalSegments.filter(Boolean),
    trailingSharedContext,
  };
}

// ---------- Main Local Voice Parser (<10ms, Zero API Calls) ----------

export interface ParseVoiceTranscriptOptions {
  transcript: string;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  currentContext: VoiceSessionContext;
}

export function parseVoiceTranscript({
  transcript,
  classes,
  studentsByClass,
  currentContext,
}: ParseVoiceTranscriptOptions): VoiceParseResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const normalized = convertSpokenNumbers(transcript || '');
  const emptyResult: VoiceParseResult = {
    rows: [],
    unmatchedSegments: [],
    detectedContext: { ...currentContext },
    contextChanged: { classChanged: false, subjectChanged: false, totalChanged: false },
    parseTimeMs: 0,
  };
  if (!normalized) return emptyResult;

  const ctx: VoiceSessionContext = {
    classId: currentContext.classId || classes[0]?.id || null,
    roundId: currentContext.roundId || null,
    subjectId: currentContext.subjectId || null,
    defaultTotalMarks: currentContext.defaultTotalMarks ?? null,
  };

  let classChanged = false;
  let subjectChanged = false;
  let totalChanged = false;

  const getActiveClass = () => classes.find((c) => c.id === ctx.classId) || classes[0] || null;
  const getActiveRound = (cls: SchoolClass | null): RoundConfig | null => {
    if (!cls) return null;
    const rounds = getClassRounds(cls);
    return rounds.find((r) => r.id === ctx.roundId) || rounds[rounds.length - 1] || null;
  };

  const { segments, trailingSharedContext } = splitTranscriptSegments(normalized);

  // If the entire stream ends with a shared subject like "... in Physics", pre-detect it
  let trailingSubject: SubjectConfig | null = null;
  if (trailingSharedContext) {
    const activeCls = getActiveClass();
    if (activeCls) {
      const subHit = detectSubjectInText(trailingSharedContext, activeCls.subjects);
      if (subHit.subject) {
        trailingSubject = subHit.subject;
        if (!ctx.subjectId) {
          ctx.subjectId = trailingSubject.id;
          subjectChanged = true;
        }
      }
    }
  }

  const parsedRows: ParsedVoiceRow[] = [];
  const unmatchedSegments: UnmatchedVoiceSegment[] = [];
  const stamp = Date.now().toString(36);

  for (let idx = 0; idx < segments.length; idx++) {
    const rawSegment = segments[idx];
    let working = rawSegment;

    // 1. Check for Class declaration (carries over to subsequent students)
    const clsCheck = detectClassInText(working, classes);
    if (clsCheck.matchedClass) {
      if (ctx.classId !== clsCheck.matchedClass.id) {
        ctx.classId = clsCheck.matchedClass.id;
        classChanged = true;
        const rounds = getClassRounds(clsCheck.matchedClass);
        ctx.roundId = rounds[rounds.length - 1]?.id || null;
        // Re-check subject against newly selected class
        ctx.subjectId = clsCheck.matchedClass.subjects[0]?.id || null;
      }
      working = clsCheck.strippedText;
    }

    const activeCls = getActiveClass();
    const activeRound = getActiveRound(activeCls);
    const activeStudents = activeCls ? studentsByClass[activeCls.id] || [] : [];

    // 2. Check for Subject declaration (carries over to subsequent students)
    let rowSubject: SubjectConfig | null = null;
    if (activeCls) {
      const subCheck = detectSubjectInText(working, activeCls.subjects);
      if (subCheck.subject) {
        rowSubject = subCheck.subject;
        working = subCheck.strippedText;
        if (ctx.subjectId !== subCheck.subject.id) {
          ctx.subjectId = subCheck.subject.id;
          subjectChanged = true;
        }
      } else if (trailingSubject) {
        rowSubject = trailingSubject;
      } else if (ctx.subjectId) {
        rowSubject = activeCls.subjects.find((s) => s.id === ctx.subjectId) || null;
      }
    }

    // 3. Extract marks & absent status
    const extracted = extractMarksFromSegment(working);
    const { cleanedName, rollNoHint } = cleanSpokenNameTokens(extracted.remainder);

    // If this segment only set context (e.g., "Class 10th Physics" or "total 30"), apply carry-over & skip row creation
    const hasStudentCue = Boolean(cleanedName) || Boolean(rollNoHint);
    const isContextOnlyTotal =
      !hasStudentCue &&
      (extracted.total !== null || extracted.obtained !== null) &&
      (/\btotal\b/i.test(rawSegment) || clsCheck.matchedClass !== null || rowSubject !== null);

    if (!hasStudentCue && (clsCheck.matchedClass || (rowSubject && !extracted.hasMarksKeyword) || isContextOnlyTotal)) {
      if (isContextOnlyTotal) {
        const nextTotal = extracted.total ?? extracted.obtained;
        if (nextTotal && nextTotal > 0) {
          ctx.defaultTotalMarks = nextTotal;
          totalChanged = true;
        }
      }
      continue;
    }

    // Skip empty punctuation-only fragments
    if (!hasStudentCue && extracted.obtained === null && extracted.total === null && !extracted.isAbsent) {
      continue;
    }

    // 4. Match student fuzzily
    const candidates = rankStudentCandidates(cleanedName, activeStudents, rollNoHint);
    const topMatch = candidates[0] || null;
    const isMatched = Boolean(topMatch && topMatch.score >= 0.5);

    // 5. Carry over total marks cleanly (explicit > session default > subject max)
    let finalTotal = extracted.total;
    if (finalTotal === null && !extracted.isAbsent) {
      const roundMax = getEffectiveSubjectMaxForRound(activeCls, activeRound, rowSubject?.id);
      if (ctx.defaultTotalMarks && ctx.defaultTotalMarks > 0) {
        finalTotal = ctx.defaultTotalMarks;
      } else if (roundMax && roundMax > 0) {
        finalTotal = roundMax;
      }
    } else if (finalTotal !== null && finalTotal > 0) {
      ctx.defaultTotalMarks = finalTotal;
      totalChanged = true;
    }

    // If we couldn't match ANY student (confidence < 50%), surface in Unmatched Audio Alert Box
    if (!isMatched) {
      unmatchedSegments.push({
        id: `unm_${stamp}_${idx}`,
        rawText: rawSegment,
        reason:
          activeStudents.length === 0
            ? 'No students loaded in the selected class yet'
            : !cleanedName && !rollNoHint
              ? 'Missing student name'
              : `No close match found for "${cleanedName || rawSegment}"`,
        detectedObtained: extracted.obtained,
        detectedTotal: finalTotal,
        detectedSubjectId: rowSubject?.id || null,
        detectedSubjectName: rowSubject?.name || '',
      });
      continue;
    }

    parsedRows.push({
      rowId: `vrow_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      rawText: rawSegment,
      spokenName: rollNoHint ? `Roll #${rollNoHint}` : cleanedName,
      studentId: topMatch.studentId,
      matchedName: topMatch.name,
      matchedRollNo: topMatch.rollNo,
      confidence: topMatch.score,
      candidates,
      subjectId: rowSubject?.id || null,
      subjectName: rowSubject?.name || '',
      obtainedMarks: extracted.isAbsent ? null : extracted.obtained,
      totalMarks: extracted.isAbsent ? finalTotal : finalTotal,
      isAbsent: extracted.isAbsent,
      status: 'ok',
      issues: [],
      warningMessage: '',
    });
  }

  // If the user spoke a trailing subject and early rows lacked one, backfill it
  if (trailingSubject) {
    for (const row of parsedRows) {
      if (!row.subjectId) {
        row.subjectId = trailingSubject.id;
        row.subjectName = trailingSubject.name;
      }
    }
  }

  const validatedRows = revalidateAllVoiceRows(parsedRows);
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    rows: validatedRows,
    unmatchedSegments,
    detectedContext: ctx,
    contextChanged: { classChanged, subjectChanged, totalChanged },
    parseTimeMs: Math.max(0.01, Number((t1 - t0).toFixed(2))),
  };
}
