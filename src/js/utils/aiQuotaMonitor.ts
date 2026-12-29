import {
  doc,
  increment,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { OperationType, handleFirestoreError, primaryDb } from '../firebase';
import { sanitizeText } from './sanitize';

export interface AiModelQuotaSpec {
  id: string;
  label: string;
  dailyLimit: number;
  tier: 'Lite' | 'Experimental' | 'Flash' | 'Gemma';
}

export const AI_MODEL_QUOTA_LIST: readonly AiModelQuotaSpec[] = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite', dailyLimit: 500, tier: 'Lite' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite', dailyLimit: 500, tier: 'Lite' },
  { id: 'gemini-helium', label: 'Gemini Helium', dailyLimit: 20, tier: 'Experimental' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', dailyLimit: 20, tier: 'Experimental' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', dailyLimit: 20, tier: 'Flash' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', dailyLimit: 20, tier: 'Flash' },
  { id: 'gemini-3-flash', label: 'Gemini 3 Flash', dailyLimit: 20, tier: 'Flash' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite', dailyLimit: 20, tier: 'Lite' },
  { id: 'gemma-4-31b-it', label: 'Gemma 4 31B IT', dailyLimit: 14400, tier: 'Gemma' },
  { id: 'gemma-4-26b-it', label: 'Gemma 4 26B IT', dailyLimit: 14400, tier: 'Gemma' },
] as const;

export const TOTAL_DAILY_AI_CAPACITY = AI_MODEL_QUOTA_LIST.reduce(
  (sum, item) => sum + item.dailyLimit,
  0
); // 29,920

export interface AiModelUsageEntry {
  used: number;
  exhausted: boolean;
}

export interface AiQuotaStatsDoc {
  dateKey: string;
  totalUsed: number;
  lastActiveModel?: string;
  models: Record<string, AiModelUsageEntry>;
  updatedAt?: unknown;
}

const UTC_RESET_OFFSET_MS = 8 * 60 * 60 * 1000; // 08:00 UTC = 1:00 PM PKT (UTC+5) / 00:00 PST
const MODEL_ID_SAFE_RE = /^[a-zA-Z0-9._-]{1,80}$/;

/**
 * Computes the active daily quota cycle key (YYYY-MM-DD) resetting every day at
 * 1:00 PM Pakistan Standard Time (08:00 UTC / 00:00 PST).
 */
export function getActiveQuotaDateKey(nowMs: number = Date.now()): string {
  const shifted = new Date(nowMs - UTC_RESET_OFFSET_MS);
  return shifted.toISOString().slice(0, 10);
}

/**
 * Returns remaining milliseconds & formatted countdown until the next 1:00 PM PKT (08:00 UTC) reset.
 */
export function getNextQuotaResetCountdown(nowMs: number = Date.now()): {
  hours: number;
  minutes: number;
  label: string;
  nextResetUtcIso: string;
} {
  const d = new Date(nowMs);
  const nextReset = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    8,
    0,
    0,
    0
  );
  const targetMs = nextReset > nowMs ? nextReset : nextReset + 24 * 60 * 60 * 1000;
  const diffMin = Math.max(0, Math.floor((targetMs - nowMs) / 60_000));
  const hours = Math.floor(diffMin / 60);
  const minutes = diffMin % 60;
  return {
    hours,
    minutes,
    label: `${hours}h ${minutes}m`,
    nextResetUtcIso: new Date(targetMs).toISOString(),
  };
}

function sanitizeModelId(raw: unknown): string {
  const clean = sanitizeText(raw, 80).trim();
  if (!clean || !MODEL_ID_SAFE_RE.test(clean)) return '';
  return clean;
}

export function normalizeAiQuotaStatsDoc(
  dateKey: string,
  raw?: Record<string, unknown> | null
): AiQuotaStatsDoc {
  const rawModels =
    raw?.models && typeof raw.models === 'object' && !Array.isArray(raw.models)
      ? (raw.models as Record<string, unknown>)
      : {};

  const models: Record<string, AiModelUsageEntry> = {};
  for (const [key, val] of Object.entries(rawModels)) {
    const cleanKey = sanitizeModelId(key);
    if (!cleanKey) continue;
    const obj = val && typeof val === 'object' && !Array.isArray(val)
      ? (val as Record<string, unknown>)
      : {};
    const usedRaw = Number(obj.used);
    models[cleanKey] = {
      used: Number.isFinite(usedRaw) && usedRaw > 0 ? Math.floor(usedRaw) : 0,
      exhausted: Boolean(obj.exhausted),
    };
  }

  const totalRaw = Number(raw?.totalUsed);
  const totalUsed = Number.isFinite(totalRaw) && totalRaw > 0 ? Math.floor(totalRaw) : 0;
  const lastActiveModel =
    typeof raw?.lastActiveModel === 'string' && sanitizeModelId(raw.lastActiveModel)
      ? sanitizeModelId(raw.lastActiveModel)
      : undefined;

  return {
    dateKey: typeof raw?.dateKey === 'string' && raw.dateKey ? raw.dateKey : dateKey,
    totalUsed,
    ...(lastActiveModel ? { lastActiveModel } : {}),
    models,
    updatedAt: raw?.updatedAt,
  };
}

/**
 * Records a scan outcome from /api/scan into `ai_quota_stats/{quotaDateKey}` on primaryDb.
 * - Uses `setDoc(..., { merge: true })` so nested model IDs containing dots (e.g. `gemini-3.5-flash-lite`)
 *   are preserved as literal map keys instead of split dot-paths.
 * - Increments `totalUsed` and `models[modelUsed].used` by 1 and saves `lastActiveModel`.
 * - Marks every 429'd model in `skippedModels` as `exhausted: true` for the current daily cycle.
 */
export async function recordAiScanOutcome(outcome: {
  modelUsed?: string;
  skippedModels?: string[];
}): Promise<void> {
  const safeModelUsed = sanitizeModelId(outcome.modelUsed);
  const safeSkipped = Array.from(
    new Set((outcome.skippedModels || []).map((m) => sanitizeModelId(m)).filter(Boolean))
  );

  if (!safeModelUsed && safeSkipped.length === 0) {
    return;
  }

  const dateKey = getActiveQuotaDateKey();
  const docPath = `ai_quota_stats/${dateKey}`;
  const ref = doc(primaryDb, 'ai_quota_stats', dateKey);

  const modelsPatch: Record<string, Record<string, unknown>> = {};

  for (const skippedId of safeSkipped) {
    modelsPatch[skippedId] = {
      exhausted: true,
    };
  }

  if (safeModelUsed) {
    // If a model succeeded cleanly, mark +1 used and ensure it is not flagged exhausted unless skipped
    modelsPatch[safeModelUsed] = {
      used: increment(1),
      ...(safeSkipped.includes(safeModelUsed) ? { exhausted: true } : { exhausted: false }),
    };
  }

  const payload: Record<string, unknown> = {
    dateKey,
    totalUsed: increment(safeModelUsed ? 1 : 0),
    models: modelsPatch,
    updatedAt: serverTimestamp(),
  };

  if (safeModelUsed) {
    payload.lastActiveModel = safeModelUsed;
  }

  try {
    await setDoc(ref, payload, { merge: true });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, docPath);
    } catch {
      // Telemetry write failures must never discard extracted scan marks for the teacher
    }
  }
}

/**
 * Live listener for Website Owner Admin Panel on `ai_quota_stats/{quotaDateKey}`.
 */
export function subscribeToAiQuotaStats(
  quotaDateKey: string,
  onData: (stats: AiQuotaStatsDoc) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const ref = doc(primaryDb, 'ai_quota_stats', quotaDateKey);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(normalizeAiQuotaStatsDoc(quotaDateKey, null));
        return;
      }
      onData(normalizeAiQuotaStatsDoc(quotaDateKey, snap.data() as Record<string, unknown>));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, `ai_quota_stats/${quotaDateKey}`);
      } catch (wrappedErr) {
        onError?.(wrappedErr instanceof Error ? wrappedErr : new Error(String(wrappedErr)));
      }
    }
  );
}
