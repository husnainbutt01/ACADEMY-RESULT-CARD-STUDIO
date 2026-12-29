import type { SchoolConfig } from '../types/school';

export interface CompressOptions {
  maxW: number;
  maxH: number;
  targetMaxChars: number;
  preferWhiteBg?: boolean;
}

export const IMAGE_PRESETS: Record<'logo' | 'signature' | 'stamp', CompressOptions> = {
  logo: {
    maxW: 140,
    maxH: 140,
    targetMaxChars: 16000, // ~12 KB binary image
    preferWhiteBg: true,
  },
  signature: {
    maxW: 260,
    maxH: 90,
    targetMaxChars: 10000, // ~7.5 KB binary image
    preferWhiteBg: true,
  },
  stamp: {
    maxW: 140,
    maxH: 140,
    targetMaxChars: 12000, // ~9 KB binary image
    preferWhiteBg: true,
  },
};

function supportsWebpEncode(): boolean {
  try {
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 2;
    return c.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    return false;
  }
}

export async function compressImageToCompactDataUrl(
  source: File | string,
  opts: CompressOptions
): Promise<string> {
  const srcDataUrl =
    typeof source === 'string'
      ? source
      : await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Failed to read image'));
          reader.readAsDataURL(source);
        });

  if (!srcDataUrl) return '';

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const useWebp = supportsWebpEncode();
        const mime = useWebp ? 'image/webp' : 'image/jpeg';
        const qualities = [0.74, 0.58, 0.44, 0.34];
        const scales = [1, 0.82, 0.68];

        let best = '';
        const baseW = img.naturalWidth || img.width || opts.maxW;
        const baseH = img.naturalHeight || img.height || opts.maxH;

        for (const scaleMult of scales) {
          const fit = Math.min(1, opts.maxW / baseW, opts.maxH / baseH) * scaleMult;
          const cw = Math.max(16, Math.round(baseW * fit));
          const ch = Math.max(16, Math.round(baseH * fit));
          const canvas = document.createElement('canvas');
          canvas.width = cw;
          canvas.height = ch;
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;

          if (opts.preferWhiteBg !== false) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, cw, ch);
          }
          ctx.drawImage(img, 0, 0, cw, ch);

          for (const q of qualities) {
            const candidate = canvas.toDataURL(mime, q);
            if (!best || candidate.length < best.length) {
              best = candidate;
            }
            if (candidate.length <= opts.targetMaxChars) {
              resolve(candidate);
              return;
            }
          }
        }

        resolve(best.length <= opts.targetMaxChars * 2 ? best : '');
      } catch {
        resolve('');
      }
    };
    img.onerror = () => resolve('');
    img.src = srcDataUrl;
  });
}

export function formatDataUrlSizeKb(dataUrl?: string): string {
  if (!dataUrl || !dataUrl.startsWith('data:')) return '0 KB';
  const kb = dataUrl.length / 1024;
  return `${kb < 1 ? kb.toFixed(1) : kb.toFixed(1)} KB`;
}

export function getSchoolConfigBrandingStats(cfg: Partial<SchoolConfig>) {
  const logoLen = cfg.logoDataUrl?.startsWith('data:') ? cfg.logoDataUrl.length : 0;
  const teacherSigLen = cfg.teacherSignatureDataUrl?.startsWith('data:')
    ? cfg.teacherSignatureDataUrl.length
    : 0;
  const principalSigLen = cfg.principalSignatureDataUrl?.startsWith('data:')
    ? cfg.principalSignatureDataUrl.length
    : 0;
  const stampLen = cfg.schoolStampDataUrl?.startsWith('data:') ? cfg.schoolStampDataUrl.length : 0;
  const totalLen = logoLen + teacherSigLen + principalSigLen + stampLen;

  return {
    logoKb: logoLen / 1024,
    teacherSigKb: teacherSigLen / 1024,
    principalSigKb: principalSigLen / 1024,
    stampKb: stampLen / 1024,
    totalKb: totalLen / 1024,
    needsOptimization:
      logoLen > IMAGE_PRESETS.logo.targetMaxChars + 2000 ||
      teacherSigLen > IMAGE_PRESETS.signature.targetMaxChars + 2000 ||
      principalSigLen > IMAGE_PRESETS.signature.targetMaxChars + 2000 ||
      stampLen > IMAGE_PRESETS.stamp.targetMaxChars + 2000,
  };
}
