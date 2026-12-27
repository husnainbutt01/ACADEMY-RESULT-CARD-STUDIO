import { Square, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  generateUrduVoiceScript,
  isSpeechSynthesisSupported,
  pickBestUrduVoice,
  stopUrduVoice,
  type UrduVoiceInput,
} from '../utils/urduVoiceSummary';

interface UrduVoiceButtonProps {
  input: UrduVoiceInput;
  variant?: 'banner' | 'compact';
  showTranscriptDefault?: boolean;
}

export function UrduVoiceButton({
  input,
  variant = 'banner',
  showTranscriptDefault = false,
}: UrduVoiceButtonProps) {
  const [speaking, setSpeaking] = useState(false);
  const [showTranscript, setShowTranscript] = useState(showTranscriptDefault);
  const [usedFallbackNotice, setUsedFallbackNotice] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  const script = useMemo(() => generateUrduVoiceScript(input), [input]);

  useEffect(() => {
    setUnsupported(!isSpeechSynthesisSupported());
    return () => {
      stopUrduVoice();
    };
  }, []);

  // Preload browser voices early on mobile Safari / Chrome
  useEffect(() => {
    if (!isSpeechSynthesisSupported()) return;
    try {
      window.speechSynthesis.getVoices();
    } catch {
      // Ignore
    }
  }, []);

  const handleStop = useCallback(() => {
    stopUrduVoice();
    utteranceRef.current = null;
    setSpeaking(false);
  }, []);

  const handlePlay = useCallback(() => {
    if (!isSpeechSynthesisSupported()) {
      setUnsupported(true);
      setShowTranscript(true);
      return;
    }

    stopUrduVoice();
    const synth = window.speechSynthesis;
    const voices = synth.getVoices();
    const { voice, useUrduScript } = pickBestUrduVoice(voices);
    const textToSpeak = useUrduScript ? script.urduText : script.romanUrduText;
    setUsedFallbackNotice(!useUrduScript);

    const utterance = new SpeechSynthesisUtterance(textToSpeak);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = 'ur-PK';
    }
    utterance.rate = useUrduScript ? 0.92 : 0.88;
    utterance.pitch = 1.0;

    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => {
      setSpeaking(false);
      utteranceRef.current = null;
    };
    utterance.onerror = () => {
      setSpeaking(false);
      utteranceRef.current = null;
    };

    utteranceRef.current = utterance;
    setSpeaking(true);
    setShowTranscript(true);

    try {
      synth.speak(utterance);
    } catch {
      setSpeaking(false);
    }
  }, [script.romanUrduText, script.urduText]);

  const handleToggle = () => {
    if (speaking) handleStop();
    else handlePlay();
  };

  if (variant === 'compact') {
    return (
      <button
        type="button"
        onClick={handleToggle}
        className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold text-white rounded-xl shadow-sm transition-all whitespace-nowrap shrink-0 cursor-pointer ${
          speaking
            ? 'bg-gradient-to-r from-rose-600 to-red-600 animate-pulse'
            : 'bg-gradient-to-r from-indigo-600 via-purple-600 to-fuchsia-600 hover:opacity-95'
        }`}
        title="Bache ka result Urdu awaaz mein suniye"
      >
        {speaking ? (
          <>
            <Square className="w-3.5 h-3.5 fill-current" />
            Stop Audio
          </>
        ) : (
          <>
            <Volume2 className="w-4 h-4" />
            Result Suniye (اردو)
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
              speaking
                ? 'bg-gradient-to-br from-rose-500 to-red-600'
                : 'bg-gradient-to-br from-indigo-600 to-purple-600'
            }`}
          >
            {unsupported ? (
              <VolumeX className="w-5 h-5" />
            ) : (
              <Volume2 className={`w-5 h-5 ${speaking ? 'animate-bounce' : ''}`} />
            )}
          </div>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 leading-tight">
              Result Suniye (اردو)
            </h3>
            <p className="text-[11px] sm:text-xs text-slate-600">
              {speaking
                ? 'Urdu awaaz mein result sunaya ja raha hai...'
                : 'Walidain ke liye ek click mein bol kar result sunayen'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleToggle}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white rounded-xl shadow-md transition-all cursor-pointer shrink-0 ${
            speaking
              ? 'bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500'
              : 'bg-gradient-to-r from-indigo-600 via-purple-600 to-fuchsia-600 hover:opacity-95'
          }`}
        >
          {speaking ? (
            <>
              <Square className="w-4 h-4 fill-current" />
              Rok Dein (Stop)
            </>
          ) : (
            <>
              <Volume2 className="w-4 h-4" />
              Result Suniye (اردو)
            </>
          )}
        </button>
      </div>

      {showTranscript && (
        <div className="rounded-xl bg-white border border-indigo-100 p-3.5 space-y-2 text-xs">
          <p
            dir="rtl"
            className="text-sm sm:text-[15px] font-bold text-slate-900 leading-loose text-right"
          >
            {script.urduText}
          </p>
          <p className="text-[11px] text-slate-600 leading-relaxed border-t border-slate-100 pt-2">
            {script.romanUrduText}
          </p>
          {unsupported && (
            <p className="text-[10px] font-semibold text-amber-700">
              Is browser mein direct audio support nahi hai — upar likha hua Urdu aur Roman Urdu khulasa parh sakte hain.
            </p>
          )}
          {!unsupported && usedFallbackNotice && speaking && (
            <p className="text-[10px] font-medium text-indigo-700">
              Note: Aap ke device par Urdu voice install nahi thi, is liye saaf Roman Urdu awaaz mein parha ja raha hai.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
