import type { RoundConfig, StudentRoundData, SubjectConfig } from '../types/school';

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const SCRIPT_STYLE_BLOCK_RE = /<\s*(script|style|iframe|object|embed)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;
const HTML_TAG_RE = /<[^>]*>/g;
const DANGEROUS_SCHEME_RE = /\b(javascript|vbscript|data\s*:\s*text\/html|data\s*:\s*image\/svg\+xml)\s*:/gi;
const INLINE_HANDLER_RE = /\bon[a-z]{2,20}\s*=/gi;

/**
 * Strips script/style blocks, HTML tags, inline event handler tokens,
 * dangerous URI schemes, and control characters, then trims and caps length.
 */
export function sanitizeText(raw: unknown, maxLength = 120): string {
  if (raw === null || raw === undefined) return '';
  let str = String(raw);
  str = str.replace(CONTROL_CHARS_RE, '');
  str = str.replace(SCRIPT_STYLE_BLOCK_RE, '');
  str = str.replace(HTML_TAG_RE, '');
  str = str.replace(DANGEROUS_SCHEME_RE, '');
  str = str.replace(INLINE_HANDLER_RE, '');
  // Neutralize leftover angle brackets that could mimic markup fragments
  str = str.replace(/[<>]/g, '');
  str = str.trim();
  if (maxLength > 0 && str.length > maxLength) {
    str = str.slice(0, maxLength).trim();
  }
  return str;
}

/**
 * Validates and sanitizes an email address (lowercase, trimmed, length-capped).
 */
export function sanitizeEmail(raw: unknown, maxLength = 120): string {
  const cleaned = sanitizeText(raw, maxLength).toLowerCase().replace(/\s+/g, '');
  return cleaned.slice(0, maxLength);
}

/**
 * Validates an image URL or data URL for school logos.
 * Allows only empty string, relative /assets/ paths, https:// URLs, or raster base64 data URLs.
 * Blocks javascript:, vbscript:, data:text/html, and data:image/svg+xml.
 */
export function sanitizeLogoUrl(raw: unknown, maxLength = 80000): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > maxLength) return '';

  const isSafeRelative = trimmed.startsWith('/assets/') && !trimmed.includes('..');
  const isSafeHttps = /^https:\/\/[^\s<>"']+$/i.test(trimmed);
  const isSafeDataImage = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed);

  if (isSafeRelative || isSafeHttps || isSafeDataImage) {
    return trimmed;
  }
  return '';
}

/**
 * Sanitizes a numeric score/mark value into a finite number inside [min, max].
 */
export function sanitizeNumber(
  raw: unknown,
  min: number,
  max: number,
  fallback = 0
): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  if (num < min) return min;
  if (num > max) return max;
  return Math.round(num * 100) / 100;
}

/**
 * Sanitizes an integer value into [min, max].
 */
export function sanitizeInt(
  raw: unknown,
  min: number,
  max: number,
  fallback = 0
): number {
  const num = Math.floor(Number(raw));
  if (!Number.isFinite(num)) return fallback;
  if (num < min) return min;
  if (num > max) return max;
  return num;
}

/**
 * Sanitizes a marks map (subjectId -> obtained marks), capping keys and numeric bounds.
 */
export function sanitizeMarksMap(
  raw: unknown,
  maxEntries = 15,
  maxMarksLimit = 1000
): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= maxEntries) break;
    const safeKey = k.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
    if (!safeKey) continue;
    out[safeKey] = sanitizeNumber(v, 0, maxMarksLimit, 0);
    count += 1;
  }
  return out;
}

/**
 * Sanitizes a string ID array (e.g., absentSubjects or assignedClassIds).
 */
export function sanitizeIdArray(raw: unknown, maxItems = 15, maxLen = 64): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (out.length >= maxItems) break;
    const clean = String(item ?? '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, maxLen);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

/**
 * Sanitizes class subject configurations.
 */
export function sanitizeSubjects(raw: unknown, maxSubjects = 15): SubjectConfig[] {
  if (!Array.isArray(raw)) return [];
  const out: SubjectConfig[] = [];
  const usedIds = new Set<string>();
  for (const item of raw) {
    if (out.length >= maxSubjects) break;
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<SubjectConfig>;
    const name = sanitizeText(obj.name, 60);
    if (!name) continue;
    let id =
      String(obj.id || '')
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 60) || `sub_${out.length + 1}`;
    while (usedIds.has(id)) {
      id = `${id.slice(0, 54)}_${out.length + 1}`;
    }
    usedIds.add(id);
    const maxMarks = sanitizeInt(obj.maxMarks, 1, 1000, 100);
    const passMarks = sanitizeInt(obj.passMarks, 0, maxMarks, Math.ceil(maxMarks * 0.33));
    out.push({ id, name, maxMarks, passMarks });
  }
  return out;
}

/**
 * Sanitizes class assessment rounds.
 */
export function sanitizeRounds(raw: unknown, maxRounds = 12): RoundConfig[] {
  if (!Array.isArray(raw)) return [];
  const out: RoundConfig[] = [];
  const usedIds = new Set<string>();
  for (const item of raw) {
    if (out.length >= maxRounds) break;
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<RoundConfig>;
    let id =
      String(obj.id || '')
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 40) || `round_${out.length + 1}`;
    while (usedIds.has(id)) {
      id = `${id.slice(0, 34)}_${out.length + 1}`;
    }
    usedIds.add(id);
    const label = sanitizeText(obj.label, 40) || `Round ${out.length + 1}`;
    const month = sanitizeText(obj.month, 30);
    const cleanRound: RoundConfig = { id, label, month };
    if (obj.subjectMaxMarks && typeof obj.subjectMaxMarks === 'object') {
      const overrides: Record<string, number> = {};
      let c = 0;
      for (const [subId, maxVal] of Object.entries(obj.subjectMaxMarks)) {
        if (c >= 15) break;
        const safeSubId = subId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
        if (!safeSubId) continue;
        overrides[safeSubId] = sanitizeInt(maxVal, 0, 1000, 0);
        c += 1;
      }
      cleanRound.subjectMaxMarks = overrides;
    }
    out.push(cleanRound);
  }
  return out;
}

/**
 * Sanitizes a student's roundData map.
 */
export function sanitizeRoundData(
  raw: unknown,
  maxRounds = 12
): Record<string, StudentRoundData> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, StudentRoundData> = {};
  let count = 0;
  for (const [roundId, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= maxRounds) break;
    if (!entry || typeof entry !== 'object') continue;
    const safeRoundId = roundId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
    if (!safeRoundId) continue;
    const r = entry as Partial<StudentRoundData>;
    out[safeRoundId] = {
      marks: sanitizeMarksMap(r.marks, 15, 1000),
      absentSubjects: sanitizeIdArray(r.absentSubjects, 15, 60),
      isOverallAbsent: Boolean(r.isOverallAbsent),
      totalDays: sanitizeInt(r.totalDays, 0, 366, 0),
      presentDays: sanitizeInt(r.presentDays, 0, 366, 0),
      lateDays: sanitizeInt(r.lateDays, 0, 366, 0),
      remarks: sanitizeText(r.remarks, 300),
    };
    count += 1;
  }
  return count > 0 ? out : undefined;
}
