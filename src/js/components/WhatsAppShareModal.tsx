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
} from './Icons';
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
      className="whatsapp-modal__box no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wa-share-title"
      onClick={onClose}
    >
      <div
        className="whatsapp-modal__box--2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="whatsapp-modal__box--3">
          <div className="whatsapp-modal__box--4">
            <div className="whatsapp-modal__box--5">
              <MessageCircle className="whatsapp-modal__icon" aria-hidden="true" />
            </div>
            <div>
              <h3 id="wa-share-title" className="whatsapp-modal__subheading">
                Send Result on WhatsApp
              </h3>
              <p className="whatsapp-modal__text">
                {s.name} · Roll #{s.rollNo} · Class {schoolClass.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close WhatsApp share modal"
            className="whatsapp-modal__btn"
          >
            <X className="whatsapp-modal__icon--2" />
          </button>
        </div>

        <div className="whatsapp-modal__box--6">
          {schoolConfig.showQrCode !== false && syncState === 'idle' && (
            <div className="whatsapp-modal__box--7">
              <div className="whatsapp-modal__box--8">
                <AlertTriangle className="whatsapp-modal__icon--3" />
                <span className="whatsapp-modal__label">QR link not yet published to cloud.</span>
              </div>
              <button
                type="button"
                onClick={() => void syncVerificationRecord(true)}
                className="whatsapp-modal__btn--2"
              >
                <RefreshCw className="whatsapp-modal__icon--4" />
                Save &amp; Sync QR
              </button>
            </div>
          )}
          {schoolConfig.showQrCode !== false && syncState === 'syncing' && (
            <div className="whatsapp-modal__box--9">
              <Loader2 className="whatsapp-modal__icon--5" />
              <span>Syncing QR...</span>
            </div>
          )}
          {schoolConfig.showQrCode !== false && syncState === 'synced' && (
            <div className="whatsapp-modal__box--10">
              <ShieldCheck className="whatsapp-modal__icon--6" />
              <span>QR Synced ✓ — ready for parents to scan.</span>
            </div>
          )}
          {schoolConfig.showQrCode !== false && syncState === 'error' && (
            <div className="whatsapp-modal__box--11">
              <div className="whatsapp-modal__box--8">
                <AlertTriangle className="whatsapp-modal__icon--7" />
                <span className="whatsapp-modal__label--2">{syncError}</span>
              </div>
              <button
                type="button"
                onClick={() => void syncVerificationRecord(true)}
                className="whatsapp-modal__btn--3"
              >
                <RefreshCw className="whatsapp-modal__icon--4" />
                Retry Sync
              </button>
            </div>
          )}

          <div>
            <label
              htmlFor="wa-parent-phone"
              className="whatsapp-modal__field-label"
            >
              Parent WhatsApp Number (optional — auto-saved)
            </label>
            <div className="whatsapp-modal__box--12">
              <Phone className="whatsapp-modal__icon--8" />
              <input
                id="wa-parent-phone"
                type="tel"
                value={phone}
                onChange={(e) => handlePhoneChange(e.target.value)}
                placeholder="e.g. 0300-1234567 ya +92 300 1234567"
                className="whatsapp-modal__input"
              />
            </div>
            <p className="whatsapp-modal__text--2">
              {normalizedPhone
                ? `Ready to send directly to +${normalizedPhone}`
                : 'Number khali chhor dein to WhatsApp mein khud contact choose kar sakte hain.'}
            </p>
          </div>

          <div>
            <div className="whatsapp-modal__box--13">
              <label
                htmlFor="wa-message-preview"
                className="whatsapp-modal__field-label--2"
              >
                Ready-Made Result Message
              </label>
              <button
                type="button"
                onClick={handleCopy}
                className="whatsapp-modal__btn--4"
              >
                {copied ? <Check className="whatsapp-modal__icon--4" /> : <Copy className="whatsapp-modal__icon--4" />}
                {copied ? 'Copied!' : 'Copy Text'}
              </button>
            </div>
            <textarea
              id="wa-message-preview"
              rows={10}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="whatsapp-modal__textarea"
            />
          </div>
        </div>

        <div className="whatsapp-modal__box--14">
          <button
            type="button"
            onClick={onClose}
            className="whatsapp-modal__btn--5"
          >
            Close
          </button>
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="whatsapp-modal__link"
          >
            <MessageCircle className="whatsapp-modal__icon--2" aria-hidden="true" />
            Send on WhatsApp
            <ExternalLink className="whatsapp-modal__icon--9" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}
