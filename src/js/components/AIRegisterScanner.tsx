import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  ImageOff,
  Layers,
  Loader2,
  Lock,
  Plus,
  RotateCw,
  Save,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  WifiOff,
  X,
  Zap,
} from './Icons';
import { Fragment, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { DEFAULT_ACADEMY_SUBJECTS, auth, isWebsiteOwnerEmail } from '../firebase';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { consumeDailyAiScan } from '../services/schoolService';
import type {
  RoundConfig,
  SchoolClass,
  SchoolConfig,
  StaffUser,
  StudentRecord,
  StudentRoundData,
  SubjectConfig,
} from '../types/school';
import { calculateGrade, getClassRounds } from '../utils/calculations';
import {
  getEffectiveDailyScanLimit,
  getEffectivePlan,
  getScansRemainingToday,
  getScansUsedToday,
  hasCustomScanOverride,
} from '../utils/plans';
import {
  sanitizeNumber,
  sanitizeText,
  type ValidatedScanApiResponse,
} from '../utils/sanitize';

interface AIRegisterScannerProps {
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  isPrincipal: boolean;
  staffUser?: StaffUser | null;
  onScanUsageUpdated?: (aiScanDate: string, aiScansUsedToday: number) => void;
  onBackToDashboard: () => void;
  onCreateClass: (
    cls: Omit<SchoolClass, 'id' | 'classKey' | 'createdAt' | 'updatedAt'>
  ) => Promise<SchoolClass>;
  onUpdateClassMeta: (
    classId: string,
    updates: Partial<Pick<SchoolClass, 'subjects' | 'rounds'>>
  ) => Promise<void>;
  onSaveScannedBatch: (
    classId: string,
    roundLabel: string,
    items: Array<{
      existingId?: string;
      student: Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>;
    }>
  ) => Promise<void>;
  onRefreshClassStudents?: (classId: string) => Promise<StudentRecord[]>;
  onRedirectToSaved: (classId: string) => void;
}

const PRESET_CLASSES_1_TO_BS: Array<{ name: string; label: string; isBS?: boolean }> = [
  { name: '1st', label: 'Class 1st (ONE)' },
  { name: '2nd', label: 'Class 2nd (TWO)' },
  { name: '3rd', label: 'Class 3rd (THREE)' },
  { name: '4th', label: 'Class 4th (FOUR)' },
  { name: '5th', label: 'Class 5th' },
  { name: '6th', label: 'Class 6th' },
  { name: '7th', label: 'Class 7th' },
  { name: '8th', label: 'Class 8th' },
  { name: '9th', label: 'Class 9th' },
  { name: '10th', label: 'Class 10th' },
  { name: '11th', label: 'Class 11th (INTER-I)' },
  { name: '12th', label: 'Class 12th (INTER-II)' },
  { name: 'BS-1', label: 'BS Semester 1 / Year 1', isBS: true },
  { name: 'BS-2', label: 'BS Semester 2 / Year 2', isBS: true },
  { name: 'BS-3', label: 'BS Semester 3 / Year 3', isBS: true },
  { name: 'BS-4', label: 'BS Semester 4 / Year 4', isBS: true },
  { name: 'BS', label: 'BS (General)', isBS: true },
];

const DEFAULT_BS_SUBJECTS: SubjectConfig[] = [
  { id: 'english', name: 'English', maxMarks: 100, passMarks: 40 },
  { id: 'islamiat_ethics', name: 'Islamiat / Ethics', maxMarks: 100, passMarks: 40 },
  { id: 'pak_study', name: 'Pak Studies', maxMarks: 100, passMarks: 40 },
  { id: 'mathematics', name: 'Mathematics', maxMarks: 100, passMarks: 40 },
  { id: 'computer', name: 'Computer / IT', maxMarks: 100, passMarks: 40 },
  { id: 'major_1', name: 'Major Subject 1', maxMarks: 100, passMarks: 40 },
  { id: 'major_2', name: 'Major Subject 2', maxMarks: 100, passMarks: 40 },
];

function normalizeClassKey(name: string): string {
  const n = name.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (n === '1st' || n === '1' || n === 'one' || n === 'class1') return '1st';
  if (n === '2nd' || n === '2' || n === 'two' || n === 'class2') return '2nd';
  if (n === '3rd' || n === '3' || n === 'three' || n === 'class3') return '3rd';
  if (n === '4th' || n === '4' || n === 'four' || n === 'class4') return '4th';
  if (n === '5th' || n === '5' || n === 'five' || n === 'class5') return '5th';
  if (n === '6th' || n === '6' || n === 'six' || n === 'class6') return '6th';
  if (n === '7th' || n === '7' || n === 'seven' || n === 'class7') return '7th';
  if (n === '8th' || n === '8' || n === 'eight' || n === 'class8') return '8th';
  if (n === '9th' || n === '9' || n === 'nine' || n === 'class9') return '9th';
  if (n === '10th' || n === '10' || n === 'ten' || n === 'class10') return '10th';
  if (n === '11th' || n === '11' || n === 'interi' || n === 'inter1' || n === 'firstyear') return '11th';
  if (n === '12th' || n === '12' || n === 'interii' || n === 'inter2' || n === 'secondyear') return '12th';
  if (n === 'bs1' || n === 'bsi' || n === 'bssemester1' || n === 'bsyear1') return 'bs1';
  if (n === 'bs2' || n === 'bsii' || n === 'bssemester2' || n === 'bsyear2') return 'bs2';
  if (n === 'bs3' || n === 'bsiii' || n === 'bssemester3' || n === 'bsyear3') return 'bs3';
  if (n === 'bs4' || n === 'bsiv' || n === 'bssemester4' || n === 'bsyear4') return 'bs4';
  return n;
}

function normalizeRollKey(raw: string): string {
  const cleaned = String(raw || '').trim().toLowerCase().replace(/\s+/g, '');
  if (!cleaned) return '';
  if (/^\d+$/.test(cleaned)) {
    const stripped = cleaned.replace(/^0+/, '');
    return stripped || '0';
  }
  return cleaned;
}

function normalizeNameKey(raw: string): string {
  return String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeSubjectKey(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

interface StudentMatchResult {
  student: StudentRecord;
  matchedBy: 'roll' | 'name';
}

function buildStudentMatcher(students: StudentRecord[]) {
  const byRoll = new Map<string, StudentRecord[]>();
  const byName = new Map<string, StudentRecord[]>();

  for (const stu of students) {
    const rk = normalizeRollKey(stu.rollNo);
    if (rk) {
      const list = byRoll.get(rk);
      if (list) list.push(stu);
      else byRoll.set(rk, [stu]);
    }
    const nk = normalizeNameKey(stu.name);
    if (nk) {
      const list = byName.get(nk);
      if (list) list.push(stu);
      else byName.set(nk, [stu]);
    }
  }

  return (rollNo: string, name: string): StudentMatchResult | null => {
    const rk = normalizeRollKey(rollNo);
    const nk = normalizeNameKey(name);

    if (rk) {
      const rollMatches = byRoll.get(rk);
      if (rollMatches && rollMatches.length === 1) {
        return { student: rollMatches[0], matchedBy: 'roll' };
      }
      if (rollMatches && rollMatches.length > 1) {
        if (nk) {
          const nameDisambig = rollMatches.find((s) => normalizeNameKey(s.name) === nk);
          if (nameDisambig) return { student: nameDisambig, matchedBy: 'roll' };
        }
        return { student: rollMatches[0], matchedBy: 'roll' };
      }
    }

    // Secondary check: match by studentName only if uniquely matched in class
    if (nk) {
      const nameMatches = byName.get(nk);
      if (nameMatches && nameMatches.length === 1) {
        return { student: nameMatches[0], matchedBy: 'name' };
      }
    }

    return null;
  };
}

function getExistingRoundSnapshot(
  existing: StudentRecord | undefined,
  targetRoundId: string,
  firstRoundId: string
): StudentRoundData | undefined {
  if (!existing) return undefined;
  if (existing.roundData && existing.roundData[targetRoundId]) {
    return existing.roundData[targetRoundId];
  }
  // Backward compatibility when roundData is compacted for single-round classes
  if (targetRoundId === firstRoundId) {
    return {
      marks: { ...(existing.marks || {}) },
      absentSubjects: [...(existing.absentSubjects || [])],
      isOverallAbsent: Boolean(existing.isOverallAbsent),
      totalDays: Number(existing.totalDays) || 0,
      presentDays: Number(existing.presentDays) || 0,
      lateDays: Number(existing.lateDays) || 0,
      remarks: existing.remarks || '',
    };
  }
  return undefined;
}

function mergeClassSubjects(
  existingSubjects: SubjectConfig[],
  scannedSubjects: SubjectConfig[],
  passingPct: number,
  updateExistingMax: boolean
): { mergedSubjects: SubjectConfig[]; idRemap: Record<string, string> } {
  const merged = existingSubjects.map((s) => ({ ...s }));
  const idRemap: Record<string, string> = {};

  for (const sc of scannedSubjects) {
    const scNorm = normalizeSubjectKey(sc.name);
    const matchIdx = merged.findIndex(
      (ex) => ex.id === sc.id || (scNorm && normalizeSubjectKey(ex.name) === scNorm)
    );
    if (matchIdx !== -1) {
      const ex = merged[matchIdx];
      idRemap[sc.id] = ex.id;
      if (updateExistingMax && sc.maxMarks > 0) {
        const nextMax = Math.max(1, Math.round(sc.maxMarks));
        merged[matchIdx] = {
          ...ex,
          maxMarks: nextMax,
          passMarks: Math.ceil((nextMax * passingPct) / 100),
        };
      }
    } else if (merged.length < 15) {
      const usedIds = new Set(merged.map((m) => m.id));
      let nextId = sc.id;
      if (usedIds.has(nextId)) {
        nextId = makeSubjectSlugId(sc.name, usedIds);
      }
      const nextMax = Math.max(1, Math.round(sc.maxMarks || 100));
      merged.push({
        id: nextId,
        name: sc.name,
        maxMarks: nextMax,
        passMarks: Math.ceil((nextMax * passingPct) / 100),
      });
      idRemap[sc.id] = nextId;
    } else {
      idRemap[sc.id] = sc.id;
    }
  }

  return { mergedSubjects: merged, idRemap };
}

interface RowMergePreview {
  existing: StudentRecord | null;
  matchedBy: 'roll' | 'name' | null;
  addingSubjects: string[];
  updatingSubjects: string[];
  keptSubjects: Array<{ id: string; name: string; obtained: number; maxMarks: number; isAbsent: boolean }>;
  mergedObtained: number;
  mergedMax: number;
  mergedPct: number;
  mergedGrade: string;
}

interface SavedBatchSummary {
  classId: string;
  className: string;
  roundLabel: string;
  totalSaved: number;
  newCount: number;
  updatedCount: number;
  subjectNames: string[];
  addedSubjectNames: string[];
  savedAt: string;
}

interface DetectedRoundClient {
  roundKey: string;
  label: string;
  month: string;
  subjectMaxMarks: Record<string, number>; // keyed by subject.id
}

interface EditableRoundEntry {
  marks: Record<string, number>; // keyed by subject.id
  absentSubjectIds: string[];
  attendance: string;
}

interface EditableScanRow {
  rowKey: string;
  rollNo: string;
  name: string;
  fatherName: string;
  remarks: string;
  needsReview?: boolean;
  reviewReason?: string;
  rounds: Record<string, EditableRoundEntry>; // keyed by detectedRound.roundKey
}

const ROUND_GROUP_STYLES = [
  { header: 'rs-bg-emerald-100-90 rs-text-emerald-950 rs-border-emerald-300', sub: 'rs-bg-emerald-50-80 rs-text-emerald-900', cell: 'rs-bg-emerald-50-25', pill: 'rs-bg-emerald-600 rs-text-white', badge: 'rs-bg-emerald-50 rs-border-emerald-200 rs-text-emerald-900' },
  { header: 'rs-bg-blue-100-90 rs-text-blue-950 rs-border-blue-300', sub: 'rs-bg-blue-50-80 rs-text-blue-900', cell: 'rs-bg-blue-50-25', pill: 'rs-bg-blue-600 rs-text-white', badge: 'rs-bg-blue-50 rs-border-blue-200 rs-text-blue-900' },
  { header: 'rs-bg-violet-100-90 rs-text-violet-950 rs-border-violet-300', sub: 'rs-bg-violet-50-80 rs-text-violet-900', cell: 'rs-bg-violet-50-25', pill: 'rs-bg-violet-600 rs-text-white', badge: 'rs-bg-violet-50 rs-border-violet-200 rs-text-violet-900' },
  { header: 'rs-bg-amber-100-90 rs-text-amber-950 rs-border-amber-300', sub: 'rs-bg-amber-50-80 rs-text-amber-900', cell: 'rs-bg-amber-50-25', pill: 'rs-bg-amber-600 rs-text-white', badge: 'rs-bg-amber-50 rs-border-amber-200 rs-text-amber-900' },
  { header: 'rs-bg-rose-100-90 rs-text-rose-950 rs-border-rose-300', sub: 'rs-bg-rose-50-80 rs-text-rose-900', cell: 'rs-bg-rose-50-25', pill: 'rs-bg-rose-600 rs-text-white', badge: 'rs-bg-rose-50 rs-border-rose-200 rs-text-rose-900' },
  { header: 'rs-bg-cyan-100-90 rs-text-cyan-950 rs-border-cyan-300', sub: 'rs-bg-cyan-50-80 rs-text-cyan-900', cell: 'rs-bg-cyan-50-25', pill: 'rs-bg-cyan-600 rs-text-white', badge: 'rs-bg-cyan-50 rs-border-cyan-200 rs-text-cyan-900' },
];

const EMPTY_ROUND_ENTRY: EditableRoundEntry = { marks: {}, absentSubjectIds: [], attendance: '' };

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function parseAttendanceString(
  raw: string,
  fallbackTotal = 0
): { totalDays: number; presentDays: number } {
  const clean = raw.trim();
  if (!clean) return { totalDays: fallbackTotal, presentDays: 0 };
  const slashMatch = clean.match(/(\d+)\s*[/\\]\s*(\d+)/);
  if (slashMatch) {
    const a = Number(slashMatch[1]) || 0;
    const b = Number(slashMatch[2]) || 0;
    if (b >= a) return { presentDays: a, totalDays: b };
    return { presentDays: b, totalDays: a };
  }
  const numMatch = clean.match(/\d+/);
  if (numMatch) {
    const p = Number(numMatch[0]) || 0;
    return { presentDays: p, totalDays: Math.max(fallbackTotal, p) };
  }
  return { totalDays: fallbackTotal, presentDays: 0 };
}

async function compressImageForScan(file: File): Promise<{
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeKb: number;
}> {
  const prefersWebp = file.type === 'image/webp';
  const outputMime: 'image/jpeg' | 'image/png' | 'image/webp' = prefersWebp
    ? 'image/webp'
    : 'image/jpeg';

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Image file read nahi ho saki.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        // 1440px max side keeps handwritten marks sharp while dramatically shrinking upload size on slow networks
        const drawScaled = (maxDim: number) => {
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) return null;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          return canvas;
        };

        const attemptEncode = (
          canvas: HTMLCanvasElement,
          mime: 'image/jpeg' | 'image/png' | 'image/webp',
          q: number
        ) => {
          const url = canvas.toDataURL(mime, q);
          const b64 = url.split(',')[1] || '';
          const bytes = Math.floor((b64.length * 3) / 4);
          return {
            dataUrl: url,
            base64: b64,
            mimeType: mime,
            bytes,
            sizeKb: Math.round(bytes / 1024),
          };
        };

        const primaryCanvas = drawScaled(1440);
        if (!primaryCanvas) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }

        // Target <= 1.2 MB raw so base64 upload finishes fast even on slow connections and stays well under Vercel's 4.5 MB limit
        const targetBytes = 1.2 * 1024 * 1024;
        let encoded = attemptEncode(primaryCanvas, outputMime, 0.8);
        if (encoded.bytes > targetBytes) {
          for (const q of [0.72, 0.62, 0.52]) {
            encoded = attemptEncode(primaryCanvas, 'image/jpeg', q);
            if (encoded.bytes <= targetBytes) break;
          }
        }
        // If still over target (dense noisy scan), downscale once more to 1150px
        if (encoded.bytes > targetBytes) {
          const fallbackCanvas = drawScaled(1150);
          if (fallbackCanvas) {
            for (const q of [0.72, 0.62, 0.5]) {
              encoded = attemptEncode(fallbackCanvas, 'image/jpeg', q);
              if (encoded.bytes <= targetBytes) break;
            }
          }
        }
        if (encoded.bytes > 3 * 1024 * 1024) {
          reject(new Error('Image 3 MB limit se bari hai. Chhoti ya crop ki hui photo upload karein.'));
          return;
        }
        resolve({
          dataUrl: encoded.dataUrl,
          base64: encoded.base64,
          mimeType: encoded.mimeType,
          sizeKb: encoded.sizeKb,
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

async function rotateDataUrl90(
  dataUrl: string,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp'
): Promise<{
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeKb: number;
}> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('Image rotate nahi ho saki.'));
    img.onload = () => {
      const maxDim = 1440;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const drawW = Math.max(1, Math.round(img.width * scale));
      const drawH = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = drawH;
      canvas.height = drawW;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable.'));
        return;
      }
      if (mimeType === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      const nextUrl = canvas.toDataURL(mimeType, mimeType === 'image/png' ? undefined : 0.8);
      const base64 = nextUrl.split(',')[1] || '';
      const sizeKb = Math.round((base64.length * 3) / 4 / 1024);
      resolve({ dataUrl: nextUrl, base64, mimeType, sizeKb });
    };
    img.src = dataUrl;
  });
}

function makeSubjectSlugId(name: string, usedIds: Set<string>): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 36) || 'subject';
  let candidate = base;
  let counter = 2;
  while (usedIds.has(candidate)) {
    candidate = `${base}_${counter}`;
    counter += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

function makeRoundId(label: string, usedIds: Set<string>): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  let candidate = slug || `round_${usedIds.size + 1}`;
  let counter = 2;
  while (usedIds.has(candidate)) {
    candidate = `${slug || 'round'}_${counter}`;
    counter += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

function autoMapDetectedRounds(
  detected: DetectedRoundClient[],
  existingRounds: RoundConfig[],
  selectedRoundId: string
): Record<string, string> {
  const mapping: Record<string, string> = {};
  if (detected.length === 0) return mapping;

  // If teacher explicitly targeted a single round and photo has 1 round, map directly
  if (selectedRoundId !== 'auto_all' && detected.length === 1) {
    mapping[detected[0].roundKey] =
      selectedRoundId === 'general' ? existingRounds[0]?.id || '__new__' : selectedRoundId;
    return mapping;
  }

  const usedExistingIds = new Set<string>();
  const remaining: DetectedRoundClient[] = [];

  // Pass 1: exact ID match
  for (const dr of detected) {
    const byId = existingRounds.find(
      (er) => !usedExistingIds.has(er.id) && er.id.toLowerCase() === dr.roundKey.toLowerCase()
    );
    if (byId) {
      mapping[dr.roundKey] = byId.id;
      usedExistingIds.add(byId.id);
    } else {
      remaining.push(dr);
    }
  }

  // Pass 2: label or month match
  const stillRemaining: DetectedRoundClient[] = [];
  for (const dr of remaining) {
    const drLabel = dr.label.trim().toLowerCase();
    const drMonth = dr.month.trim().toLowerCase();
    const byLabelOrMonth = existingRounds.find((er) => {
      if (usedExistingIds.has(er.id)) return false;
      const el = er.label.trim().toLowerCase();
      const em = er.month.trim().toLowerCase();
      if (drLabel && el && (el === drLabel || drLabel.includes(el) || el.includes(drLabel))) {
        return true;
      }
      if (drMonth && em && (em === drMonth || drMonth.includes(em) || em.includes(drMonth))) {
        return true;
      }
      return false;
    });
    if (byLabelOrMonth) {
      mapping[dr.roundKey] = byLabelOrMonth.id;
      usedExistingIds.add(byLabelOrMonth.id);
    } else {
      stillRemaining.push(dr);
    }
  }

  // Pass 3: positional match against remaining unused class rounds, else '__new__'
  for (const dr of stillRemaining) {
    const nextUnused = existingRounds.find((er) => !usedExistingIds.has(er.id));
    if (nextUnused) {
      mapping[dr.roundKey] = nextUnused.id;
      usedExistingIds.add(nextUnused.id);
    } else {
      mapping[dr.roundKey] = '__new__';
    }
  }

  return mapping;
}

export function AIRegisterScanner({
  schoolConfig,
  classes,
  studentsByClass,
  isPrincipal,
  staffUser,
  onScanUsageUpdated,
  onBackToDashboard,
  onCreateClass,
  onUpdateClassMeta,
  onSaveScannedBatch,
  onRefreshClassStudents,
  onRedirectToSaved,
}: AIRegisterScannerProps) {
  const isOnline = useOnlineStatus();
  const isOwnerUser = isWebsiteOwnerEmail(staffUser?.email);
  const currentPlan = getEffectivePlan(staffUser);
  const dailyScanLimit = getEffectiveDailyScanLimit(staffUser);
  const scansUsedToday = getScansUsedToday(staffUser);
  const scansRemainingToday = getScansRemainingToday(staffUser);
  const isCustomLimitActive = hasCustomScanOverride(staffUser);
  const isDailyLimitReached = Boolean(staffUser && !isOwnerUser && scansRemainingToday <= 0);
  // Build unified class selector: all existing classes + missing 1st-to-BS presets (Principal)
  const targetOptions = useMemo(() => {
    const existingByNorm = new Map<string, SchoolClass>();
    for (const cls of classes) {
      existingByNorm.set(normalizeClassKey(cls.name), cls);
    }

    const opts: Array<{
      value: string;
      label: string;
      isPreset: boolean;
      presetName?: string;
      isBS?: boolean;
      existingClass?: SchoolClass;
    }> = [];

    const usedClassIds = new Set<string>();

    // First include 1st through BS in clean order
    for (const preset of PRESET_CLASSES_1_TO_BS) {
      const norm = normalizeClassKey(preset.name);
      const match = existingByNorm.get(norm);
      if (match) {
        usedClassIds.add(match.id);
        const locked = !isPrincipal && (schoolConfig.globalResultsLocked || match.resultsLocked);
        opts.push({
          value: match.id,
          label: `Class ${match.name}${match.section ? ` (${match.section})` : ''} — ${match.subjects.length} subjects${locked ? ' (Locked)' : ''}`,
          isPreset: false,
          existingClass: match,
        });
      } else if (isPrincipal) {
        opts.push({
          value: `preset:${preset.name}`,
          label: `${preset.label} — Ready (Auto-create on save)`,
          isPreset: true,
          presetName: preset.name,
          isBS: preset.isBS,
        });
      }
    }

    // Append any extra custom classes (Playgroup, Nursery, Prep, section splits, etc.)
    for (const cls of classes) {
      if (usedClassIds.has(cls.id)) continue;
      const locked = !isPrincipal && (schoolConfig.globalResultsLocked || cls.resultsLocked);
      opts.push({
        value: cls.id,
        label: `Class ${cls.name}${cls.section ? ` (${cls.section})` : ''} — ${cls.subjects.length} subjects${locked ? ' (Locked)' : ''}`,
        isPreset: false,
        existingClass: cls,
      });
    }

    return opts;
  }, [classes, isPrincipal, schoolConfig.globalResultsLocked]);

  const [selectedOptionValue, setSelectedOptionValue] = useState<string>(
    () => classes[0]?.id || (isPrincipal ? 'preset:1st' : '')
  );

  useEffect(() => {
    if (targetOptions.length === 0) return;
    if (!targetOptions.some((o) => o.value === selectedOptionValue)) {
      setSelectedOptionValue(classes[0]?.id || targetOptions[0].value);
    }
  }, [classes, selectedOptionValue, targetOptions]);

  const selectedOption = useMemo(
    () => targetOptions.find((o) => o.value === selectedOptionValue) || targetOptions[0] || null,
    [selectedOptionValue, targetOptions]
  );

  const selectedExistingClass = selectedOption?.existingClass || null;
  const isPresetSelected = Boolean(selectedOption?.isPreset);

  // Local editable subjects list for uncreated preset classes
  const [presetSubjects, setPresetSubjects] = useState<SubjectConfig[]>(() =>
    DEFAULT_ACADEMY_SUBJECTS.map((s) => ({ ...s }))
  );

  useEffect(() => {
    if (!selectedOption?.isPreset) return;
    const defaults = selectedOption.isBS ? DEFAULT_BS_SUBJECTS : DEFAULT_ACADEMY_SUBJECTS;
    setPresetSubjects(defaults.map((s) => ({ ...s })));
  }, [selectedOption?.isBS, selectedOption?.isPreset, selectedOption?.value]);

  const rounds = useMemo(
    () =>
      selectedExistingClass
        ? getClassRounds(selectedExistingClass)
        : [{ id: 'round_1', label: 'Round 1', month: 'July' }],
    [selectedExistingClass]
  );
  // 'auto_all' detects all rounds on the page separately; 'general' targets main+Round 1; or a specific roundId
  const [selectedRoundId, setSelectedRoundId] = useState<string>('auto_all');

  useEffect(() => {
    if (
      selectedRoundId !== 'auto_all' &&
      selectedRoundId !== 'general' &&
      !rounds.some((r) => r.id === selectedRoundId)
    ) {
      setSelectedRoundId('auto_all');
    }
  }, [rounds, selectedRoundId]);

  const activeRoundObj = useMemo(() => {
    if (selectedRoundId === 'auto_all' || selectedRoundId === 'general') return rounds[0] || null;
    return rounds.find((r) => r.id === selectedRoundId) || rounds[0] || null;
  }, [rounds, selectedRoundId]);

  const baseSubjects: SubjectConfig[] = selectedExistingClass
    ? selectedExistingClass.subjects
    : isPresetSelected
      ? presetSubjects
      : [];

  const effectiveSubjects = useMemo(() => {
    return baseSubjects.map((sub) => {
      const overrideMax = activeRoundObj?.subjectMaxMarks?.[sub.id];
      const maxMarks =
        overrideMax !== undefined && Number.isFinite(Number(overrideMax))
          ? Math.max(0, Number(overrideMax))
          : Math.max(1, Number(sub.maxMarks) || 100);
      return { ...sub, maxMarks };
    });
  }, [activeRoundObj, baseSubjects]);

  const totalSubjectsMarks = useMemo(
    () => effectiveSubjects.reduce((sum, s) => sum + s.maxMarks, 0),
    [effectiveSubjects]
  );

  // Quick Add Subject inside Method 2
  const [showAddSub, setShowAddSub] = useState(false);
  const [newSubName, setNewSubName] = useState('');
  const [newSubMax, setNewSubMax] = useState(100);
  const [updatingSubjects, setUpdatingSubjects] = useState(false);

  const isLockedForUser = Boolean(
    selectedExistingClass &&
      !isPrincipal &&
      (schoolConfig.globalResultsLocked || selectedExistingClass.resultsLocked)
  );

  const selectedClassDisplayName = selectedExistingClass
    ? `${selectedExistingClass.name}${selectedExistingClass.section ? ` (${selectedExistingClass.section})` : ''}`
    : selectedOption?.presetName || 'Class';

  const handleAddSubject = async () => {
    const cleanName = newSubName.trim().slice(0, 60);
    if (!cleanName || baseSubjects.length >= 15) return;
    const maxMarks = Math.max(1, Math.min(1000, Number(newSubMax) || 100));
    const passingPct = selectedExistingClass?.passingPercentage || schoolConfig.passingPercentage || 33;
    const newSub: SubjectConfig = {
      id: `${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString(36).slice(-3)}`,
      name: cleanName,
      maxMarks,
      passMarks: Math.ceil((maxMarks * passingPct) / 100),
    };
    const nextSubjects = [...baseSubjects, newSub];

    if (selectedExistingClass) {
      setUpdatingSubjects(true);
      try {
        await onUpdateClassMeta(selectedExistingClass.id, { subjects: nextSubjects });
      } finally {
        setUpdatingSubjects(false);
      }
    } else {
      setPresetSubjects(nextSubjects);
    }
    setNewSubName('');
    setNewSubMax(100);
    setShowAddSub(false);
  };

  const handleRemoveSubject = async (subId: string) => {
    if (baseSubjects.length <= 1) return;
    const nextSubjects = baseSubjects.filter((s) => s.id !== subId);
    if (selectedExistingClass) {
      setUpdatingSubjects(true);
      try {
        await onUpdateClassMeta(selectedExistingClass.id, { subjects: nextSubjects });
      } finally {
        setUpdatingSubjects(false);
      }
    } else {
      setPresetSubjects(nextSubjects);
    }
  };

  // Image Upload State
  const [isDragging, setIsDragging] = useState(false);
  const [imagePreview, setImagePreview] = useState<{
    name: string;
    dataUrl: string;
    base64: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    sizeKb: number;
  } | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const uploadSectionRef = useRef<HTMLDivElement | null>(null);
  const scanInFlightRef = useRef(false);
  const saveInFlightRef = useRef(false);

  // Extraction & Preview State
  const [scanning, setScanning] = useState(false);
  const [scanElapsedSec, setScanElapsedSec] = useState(0);
  const [rotating, setRotating] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [isInvalidSheetError, setIsInvalidSheetError] = useState(false);
  const [rows, setRows] = useState<EditableScanRow[]>([]);
  const [scanSubjects, setScanSubjects] = useState<SubjectConfig[] | null>(null);
  const [detectedRounds, setDetectedRounds] = useState<DetectedRoundClient[]>([]);
  const [roundMappings, setRoundMappings] = useState<Record<string, string>>({});
  const [activePreviewTab, setActivePreviewTab] = useState<string>('');
  const [detectedSheetType, setDetectedSheetType] = useState<
    'class_register' | 'single_student_card' | null
  >(null);
  const [auditChecks, setAuditChecks] = useState<string[]>([]);
  const [uncertainCells, setUncertainCells] = useState<string[]>([]);
  const [scanMeta, setScanMeta] = useState<{
    durationMs: number;
    checkedRowTotals: number;
    matchedRowTotals: number;
  } | null>(null);
  const [syncPhotoSubjects, setSyncPhotoSubjects] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedSummary, setSavedSummary] = useState<SavedBatchSummary | null>(null);

  useEffect(() => {
    if (!scanning) {
      setScanElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(() => {
      setScanElapsedSec(Math.round((Date.now() - start) / 100) / 10);
    }, 100);
    return () => window.clearInterval(timer);
  }, [scanning]);

  const resetScanState = (clearRows = false) => {
    if (clearRows) setRows([]);
    setScanSubjects(null);
    setDetectedRounds([]);
    setRoundMappings({});
    setActivePreviewTab('');
    setDetectedSheetType(null);
    setAuditChecks([]);
    setUncertainCells([]);
    setScanMeta(null);
  };

  const activeTableSubjects = useMemo(
    () => (scanSubjects && scanSubjects.length > 0 ? scanSubjects : effectiveSubjects),
    [effectiveSubjects, scanSubjects]
  );

  const activeDetectedRound = useMemo(() => {
    if (detectedRounds.length === 0) return null;
    return detectedRounds.find((dr) => dr.roundKey === activePreviewTab) || detectedRounds[0];
  }, [activePreviewTab, detectedRounds]);

  const getRoundMaxMarks = (roundKey: string, sub: SubjectConfig): number => {
    const dr = detectedRounds.find((r) => r.roundKey === roundKey);
    const val = dr?.subjectMaxMarks?.[sub.id];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) return val;
    return sub.maxMarks;
  };

  const getRoundTotalMax = (roundKey: string): number =>
    activeTableSubjects.reduce((sum, s) => sum + getRoundMaxMarks(roundKey, s), 0);

  const activeTotalMarks = useMemo(
    () => activeTableSubjects.reduce((sum, s) => sum + s.maxMarks, 0),
    [activeTableSubjects]
  );

  const existingStudentsList = useMemo(
    () => (selectedExistingClass ? studentsByClass[selectedExistingClass.id] || [] : []),
    [selectedExistingClass, studentsByClass]
  );

  const matchExistingStudent = useMemo(
    () => buildStudentMatcher(existingStudentsList),
    [existingStudentsList]
  );

  const previewMergeContext = useMemo(() => {
    const passingPct =
      selectedExistingClass?.passingPercentage ||
      (selectedOption?.isBS ? 40 : schoolConfig.passingPercentage || 33);
    const firstRoundId = rounds[0]?.id || 'round_1';
    const focusDetected = activeDetectedRound || detectedRounds[0] || null;
    const focusKey = focusDetected?.roundKey || firstRoundId;
    const mappedTarget = focusDetected ? roundMappings[focusDetected.roundKey] : undefined;
    const targetRoundId =
      mappedTarget && mappedTarget !== '__skip__' && mappedTarget !== '__new__'
        ? mappedTarget
        : firstRoundId;
    const isNewRoundTarget = mappedTarget === '__new__';

    const existingClassSubjects = selectedExistingClass ? selectedExistingClass.subjects : [];
    const { mergedSubjects, idRemap } = mergeClassSubjects(
      existingClassSubjects,
      activeTableSubjects,
      passingPct,
      syncPhotoSubjects
    );
    const scannedCanonicalIds = new Set(
      activeTableSubjects
        .filter((sub) => {
          const max = focusDetected?.subjectMaxMarks?.[sub.id] ?? sub.maxMarks;
          return max > 0;
        })
        .map((sub) => idRemap[sub.id] || sub.id)
    );

    const byRowKey: Record<string, RowMergePreview> = {};
    let newCount = 0;
    let updateCount = 0;
    const allAddingNames = new Set<string>();
    const allUpdatingNames = new Set<string>();

    for (const r of rows) {
      const match = matchExistingStudent(r.rollNo, r.name);
      const existing = match?.student || null;
      const entry = r.rounds[focusKey] || EMPTY_ROUND_ENTRY;
      const prevRound =
        existing && !isNewRoundTarget
          ? getExistingRoundSnapshot(existing, targetRoundId, firstRoundId)
          : undefined;
      const prevMarks = prevRound?.marks || {};
      const prevAbsent = new Set(prevRound?.absentSubjects || []);

      const addingSubjects: string[] = [];
      const updatingSubjects: string[] = [];
      const keptSubjects: RowMergePreview['keptSubjects'] = [];

      const mergedMarks: Record<string, number> = { ...prevMarks };
      const mergedAbsent = new Set<string>(prevAbsent);

      for (const sub of activeTableSubjects) {
        const subMax = focusDetected?.subjectMaxMarks?.[sub.id] ?? sub.maxMarks;
        if (subMax <= 0) continue;
        const canonId = idRemap[sub.id] || sub.id;
        const isAbs = entry.absentSubjectIds.includes(sub.id);
        const obt = isAbs ? 0 : Math.max(0, Number(entry.marks[sub.id]) || 0);

        const hadSavedValue =
          existing !== null &&
          !isNewRoundTarget &&
          ((Object.prototype.hasOwnProperty.call(prevMarks, canonId) && Number(prevMarks[canonId]) > 0) ||
            prevAbsent.has(canonId));

        if (existing) {
          if (hadSavedValue) {
            updatingSubjects.push(sub.name);
            allUpdatingNames.add(sub.name);
          } else {
            addingSubjects.push(sub.name);
            allAddingNames.add(sub.name);
          }
        }

        mergedMarks[canonId] = obt;
        if (isAbs) mergedAbsent.add(canonId);
        else mergedAbsent.delete(canonId);
      }

      if (existing && !isNewRoundTarget) {
        for (const clsSub of existingClassSubjects) {
          if (scannedCanonicalIds.has(clsSub.id)) continue;
          const hasMark =
            Object.prototype.hasOwnProperty.call(prevMarks, clsSub.id) &&
            Number(prevMarks[clsSub.id]) > 0;
          const isAbs = prevAbsent.has(clsSub.id);
          if (!hasMark && !isAbs) continue;
          keptSubjects.push({
            id: clsSub.id,
            name: clsSub.name,
            obtained: isAbs ? 0 : Math.max(0, Number(prevMarks[clsSub.id]) || 0),
            maxMarks: Math.max(0, Number(clsSub.maxMarks) || 0),
            isAbsent: isAbs,
          });
        }
      }

      // Compute combined totals across kept + newly scanned subjects
      let mergedObtained = 0;
      let mergedMax = 0;
      const targetRoundConfig = rounds.find((rr) => rr.id === targetRoundId);
      for (const mSub of mergedSubjects) {
        const isScanned = scannedCanonicalIds.has(mSub.id);
        const isKept = keptSubjects.some((ks) => ks.id === mSub.id);
        if (!isScanned && !isKept) continue;
        const scannedSource = activeTableSubjects.find((s) => (idRemap[s.id] || s.id) === mSub.id);
        const maxVal = isScanned && scannedSource
          ? focusDetected?.subjectMaxMarks?.[scannedSource.id] ?? scannedSource.maxMarks
          : Math.max(0, Number(targetRoundConfig?.subjectMaxMarks?.[mSub.id] ?? mSub.maxMarks) || 0);
        if (maxVal <= 0) continue;
        const isAbs = mergedAbsent.has(mSub.id);
        mergedMax += maxVal;
        mergedObtained += isAbs ? 0 : Math.min(maxVal, Math.max(0, Number(mergedMarks[mSub.id]) || 0));
      }

      const mergedPct = mergedMax > 0 ? Number(((mergedObtained / mergedMax) * 100).toFixed(1)) : 0;
      const mergedGrade =
        mergedMax > 0
          ? calculateGrade(mergedPct, passingPct, schoolConfig.gradingScale, schoolConfig.failGradeLabel)
          : '—';

      if (existing) updateCount += 1;
      else newCount += 1;

      byRowKey[r.rowKey] = {
        existing,
        matchedBy: match?.matchedBy || null,
        addingSubjects,
        updatingSubjects,
        keptSubjects,
        mergedObtained,
        mergedMax,
        mergedPct,
        mergedGrade,
      };
    }

    return {
      byRowKey,
      newCount,
      updateCount,
      allAddingNames: Array.from(allAddingNames),
      allUpdatingNames: Array.from(allUpdatingNames),
    };
  }, [
    activeDetectedRound,
    activeTableSubjects,
    detectedRounds,
    matchExistingStudent,
    roundMappings,
    rounds,
    rows,
    schoolConfig.failGradeLabel,
    schoolConfig.gradingScale,
    schoolConfig.passingPercentage,
    selectedExistingClass,
    selectedOption?.isBS,
    syncPhotoSubjects,
  ]);

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setScanError(null);
    setIsInvalidSheetError(false);
    if (!ALLOWED_TYPES.has(file.type)) {
      setScanError('Sirf JPG, PNG, ya WebP images upload karein.');
      return;
    }
    try {
      const compressed = await compressImageForScan(file);
      setImagePreview({
        name: file.name || 'register_photo.jpg',
        ...compressed,
      });
      setSavedSummary(null);
      resetScanState(false);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Image load nahi ho saki.');
    }
  };

  const handleRotateImage = async () => {
    if (!imagePreview || rotating || scanning) return;
    setRotating(true);
    setScanError(null);
    try {
      const rotated = await rotateDataUrl90(imagePreview.dataUrl, imagePreview.mimeType);
      setImagePreview({
        ...imagePreview,
        ...rotated,
      });
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Image rotate nahi ho saki.');
    } finally {
      setRotating(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    void handleFileSelected(file);
  };

  const handleScanWithAI = async () => {
    if (!isOnline) {
      setIsInvalidSheetError(false);
      setScanError(
        'AI Register Scanner requires an active internet connection. Please reconnect to scan photos — manual entry and Result Card editing remain 100% functional offline.'
      );
      return;
    }
    if (!selectedOption || !imagePreview || isLockedForUser || scanInFlightRef.current) {
      return;
    }
    if (isDailyLimitReached) {
      setIsInvalidSheetError(false);
      setScanError(
        `Aap ki aaj ki AI Register Scanner limit (${dailyScanLimit} pages/day — ${currentPlan.name} Plan) puri ho gayi hai. Plan upgrade karwane ya custom limit barhane ke liye Admin (0323-8849928) se rabta karein.`
      );
      return;
    }
    scanInFlightRef.current = true;
    setScanning(true);
    setScanError(null);
    setIsInvalidSheetError(false);

    try {
      const roundLabel =
        selectedRoundId === 'auto_all'
          ? ''
          : selectedRoundId === 'general'
            ? 'General Exam Marks'
            : activeRoundObj
              ? `${activeRoundObj.label}${activeRoundObj.month ? ` (${activeRoundObj.month})` : ''}`
              : '';

      const currentUser = auth.currentUser;
      if (!currentUser) {
        throw new Error('Pehle login karein phir AI Register Scanner use karein.');
      }

      const { scanRegisterWithGemini } = await import('../services/registerScannerService');
      const data: ValidatedScanApiResponse = await scanRegisterWithGemini({
        imageBase64: imagePreview.base64,
        mimeType: imagePreview.mimeType,
        className: sanitizeText(selectedClassDisplayName, 60),
        roundLabel: sanitizeText(roundLabel, 80),
        scanMode: selectedRoundId === 'auto_all' ? 'auto_all' : 'single',
        subjects: effectiveSubjects.map((s) => ({
          id: s.id,
          name: sanitizeText(s.name, 60),
          maxMarks: s.maxMarks,
        })),
        classRounds: rounds.slice(0, 12).map((r) => ({
          id: r.id,
          label: sanitizeText(r.label, 40),
          month: sanitizeText(r.month, 30),
          subjectMaxMarks: r.subjectMaxMarks || {},
        })),
      });

      if (data.isValidResultSheet === false) {
        setIsInvalidSheetError(true);
        setScanError(
          (data.errorMessage || '').trim() ||
            'This image does not appear to be a valid school result register or marks sheet. Please upload a clear, well-lit photo of a school result register containing student names, roll numbers, and subject marks.'
        );
        return;
      }

      const extracted = Array.isArray(data.students) ? data.students : [];
      if (extracted.length === 0) {
        setIsInvalidSheetError(true);
        setScanError(
          (data.errorMessage || '').trim() ||
            'No readable student marks were found in this photo. Please upload a clear, well-lit photo of a school result register or marks sheet containing student names, roll numbers, and subject marks.'
        );
        return;
      }

      if (staffUser) {
        try {
          const updatedUsage = await consumeDailyAiScan(staffUser);
          onScanUsageUpdated?.(updatedUsage.aiScanDate, updatedUsage.aiScansUsedToday);
        } catch {
          // Do not discard extracted results if quota write experiences a transient network blip
        }
      }

      const passingPct =
        selectedExistingClass?.passingPercentage ||
        (selectedOption.isBS ? 40 : schoolConfig.passingPercentage || 33);

      // Build SubjectConfig list from photo's detectedSubjects (preserving existing IDs when names match)
      const existingByNormName = new Map(
        baseSubjects.map((s) => [normalizeSubjectKey(s.name), s])
      );
      const usedIds = new Set<string>(baseSubjects.map((s) => s.id));
      const rawDetected = Array.isArray(data.detectedSubjects) ? data.detectedSubjects : [];

      const builtSubjects: SubjectConfig[] = [];
      const seenNames = new Set<string>();

      for (const ds of rawDetected) {
        const cleanName = sanitizeText(ds.name, 60);
        if (!cleanName) continue;
        const norm = normalizeSubjectKey(cleanName);
        if (!norm || seenNames.has(norm)) continue;
        seenNames.add(norm);

        const existingSub = existingByNormName.get(norm);
        const rawDsMax = Number(ds.maxMarks);
        const maxMarks =
          Number.isFinite(rawDsMax) && rawDsMax > 0
            ? Math.round(sanitizeNumber(rawDsMax, 1, 1000, existingSub?.maxMarks || 100))
            : existingSub?.maxMarks || 100;
        const id = existingSub ? existingSub.id : makeSubjectSlugId(cleanName, usedIds);

        builtSubjects.push({
          id,
          name: existingSub ? existingSub.name : cleanName,
          maxMarks,
          passMarks: Math.ceil((maxMarks * passingPct) / 100),
        });
        if (builtSubjects.length >= 15) break;
      }

      const finalScanSubjects =
        builtSubjects.length > 0 ? builtSubjects : effectiveSubjects.map((s) => ({ ...s }));

      const subByLowerName = new Map(
        finalScanSubjects.map((s) => [s.name.trim().toLowerCase(), s])
      );

      // Build DetectedRoundClient list keyed by subject.id
      const rawRounds =
        Array.isArray(data.detectedRounds) && data.detectedRounds.length > 0
          ? data.detectedRounds
          : [
              {
                roundKey: activeRoundObj?.id || 'round_1',
                label: activeRoundObj?.label || 'Round 1',
                month: activeRoundObj?.month || '',
                subjectMaxMarks: Object.fromEntries(
                  finalScanSubjects.map((s) => [s.name, s.maxMarks])
                ),
              },
            ];

      const usedRoundKeys = new Set<string>();
      const builtRounds: DetectedRoundClient[] = rawRounds.slice(0, 12).map((dr, idx) => {
        const baseKey =
          String(dr.roundKey || '')
            .replace(/[^a-zA-Z0-9_-]/g, '_')
            .slice(0, 36) || `round_${idx + 1}`;
        let uniqueKey = baseKey;
        let c = 2;
        while (usedRoundKeys.has(uniqueKey)) {
          uniqueKey = `${baseKey}_${c}`;
          c += 1;
        }
        usedRoundKeys.add(uniqueKey);

        const maxById: Record<string, number> = {};
        const rawMax = dr.subjectMaxMarks || {};
        for (const sub of finalScanSubjects) {
          const direct = rawMax[sub.name];
          if (direct !== undefined && direct !== null) {
            maxById[sub.id] = Math.round(sanitizeNumber(direct, 0, 1000, 0));
          } else {
            const matchKey = Object.keys(rawMax).find(
              (k) => k.trim().toLowerCase() === sub.name.trim().toLowerCase()
            );
            maxById[sub.id] = matchKey
              ? Math.round(sanitizeNumber(rawMax[matchKey], 0, 1000, 0))
              : 0;
          }
        }

        return {
          roundKey: uniqueKey,
          label: sanitizeText(dr.label, 40) || `Round ${idx + 1}`,
          month: sanitizeText(dr.month, 30),
          subjectMaxMarks: maxById,
        };
      });

      const convertRawRound = (rawEntry?: {
        marks?: Record<string, number>;
        absentSubjects?: string[];
        attendance?: string;
      }): EditableRoundEntry => {
        const marksById: Record<string, number> = {};
        const rawMarks = rawEntry?.marks || {};
        for (const sub of finalScanSubjects) {
          const direct = rawMarks[sub.name];
          if (direct !== undefined && direct !== null) {
            marksById[sub.id] = sanitizeNumber(direct, 0, 1000, 0);
          } else {
            const k = Object.keys(rawMarks).find(
              (key) => key.trim().toLowerCase() === sub.name.trim().toLowerCase()
            );
            marksById[sub.id] = k ? sanitizeNumber(rawMarks[k], 0, 1000, 0) : 0;
          }
        }
        const absentIds = Array.from(
          new Set(
            (rawEntry?.absentSubjects || [])
              .map((nm) => subByLowerName.get(sanitizeText(nm, 60).toLowerCase())?.id || '')
              .filter(Boolean)
          )
        );
        return {
          marks: marksById,
          absentSubjectIds: absentIds,
          attendance: sanitizeText(rawEntry?.attendance, 30),
        };
      };

      const mappedRows: EditableScanRow[] = extracted.slice(0, 150).map((st, idx) => {
        const roundsMap: Record<string, EditableRoundEntry> = {};
        builtRounds.forEach((dr, rIdx) => {
          const origKey = rawRounds[rIdx]?.roundKey || dr.roundKey;
          const rawRoundEntry =
            st.rounds && (st.rounds[origKey] || st.rounds[dr.roundKey])
              ? st.rounds[origKey] || st.rounds[dr.roundKey]
              : rIdx === 0
                ? {
                    marks: st.marks,
                    absentSubjects: st.absentSubjects,
                    attendance: st.attendance,
                  }
                : undefined;
          roundsMap[dr.roundKey] = convertRawRound(rawRoundEntry);
        });

        return {
          rowKey: `scan_${Date.now()}_${idx}`,
          rollNo: sanitizeText(st.rollNo, 30),
          name: sanitizeText(st.name, 80),
          fatherName: sanitizeText(st.fatherName, 80),
          remarks: sanitizeText(st.remarks, 200),
          needsReview: Boolean(st.needsReview),
          reviewReason: sanitizeText(st.reviewReason, 300),
          rounds: roundsMap,
        };
      });

      const autoMappings = autoMapDetectedRounds(builtRounds, rounds, selectedRoundId);

      setScanSubjects(finalScanSubjects);
      setDetectedRounds(builtRounds);
      setRoundMappings(autoMappings);
      setActivePreviewTab(builtRounds[0].roundKey);
      setDetectedSheetType(
        data.sheetType === 'single_student_card' ? 'single_student_card' : 'class_register'
      );
      setAuditChecks(Array.isArray(data.auditChecks) ? data.auditChecks : []);
      setUncertainCells(Array.isArray(data.uncertainCells) ? data.uncertainCells : []);
      setScanMeta(data.meta || null);
      setSyncPhotoSubjects(true);
      setRows(mappedRows);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Register scan karne mein error aaya.');
    } finally {
      scanInFlightRef.current = false;
      setScanning(false);
    }
  };

  const updateRoundSubjectMaxMarks = (roundKey: string, subjectId: string, rawMax: string) => {
    const num = Math.round(Number(rawMax));
    const parsed = Number.isFinite(num) ? Math.max(0, Math.min(1000, num)) : 0;
    const passingPct =
      selectedExistingClass?.passingPercentage ||
      (selectedOption?.isBS ? 40 : schoolConfig.passingPercentage || 33);

    setDetectedRounds((prev) =>
      prev.map((dr) =>
        dr.roundKey === roundKey
          ? {
              ...dr,
              subjectMaxMarks: { ...dr.subjectMaxMarks, [subjectId]: parsed },
            }
          : dr
      )
    );

    // Keep base subject maxMarks in sync only when a single round is scanned and max > 0
    if (detectedRounds.length <= 1 && parsed > 0) {
      setScanSubjects((prev) => {
        const source = prev && prev.length > 0 ? prev : effectiveSubjects;
        return source.map((s) =>
          s.id === subjectId
            ? { ...s, maxMarks: parsed, passMarks: Math.ceil((parsed * passingPct) / 100) }
            : s
        );
      });
    }
  };

  const updateRowField = (
    rowKey: string,
    field: 'rollNo' | 'name' | 'fatherName' | 'remarks',
    value: string
  ) => {
    setRows((prev) => prev.map((r) => (r.rowKey === rowKey ? { ...r, [field]: value } : r)));
  };

  const updateRowAttendance = (rowKey: string, roundKey: string, value: string) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.rowKey !== rowKey) return r;
        const curr = r.rounds[roundKey] || EMPTY_ROUND_ENTRY;
        return {
          ...r,
          rounds: { ...r.rounds, [roundKey]: { ...curr, attendance: value } },
        };
      })
    );
  };

  const updateRowMark = (rowKey: string, roundKey: string, subjectId: string, rawVal: string) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.rowKey !== rowKey) return r;
        const curr = r.rounds[roundKey] || EMPTY_ROUND_ENTRY;
        const clean = rawVal.trim().toLowerCase();
        if (clean === 'a' || clean === 'ab' || clean === 'abs') {
          return {
            ...r,
            rounds: {
              ...r.rounds,
              [roundKey]: {
                ...curr,
                marks: { ...curr.marks, [subjectId]: 0 },
                absentSubjectIds: Array.from(new Set([...curr.absentSubjectIds, subjectId])),
              },
            },
          };
        }
        const num = Math.max(0, Number(rawVal) || 0);
        return {
          ...r,
          rounds: {
            ...r.rounds,
            [roundKey]: {
              ...curr,
              marks: { ...curr.marks, [subjectId]: num },
              absentSubjectIds: curr.absentSubjectIds.filter((id) => id !== subjectId),
            },
          },
        };
      })
    );
  };

  const toggleAbsentSubject = (rowKey: string, roundKey: string, subjectId: string) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.rowKey !== rowKey) return r;
        const curr = r.rounds[roundKey] || EMPTY_ROUND_ENTRY;
        const isAbs = curr.absentSubjectIds.includes(subjectId);
        return {
          ...r,
          rounds: {
            ...r.rounds,
            [roundKey]: {
              ...curr,
              absentSubjectIds: isAbs
                ? curr.absentSubjectIds.filter((id) => id !== subjectId)
                : [...curr.absentSubjectIds, subjectId],
              marks: isAbs ? curr.marks : { ...curr.marks, [subjectId]: 0 },
            },
          },
        };
      })
    );
  };

  const addEmptyRow = () => {
    const roundsMap: Record<string, EditableRoundEntry> = {};
    const roundKeys =
      detectedRounds.length > 0
        ? detectedRounds.map((d) => d.roundKey)
        : [activeRoundObj?.id || 'round_1'];
    for (const rk of roundKeys) {
      const emptyMarks: Record<string, number> = {};
      for (const sub of activeTableSubjects) emptyMarks[sub.id] = 0;
      roundsMap[rk] = { marks: emptyMarks, absentSubjectIds: [], attendance: '' };
    }
    setRows((prev) => [
      ...prev,
      {
        rowKey: `manual_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        rollNo: '',
        name: '',
        fatherName: '',
        remarks: '',
        rounds: roundsMap,
      },
    ]);
  };

  const deleteRow = (rowKey: string) => {
    setRows((prev) => prev.filter((r) => r.rowKey !== rowKey));
  };

  const applyAutoRemarks = () => {
    const focusRoundKey =
      activeDetectedRound?.roundKey || detectedRounds[0]?.roundKey || activeRoundObj?.id || 'round_1';
    const totalMax = getRoundTotalMax(focusRoundKey);
    setRows((prev) =>
      prev.map((r) => {
        if (r.remarks.trim()) return r;
        const entry = r.rounds[focusRoundKey] || EMPTY_ROUND_ENTRY;
        const obt = activeTableSubjects.reduce(
          (sum, s) =>
            sum + (entry.absentSubjectIds.includes(s.id) ? 0 : Number(entry.marks[s.id]) || 0),
          0
        );
        const pct = totalMax > 0 ? (obt / totalMax) * 100 : 0;
        let msg = 'Needs improvement.';
        if (
          entry.absentSubjectIds.length === activeTableSubjects.length &&
          activeTableSubjects.length > 0
        ) {
          msg = 'Absent in exams.';
        } else if (pct >= 85) {
          msg = 'Outstanding performance!';
        } else if (pct >= 70) {
          msg = 'Very good progress.';
        } else if (pct >= 50) {
          msg = 'Satisfactory effort.';
        } else if (pct >= 33) {
          msg = 'Keep working hard.';
        }
        return { ...r, remarks: msg };
      })
    );
  };

  // Detect per-round warnings (each mark validated strictly against THAT round's maxMarks!)
  const roundWarnings = useMemo(() => {
    const byRound: Record<string, { warnCount: number; overByRow: Record<string, string[]> }> = {};
    const rowsWithMissingRoll = new Set<string>();
    const rowsWithAnyOverMax = new Set<string>();
    const rowsNeedingReview = new Set<string>();

    for (const r of rows) {
      if (r.rollNo.trim().length === 0) rowsWithMissingRoll.add(r.rowKey);
      if (r.needsReview) rowsNeedingReview.add(r.rowKey);
    }

    for (const dr of detectedRounds) {
      const overByRow: Record<string, string[]> = {};
      let warnCount = 0;
      for (const r of rows) {
        const entry = r.rounds[dr.roundKey] || EMPTY_ROUND_ENTRY;
        const overMaxIds: string[] = [];
        for (const sub of activeTableSubjects) {
          const maxForRound = dr.subjectMaxMarks[sub.id] ?? sub.maxMarks;
          if (!entry.absentSubjectIds.includes(sub.id) && (Number(entry.marks[sub.id]) || 0) > maxForRound) {
            overMaxIds.push(sub.id);
          }
        }
        if (overMaxIds.length > 0) {
          overByRow[r.rowKey] = overMaxIds;
          rowsWithAnyOverMax.add(r.rowKey);
        }
        if (overMaxIds.length > 0 || rowsWithMissingRoll.has(r.rowKey) || rowsNeedingReview.has(r.rowKey)) {
          warnCount += 1;
        }
      }
      byRound[dr.roundKey] = { warnCount, overByRow };
    }

    const totalWarnRows = new Set([
      ...rowsWithMissingRoll,
      ...rowsWithAnyOverMax,
      ...rowsNeedingReview,
    ]).size;
    return { byRound, rowsWithMissingRoll, rowsWithAnyOverMax, rowsNeedingReview, totalWarnRows };
  }, [activeTableSubjects, detectedRounds, rows]);

  // Detect duplicate Roll Numbers within the current scanned batch
  const duplicateScannedRollKeys = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const k = normalizeRollKey(r.rollNo);
      if (!k) continue;
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const dupes = new Set<string>();
    counts.forEach((c, k) => {
      if (c > 1) dupes.add(k);
    });
    return dupes;
  }, [rows]);

  // Warn if two detected column groups are mapped to the same existing class round
  const duplicateMappedRoundIds = useMemo(() => {
    const seen = new Set<string>();
    const dupes = new Set<string>();
    for (const dr of detectedRounds) {
      const target = roundMappings[dr.roundKey];
      if (!target || target === '__skip__' || target === '__new__') continue;
      if (seen.has(target)) dupes.add(target);
      seen.add(target);
    }
    return dupes;
  }, [detectedRounds, roundMappings]);

  const activeSaveTargets = useMemo(
    () =>
      detectedRounds.filter((dr) => {
        const target = roundMappings[dr.roundKey] || '__skip__';
        return target !== '__skip__';
      }),
    [detectedRounds, roundMappings]
  );

  const handleSaveAllToClass = async () => {
    if (!selectedOption || rows.length === 0 || isLockedForUser || saveInFlightRef.current) return;
    if (activeSaveTargets.length === 0) {
      setScanError('Kam az kam ek round save karne ke liye map karein (sab Skip hain).');
      return;
    }
    if (duplicateMappedRoundIds.size > 0) {
      setScanError(
        'Do detected rounds ek hi class round par map hain. Har round ko alag target round ya "+ Create as New Round" par set karein.'
      );
      return;
    }

    saveInFlightRef.current = true;
    setSaving(true);
    setScanError(null);
    try {
      const subjectsToSave = activeTableSubjects.map((s) => ({ ...s }));
      let targetClass = selectedExistingClass;
      const wasExistingClass = Boolean(targetClass);

      const initialRounds: RoundConfig[] = targetClass
        ? getClassRounds(targetClass).map((r) => ({
            ...r,
            subjectMaxMarks: r.subjectMaxMarks ? { ...r.subjectMaxMarks } : undefined,
          }))
        : [{ id: 'round_1', label: 'Round 1', month: 'July' }];

      // Resolve each detected round -> final target RoundConfig id (creating new rounds if mapped to '__new__')
      const usedRoundIds = new Set(initialRounds.map((r) => r.id));
      const nextRounds: RoundConfig[] = initialRounds.map((r) => ({ ...r }));
      const resolvedMappings: Array<{
        detected: DetectedRoundClient;
        targetRoundId: string;
        targetLabel: string;
        isNew: boolean;
      }> = [];

      for (const dr of activeSaveTargets) {
        const mapped = roundMappings[dr.roundKey] || '__new__';
        if (mapped === '__new__') {
          if (nextRounds.length >= 12) {
            throw new Error('Maximum 12 rounds limit reached for this class.');
          }
          const newId = makeRoundId(dr.label || `round_${nextRounds.length + 1}`, usedRoundIds);
          const cleanLabel = sanitizeText(dr.label, 40) || `Round ${nextRounds.length + 1}`;
          const cleanMonth = sanitizeText(dr.month, 30);
          nextRounds.push({
            id: newId,
            label: cleanLabel,
            month: cleanMonth,
            subjectMaxMarks: {},
          });
          resolvedMappings.push({
            detected: dr,
            targetRoundId: newId,
            targetLabel: cleanMonth ? `${cleanLabel} (${cleanMonth})` : cleanLabel,
            isNew: true,
          });
        } else {
          const existingIdx = nextRounds.findIndex((r) => r.id === mapped);
          if (existingIdx !== -1) {
            const existingRound = nextRounds[existingIdx];
            resolvedMappings.push({
              detected: dr,
              targetRoundId: existingRound.id,
              targetLabel: existingRound.month
                ? `${existingRound.label} (${existingRound.month})`
                : existingRound.label,
              isNew: false,
            });
          }
        }
      }

      if (resolvedMappings.length === 0) {
        throw new Error('No valid target rounds selected.');
      }

      const firstRoundId = nextRounds[0]?.id || 'round_1';
      const passingPct =
        targetClass?.passingPercentage ||
        (selectedOption.isBS ? 40 : schoolConfig.passingPercentage || 33);

      // Fetch latest students directly from Firestore before merging so multi-subject upserts never overwrite stale data
      let latestClassStudents: StudentRecord[] = targetClass
        ? studentsByClass[targetClass.id] || []
        : [];
      if (wasExistingClass && targetClass && onRefreshClassStudents) {
        try {
          const fresh = await onRefreshClassStudents(targetClass.id);
          if (Array.isArray(fresh)) {
            latestClassStudents = fresh;
          }
        } catch {
          // Gracefully fall back to cached in-memory students if refresh fails
        }
      }
      const latestMatcher = buildStudentMatcher(latestClassStudents);

      // Resolve canonical class subjects by MERGING (never deleting previously saved subjects!)
      const existingClassSubjects = wasExistingClass && targetClass ? targetClass.subjects : [];
      const { mergedSubjects: nextSubjects, idRemap } = wasExistingClass
        ? mergeClassSubjects(
            existingClassSubjects,
            subjectsToSave,
            passingPct,
            syncPhotoSubjects
          )
        : mergeClassSubjects([], subjectsToSave.length > 0 ? subjectsToSave : baseSubjects, passingPct, true);

      const finalSubjects =
        nextSubjects.length > 0 ? nextSubjects : DEFAULT_ACADEMY_SUBJECTS.map((s) => ({ ...s }));

      const existingSubIds = new Set(existingClassSubjects.map((s) => s.id));
      const addedSubjectNames = finalSubjects
        .filter((s) => !existingSubIds.has(s.id))
        .map((s) => s.name);

      // Update each resolved round's subjectMaxMarks using canonical merged subject IDs (preserving existing other subjects!)
      const remappedMappings = resolvedMappings.map((m) => {
        const canonMaxMarks: Record<string, number> = {};
        for (const sub of activeTableSubjects) {
          const canonId = idRemap[sub.id] || sub.id;
          const val = m.detected.subjectMaxMarks[sub.id] ?? sub.maxMarks;
          canonMaxMarks[canonId] = val;
        }
        return { ...m, canonMaxMarks };
      });

      for (const m of remappedMappings) {
        const rIdx = nextRounds.findIndex((r) => r.id === m.targetRoundId);
        if (rIdx === -1) continue;
        const rObj = nextRounds[rIdx];
        if (m.isNew) {
          nextRounds[rIdx] = {
            ...rObj,
            subjectMaxMarks: { ...m.canonMaxMarks },
          };
        } else if (syncPhotoSubjects) {
          const mergedMax = { ...(rObj.subjectMaxMarks || {}) };
          for (const [cid, val] of Object.entries(m.canonMaxMarks)) {
            if (val === 0) {
              mergedMax[cid] = 0;
            } else {
              const baseSub = finalSubjects.find((s) => s.id === cid);
              if (baseSub && baseSub.maxMarks === val) {
                delete mergedMax[cid];
              } else {
                mergedMax[cid] = val;
              }
            }
          }
          nextRounds[rIdx] = { ...rObj, subjectMaxMarks: mergedMax };
        }
      }

      if (!targetClass && selectedOption.isPreset && selectedOption.presetName) {
        targetClass = await onCreateClass({
          name: selectedOption.presetName,
          section: '',
          examTitle: 'Monthly Student Personal Report',
          passingPercentage: passingPct,
          resultsLocked: false,
          subjects: finalSubjects,
          rounds: nextRounds,
        });
        setSelectedOptionValue(targetClass.id);
      }
      if (!targetClass) {
        throw new Error('Could not resolve target class.');
      }

      if (wasExistingClass && (syncPhotoSubjects || addedSubjectNames.length > 0 || remappedMappings.some((m) => m.isNew))) {
        await onUpdateClassMeta(targetClass.id, {
          subjects: finalSubjects,
          rounds: nextRounds,
        });
      }

      const roundDisplayLabel =
        remappedMappings.length === 1
          ? selectedRoundId === 'general'
            ? 'General Exam'
            : remappedMappings[0].targetLabel
          : `${remappedMappings.length} rounds (${remappedMappings.map((m) => m.targetLabel).join(', ')})`;

      let savedNewCount = 0;
      let savedUpdatedCount = 0;

      const items = rows
        .filter((r) => r.name.trim() || r.rollNo.trim())
        .map((r) => {
          const match = latestMatcher(r.rollNo, r.name);
          const existing = match?.student;
          if (existing) savedUpdatedCount += 1;
          else savedNewCount += 1;

          const mergedRoundData: Record<string, StudentRoundData> = {
            ...(existing?.roundData || {}),
          };

          let primaryEntry: StudentRoundData | null = null;
          let primaryIsFirstRound = false;

          for (const m of remappedMappings) {
            const ed = r.rounds[m.detected.roundKey] || EMPTY_ROUND_ENTRY;
            const prevRound = getExistingRoundSnapshot(existing, m.targetRoundId, firstRoundId);
            const parsedAtt = parseAttendanceString(
              ed.attendance,
              prevRound?.totalDays || 0
            );

            // Start from existing marks & absent flags so previously saved subjects are NEVER wiped out!
            const mergedMarks: Record<string, number> = { ...(prevRound?.marks || {}) };
            const mergedAbsentSet = new Set<string>(prevRound?.absentSubjects || []);
            const touchedSubjectIds = new Set<string>();

            for (const sub of activeTableSubjects) {
              const canonId = idRemap[sub.id] || sub.id;
              const subMax = m.canonMaxMarks[canonId] ?? sub.maxMarks;
              if (subMax <= 0) {
                // Only write 0 if this subject has no existing saved marks in this round
                if (!Object.prototype.hasOwnProperty.call(mergedMarks, canonId)) {
                  mergedMarks[canonId] = 0;
                }
                continue;
              }
              touchedSubjectIds.add(canonId);
              const abs = ed.absentSubjectIds.includes(sub.id);
              mergedMarks[canonId] = abs ? 0 : Math.max(0, Number(ed.marks[sub.id]) || 0);
              if (abs) mergedAbsentSet.add(canonId);
              else mergedAbsentSet.delete(canonId);
            }

            // Compute isOverallAbsent across all recorded/held subjects for this round
            const roundSubjectKeys = Object.keys(mergedMarks).filter((sid) => {
              const val = mergedMarks[sid];
              return touchedSubjectIds.has(sid) || mergedAbsentSet.has(sid) || Number(val) > 0;
            });
            const isOverallAbsent =
              roundSubjectKeys.length > 0 &&
              roundSubjectKeys.every((sid) => mergedAbsentSet.has(sid));

            const roundEntry: StudentRoundData = {
              marks: mergedMarks,
              absentSubjects: Array.from(mergedAbsentSet),
              isOverallAbsent,
              totalDays: parsedAtt.totalDays > 0 ? parsedAtt.totalDays : prevRound?.totalDays || 0,
              presentDays:
                parsedAtt.presentDays > 0 || ed.attendance.trim()
                  ? parsedAtt.presentDays
                  : prevRound?.presentDays || 0,
              lateDays: prevRound?.lateDays ?? 0,
              remarks: r.remarks.trim() || prevRound?.remarks || '',
            };

            mergedRoundData[m.targetRoundId] = roundEntry;

            if (!primaryEntry || m.targetRoundId === firstRoundId) {
              primaryEntry = roundEntry;
              primaryIsFirstRound = m.targetRoundId === firstRoundId;
            }
          }

          const shouldSyncTopLevel =
            Boolean(primaryEntry) &&
            (!existing || primaryIsFirstRound || selectedRoundId === 'general');

          // Merge top-level marks safely so single-round & compacted records keep every subject intact
          const topLevelMarks: Record<string, number> =
            shouldSyncTopLevel && primaryEntry
              ? { ...(existing?.marks || {}), ...primaryEntry.marks }
              : existing?.marks || primaryEntry?.marks || {};

          const topLevelAbsent: string[] =
            shouldSyncTopLevel && primaryEntry
              ? primaryEntry.absentSubjects
              : existing?.absentSubjects || primaryEntry?.absentSubjects || [];

          const studentPayload: Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'> = {
            rollNo: r.rollNo.trim() || existing?.rollNo || '—',
            name: r.name.trim() || existing?.name || 'Student',
            fatherName: r.fatherName.trim() || existing?.fatherName || '',
            totalDays:
              shouldSyncTopLevel && primaryEntry
                ? primaryEntry.totalDays || existing?.totalDays || 0
                : existing?.totalDays || 0,
            presentDays:
              shouldSyncTopLevel && primaryEntry
                ? primaryEntry.presentDays || existing?.presentDays || 0
                : existing?.presentDays || 0,
            lateDays: existing?.lateDays ?? 0,
            remarks: r.remarks.trim() || existing?.remarks || '',
            marks: topLevelMarks,
            absentSubjects: topLevelAbsent,
            isOverallAbsent:
              shouldSyncTopLevel && primaryEntry
                ? primaryEntry.isOverallAbsent
                : Boolean(existing?.isOverallAbsent),
            roundData: mergedRoundData,
          };

          return {
            existingId: existing?.id,
            student: studentPayload,
          };
        });

      await onSaveScannedBatch(targetClass.id, roundDisplayLabel, items);

      // Show confirmation banner with "Scan Next Subject for Same Class" instead of navigating away immediately
      setSavedSummary({
        classId: targetClass.id,
        className: selectedClassDisplayName,
        roundLabel: roundDisplayLabel,
        totalSaved: items.length,
        newCount: savedNewCount,
        updatedCount: savedUpdatedCount,
        subjectNames: activeTableSubjects.map((s) => s.name),
        addedSubjectNames,
        savedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
      setImagePreview(null);
      resetScanState(true);
      uploadSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Results save karne mein error aaya.');
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
    }
  };

  const handleScanNextSubject = () => {
    setSavedSummary(null);
    setScanError(null);
    setImagePreview(null);
    resetScanState(true);
    uploadSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => {
      uploadInputRef.current?.click();
    }, 250);
  };

  return (
    <div className="register-scanner__box">
      {/* Vibrant Lime-Green Header Banner matching Dashboard Card 2 */}
      <div
        className="register-scanner__box--2"
        style={{
          background: 'linear-gradient(135deg, #7be84b 0%, #39d24a 52%, #08b93a 100%)',
        }}
      >
        <div
          aria-hidden="true"
          className="register-scanner__box--3"
        />
        <div className="register-scanner__box--4">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="register-scanner__btn"
          >
            <ArrowLeft className="register-scanner__icon" />
            Dashboard
          </button>
          <div>
            <h2 className="register-scanner__heading">
              <ScanLine className="register-scanner__icon--2" />
              Generate Result - AI Register Scanner
            </h2>
            <p className="register-scanner__text">
              Handwritten register ya printed award list ki photo upload karein — AI khud marks extract karega.
            </p>
          </div>
        </div>
      </div>

      {/* Daily AI Scan Plan Quota Meter */}
      {staffUser && (
        <div
          className={`rs-rounded-2xl rs-border rs-p-4 rs-flex rs-flex-wrap rs-items-center rs-justify-between rs-gap-3 ${
            isDailyLimitReached
              ? 'rs-bg-red-50 rs-border-red-200'
              : 'rs-bg-white rs-border-slate-200 rs-shadow-sm'
          }`}
        >
          <div className="register-scanner__box--5">
            <div className="register-scanner__box--6">
              <span
                className={`rs-inline-flex rs-items-center rs-px-2_5 rs-py-0_5 rs-rounded-md rs-border rs-text-11px rs-font-extrabold ${currentPlan.badgeClass}`}
              >
                {currentPlan.name} Plan
              </span>
              {isCustomLimitActive && !isOwnerUser && (
                <span className="register-scanner__label">
                  Custom Limit Active
                </span>
              )}
              <span className="register-scanner__label--2 font-mono-num">
                {isOwnerUser
                  ? 'Unlimited Daily Scans (Owner)'
                  : `${scansUsedToday} / ${dailyScanLimit} Pages Used Today (${scansRemainingToday} left)`}
              </span>
            </div>
            {isDailyLimitReached ? (
              <p className="register-scanner__text--2">
                Aaj ki AI scan limit puri ho gayi hai. Plan upgrade ya limit barhane ke liye call/WhatsApp karein: <strong>0323-8849928</strong>.
              </p>
            ) : !isOwnerUser ? (
              <div className="register-scanner__box--7">
                <div
                  className={`rs-h-full rs-rounded-full rs-transition-all ${
                    scansRemainingToday <= 2 ? 'rs-bg-amber-500' : 'rs-bg-emerald-500'
                  }`}
                  style={{ width: `${Math.min(100, Math.round((scansUsedToday / Math.max(1, dailyScanLimit)) * 100))}%` }}
                />
              </div>
            ) : null}
          </div>
          {!isOwnerUser && (
            <span className="register-scanner__label--3">
              Need more pages/day? Contact <strong>0323-8849928</strong>
            </span>
          )}
        </div>
      )}

      {/* Step 1: Class & Round Selection */}
      <div className="register-scanner__box--8">
        <div className="register-scanner__box--9">
          <h3 className="register-scanner__subheading">
            1. Select Class &amp; Exam Round
          </h3>
          {isLockedForUser && (
            <span className="register-scanner__label--4">
              <Lock className="register-scanner__icon--3" />
              Result Locked by Principal
            </span>
          )}
        </div>

        {targetOptions.length === 0 ? (
          <div className="register-scanner__box--10">
            Aap ke account ke liye abhi koi class available nahi hai. Pehle Principal se class assign karwayein.
          </div>
        ) : (
          <div className="register-scanner__box--11">
            <div>
              <label className="register-scanner__field-label">
                Target Class (1st to BS)
              </label>
              <select
                value={selectedOption?.value || ''}
                onChange={(e) => {
                  setSelectedOptionValue(e.target.value);
                  setSavedSummary(null);
                  resetScanState(true);
                  setScanError(null);
                }}
                className="register-scanner__select"
              >
                {targetOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="register-scanner__field-label">
                Exam Round / Marks Target
              </label>
              <select
                value={selectedRoundId}
                onChange={(e) => {
                  setSelectedRoundId(e.target.value);
                  resetScanState(false);
                }}
                className="register-scanner__select"
              >
                <option value="auto_all">
                  Auto-Detect All Rounds on Page (Recommended)
                </option>
                <option value="general">
                  General Exam Marks (Main + {rounds[0]?.label || 'Round 1'})
                </option>
                {rounds.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label} — {r.month}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {selectedOption && (
          <div className="register-scanner__box--12">
            <div className="register-scanner__box--9">
              <p className="register-scanner__text--3">
                Subjects to extract —{' '}
                <span className="register-scanner__label--5">
                  {effectiveSubjects.length} Subject{effectiveSubjects.length === 1 ? '' : 's'}
                </span>{' '}
                ·{' '}
                <span className="register-scanner__label--6 font-mono-num">
                  Total Marks: {totalSubjectsMarks}
                </span>
              </p>
              {!isLockedForUser && baseSubjects.length < 15 && (
                <div className="register-scanner__box--13">
                  <button
                    type="button"
                    onClick={() => setShowAddSub((v) => !v)}
                    className="register-scanner__btn--2"
                  >
                    <Plus className="register-scanner__icon--4" />
                    Add Subject
                  </button>
                </div>
              )}
            </div>

            <div className="register-scanner__box--14">
              {effectiveSubjects.map((sub, idx) => (
                <span
                  key={sub.id}
                  className="register-scanner__label--7"
                >
                  <span className="register-scanner__label--8 font-mono-num">{idx + 1}.</span>
                  {sub.name}
                  <span className="register-scanner__label--9 font-mono-num">/{sub.maxMarks}</span>
                  {!isLockedForUser && baseSubjects.length > 1 && (
                    <button
                      type="button"
                      disabled={updatingSubjects}
                      onClick={() => handleRemoveSubject(sub.id)}
                      className="register-scanner__btn--3"
                      title={`Remove ${sub.name}`}
                    >
                      <X className="register-scanner__icon--4" />
                    </button>
                  )}
                </span>
              ))}
            </div>

            {showAddSub && !isLockedForUser && (
              <div className="register-scanner__box--15">
                <input
                  type="text"
                  value={newSubName}
                  onChange={(e) => setNewSubName(e.target.value)}
                  placeholder="Subject name (e.g. Physics)"
                  maxLength={60}
                  className="register-scanner__input"
                />
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={newSubMax}
                  onChange={(e) => setNewSubMax(Math.max(1, Number(e.target.value) || 100))}
                  placeholder="Max"
                  className="register-scanner__input--2 font-mono-num"
                />
                <button
                  type="button"
                  disabled={updatingSubjects || !newSubName.trim()}
                  onClick={handleAddSubject}
                  className="register-scanner__btn--4"
                >
                  {updatingSubjects ? 'Saving...' : 'Save Subject'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddSub(false)}
                  className="register-scanner__btn--5"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Step 2: Upload Register Photo / Mobile Camera Capture */}
      {selectedOption && (
        <div
          ref={uploadSectionRef}
          className="register-scanner__box--8"
        >
          <div className="register-scanner__box--9">
            <h3 className="register-scanner__subheading">
              2. Upload Register Photo or Capture with Camera
            </h3>
            {existingStudentsList.length > 0 && (
              <span className="register-scanner__label--10">
                <UserCheck className="register-scanner__icon--3" />
                {existingStudentsList.length} existing student{existingStudentsList.length === 1 ? '' : 's'} in Class {selectedClassDisplayName} — new subjects will merge automatically
              </span>
            )}
          </div>

          {savedSummary && (
            <div
              role="status"
              aria-live="polite"
              className="register-scanner__box--16"
            >
              <div className="register-scanner__box--17">
                <div className="register-scanner__box--18">
                  <CheckCircle2 className="register-scanner__icon--5" />
                  <span>
                    Saved to Firestore! ({savedSummary.totalSaved} student{savedSummary.totalSaved === 1 ? '' : 's'} in Class {savedSummary.className})
                  </span>
                </div>
                <p className="register-scanner__text--4">
                  <strong>{savedSummary.newCount}</strong> New ·{' '}
                  <strong>{savedSummary.updatedCount}</strong> Merged/Updated · Subjects:{' '}
                  <strong>{savedSummary.subjectNames.join(', ')}</strong> ·{' '}
                  <span className="register-scanner__label--9">{savedSummary.roundLabel}</span> · Saved at {savedSummary.savedAt}
                </p>
              </div>
              <div className="register-scanner__box--19">
                <button
                  type="button"
                  onClick={handleScanNextSubject}
                  className="register-scanner__btn--6"
                >
                  <Upload className="register-scanner__icon" />
                  Scan Next Subject for Same Class
                </button>
                <button
                  type="button"
                  onClick={() => onRedirectToSaved(savedSummary.classId)}
                  className="register-scanner__btn--7"
                >
                  View Saved Results
                  <ArrowRight className="register-scanner__icon" />
                </button>
              </div>
            </div>
          )}

          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!isLockedForUser) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={isLockedForUser ? undefined : handleDrop}
            className={`rs-relative rs-border-2 rs-border-dashed rs-rounded-2xl rs-p-6 rs-text-center rs-transition-colors ${
              isLockedForUser
                ? 'rs-border-slate-200 rs-bg-slate-50 rs-opacity-70'
                : isDragging
                  ? 'rs-border-emerald-500 rs-bg-emerald-50'
                  : 'rs-border-slate-300 rs-bg-slate-50-70 rs-h-border-emerald-400'
            }`}
          >
            <input
              ref={uploadInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={isLockedForUser}
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                void handleFileSelected(e.target.files?.[0]);
                e.target.value = '';
              }}
              className="register-scanner__icon--6"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              disabled={isLockedForUser}
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                void handleFileSelected(e.target.files?.[0]);
                e.target.value = '';
              }}
              className="register-scanner__icon--6"
            />

            {!imagePreview ? (
              <div className="register-scanner__box--20">
                <div className="register-scanner__box--21">
                  <Upload className="register-scanner__icon--7" />
                </div>
                <div>
                  <p className="register-scanner__text--5">
                    Handwritten register, award list, ya attendance sheet drag &amp; drop karein
                  </p>
                  <p className="register-scanner__text--6">
                    Supports JPG, PNG, WebP · Seedhi aur saaf photo se best accuracy milti hai
                  </p>
                </div>
                <div className="register-scanner__box--22">
                  <button
                    type="button"
                    disabled={isLockedForUser || scanning || saving}
                    onClick={() => uploadInputRef.current?.click()}
                    aria-label="Choose register photo from device"
                    className="register-scanner__btn--8"
                  >
                    <Upload className="register-scanner__icon" />
                    Choose Photo
                  </button>
                  <button
                    type="button"
                    disabled={isLockedForUser || scanning || saving}
                    onClick={() => cameraInputRef.current?.click()}
                    aria-label="Take register photo using camera"
                    className="register-scanner__btn--9"
                  >
                    <Camera className="register-scanner__icon" />
                    Take Photo (Camera)
                  </button>
                </div>
              </div>
            ) : (
              <div className="register-scanner__box--23">
                <div className="register-scanner__box--24">
                  <img
                    src={imagePreview.dataUrl}
                    alt="Uploaded handwritten register preview"
                    width={256}
                    height={176}
                    loading="lazy"
                    decoding="async"
                    className="register-scanner__img"
                  />
                  <button
                    type="button"
                    disabled={scanning || rotating || saving}
                    onClick={() => {
                      setImagePreview(null);
                      resetScanState(false);
                      setScanError(null);
                    }}
                    aria-label="Remove uploaded register image"
                    className="register-scanner__btn--10"
                  >
                    <X className="register-scanner__icon" />
                  </button>
                </div>
                <div className="register-scanner__box--25">
                  <div>
                    <p className="register-scanner__text--7">{imagePreview.name}</p>
                    <p className="register-scanner__text--8">
                      {imagePreview.mimeType.replace('image/', '').toUpperCase()} · {imagePreview.sizeKb} KB · Auto-compressed for fast upload
                    </p>
                  </div>

                  <div className="register-scanner__box--26">
                    <button
                      type="button"
                      disabled={!isOnline || scanning || rotating || saving || isLockedForUser || isDailyLimitReached}
                      aria-busy={scanning}
                      aria-label={
                        !isOnline
                          ? 'AI Register Scanner unavailable offline'
                          : isDailyLimitReached
                            ? 'Daily AI scan limit reached'
                            : 'Scan register photo with AI'
                      }
                      onClick={handleScanWithAI}
                      className="register-scanner__box--27"
                      style={{
                        background: !isOnline || isDailyLimitReached
                          ? '#64748b'
                          : 'linear-gradient(135deg, #39d24a 0%, #08b93a 100%)',
                      }}
                    >
                      {!isOnline ? (
                        <>
                          <WifiOff className="register-scanner__icon" />
                          Offline — Internet Required
                        </>
                      ) : isDailyLimitReached ? (
                        <>
                          <Lock className="register-scanner__icon" />
                          Daily Limit Reached ({dailyScanLimit}/day)
                        </>
                      ) : scanning ? (
                        <>
                          <Loader2 className="register-scanner__icon--8" />
                          Scanning... {scanElapsedSec.toFixed(1)}s
                        </>
                      ) : (
                        <>
                          <Sparkles className="register-scanner__icon" />
                          Scan Register with AI
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={scanning || rotating || saving}
                      aria-label="Rotate register photo 90 degrees clockwise"
                      onClick={handleRotateImage}
                      className="register-scanner__btn--11"
                      title="Rotate photo 90° clockwise"
                    >
                      <RotateCw className={`rs-w-3_5 rs-h-3_5 ${rotating ? 'rs-animate-spin' : ''}`} />
                      Rotate 90°
                    </button>
                    <button
                      type="button"
                      disabled={scanning || rotating || saving}
                      aria-label="Replace register photo"
                      onClick={() => uploadInputRef.current?.click()}
                      className="register-scanner__btn--12"
                    >
                      Replace Photo
                    </button>
                  </div>

                  {scanning && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="register-scanner__box--28"
                    >
                      <div className="register-scanner__box--29">
                        <span>Reading handwritten marks &amp; verifying totals...</span>
                        <span className="font-mono-num">{scanElapsedSec.toFixed(1)}s</span>
                      </div>
                      <div className="register-scanner__box--30">
                        <div
                          className="register-scanner__box--31"
                          style={{
                            width: `${Math.min(92, Math.max(12, Math.round(scanElapsedSec * 9)))}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {!isOnline && (
            <div
              role="status"
              aria-live="polite"
              className="register-scanner__box--32"
            >
              <WifiOff className="register-scanner__icon--9" />
              <div className="register-scanner__box--33">
                <p className="register-scanner__text--9">You are currently offline</p>
                <p className="register-scanner__text--10">
                  The AI Register Scanner needs an active internet connection to read register photos. You can continue adding, editing, and deleting student results 100% offline using Method 1 (Manual Marksheet) or Method 3 (Result Card Editor).
                </p>
              </div>
            </div>
          )}

          {scanError && (
            <div
              role="alert"
              aria-live="assertive"
              className={`rs-p-4 rs-sm-p-5 rs-rounded-2xl rs-border rs-flex rs-flex-col rs-sm-flex-row rs-sm-items-start rs-gap-3_5 ${
                isInvalidSheetError
                  ? 'rs-bg-amber-50 rs-border-amber-300 rs-text-amber-950'
                  : 'rs-bg-red-50 rs-border-red-200 rs-text-red-900'
              }`}
            >
              <div
                className={`rs-w-10 rs-h-10 rs-rounded-xl rs-flex rs-items-center rs-justify-center rs-shrink-0 ${
                  isInvalidSheetError
                    ? 'rs-bg-amber-100 rs-text-amber-800 rs-border rs-border-amber-200'
                    : 'rs-bg-red-100 rs-text-red-700 rs-border rs-border-red-200'
                }`}
              >
                {isInvalidSheetError ? (
                  <ImageOff className="register-scanner__icon--10" />
                ) : (
                  <AlertTriangle className="register-scanner__icon--10" />
                )}
              </div>
              <div className="register-scanner__box--34">
                <div>
                  <h4
                    className={`rs-text-sm rs-font-extrabold ${
                      isInvalidSheetError ? 'rs-text-amber-950' : 'rs-text-red-900'
                    }`}
                  >
                    {isInvalidSheetError
                      ? 'Could Not Detect a Result Register'
                      : 'Scan Could Not Complete'}
                  </h4>
                  <p
                    className={`rs-text-xs rs-sm-text-sm rs-leading-relaxed rs-mt-1 ${
                      isInvalidSheetError ? 'rs-text-amber-900' : 'rs-text-red-800'
                    }`}
                  >
                    {scanError}
                  </p>
                </div>
                <div className="register-scanner__box--6">
                  <button
                    type="button"
                    disabled={isLockedForUser || scanning}
                    onClick={() => {
                      setScanError(null);
                      setIsInvalidSheetError(false);
                      uploadInputRef.current?.click();
                    }}
                    className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-4 rs-py-2 rs-text-xs rs-font-bold rs-text-white rs-rounded-xl rs-shadow-sm rs-transition-colors rs-dis-opacity-50 ${
                      isInvalidSheetError
                        ? 'rs-bg-amber-700 rs-h-bg-amber-800'
                        : 'rs-bg-red-700 rs-h-bg-red-800'
                    }`}
                  >
                    <Upload className="register-scanner__icon--3" />
                    Try Again / Upload Register Photo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScanError(null);
                      setIsInvalidSheetError(false);
                    }}
                    className="register-scanner__btn--13"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Step 3 & 4: Editable Extracted Preview Table */}
      {rows.length > 0 && selectedOption && (
        <div className="register-scanner__box--35">
          <div className="register-scanner__box--36">
            <div>
              <h3 className="register-scanner__subheading--2">
                <CheckCircle2 className="register-scanner__icon--11" />
                3. Review &amp; Edit Extracted Results ({rows.length} students)
              </h3>
              <p className="register-scanner__text--11">
                Koi bhi galat digit yahan directly edit karein. Yellow/Red highlight matlab Roll # missing hai ya marks total se zyada hain.
              </p>
            </div>

            <div className="register-scanner__box--6">
              {previewMergeContext.newCount > 0 && (
                <span className="register-scanner__label--11">
                  <UserPlus className="register-scanner__icon--3" />
                  {previewMergeContext.newCount} New Student{previewMergeContext.newCount > 1 ? 's' : ''}
                </span>
              )}
              {previewMergeContext.updateCount > 0 && (
                <span className="register-scanner__label--12">
                  <UserCheck className="register-scanner__icon--3" />
                  {previewMergeContext.updateCount} Updating Existing
                  {previewMergeContext.allAddingNames.length > 0
                    ? ` (+ Adding ${previewMergeContext.allAddingNames.slice(0, 3).join(', ')})`
                    : previewMergeContext.allUpdatingNames.length > 0
                      ? ` (Updating ${previewMergeContext.allUpdatingNames.slice(0, 3).join(', ')})`
                      : ''}
                </span>
              )}
              {roundWarnings.totalWarnRows > 0 && (
                <span className="register-scanner__label--13">
                  <AlertTriangle className="register-scanner__icon--3" />
                  {roundWarnings.totalWarnRows} row{roundWarnings.totalWarnRows > 1 ? 's' : ''} need check
                </span>
              )}
              <button
                type="button"
                onClick={applyAutoRemarks}
                className="register-scanner__btn--14"
              >
                Auto Remarks
              </button>
              <button
                type="button"
                onClick={addEmptyRow}
                className="register-scanner__btn--15"
              >
                <Plus className="register-scanner__icon--3" />
                Add Row
              </button>
            </div>
          </div>

          {roundWarnings.rowsNeedingReview.size > 0 && (
            <div
              role="alert"
              className="register-scanner__box--37"
            >
              <AlertTriangle className="register-scanner__icon--12" aria-hidden="true" />
              <div className="register-scanner__box--38">
                <p className="register-scanner__text--12">
                  ⚠️ {roundWarnings.rowsNeedingReview.size} student(s) have unclear or doubtful marks — please double-check the highlighted rows before adding.
                </p>
                <p className="register-scanner__text--13">
                  Aap highlighted numbers ko table mein directly edit kar sakte hain aur save karna block nahi hoga.
                </p>
              </div>
            </div>
          )}

          {scanSubjects && scanSubjects.length > 0 && (
            <div className="register-scanner__box--39">
              <div className="register-scanner__box--40">
                <div className="register-scanner__box--41">
                  <span className="register-scanner__label--14">
                    {detectedSheetType === 'single_student_card'
                      ? 'Single Student Card'
                      : 'Class Register'}
                  </span>
                  <span className="register-scanner__label--15">
                    {activeTableSubjects.length} subjects · {detectedRounds.length} round
                    {detectedRounds.length === 1 ? '' : 's'} detected
                  </span>
                  {scanMeta && (
                    <>
                      <span className="register-scanner__label--5">·</span>
                      <span className="register-scanner__label--16 font-mono-num">
                        <Zap className="register-scanner__icon--4" />
                        {(scanMeta.durationMs / 1000).toFixed(1)}s
                      </span>
                    </>
                  )}
                  {scanMeta && scanMeta.checkedRowTotals > 0 && (
                    <span
                      className={`rs-inline-flex rs-items-center rs-gap-1 rs-px-2 rs-py-0_5 rs-rounded-md rs-text-11px rs-font-bold ${
                        scanMeta.matchedRowTotals === scanMeta.checkedRowTotals
                          ? 'rs-bg-emerald-100 rs-text-emerald-900 rs-border rs-border-emerald-300'
                          : 'rs-bg-amber-100 rs-text-amber-900 rs-border rs-border-amber-300'
                      }`}
                    >
                      <ShieldCheck className="register-scanner__icon--4" />
                      Totals Checked: {scanMeta.matchedRowTotals}/{scanMeta.checkedRowTotals} matched
                    </span>
                  )}
                </div>
                <label className="register-scanner__field-label--2">
                  <input
                    type="checkbox"
                    checked={syncPhotoSubjects}
                    onChange={(e) => setSyncPhotoSubjects(e.target.checked)}
                    className="register-scanner__input--3"
                  />
                  <span>
                    {detectedRounds.length > 1
                      ? 'Har round ke max marks ussi round mein save karein'
                      : selectedRoundId === 'general' || activeRoundObj?.id === rounds[0]?.id
                        ? 'Photo ke subjects & total marks Class mein update karein'
                        : `Total marks "${activeRoundObj?.label || 'Round'}" mein save karein`}
                  </span>
                </label>
              </div>

              {(auditChecks.length > 0 || uncertainCells.length > 0) && (
                <div className="register-scanner__box--42">
                  <div className="register-scanner__box--43">
                    <AlertTriangle className="register-scanner__icon--13" />
                    Double-Check Suggested ({auditChecks.length + uncertainCells.length})
                  </div>
                  <ul className="register-scanner__list">
                    {auditChecks.map((msg, i) => (
                      <li key={`audit_${i}`}>{msg}</li>
                    ))}
                    {uncertainCells.map((msg, i) => (
                      <li key={`unc_${i}`}>Unclear digit: {msg}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {detectedRounds.length > 0 && (
            <div className="register-scanner__box--44">
              <div className="register-scanner__box--9">
                <div className="register-scanner__box--45">
                  <Layers className="register-scanner__icon--11" />
                  Detected Round Mapping — har photo column group ko alag class round par map karein
                </div>
                {duplicateMappedRoundIds.size > 0 && (
                  <span className="register-scanner__label--17">
                    <AlertTriangle className="register-scanner__icon--4" />
                    Duplicate round mapping — har round alag select karein
                  </span>
                )}
              </div>
              <div className="register-scanner__box--46">
                {detectedRounds.map((dr, idx) => {
                  const style = ROUND_GROUP_STYLES[idx % ROUND_GROUP_STYLES.length];
                  const mappedVal = roundMappings[dr.roundKey] || '__skip__';
                  const isDupe =
                    mappedVal !== '__skip__' &&
                    mappedVal !== '__new__' &&
                    duplicateMappedRoundIds.has(mappedVal);
                  const rTotal = getRoundTotalMax(dr.roundKey);
                  return (
                    <div
                      key={dr.roundKey}
                      className={`rs-p-2_5 rs-rounded-xl rs-border ${
                        isDupe
                          ? 'rs-border-red-400 rs-bg-red-50'
                          : mappedVal === '__skip__'
                            ? 'rs-border-slate-200 rs-bg-slate-100-70 rs-opacity-75'
                            : style.badge
                      } rs-flex rs-flex-col rs-gap-1_5`}
                    >
                      <div className="register-scanner__box--47">
                        <div className="register-scanner__box--48">
                          <span
                            className={`rs-px-1_5 rs-py-0_5 rs-rounded rs-text-10px rs-font-extrabold rs-shrink-0 ${style.pill}`}
                          >
                            Group {idx + 1}
                          </span>
                          <span className="register-scanner__label--18" title={dr.label}>
                            {dr.label}
                            {dr.month ? ` (${dr.month})` : ''}
                          </span>
                        </div>
                        <span className="register-scanner__label--19 font-mono-num">
                          Max: {rTotal}
                        </span>
                      </div>
                      <select
                        value={mappedVal}
                        onChange={(e) =>
                          setRoundMappings((prev) => ({ ...prev, [dr.roundKey]: e.target.value }))
                        }
                        className={`rs-w-full rs-px-2_5 rs-py-1_5 rs-text-xs rs-font-bold rs-bg-white rs-border rs-rounded-lg rs-f-outline-none ${
                          isDupe
                            ? 'rs-border-red-500 rs-text-red-900'
                            : 'rs-border-slate-300 rs-text-slate-900 rs-f-border-emerald-600'
                        }`}
                      >
                        {rounds.map((cr) => (
                          <option key={cr.id} value={cr.id}>
                            → {cr.label}
                            {cr.month ? ` — ${cr.month}` : ''}
                          </option>
                        ))}
                        <option value="__new__">+ Create as New Round ({dr.label})</option>
                        <option value="__skip__">Skip (Don&apos;t Save This Group)</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Round Tabs + All Rounds Overview Toggle */}
          {detectedRounds.length > 1 && (
            <div className="register-scanner__box--49">
              {detectedRounds.map((dr, idx) => {
                const isActive = activePreviewTab === dr.roundKey;
                const warnCount = roundWarnings.byRound[dr.roundKey]?.warnCount || 0;
                const isSkipped = (roundMappings[dr.roundKey] || '__skip__') === '__skip__';
                return (
                  <button
                    key={dr.roundKey}
                    type="button"
                    onClick={() => setActivePreviewTab(dr.roundKey)}
                    className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-3_5 rs-py-2 rs-text-xs rs-font-extrabold rs-rounded-t-xl rs-border rs-border-b-0 rs-transition-colors ${
                      isActive
                        ? 'rs-bg-emerald-50 rs-text-emerald-950 rs-border-emerald-300 rs-mb-px rs-pb-9px'
                        : 'rs-bg-slate-50 rs-text-slate-600 rs-border-slate-200 rs-h-bg-slate-100'
                    } ${isSkipped ? 'rs-line-through rs-opacity-60' : ''}`}
                  >
                    <span className="register-scanner__label--20 font-mono-num">R{idx + 1}</span>
                    <span>
                      {dr.label}
                      {dr.month ? ` (${dr.month})` : ''}
                    </span>
                    <span className="register-scanner__label--21 font-mono-num">
                      /{getRoundTotalMax(dr.roundKey)}
                    </span>
                    {warnCount > 0 && (
                      <span className="register-scanner__label--22">
                        {warnCount}
                      </span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setActivePreviewTab('__overview__')}
                className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-3_5 rs-py-2 rs-text-xs rs-font-extrabold rs-rounded-t-xl rs-border rs-border-b-0 rs-transition-colors ${
                  activePreviewTab === '__overview__'
                    ? 'rs-bg-slate-900 rs-text-white rs-border-slate-900 rs-mb-px rs-pb-9px'
                    : 'rs-bg-slate-50 rs-text-slate-700 rs-border-slate-200 rs-h-bg-slate-100'
                }`}
              >
                <Layers className="register-scanner__icon--3" />
                All Rounds Overview
              </button>
            </div>
          )}

          {/* Table View: All Rounds Overview OR Single Round Tab */}
          {activePreviewTab === '__overview__' && detectedRounds.length > 1 ? (
            <div className="register-scanner__box--50">
              <table className="register-scanner__table">
                <thead>
                  <tr className="register-scanner__row">
                    <th rowSpan={2} className="register-scanner__th">
                      #
                    </th>
                    <th rowSpan={2} className="register-scanner__th--2">
                      Roll No
                    </th>
                    <th rowSpan={2} className="register-scanner__th--3">
                      Student Name
                    </th>
                    {detectedRounds.map((dr, rIdx) => {
                      const style = ROUND_GROUP_STYLES[rIdx % ROUND_GROUP_STYLES.length];
                      const isSkipped = (roundMappings[dr.roundKey] || '__skip__') === '__skip__';
                      return (
                        <th
                          key={dr.roundKey}
                          colSpan={activeTableSubjects.length + 1}
                          className={`rs-py-2 rs-px-2 rs-text-center rs-border-r rs-border-slate-300 ${style.header} ${
                            isSkipped ? 'rs-opacity-50 rs-line-through' : ''
                          }`}
                        >
                          {dr.label}
                          {dr.month ? ` (${dr.month})` : ''}{' '}
                          <span className="register-scanner__label--23 font-mono-num">
                            · Max {getRoundTotalMax(dr.roundKey)}
                          </span>
                        </th>
                      );
                    })}
                    <th rowSpan={2} className="register-scanner__th--4" />
                  </tr>
                  <tr className="register-scanner__row--2">
                    {detectedRounds.map((dr, rIdx) => {
                      const style = ROUND_GROUP_STYLES[rIdx % ROUND_GROUP_STYLES.length];
                      return (
                        <Fragment key={`sub_${dr.roundKey}`}>
                          {activeTableSubjects.map((sub) => (
                            <th
                              key={`${dr.roundKey}_${sub.id}`}
                              className={`rs-py-1_5 rs-px-1 rs-text-center rs-min-w-66px rs-border-r rs-border-slate-200-80 ${style.sub}`}
                            >
                              <div className="register-scanner__box--51" title={sub.name}>
                                {sub.name}
                              </div>
                              <div className="register-scanner__box--52 font-mono-num">
                                /{getRoundMaxMarks(dr.roundKey, sub)}
                              </div>
                            </th>
                          ))}
                          <th
                            className={`rs-py-1_5 rs-px-1_5 rs-text-center rs-min-w-62px rs-border-r rs-border-slate-300 ${style.sub}`}
                          >
                            Total
                          </th>
                        </Fragment>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="register-scanner__tbody">
                  {rows.map((r, idx) => {
                    const missingRoll = roundWarnings.rowsWithMissingRoll.has(r.rowKey);
                    const hasOver = roundWarnings.rowsWithAnyOverMax.has(r.rowKey);
                    const needsReview = Boolean(r.needsReview);
                    return (
                      <tr
                        key={r.rowKey}
                        className={
                          needsReview
                            ? 'rs-bg-amber-50 rs-border-l-4 rs-border-l-amber-400'
                            : hasOver
                              ? 'rs-bg-red-50-60'
                              : missingRoll
                                ? 'rs-bg-amber-50-60'
                                : 'rs-bg-white'
                        }
                      >
                        <td className="register-scanner__td font-mono-num">
                          <div>{idx + 1}</div>
                          {(() => {
                            const mp = previewMergeContext.byRowKey[r.rowKey];
                            const isUpd = Boolean(mp?.existing);
                            return (
                              <div
                                className={`rs-text-9px rs-font-bold rs-uppercase ${
                                  isUpd ? 'rs-text-blue-700' : 'rs-text-emerald-700'
                                }`}
                              >
                                {isUpd ? 'Merge' : 'New'}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="register-scanner__td--2">
                          {(() => {
                            const isDupBatch = duplicateScannedRollKeys.has(normalizeRollKey(r.rollNo));
                            return (
                              <>
                                <input
                                  type="text"
                                  value={r.rollNo}
                                  onChange={(e) => updateRowField(r.rowKey, 'rollNo', e.target.value)}
                                  placeholder="Req."
                                  className={`rs-w-full rs-px-1_5 rs-py-1 rs-rounded rs-border font-mono-num rs-font-bold rs-text-xs rs-f-outline-none ${
                                    isDupBatch
                                      ? 'rs-border-red-500 rs-bg-red-50 rs-text-red-900'
                                      : missingRoll || needsReview
                                        ? 'rs-border-amber-400 rs-bg-amber-100-70 rs-text-amber-950'
                                        : 'rs-border-slate-200 rs-bg-white'
                                  }`}
                                />
                                {isDupBatch && (
                                  <p className="register-scanner__text--14">
                                    Roll #{r.rollNo.trim()} pehle se mojood hai
                                  </p>
                                )}
                              </>
                            );
                          })()}
                        </td>
                        <td className="register-scanner__td--3">
                          <div className="register-scanner__box--17">
                            <input
                              type="text"
                              value={r.name}
                              onChange={(e) => updateRowField(r.rowKey, 'name', e.target.value)}
                              className={`rs-w-full rs-px-1_5 rs-py-1 rs-rounded rs-border rs-font-semibold rs-text-xs rs-f-outline-none rs-f-border-emerald-600 ${
                                needsReview ? 'rs-border-amber-400 rs-bg-white' : 'rs-border-slate-200 rs-bg-white'
                              }`}
                            />
                            {needsReview && (
                              <div
                                className="register-scanner__box--33"
                                title={r.reviewReason || 'Unclear or doubtful entry — please double-check'}
                              >
                                <span className="register-scanner__label--24">
                                  <AlertTriangle className="register-scanner__icon--14" aria-hidden="true" />
                                  Double Check
                                </span>
                                {r.reviewReason && (
                                  <p className="register-scanner__text--15">
                                    {r.reviewReason}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                        {detectedRounds.map((dr, rIdx) => {
                          const style = ROUND_GROUP_STYLES[rIdx % ROUND_GROUP_STYLES.length];
                          const entry = r.rounds[dr.roundKey] || EMPTY_ROUND_ENTRY;
                          const overIds =
                            roundWarnings.byRound[dr.roundKey]?.overByRow[r.rowKey] || [];
                          const rMax = getRoundTotalMax(dr.roundKey);
                          const rObt = activeTableSubjects.reduce(
                            (s, sub) =>
                              s +
                              (entry.absentSubjectIds.includes(sub.id)
                                ? 0
                                : Number(entry.marks[sub.id]) || 0),
                            0
                          );
                          return (
                            <Fragment key={`row_${r.rowKey}_${dr.roundKey}`}>
                              {activeTableSubjects.map((sub) => {
                                const isAbs = entry.absentSubjectIds.includes(sub.id);
                                const over = overIds.includes(sub.id);
                                return (
                                  <td
                                    key={`${dr.roundKey}_${sub.id}`}
                                    className={`rs-py-1_5 rs-px-0_5 rs-text-center rs-border-r rs-border-slate-200-70 ${style.cell}`}
                                  >
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      value={isAbs ? 'A' : String(entry.marks[sub.id] ?? 0)}
                                      onChange={(e) =>
                                        updateRowMark(r.rowKey, dr.roundKey, sub.id, e.target.value)
                                      }
                                      title={`${dr.label} · ${sub.name} (type A for Absent)`}
                                      className={`rs-w-11 rs-px-1 rs-py-1 rs-text-center rs-rounded rs-border font-mono-num rs-font-bold rs-text-11px rs-f-outline-none ${
                                        isAbs
                                          ? 'rs-bg-amber-100 rs-border-amber-400 rs-text-amber-900'
                                          : over
                                            ? 'rs-bg-red-100 rs-border-red-500 rs-text-red-900'
                                            : 'rs-bg-white rs-border-slate-200 rs-text-slate-900'
                                      }`}
                                    />
                                  </td>
                                );
                              })}
                              <td
                                className={`rs-py-1_5 rs-px-1_5 rs-text-center font-mono-num rs-font-bold rs-border-r rs-border-slate-300 ${style.cell}`}
                              >
                                <div className="register-scanner__box--53">
                                  {rObt}/{rMax}
                                </div>
                              </td>
                            </Fragment>
                          );
                        })}
                        <td className="register-scanner__td--4">
                          <button
                            type="button"
                            onClick={() => deleteRow(r.rowKey)}
                            className="register-scanner__btn--16"
                            title="Remove row"
                          >
                            <Trash2 className="register-scanner__icon--3" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="register-scanner__box--50">
              <table className="register-scanner__table">
                <thead>
                  <tr className="register-scanner__row--3">
                    <th className="register-scanner__th--5">#</th>
                    <th className="register-scanner__th--6">Roll No</th>
                    <th className="register-scanner__th--7">Student Name</th>
                    <th className="register-scanner__th--8">Match Status</th>
                    <th className="register-scanner__th--9">Father Name</th>
                    <th className="register-scanner__th--10">Attend.</th>
                    {activeTableSubjects.map((sub) => {
                      const focusKey = activeDetectedRound?.roundKey || 'round_1';
                      const subMax = getRoundMaxMarks(focusKey, sub);
                      return (
                        <th key={sub.id} className="register-scanner__th--11">
                          <div className="register-scanner__box--54" title={sub.name}>
                            {sub.name}
                          </div>
                          <label
                            className="register-scanner__field-label--3 font-mono-num"
                            title={`Edit total marks for ${sub.name} in ${activeDetectedRound?.label || 'this round'}`}
                          >
                            <span>/</span>
                            <input
                              type="number"
                              min={0}
                              max={1000}
                              value={subMax}
                              onChange={(e) =>
                                updateRoundSubjectMaxMarks(focusKey, sub.id, e.target.value)
                              }
                              className={`rs-w-11 rs-px-1 rs-py-0_5 rs-text-center rs-rounded rs-border rs-font-bold rs-f-outline-none rs-f-border-emerald-600 ${
                                subMax === 0
                                  ? 'rs-border-slate-300 rs-bg-slate-200-80 rs-text-slate-500'
                                  : 'rs-border-slate-300 rs-bg-white rs-text-slate-800'
                              }`}
                            />
                          </label>
                          {subMax === 0 && (
                            <div className="register-scanner__box--55">
                              No Test
                            </div>
                          )}
                        </th>
                      );
                    })}
                    <th className="register-scanner__th--12">Total</th>
                    <th className="register-scanner__th--13">Remarks</th>
                    <th className="register-scanner__th--14" />
                  </tr>
                </thead>
                <tbody className="register-scanner__tbody">
                  {rows.map((r, idx) => {
                    const focusKey = activeDetectedRound?.roundKey || 'round_1';
                    const entry = r.rounds[focusKey] || EMPTY_ROUND_ENTRY;
                    const missingRoll = roundWarnings.rowsWithMissingRoll.has(r.rowKey);
                    const overMaxIds =
                      roundWarnings.byRound[focusKey]?.overByRow[r.rowKey] || [];
                    const hasOverMax = overMaxIds.length > 0;
                    const needsReview = Boolean(r.needsReview);
                    const rowBg = needsReview
                      ? 'rs-bg-amber-50 rs-border-l-4 rs-border-l-amber-400'
                      : hasOverMax
                        ? 'rs-bg-red-50-75'
                        : missingRoll
                          ? 'rs-bg-amber-50-80'
                          : 'rs-bg-white rs-h-bg-slate-50-60';
                    const mp = previewMergeContext.byRowKey[r.rowKey];
                    const existsInClass = Boolean(mp?.existing);

                    const rowTotalMax = activeDetectedRound
                      ? getRoundTotalMax(activeDetectedRound.roundKey)
                      : activeTotalMarks;
                    const rowTotalObt = activeTableSubjects.reduce(
                      (s, sub) =>
                        s +
                        (entry.absentSubjectIds.includes(sub.id)
                          ? 0
                          : Number(entry.marks[sub.id]) || 0),
                      0
                    );
                    const rowPct =
                      rowTotalMax > 0 ? Math.round((rowTotalObt / rowTotalMax) * 100) : 0;

                    return (
                      <tr key={r.rowKey} className={rowBg}>
                        <td className="register-scanner__td--5 font-mono-num">
                          <div>{idx + 1}</div>
                        </td>
                        <td className="register-scanner__td--6">
                          {(() => {
                            const isDupBatch = duplicateScannedRollKeys.has(normalizeRollKey(r.rollNo));
                            return (
                              <>
                                <input
                                  type="text"
                                  value={r.rollNo}
                                  onChange={(e) => updateRowField(r.rowKey, 'rollNo', e.target.value)}
                                  placeholder="Req."
                                  className={`rs-w-full rs-px-2 rs-py-1_5 rs-rounded-lg rs-border font-mono-num rs-font-bold rs-text-xs rs-f-outline-none ${
                                    isDupBatch
                                      ? 'rs-border-red-500 rs-bg-red-50 rs-text-red-900'
                                      : missingRoll || needsReview
                                        ? 'rs-border-amber-400 rs-bg-amber-100-70 rs-text-amber-950'
                                        : 'rs-border-slate-200 rs-bg-white'
                                  }`}
                                />
                                {isDupBatch && (
                                  <p className="register-scanner__text--14">
                                    Roll #{r.rollNo.trim()} pehle se mojood hai
                                  </p>
                                )}
                              </>
                            );
                          })()}
                        </td>
                        <td className="register-scanner__td--6">
                          <div className="register-scanner__box--17">
                            <input
                              type="text"
                              value={r.name}
                              onChange={(e) => updateRowField(r.rowKey, 'name', e.target.value)}
                              placeholder="Student name"
                              className={`rs-w-full rs-px-2 rs-py-1_5 rs-rounded-lg rs-border rs-font-semibold rs-text-xs rs-f-outline-none rs-f-border-emerald-600 ${
                                needsReview ? 'rs-border-amber-400 rs-bg-white' : 'rs-border-slate-200 rs-bg-white'
                              }`}
                            />
                            {needsReview && (
                              <div
                                className="register-scanner__box--33"
                                title={r.reviewReason || 'Unclear or doubtful entry — please double-check'}
                              >
                                <span className="register-scanner__label--25">
                                  <AlertTriangle className="register-scanner__icon--15" aria-hidden="true" />
                                  Double Check
                                </span>
                                {r.reviewReason && (
                                  <p className="register-scanner__text--15">
                                    {r.reviewReason}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="register-scanner__td--6">
                          {existsInClass && mp ? (
                            <div className="register-scanner__box--17">
                              <span className="register-scanner__label--26">
                                <UserCheck className="register-scanner__icon--15" />
                                <span>
                                  Updating Existing Result
                                  {mp.addingSubjects.length > 0
                                    ? ` (+ Adding ${mp.addingSubjects.join(', ')})`
                                    : mp.updatingSubjects.length > 0
                                      ? ` (Updating ${mp.updatingSubjects.join(', ')})`
                                      : ''}
                                </span>
                              </span>
                              {mp.keptSubjects.length > 0 && (
                                <p className="register-scanner__text--16">
                                  Kept:{' '}
                                  {mp.keptSubjects
                                    .slice(0, 4)
                                    .map((ks) => `${ks.name} ${ks.isAbsent ? 'ABS' : `${ks.obtained}/${ks.maxMarks}`}`)
                                    .join(' · ')}
                                  {mp.keptSubjects.length > 4 ? ` +${mp.keptSubjects.length - 4}` : ''}
                                </p>
                              )}
                              {mp.matchedBy === 'name' && (
                                <p className="register-scanner__text--17">
                                  Matched by student name
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="register-scanner__label--27">
                              <UserPlus className="register-scanner__icon--15" />
                              New Student
                            </span>
                          )}
                        </td>
                        <td className="register-scanner__td--7">
                          <input
                            type="text"
                            value={r.fatherName}
                            onChange={(e) => updateRowField(r.rowKey, 'fatherName', e.target.value)}
                            placeholder="—"
                            className="register-scanner__input--4"
                          />
                        </td>
                        <td className="register-scanner__td--7">
                          <input
                            type="text"
                            value={entry.attendance}
                            onChange={(e) =>
                              updateRowAttendance(r.rowKey, focusKey, e.target.value)
                            }
                            placeholder="e.g. 24/26"
                            className="register-scanner__input--4 font-mono-num"
                          />
                        </td>
                        {activeTableSubjects.map((sub) => {
                          const isAbs = entry.absentSubjectIds.includes(sub.id);
                          const overMax = overMaxIds.includes(sub.id);
                          return (
                            <td key={sub.id} className="register-scanner__td--8">
                              <div className="register-scanner__box--56">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={isAbs ? 'A' : String(entry.marks[sub.id] ?? 0)}
                                  onChange={(e) =>
                                    updateRowMark(r.rowKey, focusKey, sub.id, e.target.value)
                                  }
                                  className={`rs-w-12 rs-px-1_5 rs-py-1_5 rs-text-center rs-rounded-lg rs-border font-mono-num rs-font-bold rs-text-xs rs-f-outline-none ${
                                    isAbs
                                      ? 'rs-bg-amber-100 rs-border-amber-400 rs-text-amber-900'
                                      : overMax
                                        ? 'rs-bg-red-100 rs-border-red-500 rs-text-red-900'
                                        : 'rs-bg-white rs-border-slate-200 rs-text-slate-900'
                                  }`}
                                />
                                <button
                                  type="button"
                                  onClick={() => toggleAbsentSubject(r.rowKey, focusKey, sub.id)}
                                  title={isAbs ? 'Mark Present' : 'Mark Absent'}
                                  className={`rs-w-6 rs-h-7 rs-rounded-md rs-text-10px rs-font-extrabold rs-border rs-transition-colors ${
                                    isAbs
                                      ? 'rs-bg-amber-600 rs-text-white rs-border-amber-700'
                                      : 'rs-bg-slate-100 rs-text-slate-500 rs-border-slate-200 rs-h-bg-amber-50 rs-h-text-amber-800'
                                  }`}
                                >
                                  A
                                </button>
                              </div>
                            </td>
                          );
                        })}
                        <td className="register-scanner__td--9 font-mono-num">
                          <div className="register-scanner__box--57">
                            {rowTotalObt}/{rowTotalMax}
                          </div>
                          <div className="register-scanner__box--58">{rowPct}%</div>
                          {existsInClass && mp && mp.keptSubjects.length > 0 && (
                            <div
                              className="register-scanner__box--59"
                              title="Combined total across kept + newly scanned subjects"
                            >
                              All: {mp.mergedObtained}/{mp.mergedMax} ({mp.mergedPct}% · {mp.mergedGrade})
                            </div>
                          )}
                        </td>
                        <td className="register-scanner__td--7">
                          <input
                            type="text"
                            value={r.remarks}
                            onChange={(e) => updateRowField(r.rowKey, 'remarks', e.target.value)}
                            placeholder="Optional remark"
                            className="register-scanner__input--4"
                          />
                        </td>
                        <td className="register-scanner__td--10">
                          <button
                            type="button"
                            onClick={() => deleteRow(r.rowKey)}
                            className="register-scanner__btn--16"
                            title="Remove row"
                          >
                            <Trash2 className="register-scanner__icon--3" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Step 5: Save All Results to Class Action Bar */}
          <div className="register-scanner__box--60">
            <div className="register-scanner__text--8">
              Saving to{' '}
              <strong className="register-scanner__label--6">
                Class {selectedClassDisplayName}
              </strong>{' '}
              ·{' '}
              <strong className="register-scanner__label--6">
                {activeSaveTargets.length === 0
                  ? 'No rounds selected'
                  : activeSaveTargets
                      .map((dr) => {
                        const target = roundMappings[dr.roundKey];
                        if (target === '__new__') return `+ New: ${dr.label}`;
                        const existing = rounds.find((r) => r.id === target);
                        return existing ? existing.label : dr.label;
                      })
                      .join(', ')}
              </strong>
              {activeSaveTargets.length > 1 && (
                <span className="register-scanner__label--28">
                  ({activeSaveTargets.length} alag rounds mein save hoga)
                </span>
              )}
              {isPresetSelected && (
                <span className="register-scanner__label--28">
                  (Class auto-create hogi)
                </span>
              )}
            </div>

            <button
              type="button"
              aria-busy={saving}
              disabled={
                saving ||
                scanning ||
                isLockedForUser ||
                rows.length === 0 ||
                activeSaveTargets.length === 0 ||
                duplicateMappedRoundIds.size > 0
              }
              onClick={handleSaveAllToClass}
              className="register-scanner__btn--17"
              style={{
                background: 'linear-gradient(135deg, #39d24a 0%, #08b93a 100%)',
              }}
            >
              {saving ? (
                <>
                  <Loader2 className="register-scanner__icon--8" />
                  Saving &amp; Merging in Firestore...
                </>
              ) : (
                <>
                  <Save className="register-scanner__icon" />
                  Save / Apply to Result ({rows.length})
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
