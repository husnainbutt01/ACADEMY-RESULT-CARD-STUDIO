import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  MessageCircle,
  Phone,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { ComputedStudentResult, SchoolClass, SchoolConfig } from '../types/school';
import {
  isStudentResultQrSynced,
  publishVerifiedResultWithStatus,
} from '../utils/resultVerification';
import {
  buildWhatsAppResultMessage,
  buildWhatsAppShareUrl,
  getSavedParentPhone,
  normalizeWhatsAppPhone,
  saveParentPhone,
} from '../utils/whatsappShare';

interface WhatsAppShareModalProps {
  schoolConfig: SchoolConfig;
  schoolClass: SchoolClass;
  result: ComputedStudentResult;
  onClose: () => void;
}

export function WhatsAppShareModal({
  schoolConfig,
  schoolClass,
  result,
  onClose,
}: WhatsAppShareModalProps) {
  const s = result.student;
  const [phone, setPhone] = useState(() =>
    getSavedParentPhone(schoolClass.id, s.id, s.rollNo)
  );
  const [message, setMessage] = useState(() =>
    buildWhatsAppResultMessage({ schoolConfig, schoolClass, result })
  );
  const [copied, setCopied] = useState(false);
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [syncError, setSyncError] = useState<string>('');

  const syncVerificationRecord = useCallback(
    async (force = false) => {
      if (schoolConfig.showQrCode === false) {
        setSyncState('synced');
        setSyncError('');
        return;
      }
      if (syncState === 'syncing') return;
      setSyncState('syncing');
      setSyncError('');
      try {
        const outcome = await publishVerifiedResultWithStatus(schoolConfig, schoolClass, result, {
          force,
          queueIfOffline: false,
        });
        if (outcome.ok) {
          setSyncState('synced');
        } else {
          setSyncState('error');
          setSyncError(outcome.error || 'Could not sync QR verification link.');
        }
      } catch (err) {
        setSyncState('error');
        setSyncError(
          err instanceof Error ? err.message : 'Could not sync QR verification link.'
        );
      }
    },
    [schoolConfig, schoolClass, result, syncState]
  );

  useEffect(() => {
    setPhone(getSavedParentPhone(schoolClass.id, s.id, s.rollNo));
    setMessage(buildWhatsAppResultMessage({ schoolConfig, schoolClass, result }));
    setCopied(false);
    if (schoolConfig.showQrCode === false) {
      setSyncState('synced');
      setSyncError('');
      return;
    }
    const alreadySynced = isStudentResultQrSynced(schoolConfig, schoolClass, result);
    setSyncState(alreadySynced ? 'synced' : 'idle');
    setSyncError('');
  }, [schoolConfig, schoolClass, result, s.id, s.rollNo]);

  const handlePhoneChange = (nextVal: string) => {
    setPhone(nextVal);
    saveParentPhone(schoolClass.id, nextVal, s.id, s.rollNo);
  };

  const waUrl = buildWhatsAppShareUrl(phone, message);
  const normalizedPhone = normalizeWhatsAppPhone(phone);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wa-share-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] flex flex-col bg-white rounded-2xl border border-emerald-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-r from-[#25D366] to-[#128C7E] px-5 py-4 flex items-center justify-between text-white shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
              <MessageCircle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h3 id="wa-share-title" className="text-base font-extrabold leading-tight">
                Send Result on WhatsApp
              </h3>
              <p className="text-[11px] text-emerald-50">
                {s.name} · Roll #{s.rollNo} · Class {schoolClass.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close WhatsApp share modal"
            className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {schoolConfig.showQrCode !== false && syncState === 'idle' && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="font-semibold">QR link not yet published to cloud.</span>
              </div>
              <button
                type="button"
                onClick={() => void syncVerificationRecord(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#3d5af1] hover:bg-[#324ad1] text-white text-[11px] font-bold shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Save &amp; Sync QR
              </button>
            </div>
          )}
          {schoolConfig.showQrCode !== false && syncState === 'syncing' && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-600">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 shrink-0" />
              <span>Syncing QR...</span>
            </div>
          )}
          {schoolConfig.showQrCode !== false && syncState === 'synced' && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>QR Synced ✓ — ready for parents to scan.</span>
            </div>
          )}
          {schoolConfig.showQrCode !== false && syncState === 'error' && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                <span className="truncate font-semibold">{syncError}</span>
              </div>
              <button
                type="button"
                onClick={() => void syncVerificationRecord(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Retry Sync
              </button>
            </div>
          )}

          <div>
            <label
              htmlFor="wa-parent-phone"
              className="block text-xs font-bold text-slate-800 mb-1"
            >
              Parent WhatsApp Number (optional — auto-saved)
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="wa-parent-phone"
                type="tel"
                value={phone}
                onChange={(e) => handlePhoneChange(e.target.value)}
                placeholder="e.g. 0300-1234567 ya +92 300 1234567"
                className="w-full pl-9 pr-3 py-2 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-emerald-600"
              />
            </div>
            <p className="text-[10px] text-slate-500 mt-1">
              {normalizedPhone
                ? `Ready to send directly to +${normalizedPhone}`
                : 'Number khali chhor dein to WhatsApp mein khud contact choose kar sakte hain.'}
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="wa-message-preview"
                className="text-xs font-bold text-slate-800"
              >
                Ready-Made Result Message
              </label>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {copied ? 'Copied!' : 'Copy Text'}
              </button>
            </div>
            <textarea
              id="wa-message-preview"
              rows={10}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full px-3 py-2.5 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-300 rounded-xl leading-relaxed focus:outline-none focus:border-emerald-600"
            />
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
          >
            Close
          </button>
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-[#25D366] to-[#128C7E] hover:opacity-95 rounded-xl shadow-sm transition-opacity"
          >
            <MessageCircle className="w-4 h-4" aria-hidden="true" />
            Send on WhatsApp
            <ExternalLink className="w-3.5 h-3.5 opacity-90" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}
