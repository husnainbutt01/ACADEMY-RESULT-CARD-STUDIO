import { Loader2, Square, Volume2, VolumeX } from './Icons';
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
    <span className="urdu-voice__label" aria-hidden="true">
      <span className="urdu-voice__label--2" />
      <span className="urdu-voice__label--3" />
      <span className="urdu-voice__label--4" />
      <span className="urdu-voice__label--5" />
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

      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        const playedViaBridge = await playNoReferrerGoogleUrdu(script.chunks, seqId);
        if (playedViaBridge || seqId !== playSeqRef.current) return;
      }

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
        className={`rs-inline-flex rs-items-center rs-gap-2 rs-px-3_5 rs-py-2 rs-text-xs rs-font-extrabold rs-text-white rs-rounded-xl rs-shadow-sm rs-transition-all rs-whitespace-nowrap rs-shrink-0 rs-cursor-pointer ${
          speaking || preparingAudio
            ? 'rs-bg-gradient-to-r rs-from-rose-600 rs-to-red-600'
            : 'rs-bg-gradient-to-r rs-from-indigo-600 rs-via-purple-600 rs-to-fuchsia-600 rs-h-opacity-95'
        }`}
        title="نتیجہ پاکستانی اردو آواز میں سنیں"
      >
        {preparingAudio ? (
          <>
            <Loader2 className="urdu-voice__icon" />
            <span>آواز تیار ہو رہی ہے...</span>
          </>
        ) : speaking ? (
          <>
            <AudioWaveIndicator />
            <span>روکیں (Stop)</span>
            <Square className="urdu-voice__icon--2" />
          </>
        ) : (
          <>
            <Volume2 className="urdu-voice__icon--3" />
            <span>نتیجہ سنیں</span>
          </>
        )}
      </button>
    );
  }

  return (
    <div className="urdu-voice__box no-print">
      <div className="urdu-voice__box--2">
        <div className="urdu-voice__box--3">
          <div
            className={`rs-w-11 rs-h-11 rs-rounded-2xl rs-flex rs-items-center rs-justify-center rs-shrink-0 rs-text-white rs-shadow-sm ${
              speaking || preparingAudio
                ? 'rs-bg-gradient-to-br rs-from-rose-500 rs-to-red-600'
                : 'rs-bg-gradient-to-br rs-from-indigo-600 rs-to-purple-600'
            }`}
          >
            {voiceError ? (
              <VolumeX className="urdu-voice__icon--4" />
            ) : speaking ? (
              <AudioWaveIndicator />
            ) : preparingAudio ? (
              <Loader2 className="urdu-voice__icon--5" />
            ) : (
              <Volume2 className="urdu-voice__icon--4" />
            )}
          </div>
          <div className="urdu-voice__box--4">
            <h3 className="urdu-voice__subheading">
              نتیجہ سنیں (Result Suniye)
            </h3>
            <p className="urdu-voice__text">
              {preparingAudio
                ? 'آواز تیار ہو رہی ہے...'
                : speaking
                  ? 'پاکستانی اردو نیچرل وائس میں نتیجہ سنایا جا رہا ہے...'
                  : 'والدین کے لیے ایک کلک میں صاف پاکستانی اردو آواز میں نتیجہ سنیں'}
            </p>
          </div>
        </div>

        <div className="urdu-voice__box--5">
          <div
            className="urdu-voice__box--6"
            role="group"
            aria-label="Urdu Voice Selection"
          >
            <button
              type="button"
              onClick={() => handleVoiceSwitch('ur-PK-UzmaNeural')}
              className={`rs-px-2_5 rs-py-1_5 rs-rounded-lg rs-transition-colors rs-cursor-pointer ${
                selectedVoice === 'ur-PK-UzmaNeural'
                  ? 'rs-bg-indigo-600 rs-text-white rs-shadow-xs'
                  : 'rs-text-slate-600 rs-h-text-slate-900'
              }`}
              title="Uzma (Female Pakistani Urdu)"
            >
              عظمیٰ
            </button>
            <button
              type="button"
              onClick={() => handleVoiceSwitch('ur-PK-AsadNeural')}
              className={`rs-px-2_5 rs-py-1_5 rs-rounded-lg rs-transition-colors rs-cursor-pointer ${
                selectedVoice === 'ur-PK-AsadNeural'
                  ? 'rs-bg-indigo-600 rs-text-white rs-shadow-xs'
                  : 'rs-text-slate-600 rs-h-text-slate-900'
              }`}
              title="Asad (Male Pakistani Urdu)"
            >
              اسد
            </button>
          </div>

          <button
            type="button"
            onClick={handleToggle}
            className={`rs-inline-flex rs-items-center rs-gap-2 rs-px-4 rs-py-2_5 rs-text-xs rs-sm-text-sm rs-font-extrabold rs-text-white rs-rounded-xl rs-shadow-md rs-transition-all rs-cursor-pointer rs-shrink-0 ${
              speaking || preparingAudio
                ? 'rs-bg-gradient-to-r rs-from-rose-600 rs-to-red-600 rs-h-from-rose-500 rs-h-to-red-500'
                : 'rs-bg-gradient-to-r rs-from-indigo-600 rs-via-purple-600 rs-to-fuchsia-600 rs-h-opacity-95'
            }`}
          >
            {preparingAudio ? (
              <>
                <Loader2 className="urdu-voice__icon--6" />
                <span>آواز تیار ہو رہی ہے...</span>
              </>
            ) : speaking ? (
              <>
                <AudioWaveIndicator />
                <span>روکیں (Stop)</span>
                <Square className="urdu-voice__icon--7" />
              </>
            ) : (
              <>
                <Volume2 className="urdu-voice__icon--3" />
                <span>نتیجہ سنیں</span>
              </>
            )}
          </button>
        </div>
      </div>

      {showTranscript && (
        <div className="urdu-voice__box--7">
          <p
            dir="rtl"
            className="urdu-voice__text--2"
          >
            {script.urduText}
          </p>
          {voiceError && (
            <p dir="rtl" className="urdu-voice__text--3">
              {voiceError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
