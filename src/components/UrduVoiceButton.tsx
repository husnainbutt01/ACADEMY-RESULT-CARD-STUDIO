import { Loader2, Square, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  generateUrduVoiceScript,
  isSpeechSynthesisSupported,
  pickBestUrduVoice,
  stopUrduVoice,
  waitForSpeechVoices,
  type UrduVoiceInput,
} from '../utils/urduVoiceSummary';

export type PakistaniUrduVoiceId = 'ur-PK-UzmaNeural' | 'ur-PK-AsadNeural';

interface UrduVoiceButtonProps {
  input: UrduVoiceInput;
  variant?: 'banner' | 'compact';
  showTranscriptDefault?: boolean;
}

function AudioWaveIndicator() {
  return (
    <span className="inline-flex items-end gap-[2px] h-3.5 shrink-0" aria-hidden="true">
      <span className="w-[3px] h-2 bg-current rounded-full animate-pulse" />
      <span className="w-[3px] h-3.5 bg-current rounded-full animate-bounce" />
      <span className="w-[3px] h-2.5 bg-current rounded-full animate-pulse" />
      <span className="w-[3px] h-3 bg-current rounded-full animate-bounce" />
    </span>
  );
}

const PAUSE_BETWEEN_CHUNKS_MS = 180;
const SILENT_WAV_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

function base64ToBlobUrl(audioBase64: string, mimeType: string): string {
  const binaryStr = atob(audioBase64);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i += 1) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/mpeg' });
  return URL.createObjectURL(blob);
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function UrduVoiceButton({
  input,
  variant = 'banner',
  showTranscriptDefault = false,
}: UrduVoiceButtonProps) {
  const [speaking, setSpeaking] = useState(false);
  const [preparingAudio, setPreparingAudio] = useState(false);
  const [showTranscript, setShowTranscript] = useState(showTranscriptDefault);
  const [selectedVoice, setSelectedVoice] = useState<PakistaniUrduVoiceId>('ur-PK-UzmaNeural');
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const iframeBridgeRef = useRef<HTMLIFrameElement | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const blobCacheRef = useRef<Map<string, string[]>>(new Map());
  const abortRef = useRef<AbortController | null>(null);
  const playSeqRef = useRef(0);

  const script = useMemo(() => generateUrduVoiceScript(input), [input]);

  const removeIframeBridge = useCallback(() => {
    if (iframeBridgeRef.current) {
      iframeBridgeRef.current.remove();
      iframeBridgeRef.current = null;
    }
  }, []);

  const stopAllPlayback = useCallback(() => {
    playSeqRef.current += 1;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    stopUrduVoice();
    utteranceRef.current = null;
    removeIframeBridge();
    if (audioRef.current) {
      try {
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {
        // Ignore audio pause errors
      }
    }
    setPreparingAudio(false);
    setSpeaking(false);
  }, [removeIframeBridge]);

  useEffect(() => {
    const cacheMap = blobCacheRef.current;
    return () => {
      stopAllPlayback();
      cacheMap.forEach((urls) => urls.forEach((u) => URL.revokeObjectURL(u)));
      cacheMap.clear();
      audioRef.current = null;
    };
  }, [stopAllPlayback]);

  // Stop active playback if the viewed student record changes
  useEffect(() => {
    stopAllPlayback();
  }, [script.urduText, stopAllPlayback]);

  const playUrlSequence = useCallback(
    async (urls: string[], seqId: number): Promise<void> => {
      const audio = audioRef.current || new Audio();
      audioRef.current = audio;

      setPreparingAudio(false);
      setSpeaking(true);

      for (let i = 0; i < urls.length; i += 1) {
        if (seqId !== playSeqRef.current) return;

        await new Promise<void>((resolve, reject) => {
          audio.onended = () => resolve();
          audio.onerror = () => reject(new Error('Audio chunk playback failed'));
          audio.src = urls[i];
          const playPromise = audio.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch((err) => reject(err));
          }
        });

        if (seqId !== playSeqRef.current) return;

        if (i < urls.length - 1) {
          await waitMs(PAUSE_BETWEEN_CHUNKS_MS);
        }
      }

      if (seqId === playSeqRef.current) {
        setSpeaking(false);
        setPreparingAudio(false);
      }
    },
    []
  );

  // Clean no-referrer bridge for static hosts (e.g. Firebase Hosting) where /api/tts is not routed
  const playNoReferrerGoogleUrdu = useCallback(
    (chunks: string[], seqId: number): Promise<boolean> => {
      return new Promise((resolve) => {
        if (typeof document === 'undefined' || chunks.length === 0) {
          resolve(false);
          return;
        }
        removeIframeBridge();

        const iframe = document.createElement('iframe');
        iframe.setAttribute('referrerpolicy', 'no-referrer');
        iframe.setAttribute('sandbox', 'allow-scripts');
        iframe.className = 'sr-only w-0 h-0 border-0 opacity-0 pointer-events-none';
        iframe.title = 'Urdu Voice Player';

        const encodedChunks = JSON.stringify(chunks);
        iframe.srcdoc = `<!doctype html><html><head><meta name="referrer" content="no-referrer"></head><body><script>
          (function() {
            var chunks = ${encodedChunks};
            var idx = 0;
            var audio = new Audio();
            function notify(type) {
              try { window.parent.postMessage({ source: 'rs-urdu-tts', seqId: ${seqId}, type: type }, '*'); } catch (e) {}
            }
            function playNext() {
              if (idx >= chunks.length) { notify('done'); return; }
              var text = chunks[idx++];
              audio.src = 'https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=ur&q=' + encodeURIComponent(text);
              audio.onplaying = function() { notify('playing'); };
              audio.onended = function() { setTimeout(playNext, ${PAUSE_BETWEEN_CHUNKS_MS}); };
              audio.onerror = function() { notify('error'); };
              var p = audio.play();
              if (p && p.catch) p.catch(function() { notify('error'); });
            }
            playNext();
          })();
        </script></body></html>`;

        let settled = false;
        const cleanup = () => {
          window.removeEventListener('message', onMsg);
          clearTimeout(timer);
        };

        const onMsg = (e: MessageEvent) => {
          if (e.source !== iframe.contentWindow) return;
          const payload = e.data as { source?: string; seqId?: number; type?: string } | null;
          if (!payload || payload.source !== 'rs-urdu-tts' || payload.seqId !== seqId) return;
          if (payload.type === 'playing') {
            setPreparingAudio(false);
            setSpeaking(true);
          } else if (payload.type === 'done') {
            cleanup();
            removeIframeBridge();
            if (!settled) {
              settled = true;
              setSpeaking(false);
              setPreparingAudio(false);
              resolve(true);
            }
          } else if (payload.type === 'error') {
            cleanup();
            removeIframeBridge();
            if (!settled) {
              settled = true;
              resolve(false);
            }
          }
        };

        const timer = setTimeout(() => {
          cleanup();
          removeIframeBridge();
          if (!settled) {
            settled = true;
            resolve(false);
          }
        }, 12000);

        window.addEventListener('message', onMsg);
        iframeBridgeRef.current = iframe;
        document.body.appendChild(iframe);
      });
    },
    [removeIframeBridge]
  );

  const playOfflineUrduSpeech = useCallback(
    async (text: string, seqId: number): Promise<boolean> => {
      if (!isSpeechSynthesisSupported()) return false;
      const voices = await waitForSpeechVoices(600);
      if (seqId !== playSeqRef.current) return true;

      const { voice, isAuthenticUrdu } = pickBestUrduVoice(voices);
      if (!voice || !isAuthenticUrdu) return false;

      return new Promise((resolve) => {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.voice = voice;
        utterance.lang = /^ur[-_]in$/i.test(voice.lang) ? 'ur-IN' : 'ur-PK';
        utterance.rate = 0.92;
        utterance.pitch = 1.0;

        let started = false;
        utterance.onstart = () => {
          if (seqId !== playSeqRef.current) return;
          started = true;
          setPreparingAudio(false);
          setSpeaking(true);
        };
        utterance.onend = () => {
          if (seqId === playSeqRef.current) {
            setSpeaking(false);
            setPreparingAudio(false);
          }
          utteranceRef.current = null;
          resolve(true);
        };
        utterance.onerror = () => {
          utteranceRef.current = null;
          if (seqId === playSeqRef.current) {
            setSpeaking(false);
            setPreparingAudio(false);
          }
          resolve(started);
        };

        utteranceRef.current = utterance;
        try {
          window.speechSynthesis.speak(utterance);
        } catch {
          utteranceRef.current = null;
          resolve(false);
        }
      });
    },
    []
  );

  const startPlayback = useCallback(
    async (voiceId: PakistaniUrduVoiceId) => {
      stopAllPlayback();
      const seqId = playSeqRef.current;
      setShowTranscript(true);
      setVoiceError(null);
      setPreparingAudio(true);

      // Synchronously unlock HTML5 <audio> inside user click gesture for iOS Safari / Android Chrome
      try {
        const audio = audioRef.current || new Audio();
        audioRef.current = audio;
        audio.src = SILENT_WAV_URI;
        await audio.play().catch(() => {});
        audio.pause();
      } catch {
        // Non-fatal unlock attempt
      }

      if (seqId !== playSeqRef.current) return;

      const cacheKey = `${voiceId}::${script.urduText}`;
      const cachedUrls = blobCacheRef.current.get(cacheKey);
      if (cachedUrls && cachedUrls.length > 0) {
        try {
          await playUrlSequence(cachedUrls, seqId);
          return;
        } catch {
          cachedUrls.forEach((u) => URL.revokeObjectURL(u));
          blobCacheRef.current.delete(cacheKey);
        }
      }

      // 1. Primary Method: Free Unlimited Edge Neural Urdu TTS (/api/tts) with built-in Google ur fallback
      try {
        const controller = new AbortController();
        abortRef.current = controller;

        const resp = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: script.urduText,
            chunks: script.chunks,
            voice: voiceId,
          }),
          signal: controller.signal,
        });

        if (seqId !== playSeqRef.current) return;

        const contentType = resp.headers.get('content-type') || '';
        if (resp.ok && contentType.includes('application/json')) {
          const data = (await resp.json()) as {
            chunks?: Array<{ audioBase64?: string; mimeType?: string }>;
            audioBase64?: string;
            mimeType?: string;
          };

          const rawChunks =
            Array.isArray(data.chunks) && data.chunks.length > 0
              ? data.chunks
              : data.audioBase64
                ? [{ audioBase64: data.audioBase64, mimeType: data.mimeType || 'audio/mpeg' }]
                : [];

          const blobUrls = rawChunks
            .filter((c): c is { audioBase64: string; mimeType?: string } => Boolean(c?.audioBase64))
            .map((c) => base64ToBlobUrl(c.audioBase64, c.mimeType || 'audio/mpeg'));

          if (blobUrls.length > 0) {
            blobCacheRef.current.set(cacheKey, blobUrls);
            await playUrlSequence(blobUrls, seqId);
            return;
          }
        }
      } catch (err) {
        if (seqId !== playSeqRef.current) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }

      if (seqId !== playSeqRef.current) return;

      // 2. Fallback when /api/tts is unavailable (e.g. static host) -> free chunked Google Urdu TTS
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        const playedViaBridge = await playNoReferrerGoogleUrdu(script.chunks, seqId);
        if (playedViaBridge || seqId !== playSeqRef.current) return;
      }

      // 3. Offline Fallback if device has an Urdu voice pack installed
      const playedOffline = await playOfflineUrduSpeech(script.urduText, seqId);
      if (playedOffline || seqId !== playSeqRef.current) return;

      setPreparingAudio(false);
      setSpeaking(false);
      setVoiceError(
        typeof navigator !== 'undefined' && !navigator.onLine
          ? 'آڈیو چلانے کے لیے انٹرنیٹ آن کریں۔ آپ نیچے پورا نتیجہ صاف اردو میں پڑھ سکتے ہیں۔'
          : 'اس وقت آڈیو سروس سے رابطہ نہیں ہو سکا۔ براہِ کرم دوبارہ کوشش کریں یا نیچے صاف اردو میں نتیجہ پڑھیں۔'
      );
    },
    [
      playNoReferrerGoogleUrdu,
      playOfflineUrduSpeech,
      playUrlSequence,
      script.chunks,
      script.urduText,
      stopAllPlayback,
    ]
  );

  const handleToggle = () => {
    if (speaking || preparingAudio) {
      stopAllPlayback();
    } else {
      void startPlayback(selectedVoice);
    }
  };

  const handleVoiceSwitch = (nextVoice: PakistaniUrduVoiceId) => {
    setSelectedVoice(nextVoice);
    if (speaking || preparingAudio) {
      void startPlayback(nextVoice);
    }
  };

  if (variant === 'compact') {
    return (
      <button
        type="button"
        onClick={handleToggle}
        className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-extrabold text-white rounded-xl shadow-sm transition-all whitespace-nowrap shrink-0 cursor-pointer ${
          speaking || preparingAudio
            ? 'bg-gradient-to-r from-rose-600 to-red-600'
            : 'bg-gradient-to-r from-indigo-600 via-purple-600 to-fuchsia-600 hover:opacity-95'
        }`}
        title="نتیجہ پاکستانی اردو آواز میں سنیں"
      >
        {preparingAudio ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>آواز تیار ہو رہی ہے...</span>
          </>
        ) : speaking ? (
          <>
            <AudioWaveIndicator />
            <span>روکیں (Stop)</span>
            <Square className="w-3 h-3 fill-current shrink-0" />
          </>
        ) : (
          <>
            <Volume2 className="w-4 h-4 shrink-0" />
            <span>نتیجہ سنیں</span>
          </>
        )}
      </button>
    );
  }

  return (
    <div className="no-print rounded-2xl border-2 border-indigo-200 bg-gradient-to-br from-indigo-50 via-purple-50 to-white p-4 shadow-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 text-white shadow-sm ${
              speaking || preparingAudio
                ? 'bg-gradient-to-br from-rose-500 to-red-600'
                : 'bg-gradient-to-br from-indigo-600 to-purple-600'
            }`}
          >
            {voiceError ? (
              <VolumeX className="w-5 h-5" />
            ) : speaking ? (
              <AudioWaveIndicator />
            ) : preparingAudio ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Volume2 className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 leading-tight">
              نتیجہ سنیں (Result Suniye)
            </h3>
            <p className="text-[11px] sm:text-xs text-slate-600">
              {preparingAudio
                ? 'آواز تیار ہو رہی ہے...'
                : speaking
                  ? 'پاکستانی اردو نیچرل وائس میں نتیجہ سنایا جا رہا ہے...'
                  : 'والدین کے لیے ایک کلک میں صاف پاکستانی اردو آواز میں نتیجہ سنیں'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            className="inline-flex items-center rounded-xl border border-indigo-200 bg-white p-0.5 text-[11px] font-bold"
            role="group"
            aria-label="Urdu Voice Selection"
          >
            <button
              type="button"
              onClick={() => handleVoiceSwitch('ur-PK-UzmaNeural')}
              className={`px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer ${
                selectedVoice === 'ur-PK-UzmaNeural'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Uzma (Female Pakistani Urdu)"
            >
              عظمیٰ
            </button>
            <button
              type="button"
              onClick={() => handleVoiceSwitch('ur-PK-AsadNeural')}
              className={`px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer ${
                selectedVoice === 'ur-PK-AsadNeural'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Asad (Male Pakistani Urdu)"
            >
              اسد
            </button>
          </div>

          <button
            type="button"
            onClick={handleToggle}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white rounded-xl shadow-md transition-all cursor-pointer shrink-0 ${
              speaking || preparingAudio
                ? 'bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500'
                : 'bg-gradient-to-r from-indigo-600 via-purple-600 to-fuchsia-600 hover:opacity-95'
            }`}
          >
            {preparingAudio ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>آواز تیار ہو رہی ہے...</span>
              </>
            ) : speaking ? (
              <>
                <AudioWaveIndicator />
                <span>روکیں (Stop)</span>
                <Square className="w-3.5 h-3.5 fill-current shrink-0" />
              </>
            ) : (
              <>
                <Volume2 className="w-4 h-4 shrink-0" />
                <span>نتیجہ سنیں</span>
              </>
            )}
          </button>
        </div>
      </div>

      {showTranscript && (
        <div className="rounded-xl bg-white border border-indigo-100 p-3.5 space-y-2 text-xs">
          <p
            dir="rtl"
            className="text-sm sm:text-[15px] font-bold text-slate-900 leading-loose text-right"
          >
            {script.urduText}
          </p>
          {voiceError && (
            <p dir="rtl" className="text-[11px] font-semibold text-amber-700 text-right">
              {voiceError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
