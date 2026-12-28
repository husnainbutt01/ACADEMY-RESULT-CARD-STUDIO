import crypto from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

export const config = {
  maxDuration: 30,
};

type VercelRequest = IncomingMessage & {
  method?: string;
  body?: unknown;
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
};

type VercelResponse = ServerResponse & {
  status?: (code: number) => VercelResponse;
  json?: (body: unknown) => void;
};

type UrduVoiceId = 'ur-PK-UzmaNeural' | 'ur-PK-AsadNeural';

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const HTML_TAG_RE = /<[^>]*>/g;

const ttsCache = new Map<string, Array<{ audioBase64: string; mimeType: string }>>();
const rateBuckets = new Map<string, number[]>();

function sanitizeText(raw: unknown, maxLen = 2000): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(CONTROL_CHARS_RE, '')
    .replace(HTML_TAG_RE, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normalizeVoice(raw: unknown): UrduVoiceId {
  return raw === 'ur-PK-AsadNeural' ? 'ur-PK-AsadNeural' : 'ur-PK-UzmaNeural';
}

function sendJson(res: VercelResponse, statusCode: number, payload: unknown): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.statusCode = statusCode;
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    const statusRes = res.status(statusCode);
    if (typeof statusRes.json === 'function') {
      statusRes.json(payload);
      return;
    }
  }
  res.end(JSON.stringify(payload));
}

function getClientIp(req: VercelRequest): string {
  const fwd = req.headers['x-forwarded-for'];
  const raw = Array.isArray(fwd) ? fwd[0] : fwd;
  if (typeof raw === 'string' && raw.trim()) {
    return raw.split(',')[0].trim().slice(0, 64);
  }
  return (req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

function checkRateLimit(key: string, windowMs: number, limitCount: number): number {
  const now = Date.now();
  const cutoff = now - windowMs;
  const list = (rateBuckets.get(key) || []).filter((ts) => ts > cutoff);
  if (list.length >= limitCount) {
    return Math.max(1, Math.ceil((list[0] + windowMs - now) / 1000));
  }
  list.push(now);
  rateBuckets.set(key, list);
  return 0;
}

async function readJsonBody(req: VercelRequest): Promise<unknown> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') return JSON.parse(req.body);
    if (Buffer.isBuffer(req.body)) return JSON.parse(req.body.toString('utf8'));
    return req.body;
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 32 * 1024) throw new Error('PAYLOAD_TOO_LARGE');
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : {};
}

function splitUrduIntoChunks(text: string, maxLen = 175): string[] {
  if (text.length <= maxLen) return [text];
  const out: string[] = [];
  const sentences = text.split(/(?<=[۔!؟])\s+/).filter(Boolean);
  let cur = '';
  const flush = () => {
    if (cur.trim()) {
      out.push(cur.trim());
      cur = '';
    }
  };
  for (const s of sentences) {
    if (s.length > maxLen) {
      flush();
      const words = s.split(/\s+/);
      for (const w of words) {
        const next = cur ? `${cur} ${w}` : w;
        if (next.length <= maxLen) cur = next;
        else {
          flush();
          cur = w.slice(0, maxLen);
        }
      }
      flush();
    } else {
      const next = cur ? `${cur} ${s}` : s;
      if (next.length <= maxLen) cur = next;
      else {
        flush();
        cur = s;
      }
    }
  }
  flush();
  return out.slice(0, 16);
}

async function synthesizeWithEdgeNeural(
  fullText: string,
  voice: UrduVoiceId
): Promise<{ audioBase64: string; mimeType: string }> {
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 7000,
    synthesisTimeoutMs: 15000,
  });
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(fullText, { rate: '-6%' });
    const bufs: Buffer[] = [];
    for await (const chunk of audioStream) {
      bufs.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const merged = Buffer.concat(bufs);
    if (merged.length < 128) {
      throw new Error('Edge Neural TTS returned empty audio');
    }
    return {
      audioBase64: merged.toString('base64'),
      mimeType: 'audio/mpeg',
    };
  } finally {
    try {
      tts.close();
    } catch {
      // Ignore close error
    }
  }
}

async function synthesizeChunkWithGoogleUrdu(
  chunkText: string
): Promise<{ audioBase64: string; mimeType: string }> {
  const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=ur&q=${encodeURIComponent(
    chunkText
  )}`;
  const resp = await fetch(ttsUrl, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    },
  });
  if (!resp.ok) {
    throw new Error(`Google Urdu TTS failed with status ${resp.status}`);
  }
  const arrBuf = await resp.arrayBuffer();
  if (arrBuf.byteLength < 64) {
    throw new Error('Google Urdu TTS returned empty audio');
  }
  return {
    audioBase64: Buffer.from(arrBuf).toString('base64'),
    mimeType: 'audio/mpeg',
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }

  try {
    const ip = getClientIp(req);
    const retryAfter = Math.max(
      checkRateLimit(`tts1m:${ip}`, 60_000, 30),
      checkRateLimit(`tts1h:${ip}`, 3600_000, 200)
    );
    if (retryAfter > 0) {
      res.setHeader('Retry-After', String(retryAfter));
      return sendJson(res, 429, { error: 'Too many audio requests. Please wait a moment.' });
    }

    const body = (await readJsonBody(req)) as {
      text?: unknown;
      chunks?: unknown;
      voice?: unknown;
    };
    const voice = normalizeVoice(body?.voice);

    const chunkList = Array.isArray(body?.chunks)
      ? body.chunks.slice(0, 16).map((c) => sanitizeText(c, 220)).filter((c) => c.length >= 2)
      : [];
    const fullText = sanitizeText(body?.text, 2200) || chunkList.join(' ');

    if (!fullText || fullText.length < 2) {
      return sendJson(res, 400, { error: 'Valid Urdu text is required.' });
    }

    const cacheKey = crypto.createHash('sha256').update(`${voice}::${fullText}`).digest('hex');
    const cached = ttsCache.get(cacheKey);
    if (cached) {
      return sendJson(res, 200, {
        chunks: cached,
        audioBase64: cached[0]?.audioBase64,
        mimeType: cached[0]?.mimeType || 'audio/mpeg',
        voice,
      });
    }

    let audioChunks: Array<{ audioBase64: string; mimeType: string }> = [];
    let engine = 'edge-neural';

    try {
      const edgeAudio = await synthesizeWithEdgeNeural(fullText, voice);
      audioChunks = [edgeAudio];
    } catch {
      engine = 'google-ur';
      const fallbackChunks = chunkList.length > 0 ? chunkList : splitUrduIntoChunks(fullText);
      audioChunks = await Promise.all(
        fallbackChunks.map((c) => synthesizeChunkWithGoogleUrdu(c))
      );
    }

    if (ttsCache.size >= 150) {
      const oldestKey = ttsCache.keys().next().value;
      if (oldestKey) ttsCache.delete(oldestKey);
    }
    ttsCache.set(cacheKey, audioChunks);

    return sendJson(res, 200, {
      chunks: audioChunks,
      audioBase64: audioChunks[0]?.audioBase64,
      mimeType: audioChunks[0]?.mimeType || 'audio/mpeg',
      voice,
      engine,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'PAYLOAD_TOO_LARGE') {
      return sendJson(res, 413, { error: 'Text payload is too large.' });
    }
    return sendJson(res, 500, { error: 'Unable to generate Urdu speech right now.' });
  }
}
