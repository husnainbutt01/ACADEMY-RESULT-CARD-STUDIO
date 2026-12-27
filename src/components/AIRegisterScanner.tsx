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
} from 'lucide-react';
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
  { header: 'bg-emerald-100/90 text-emerald-950 border-emerald-300', sub: 'bg-emerald-50/80 text-emerald-900', cell: 'bg-emerald-50/25', pill: 'bg-emerald-600 text-white', badge: 'bg-emerald-50 border-emerald-200 text-emerald-900' },
  { header: 'bg-blue-100/90 text-blue-950 border-blue-300', sub: 'bg-blue-50/80 text-blue-900', cell: 'bg-blue-50/25', pill: 'bg-blue-600 text-white', badge: 'bg-blue-50 border-blue-200 text-blue-900' },
  { header: 'bg-violet-100/90 text-violet-950 border-violet-300', sub: 'bg-violet-50/80 text-violet-900', cell: 'bg-violet-50/25', pill: 'bg-violet-600 text-white', badge: 'bg-violet-50 border-violet-200 text-violet-900' },
  { header: 'bg-amber-100/90 text-amber-950 border-amber-300', sub: 'bg-amber-50/80 text-amber-900', cell: 'bg-amber-50/25', pill: 'bg-amber-600 text-white', badge: 'bg-amber-50 border-amber-200 text-amber-900' },
  { header: 'bg-rose-100/90 text-rose-950 border-rose-300', sub: 'bg-rose-50/80 text-rose-900', cell: 'bg-rose-50/25', pill: 'bg-rose-600 text-white', badge: 'bg-rose-50 border-rose-200 text-rose-900' },
  { header: 'bg-cyan-100/90 text-cyan-950 border-cyan-300', sub: 'bg-cyan-50/80 text-cyan-900', cell: 'bg-cyan-50/25', pill: 'bg-cyan-600 text-white', badge: 'bg-cyan-50 border-cyan-200 text-cyan-900' },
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
    <div className="space-y-6">
      {/* Vibrant Lime-Green Header Banner matching Dashboard Card 2 */}
      <div
        className="relative overflow-hidden rounded-2xl p-6 text-white shadow-[0_12px_30px_-12px_rgba(22,191,58,0.5)] flex flex-wrap items-center justify-between gap-4"
        style={{
          background: 'linear-gradient(135deg, #7be84b 0%, #39d24a 52%, #08b93a 100%)',
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 w-56 h-56 rounded-full bg-white/15"
        />
        <div className="relative z-10 flex items-center gap-3.5">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-white/25 hover:bg-white/35 rounded-xl transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Dashboard
          </button>
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2">
              <ScanLine className="w-6 h-6" />
              Generate Result - AI Register Scanner
            </h2>
            <p className="text-xs sm:text-sm text-white/95 mt-0.5">
              Handwritten register ya printed award list ki photo upload karein — AI khud marks extract karega.
            </p>
          </div>
        </div>
      </div>

      {/* Daily AI Scan Plan Quota Meter */}
      {staffUser && (
        <div
          className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
            isDailyLimitReached
              ? 'bg-red-50 border-red-200'
              : 'bg-white border-slate-200 shadow-sm'
          }`}
        >
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[11px] font-extrabold ${currentPlan.badgeClass}`}
              >
                {currentPlan.name} Plan
              </span>
              {isCustomLimitActive && !isOwnerUser && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-purple-100 border border-purple-200 text-purple-800 text-[10px] font-extrabold">
                  Custom Limit Active
                </span>
              )}
              <span className="text-xs font-extrabold text-slate-900 font-mono-num">
                {isOwnerUser
                  ? 'Unlimited Daily Scans (Owner)'
                  : `${scansUsedToday} / ${dailyScanLimit} Pages Used Today (${scansRemainingToday} left)`}
              </span>
            </div>
            {isDailyLimitReached ? (
              <p className="text-xs font-semibold text-red-700">
                Aaj ki AI scan limit puri ho gayi hai. Plan upgrade ya limit barhane ke liye call/WhatsApp karein: <strong>0323-8849928</strong>.
              </p>
            ) : !isOwnerUser ? (
              <div className="w-60 max-w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    scansRemainingToday <= 2 ? 'bg-amber-500' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${Math.min(100, Math.round((scansUsedToday / Math.max(1, dailyScanLimit)) * 100))}%` }}
                />
              </div>
            ) : null}
          </div>
          {!isOwnerUser && (
            <span className="text-[11px] font-semibold text-slate-500">
              Need more pages/day? Contact <strong>0323-8849928</strong>
            </span>
          )}
        </div>
      )}

      {/* Step 1: Class & Round Selection */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
            1. Select Class &amp; Exam Round
          </h3>
          {isLockedForUser && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold">
              <Lock className="w-3.5 h-3.5" />
              Result Locked by Principal
            </span>
          )}
        </div>

        {targetOptions.length === 0 ? (
          <div className="p-5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
            Aap ke account ke liye abhi koi class available nahi hai. Pehle Principal se class assign karwayein.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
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
                className="w-full px-3.5 py-2.5 text-sm font-semibold text-slate-900 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-600"
              >
                {targetOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Exam Round / Marks Target
              </label>
              <select
                value={selectedRoundId}
                onChange={(e) => {
                  setSelectedRoundId(e.target.value);
                  resetScanState(false);
                }}
                className="w-full px-3.5 py-2.5 text-sm font-semibold text-slate-900 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-600"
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
          <div className="pt-2 border-t border-slate-100 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                Subjects to extract —{' '}
                <span className="text-emerald-700">
                  {effectiveSubjects.length} Subject{effectiveSubjects.length === 1 ? '' : 's'}
                </span>{' '}
                ·{' '}
                <span className="font-mono-num text-slate-900">
                  Total Marks: {totalSubjectsMarks}
                </span>
              </p>
              {!isLockedForUser && baseSubjects.length < 15 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowAddSub((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-lg"
                  >
                    <Plus className="w-3 h-3" />
                    Add Subject
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {effectiveSubjects.map((sub, idx) => (
                <span
                  key={sub.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs font-semibold"
                >
                  <span className="text-[10px] font-mono-num text-emerald-800">{idx + 1}.</span>
                  {sub.name}
                  <span className="font-mono-num text-emerald-800">/{sub.maxMarks}</span>
                  {!isLockedForUser && baseSubjects.length > 1 && (
                    <button
                      type="button"
                      disabled={updatingSubjects}
                      onClick={() => handleRemoveSubject(sub.id)}
                      className="text-emerald-800 hover:text-rose-700 ml-0.5"
                      title={`Remove ${sub.name}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>

            {showAddSub && !isLockedForUser && (
              <div className="flex flex-wrap items-center gap-2 pt-1 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                <input
                  type="text"
                  value={newSubName}
                  onChange={(e) => setNewSubName(e.target.value)}
                  placeholder="Subject name (e.g. Physics)"
                  maxLength={60}
                  className="flex-1 min-w-[160px] px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                />
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={newSubMax}
                  onChange={(e) => setNewSubMax(Math.max(1, Number(e.target.value) || 100))}
                  placeholder="Max"
                  className="w-20 px-2.5 py-1.5 text-xs font-mono-num bg-white border border-slate-200 rounded-lg"
                />
                <button
                  type="button"
                  disabled={updatingSubjects || !newSubName.trim()}
                  onClick={handleAddSubject}
                  className="px-3.5 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
                >
                  {updatingSubjects ? 'Saving...' : 'Save Subject'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddSub(false)}
                  className="px-2 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800"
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
          className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
              2. Upload Register Photo or Capture with Camera
            </h3>
            {existingStudentsList.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 text-[11px] font-bold">
                <UserCheck className="w-3.5 h-3.5" />
                {existingStudentsList.length} existing student{existingStudentsList.length === 1 ? '' : 's'} in Class {selectedClassDisplayName} — new subjects will merge automatically
              </span>
            )}
          </div>

          {savedSummary && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 sm:p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-emerald-950 font-extrabold text-sm sm:text-base">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>
                    Saved to Firestore! ({savedSummary.totalSaved} student{savedSummary.totalSaved === 1 ? '' : 's'} in Class {savedSummary.className})
                  </span>
                </div>
                <p className="text-xs text-emerald-900 leading-relaxed">
                  <strong>{savedSummary.newCount}</strong> New ·{' '}
                  <strong>{savedSummary.updatedCount}</strong> Merged/Updated · Subjects:{' '}
                  <strong>{savedSummary.subjectNames.join(', ')}</strong> ·{' '}
                  <span className="text-emerald-800">{savedSummary.roundLabel}</span> · Saved at {savedSummary.savedAt}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleScanNextSubject}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-sm transition-colors"
                >
                  <Upload className="w-4 h-4" />
                  Scan Next Subject for Same Class
                </button>
                <button
                  type="button"
                  onClick={() => onRedirectToSaved(savedSummary.classId)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors"
                >
                  View Saved Results
                  <ArrowRight className="w-4 h-4" />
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
            className={`relative border-2 border-dashed rounded-2xl p-6 text-center transition-colors ${
              isLockedForUser
                ? 'border-slate-200 bg-slate-50 opacity-70'
                : isDragging
                  ? 'border-emerald-500 bg-emerald-50'
                  : 'border-slate-300 bg-slate-50/70 hover:border-emerald-400'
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
              className="hidden"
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
              className="hidden"
            />

            {!imagePreview ? (
              <div className="space-y-3 py-4">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <Upload className="w-7 h-7" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    Handwritten register, award list, ya attendance sheet drag &amp; drop karein
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Supports JPG, PNG, WebP · Seedhi aur saaf photo se best accuracy milti hai
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={isLockedForUser || scanning || saving}
                    onClick={() => uploadInputRef.current?.click()}
                    aria-label="Choose register photo from device"
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl disabled:opacity-50"
                  >
                    <Upload className="w-4 h-4" />
                    Choose Photo
                  </button>
                  <button
                    type="button"
                    disabled={isLockedForUser || scanning || saving}
                    onClick={() => cameraInputRef.current?.click()}
                    aria-label="Take register photo using camera"
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl disabled:opacity-50"
                  >
                    <Camera className="w-4 h-4" />
                    Take Photo (Camera)
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col md:flex-row items-center gap-5 text-left">
                <div className="relative w-full md:w-64 h-44 rounded-xl overflow-hidden border border-slate-200 bg-white shrink-0">
                  <img
                    src={imagePreview.dataUrl}
                    alt="Uploaded handwritten register preview"
                    width={256}
                    height={176}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-contain"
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
                    className="absolute top-2 right-2 w-7 h-7 rounded-full bg-slate-900/80 text-white hover:bg-slate-900 flex items-center justify-center disabled:opacity-40"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex-1 space-y-3 min-w-0">
                  <div>
                    <p className="text-sm font-bold text-slate-900 truncate">{imagePreview.name}</p>
                    <p className="text-xs text-slate-600">
                      {imagePreview.mimeType.replace('image/', '').toUpperCase()} · {imagePreview.sizeKb} KB · Auto-compressed for fast upload
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2.5">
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
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white rounded-xl shadow-md hover:opacity-95 disabled:opacity-60 disabled:cursor-not-allowed"
                      style={{
                        background: !isOnline || isDailyLimitReached
                          ? '#64748b'
                          : 'linear-gradient(135deg, #39d24a 0%, #08b93a 100%)',
                      }}
                    >
                      {!isOnline ? (
                        <>
                          <WifiOff className="w-4 h-4" />
                          Offline — Internet Required
                        </>
                      ) : isDailyLimitReached ? (
                        <>
                          <Lock className="w-4 h-4" />
                          Daily Limit Reached ({dailyScanLimit}/day)
                        </>
                      ) : scanning ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Scanning... {scanElapsedSec.toFixed(1)}s
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-4 h-4" />
                          Scan Register with AI
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={scanning || rotating || saving}
                      aria-label="Rotate register photo 90 degrees clockwise"
                      onClick={handleRotateImage}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl disabled:opacity-50"
                      title="Rotate photo 90° clockwise"
                    >
                      <RotateCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
                      Rotate 90°
                    </button>
                    <button
                      type="button"
                      disabled={scanning || rotating || saving}
                      aria-label="Replace register photo"
                      onClick={() => uploadInputRef.current?.click()}
                      className="px-4 py-2.5 text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl disabled:opacity-50"
                    >
                      Replace Photo
                    </button>
                  </div>

                  {scanning && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="pt-1 space-y-1.5 max-w-md"
                    >
                      <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-800">
                        <span>Reading handwritten marks &amp; verifying totals...</span>
                        <span className="font-mono-num">{scanElapsedSec.toFixed(1)}s</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-emerald-100 overflow-hidden">
                        <div
                          className="h-full bg-emerald-600 rounded-full transition-all duration-300"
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
              className="p-4 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-950 flex items-start gap-3"
            >
              <WifiOff className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold text-amber-950">You are currently offline</p>
                <p className="text-amber-900 leading-relaxed">
                  The AI Register Scanner needs an active internet connection to read register photos. You can continue adding, editing, and deleting student results 100% offline using Method 1 (Manual Marksheet) or Method 3 (Result Card Editor).
                </p>
              </div>
            </div>
          )}

          {scanError && (
            <div
              role="alert"
              aria-live="assertive"
              className={`p-4 sm:p-5 rounded-2xl border flex flex-col sm:flex-row sm:items-start gap-3.5 ${
                isInvalidSheetError
                  ? 'bg-amber-50 border-amber-300 text-amber-950'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  isInvalidSheetError
                    ? 'bg-amber-100 text-amber-800 border border-amber-200'
                    : 'bg-red-100 text-red-700 border border-red-200'
                }`}
              >
                {isInvalidSheetError ? (
                  <ImageOff className="w-5 h-5" />
                ) : (
                  <AlertTriangle className="w-5 h-5" />
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-2.5">
                <div>
                  <h4
                    className={`text-sm font-extrabold ${
                      isInvalidSheetError ? 'text-amber-950' : 'text-red-900'
                    }`}
                  >
                    {isInvalidSheetError
                      ? 'Could Not Detect a Result Register'
                      : 'Scan Could Not Complete'}
                  </h4>
                  <p
                    className={`text-xs sm:text-sm leading-relaxed mt-1 ${
                      isInvalidSheetError ? 'text-amber-900' : 'text-red-800'
                    }`}
                  >
                    {scanError}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isLockedForUser || scanning}
                    onClick={() => {
                      setScanError(null);
                      setIsInvalidSheetError(false);
                      uploadInputRef.current?.click();
                    }}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white rounded-xl shadow-sm transition-colors disabled:opacity-50 ${
                      isInvalidSheetError
                        ? 'bg-amber-700 hover:bg-amber-800'
                        : 'bg-red-700 hover:bg-red-800'
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Try Again / Upload Register Photo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScanError(null);
                      setIsInvalidSheetError(false);
                    }}
                    className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl"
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
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                3. Review &amp; Edit Extracted Results ({rows.length} students)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Koi bhi galat digit yahan directly edit karein. Yellow/Red highlight matlab Roll # missing hai ya marks total se zyada hain.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {previewMergeContext.newCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 text-xs font-bold border border-emerald-200">
                  <UserPlus className="w-3.5 h-3.5" />
                  {previewMergeContext.newCount} New Student{previewMergeContext.newCount > 1 ? 's' : ''}
                </span>
              )}
              {previewMergeContext.updateCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-100 text-blue-900 text-xs font-bold border border-blue-200">
                  <UserCheck className="w-3.5 h-3.5" />
                  {previewMergeContext.updateCount} Updating Existing
                  {previewMergeContext.allAddingNames.length > 0
                    ? ` (+ Adding ${previewMergeContext.allAddingNames.slice(0, 3).join(', ')})`
                    : previewMergeContext.allUpdatingNames.length > 0
                      ? ` (Updating ${previewMergeContext.allUpdatingNames.slice(0, 3).join(', ')})`
                      : ''}
                </span>
              )}
              {roundWarnings.totalWarnRows > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-xs font-bold">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {roundWarnings.totalWarnRows} row{roundWarnings.totalWarnRows > 1 ? 's' : ''} need check
                </span>
              )}
              <button
                type="button"
                onClick={applyAutoRemarks}
                className="px-3 py-1.5 text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl"
              >
                Auto Remarks
              </button>
              <button
                type="button"
                onClick={addEmptyRow}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Row
              </button>
            </div>
          </div>

          {roundWarnings.rowsNeedingReview.size > 0 && (
            <div
              role="alert"
              className="mx-5 mt-4 p-3.5 rounded-xl bg-amber-50 border-2 border-amber-400 text-amber-950 flex items-start gap-2.5 shadow-xs"
            >
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5 text-xs">
                <p className="font-extrabold text-amber-950">
                  ⚠️ {roundWarnings.rowsNeedingReview.size} student(s) have unclear or doubtful marks — please double-check the highlighted rows before adding.
                </p>
                <p className="text-[11px] text-amber-900">
                  Aap highlighted numbers ko table mein directly edit kar sakte hain aur save karna block nahi hoga.
                </p>
              </div>
            </div>
          )}

          {scanSubjects && scanSubjects.length > 0 && (
            <div className="px-5 py-3 bg-emerald-50/80 border-b border-emerald-200/80 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-950">
                  <span className="px-2 py-0.5 rounded-md bg-emerald-700 text-white font-bold text-[11px]">
                    {detectedSheetType === 'single_student_card'
                      ? 'Single Student Card'
                      : 'Class Register'}
                  </span>
                  <span className="font-bold">
                    {activeTableSubjects.length} subjects · {detectedRounds.length} round
                    {detectedRounds.length === 1 ? '' : 's'} detected
                  </span>
                  {scanMeta && (
                    <>
                      <span className="text-emerald-700">·</span>
                      <span className="inline-flex items-center gap-1 font-mono-num font-bold text-emerald-800">
                        <Zap className="w-3 h-3" />
                        {(scanMeta.durationMs / 1000).toFixed(1)}s
                      </span>
                    </>
                  )}
                  {scanMeta && scanMeta.checkedRowTotals > 0 && (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${
                        scanMeta.matchedRowTotals === scanMeta.checkedRowTotals
                          ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                          : 'bg-amber-100 text-amber-900 border border-amber-300'
                      }`}
                    >
                      <ShieldCheck className="w-3 h-3" />
                      Totals Checked: {scanMeta.matchedRowTotals}/{scanMeta.checkedRowTotals} matched
                    </span>
                  )}
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-950 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={syncPhotoSubjects}
                    onChange={(e) => setSyncPhotoSubjects(e.target.checked)}
                    className="w-4 h-4 rounded border-emerald-500 text-emerald-700 focus:ring-emerald-600"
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
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-amber-900">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    Double-Check Suggested ({auditChecks.length + uncertainCells.length})
                  </div>
                  <ul className="list-disc list-inside space-y-0.5 text-[11px] text-amber-900">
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

          {/* Multi-Round Column Mapping Bar */}
          {detectedRounds.length > 0 && (
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-emerald-600" />
                  Detected Round Mapping — har photo column group ko alag class round par map karein
                </div>
                {duplicateMappedRoundIds.size > 0 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-red-100 text-red-800 text-[11px] font-bold">
                    <AlertTriangle className="w-3 h-3" />
                    Duplicate round mapping — har round alag select karein
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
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
                      className={`p-2.5 rounded-xl border ${
                        isDupe
                          ? 'border-red-400 bg-red-50'
                          : mappedVal === '__skip__'
                            ? 'border-slate-200 bg-slate-100/70 opacity-75'
                            : style.badge
                      } flex flex-col gap-1.5`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold shrink-0 ${style.pill}`}
                          >
                            Group {idx + 1}
                          </span>
                          <span className="text-xs font-extrabold truncate" title={dr.label}>
                            {dr.label}
                            {dr.month ? ` (${dr.month})` : ''}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono-num font-bold shrink-0 opacity-80">
                          Max: {rTotal}
                        </span>
                      </div>
                      <select
                        value={mappedVal}
                        onChange={(e) =>
                          setRoundMappings((prev) => ({ ...prev, [dr.roundKey]: e.target.value }))
                        }
                        className={`w-full px-2.5 py-1.5 text-xs font-bold bg-white border rounded-lg focus:outline-none ${
                          isDupe
                            ? 'border-red-500 text-red-900'
                            : 'border-slate-300 text-slate-900 focus:border-emerald-600'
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
            <div className="px-5 pt-3 bg-white border-b border-slate-200 flex flex-wrap items-center gap-1.5">
              {detectedRounds.map((dr, idx) => {
                const isActive = activePreviewTab === dr.roundKey;
                const warnCount = roundWarnings.byRound[dr.roundKey]?.warnCount || 0;
                const isSkipped = (roundMappings[dr.roundKey] || '__skip__') === '__skip__';
                return (
                  <button
                    key={dr.roundKey}
                    type="button"
                    onClick={() => setActivePreviewTab(dr.roundKey)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold rounded-t-xl border border-b-0 transition-colors ${
                      isActive
                        ? 'bg-emerald-50 text-emerald-950 border-emerald-300 -mb-px pb-[9px]'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    } ${isSkipped ? 'line-through opacity-60' : ''}`}
                  >
                    <span className="font-mono-num text-[10px] opacity-70">R{idx + 1}</span>
                    <span>
                      {dr.label}
                      {dr.month ? ` (${dr.month})` : ''}
                    </span>
                    <span className="text-[10px] font-mono-num opacity-75">
                      /{getRoundTotalMax(dr.roundKey)}
                    </span>
                    {warnCount > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-red-600 text-white text-[10px] font-bold">
                        {warnCount}
                      </span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setActivePreviewTab('__overview__')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold rounded-t-xl border border-b-0 transition-colors ${
                  activePreviewTab === '__overview__'
                    ? 'bg-slate-900 text-white border-slate-900 -mb-px pb-[9px]'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                All Rounds Overview
              </button>
            </div>
          )}

          {/* Table View: All Rounds Overview OR Single Round Tab */}
          {activePreviewTab === '__overview__' && detectedRounds.length > 1 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-800 font-extrabold">
                    <th rowSpan={2} className="py-2 px-2 bg-slate-100 w-10 text-center border-r border-slate-200">
                      #
                    </th>
                    <th rowSpan={2} className="py-2 px-2 bg-slate-100 min-w-[74px] border-r border-slate-200">
                      Roll No
                    </th>
                    <th rowSpan={2} className="py-2 px-2 bg-slate-100 min-w-[135px] border-r border-slate-200">
                      Student Name
                    </th>
                    {detectedRounds.map((dr, rIdx) => {
                      const style = ROUND_GROUP_STYLES[rIdx % ROUND_GROUP_STYLES.length];
                      const isSkipped = (roundMappings[dr.roundKey] || '__skip__') === '__skip__';
                      return (
                        <th
                          key={dr.roundKey}
                          colSpan={activeTableSubjects.length + 1}
                          className={`py-2 px-2 text-center border-r border-slate-300 ${style.header} ${
                            isSkipped ? 'opacity-50 line-through' : ''
                          }`}
                        >
                          {dr.label}
                          {dr.month ? ` (${dr.month})` : ''}{' '}
                          <span className="font-mono-num text-[10px] opacity-80">
                            · Max {getRoundTotalMax(dr.roundKey)}
                          </span>
                        </th>
                      );
                    })}
                    <th rowSpan={2} className="py-2 px-2 bg-slate-100 w-10" />
                  </tr>
                  <tr className="border-b border-slate-200 text-[10px] font-bold">
                    {detectedRounds.map((dr, rIdx) => {
                      const style = ROUND_GROUP_STYLES[rIdx % ROUND_GROUP_STYLES.length];
                      return (
                        <Fragment key={`sub_${dr.roundKey}`}>
                          {activeTableSubjects.map((sub) => (
                            <th
                              key={`${dr.roundKey}_${sub.id}`}
                              className={`py-1.5 px-1 text-center min-w-[66px] border-r border-slate-200/80 ${style.sub}`}
                            >
                              <div className="truncate max-w-[64px] mx-auto" title={sub.name}>
                                {sub.name}
                              </div>
                              <div className="font-mono-num opacity-70">
                                /{getRoundMaxMarks(dr.roundKey, sub)}
                              </div>
                            </th>
                          ))}
                          <th
                            className={`py-1.5 px-1.5 text-center min-w-[62px] border-r border-slate-300 ${style.sub}`}
                          >
                            Total
                          </th>
                        </Fragment>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {rows.map((r, idx) => {
                    const missingRoll = roundWarnings.rowsWithMissingRoll.has(r.rowKey);
                    const hasOver = roundWarnings.rowsWithAnyOverMax.has(r.rowKey);
                    const needsReview = Boolean(r.needsReview);
                    return (
                      <tr
                        key={r.rowKey}
                        className={
                          needsReview
                            ? 'bg-amber-50 border-l-4 border-l-amber-400'
                            : hasOver
                              ? 'bg-red-50/60'
                              : missingRoll
                                ? 'bg-amber-50/60'
                                : 'bg-white'
                        }
                      >
                        <td className="py-1.5 px-2 text-center font-mono-num text-slate-500 border-r border-slate-200">
                          <div>{idx + 1}</div>
                          {(() => {
                            const mp = previewMergeContext.byRowKey[r.rowKey];
                            const isUpd = Boolean(mp?.existing);
                            return (
                              <div
                                className={`text-[9px] font-bold uppercase ${
                                  isUpd ? 'text-blue-700' : 'text-emerald-700'
                                }`}
                              >
                                {isUpd ? 'Merge' : 'New'}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="py-1.5 px-1.5 border-r border-slate-200">
                          {(() => {
                            const isDupBatch = duplicateScannedRollKeys.has(normalizeRollKey(r.rollNo));
                            return (
                              <>
                                <input
                                  type="text"
                                  value={r.rollNo}
                                  onChange={(e) => updateRowField(r.rowKey, 'rollNo', e.target.value)}
                                  placeholder="Req."
                                  className={`w-full px-1.5 py-1 rounded border font-mono-num font-bold text-xs focus:outline-none ${
                                    isDupBatch
                                      ? 'border-red-500 bg-red-50 text-red-900'
                                      : missingRoll || needsReview
                                        ? 'border-amber-400 bg-amber-100/70 text-amber-950'
                                        : 'border-slate-200 bg-white'
                                  }`}
                                />
                                {isDupBatch && (
                                  <p className="mt-0.5 text-[9px] font-bold text-red-600 leading-tight">
                                    Roll #{r.rollNo.trim()} pehle se mojood hai
                                  </p>
                                )}
                              </>
                            );
                          })()}
                        </td>
                        <td className="py-1.5 px-1.5 border-r border-slate-200 align-top">
                          <div className="space-y-1">
                            <input
                              type="text"
                              value={r.name}
                              onChange={(e) => updateRowField(r.rowKey, 'name', e.target.value)}
                              className={`w-full px-1.5 py-1 rounded border font-semibold text-xs focus:outline-none focus:border-emerald-600 ${
                                needsReview ? 'border-amber-400 bg-white' : 'border-slate-200 bg-white'
                              }`}
                            />
                            {needsReview && (
                              <div
                                className="space-y-0.5"
                                title={r.reviewReason || 'Unclear or doubtful entry — please double-check'}
                              >
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-200/90 border border-amber-400 text-amber-950 text-[9px] font-extrabold uppercase tracking-wide">
                                  <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                  Double Check
                                </span>
                                {r.reviewReason && (
                                  <p className="text-[10px] font-medium text-amber-900 leading-snug">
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
                                    className={`py-1.5 px-0.5 text-center border-r border-slate-200/70 ${style.cell}`}
                                  >
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      value={isAbs ? 'A' : String(entry.marks[sub.id] ?? 0)}
                                      onChange={(e) =>
                                        updateRowMark(r.rowKey, dr.roundKey, sub.id, e.target.value)
                                      }
                                      title={`${dr.label} · ${sub.name} (type A for Absent)`}
                                      className={`w-11 px-1 py-1 text-center rounded border font-mono-num font-bold text-[11px] focus:outline-none ${
                                        isAbs
                                          ? 'bg-amber-100 border-amber-400 text-amber-900'
                                          : over
                                            ? 'bg-red-100 border-red-500 text-red-900'
                                            : 'bg-white border-slate-200 text-slate-900'
                                      }`}
                                    />
                                  </td>
                                );
                              })}
                              <td
                                className={`py-1.5 px-1.5 text-center font-mono-num font-bold border-r border-slate-300 ${style.cell}`}
                              >
                                <div className="text-[11px] text-slate-900">
                                  {rObt}/{rMax}
                                </div>
                              </td>
                            </Fragment>
                          );
                        })}
                        <td className="py-1.5 px-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => deleteRow(r.rowKey)}
                            className="p-1 text-slate-400 hover:text-red-600 rounded"
                            title="Remove row"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 font-bold">
                    <th className="py-2.5 px-2.5 w-10 text-center">#</th>
                    <th className="py-2.5 px-2 min-w-[78px]">Roll No</th>
                    <th className="py-2.5 px-2 min-w-[140px]">Student Name</th>
                    <th className="py-2.5 px-2 min-w-[175px]">Match Status</th>
                    <th className="py-2.5 px-2 min-w-[125px]">Father Name</th>
                    <th className="py-2.5 px-2 min-w-[82px]">Attend.</th>
                    {activeTableSubjects.map((sub) => {
                      const focusKey = activeDetectedRound?.roundKey || 'round_1';
                      const subMax = getRoundMaxMarks(focusKey, sub);
                      return (
                        <th key={sub.id} className="py-2 px-1.5 text-center min-w-[96px]">
                          <div className="truncate max-w-[92px] mx-auto" title={sub.name}>
                            {sub.name}
                          </div>
                          <label
                            className="mt-1 inline-flex items-center justify-center gap-0.5 text-[10px] font-mono-num text-slate-500"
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
                              className={`w-11 px-1 py-0.5 text-center rounded border font-bold focus:outline-none focus:border-emerald-600 ${
                                subMax === 0
                                  ? 'border-slate-300 bg-slate-200/80 text-slate-500'
                                  : 'border-slate-300 bg-white text-slate-800'
                              }`}
                            />
                          </label>
                          {subMax === 0 && (
                            <div className="text-[9px] font-bold text-slate-400 uppercase mt-0.5">
                              No Test
                            </div>
                          )}
                        </th>
                      );
                    })}
                    <th className="py-2.5 px-2 text-center min-w-[78px]">Total</th>
                    <th className="py-2.5 px-2 min-w-[145px]">Remarks</th>
                    <th className="py-2.5 px-2 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {rows.map((r, idx) => {
                    const focusKey = activeDetectedRound?.roundKey || 'round_1';
                    const entry = r.rounds[focusKey] || EMPTY_ROUND_ENTRY;
                    const missingRoll = roundWarnings.rowsWithMissingRoll.has(r.rowKey);
                    const overMaxIds =
                      roundWarnings.byRound[focusKey]?.overByRow[r.rowKey] || [];
                    const hasOverMax = overMaxIds.length > 0;
                    const needsReview = Boolean(r.needsReview);
                    const rowBg = needsReview
                      ? 'bg-amber-50 border-l-4 border-l-amber-400'
                      : hasOverMax
                        ? 'bg-red-50/75'
                        : missingRoll
                          ? 'bg-amber-50/80'
                          : 'bg-white hover:bg-slate-50/60';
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
                        <td className="py-2 px-2 text-center font-mono-num text-slate-500">
                          <div>{idx + 1}</div>
                        </td>
                        <td className="py-2 px-1.5 align-top">
                          {(() => {
                            const isDupBatch = duplicateScannedRollKeys.has(normalizeRollKey(r.rollNo));
                            return (
                              <>
                                <input
                                  type="text"
                                  value={r.rollNo}
                                  onChange={(e) => updateRowField(r.rowKey, 'rollNo', e.target.value)}
                                  placeholder="Req."
                                  className={`w-full px-2 py-1.5 rounded-lg border font-mono-num font-bold text-xs focus:outline-none ${
                                    isDupBatch
                                      ? 'border-red-500 bg-red-50 text-red-900'
                                      : missingRoll || needsReview
                                        ? 'border-amber-400 bg-amber-100/70 text-amber-950'
                                        : 'border-slate-200 bg-white'
                                  }`}
                                />
                                {isDupBatch && (
                                  <p className="mt-0.5 text-[9px] font-bold text-red-600 leading-tight">
                                    Roll #{r.rollNo.trim()} pehle se mojood hai
                                  </p>
                                )}
                              </>
                            );
                          })()}
                        </td>
                        <td className="py-2 px-1.5 align-top">
                          <div className="space-y-1">
                            <input
                              type="text"
                              value={r.name}
                              onChange={(e) => updateRowField(r.rowKey, 'name', e.target.value)}
                              placeholder="Student name"
                              className={`w-full px-2 py-1.5 rounded-lg border font-semibold text-xs focus:outline-none focus:border-emerald-600 ${
                                needsReview ? 'border-amber-400 bg-white' : 'border-slate-200 bg-white'
                              }`}
                            />
                            {needsReview && (
                              <div
                                className="space-y-0.5"
                                title={r.reviewReason || 'Unclear or doubtful entry — please double-check'}
                              >
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-200/90 border border-amber-400 text-amber-950 text-[10px] font-extrabold">
                                  <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                                  Double Check
                                </span>
                                {r.reviewReason && (
                                  <p className="text-[10px] font-medium text-amber-900 leading-snug">
                                    {r.reviewReason}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-1.5 align-top">
                          {existsInClass && mp ? (
                            <div className="space-y-1">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-100 border border-blue-200 text-blue-900 text-[10px] font-bold leading-tight">
                                <UserCheck className="w-3 h-3 shrink-0" />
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
                                <p className="text-[10px] text-slate-600 leading-snug">
                                  Kept:{' '}
                                  {mp.keptSubjects
                                    .slice(0, 4)
                                    .map((ks) => `${ks.name} ${ks.isAbsent ? 'ABS' : `${ks.obtained}/${ks.maxMarks}`}`)
                                    .join(' · ')}
                                  {mp.keptSubjects.length > 4 ? ` +${mp.keptSubjects.length - 4}` : ''}
                                </p>
                              )}
                              {mp.matchedBy === 'name' && (
                                <p className="text-[9px] font-semibold text-indigo-700">
                                  Matched by student name
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 border border-emerald-200 text-emerald-900 text-[10px] font-bold">
                              <UserPlus className="w-3 h-3 shrink-0" />
                              New Student
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-1.5">
                          <input
                            type="text"
                            value={r.fatherName}
                            onChange={(e) => updateRowField(r.rowKey, 'fatherName', e.target.value)}
                            placeholder="—"
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs focus:outline-none focus:border-emerald-600"
                          />
                        </td>
                        <td className="py-2 px-1.5">
                          <input
                            type="text"
                            value={entry.attendance}
                            onChange={(e) =>
                              updateRowAttendance(r.rowKey, focusKey, e.target.value)
                            }
                            placeholder="e.g. 24/26"
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white font-mono-num text-xs focus:outline-none focus:border-emerald-600"
                          />
                        </td>
                        {activeTableSubjects.map((sub) => {
                          const isAbs = entry.absentSubjectIds.includes(sub.id);
                          const overMax = overMaxIds.includes(sub.id);
                          return (
                            <td key={sub.id} className="py-2 px-1">
                              <div className="flex items-center gap-1 justify-center">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={isAbs ? 'A' : String(entry.marks[sub.id] ?? 0)}
                                  onChange={(e) =>
                                    updateRowMark(r.rowKey, focusKey, sub.id, e.target.value)
                                  }
                                  className={`w-12 px-1.5 py-1.5 text-center rounded-lg border font-mono-num font-bold text-xs focus:outline-none ${
                                    isAbs
                                      ? 'bg-amber-100 border-amber-400 text-amber-900'
                                      : overMax
                                        ? 'bg-red-100 border-red-500 text-red-900'
                                        : 'bg-white border-slate-200 text-slate-900'
                                  }`}
                                />
                                <button
                                  type="button"
                                  onClick={() => toggleAbsentSubject(r.rowKey, focusKey, sub.id)}
                                  title={isAbs ? 'Mark Present' : 'Mark Absent'}
                                  className={`w-6 h-7 rounded-md text-[10px] font-extrabold border transition-colors ${
                                    isAbs
                                      ? 'bg-amber-600 text-white border-amber-700'
                                      : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-amber-50 hover:text-amber-800'
                                  }`}
                                >
                                  A
                                </button>
                              </div>
                            </td>
                          );
                        })}
                        <td className="py-2 px-2 text-center font-mono-num">
                          <div className="font-bold text-slate-900">
                            {rowTotalObt}/{rowTotalMax}
                          </div>
                          <div className="text-[10px] text-slate-500">{rowPct}%</div>
                          {existsInClass && mp && mp.keptSubjects.length > 0 && (
                            <div
                              className="mt-1 pt-1 border-t border-slate-200 text-[10px] font-bold text-blue-800 whitespace-nowrap"
                              title="Combined total across kept + newly scanned subjects"
                            >
                              All: {mp.mergedObtained}/{mp.mergedMax} ({mp.mergedPct}% · {mp.mergedGrade})
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-1.5">
                          <input
                            type="text"
                            value={r.remarks}
                            onChange={(e) => updateRowField(r.rowKey, 'remarks', e.target.value)}
                            placeholder="Optional remark"
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs focus:outline-none focus:border-emerald-600"
                          />
                        </td>
                        <td className="py-2 px-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => deleteRow(r.rowKey)}
                            className="p-1 text-slate-400 hover:text-red-600 rounded"
                            title="Remove row"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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
          <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600">
              Saving to{' '}
              <strong className="text-slate-900">
                Class {selectedClassDisplayName}
              </strong>{' '}
              ·{' '}
              <strong className="text-slate-900">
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
                <span className="ml-1.5 text-emerald-700 font-semibold">
                  ({activeSaveTargets.length} alag rounds mein save hoga)
                </span>
              )}
              {isPresetSelected && (
                <span className="ml-1.5 text-emerald-700 font-semibold">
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
              className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-bold text-white rounded-xl shadow-md hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed"
              style={{
                background: 'linear-gradient(135deg, #39d24a 0%, #08b93a 100%)',
              }}
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Saving &amp; Merging in Firestore...
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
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
