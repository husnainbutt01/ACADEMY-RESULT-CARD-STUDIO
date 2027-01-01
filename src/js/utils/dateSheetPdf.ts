import { jsPDF } from 'jspdf';
import { DEFAULT_CREST_PATH } from '../firebase';
import type { DateSheetRecord, DateSheetTheme, SchoolConfig } from '../types/school';

interface ThemePalette {
  primary: [number, number, number];
  accentBg: [number, number, number];
  border: [number, number, number];
  textDark: [number, number, number];
  textMuted: [number, number, number];
  zebraBg: [number, number, number];
}

const THEME_PALETTES: Record<DateSheetTheme, ThemePalette> = {
  classic: {
    primary: [17, 24, 39],
    accentBg: [243, 244, 246],
    border: [31, 41, 55],
    textDark: [15, 23, 42],
    textMuted: [71, 85, 105],
    zebraBg: [249, 250, 251],
  },
  'modern-blue': {
    primary: [29, 78, 216],
    accentBg: [239, 246, 255],
    border: [147, 197, 253],
    textDark: [15, 23, 42],
    textMuted: [71, 85, 105],
    zebraBg: [248, 250, 252],
  },
  'formal-green': {
    primary: [6, 95, 70],
    accentBg: [236, 253, 245],
    border: [110, 231, 183],
    textDark: [15, 23, 42],
    textMuted: [71, 85, 105],
    zebraBg: [248, 250, 249],
  },
};

interface LoadedImage {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
  width: number;
  height: number;
}

async function loadImageAsset(src: string, preserveAlpha = false): Promise<LoadedImage | null> {
  if (!src || typeof src !== 'string') return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width || 160;
        const h = img.naturalHeight || img.height || 160;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        const usePng = preserveAlpha && src.startsWith('data:image/png;base64,');
        if (!usePng) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve({
          dataUrl: usePng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.92),
          format: usePng ? 'PNG' : 'JPEG',
          width: w,
          height: h,
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawFitImage(
  doc: jsPDF,
  asset: LoadedImage | null,
  x: number,
  y: number,
  boxW: number,
  boxH: number
) {
  if (!asset) return;
  try {
    const ratio = asset.width > 0 && asset.height > 0 ? asset.width / asset.height : 1;
    let drawW = boxW;
    let drawH = drawW / ratio;
    if (drawH > boxH) {
      drawH = boxH;
      drawW = drawH * ratio;
    }
    const dx = x + (boxW - drawW) / 2;
    const dy = y + (boxH - drawH) / 2;
    doc.addImage(asset.dataUrl, asset.format, dx, dy, drawW, drawH);
  } catch {
    // Gracefully skip unsupported image formats
  }
}

export function formatReadableDate(isoDate: string): string {
  if (!isoDate) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dt = new Date(year, month, day);
  if (Number.isNaN(dt.getTime())) return isoDate;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(day).padStart(2, '0')} ${months[dt.getMonth()]} ${year}`;
}

export function buildDateSheetWhatsAppText(sheet: DateSheetRecord): string {
  const lines: string[] = [];
  lines.push(`*${(sheet.schoolName || 'School').toUpperCase()}*`);
  lines.push(`*${sheet.title || 'Exam Date Sheet'}*${sheet.examSession ? ` (${sheet.examSession})` : ''}`);
  if (sheet.mode === 'single' && sheet.singleClassName) {
    lines.push(`Class: *${sheet.singleClassName}*`);
  }
  if (sheet.reportingTime) {
    lines.push(`Reporting Time: ${sheet.reportingTime}`);
  }
  if (sheet.defaultTime) {
    lines.push(`Paper Timing: ${sheet.defaultTime}`);
  }
  lines.push('');
  lines.push('*SCHEDULE:*');

  const activeRows = sheet.rows.filter((r) => r.subject.trim() || r.date.trim() || r.className.trim());
  if (activeRows.length === 0) {
    lines.push('(No papers added yet)');
  } else {
    activeRows.forEach((row, index) => {
      const datePart = formatReadableDate(row.date);
      const dayPart = row.day ? ` (${row.day})` : '';
      const clsPart =
        sheet.mode === 'multi' && row.className ? ` | ${row.className}` : '';
      const timePart = row.time || sheet.defaultTime ? ` | ${row.time || sheet.defaultTime}` : '';
      const roomPart = row.room ? ` | Room: ${row.room}` : '';
      lines.push(
        `${index + 1}. *${row.subject || 'Subject'}* — ${datePart}${dayPart}${clsPart}${timePart}${roomPart}`
      );
      if (row.notes) {
        lines.push(`   _Note: ${row.notes}_`);
      }
    });
  }

  if (sheet.instructions.trim()) {
    lines.push('');
    lines.push('*Instructions:*');
    sheet.instructions
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .forEach((l) => lines.push(`• ${l.replace(/^[-•*]\s*/, '')}`));
  }

  if (sheet.contact.trim()) {
    lines.push('');
    lines.push(`Contact: ${sheet.contact.trim()}`);
  }

  return lines.join('\n');
}

export async function exportDateSheetPdf(
  sheet: DateSheetRecord,
  schoolConfig: SchoolConfig
): Promise<void> {
  const palette = THEME_PALETTES[sheet.theme] || THEME_PALETTES.classic;
  const showRoom = sheet.rows.some((r) => r.room.trim().length > 0);
  const showNotes = sheet.rows.some((r) => r.notes.trim().length > 0);
  const useLandscape = sheet.mode === 'multi' && showRoom && showNotes;

  const doc = new jsPDF({
    orientation: useLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentW = pageW - margin * 2;

  const [logoImg, stampImg, principalSigImg] = await Promise.all([
    sheet.showLogo ? loadImageAsset(schoolConfig.logoDataUrl || DEFAULT_CREST_PATH, true) : Promise.resolve(null),
    sheet.showStamp && schoolConfig.schoolStampDataUrl
      ? loadImageAsset(schoolConfig.schoolStampDataUrl, true)
      : Promise.resolve(null),
    sheet.showStamp && schoolConfig.principalSignatureDataUrl
      ? loadImageAsset(schoolConfig.principalSignatureDataUrl, true)
      : Promise.resolve(null),
  ]);

  // Outer crisp frame
  doc.setDrawColor(...palette.primary);
  doc.setLineWidth(0.7);
  doc.rect(margin - 3, margin - 3, contentW + 6, pageH - (margin - 3) * 2);
  doc.setDrawColor(...palette.border);
  doc.setLineWidth(0.25);
  doc.rect(margin - 1.5, margin - 1.5, contentW + 3, pageH - (margin - 1.5) * 2);

  let y = margin + 4;

  // Header band
  if (sheet.theme !== 'classic') {
    doc.setFillColor(...palette.accentBg);
    doc.roundedRect(margin + 1, y - 2, contentW - 2, 26, 2, 2, 'F');
  }

  const textCenterX = pageW / 2;
  if (logoImg) {
    drawFitImage(doc, logoImg, margin + 4, y + 0.5, 20, 20);
  }

  doc.setTextColor(...palette.primary);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text((sheet.schoolName || 'School Name').toUpperCase(), textCenterX, y + 6.5, {
    align: 'center',
    maxWidth: logoImg ? contentW - 50 : contentW - 12,
  });

  doc.setTextColor(...palette.textMuted);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  let headerSubY = y + 12;
  if (sheet.subtitle) {
    doc.text(sheet.subtitle, textCenterX, headerSubY, { align: 'center', maxWidth: contentW - 44 });
    headerSubY += 4.3;
  }
  const addressContact = [sheet.address, sheet.contact ? `Ph: ${sheet.contact}` : '']
    .filter(Boolean)
    .join('  •  ');
  if (addressContact) {
    doc.text(addressContact, textCenterX, headerSubY, { align: 'center', maxWidth: contentW - 44 });
  }

  y += 28;

  // Title banner
  doc.setFillColor(...palette.primary);
  doc.rect(margin + 1, y, contentW - 2, 10, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  const titleText = [sheet.title || 'EXAM DATE SHEET', sheet.examSession ? `(${sheet.examSession})` : '']
    .filter(Boolean)
    .join(' ');
  doc.text(titleText.toUpperCase(), textCenterX, y + 6.7, { align: 'center', maxWidth: contentW - 10 });
  y += 13;

  // Meta strip
  const metaParts: string[] = [];
  if (sheet.mode === 'single' && sheet.singleClassName) {
    metaParts.push(`Class: ${sheet.singleClassName}`);
  }
  if (sheet.reportingTime) {
    metaParts.push(`Reporting: ${sheet.reportingTime}`);
  }
  if (sheet.defaultTime) {
    metaParts.push(`Timing: ${sheet.defaultTime}`);
  }
  if (metaParts.length > 0) {
    doc.setFillColor(...palette.accentBg);
    doc.setDrawColor(...palette.border);
    doc.setLineWidth(0.25);
    doc.rect(margin + 1, y, contentW - 2, 7.5, 'FD');
    doc.setTextColor(...palette.textDark);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(metaParts.join('     |     '), textCenterX, y + 5, {
      align: 'center',
      maxWidth: contentW - 8,
    });
    y += 10.5;
  }

  // Table columns calculation
  interface ColDef {
    key: string;
    label: string;
    width: number;
    align?: 'left' | 'center';
  }
  const cols: ColDef[] = [];
  const tableX = margin + 1;
  const tableW = contentW - 2;

  const hasMultiClass = sheet.mode === 'multi';
  const rawWeights: Array<{ key: string; label: string; w: number; align?: 'left' | 'center' }> = [
    { key: 'sr', label: 'Sr#', w: 9, align: 'center' },
    { key: 'date', label: 'Date', w: 25, align: 'center' },
    { key: 'day', label: 'Day', w: 22, align: 'center' },
  ];
  if (hasMultiClass) {
    rawWeights.push({ key: 'className', label: 'Class', w: 26, align: 'center' });
  }
  rawWeights.push({ key: 'subject', label: 'Subject', w: hasMultiClass ? 38 : 48, align: 'left' });
  rawWeights.push({ key: 'time', label: 'Timing', w: 32, align: 'center' });
  if (showRoom) {
    rawWeights.push({ key: 'room', label: 'Room', w: 18, align: 'center' });
  }
  if (showNotes) {
    rawWeights.push({ key: 'notes', label: 'Notes / Syllabus', w: 32, align: 'left' });
  }
  const weightSum = rawWeights.reduce((acc, c) => acc + c.w, 0);
  rawWeights.forEach((c) => {
    cols.push({
      key: c.key,
      label: c.label,
      width: (c.w / weightSum) * tableW,
      align: c.align,
    });
  });

  const drawTableHeader = (topY: number) => {
    const rowH = 8.5;
    doc.setFillColor(...palette.primary);
    doc.rect(tableX, topY, tableW, rowH, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    let cx = tableX;
    cols.forEach((col, i) => {
      if (i > 0) {
        doc.setDrawColor(255, 255, 255);
        doc.setLineWidth(0.2);
        doc.line(cx, topY, cx, topY + rowH);
      }
      const tx = col.align === 'left' ? cx + 2 : cx + col.width / 2;
      doc.text(col.label, tx, topY + 5.7, {
        align: col.align === 'left' ? 'left' : 'center',
      });
      cx += col.width;
    });
    return topY + rowH;
  };

  y = drawTableHeader(y);

  const printableRows = sheet.rows.filter(
    (r) => r.subject.trim() || r.date.trim() || r.className.trim()
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);

  const maxTableBottom = pageH - 46;

  printableRows.forEach((row, index) => {
    const values: Record<string, string> = {
      sr: String(index + 1),
      date: formatReadableDate(row.date),
      day: row.day || '—',
      className: row.className || '—',
      subject: row.subject || '—',
      time: row.time || sheet.defaultTime || '—',
      room: row.room || '—',
      notes: row.notes || '—',
    };

    const lineLists = cols.map((col) =>
      doc.splitTextToSize(values[col.key] || '—', Math.max(8, col.width - 3.5)) as string[]
    );
    const maxLines = Math.max(1, ...lineLists.map((l) => l.length));
    const rowH = Math.max(8, maxLines * 4.3 + 3.4);

    if (y + rowH > maxTableBottom) {
      doc.addPage();
      doc.setDrawColor(...palette.primary);
      doc.setLineWidth(0.7);
      doc.rect(margin - 3, margin - 3, contentW + 6, pageH - (margin - 3) * 2);
      y = margin + 4;
      y = drawTableHeader(y);
    }

    if (index % 2 === 1) {
      doc.setFillColor(...palette.zebraBg);
      doc.rect(tableX, y, tableW, rowH, 'F');
    }

    doc.setDrawColor(...palette.border);
    doc.setLineWidth(0.2);
    doc.rect(tableX, y, tableW, rowH, 'S');

    let cx = tableX;
    cols.forEach((col, ci) => {
      if (ci > 0) {
        doc.line(cx, y, cx, y + rowH);
      }
      const lines = lineLists[ci];
      const textY = y + (rowH - lines.length * 4.0) / 2 + 3.1;
      doc.setTextColor(...palette.textDark);
      doc.setFont('helvetica', col.key === 'subject' || col.key === 'sr' ? 'bold' : 'normal');
      const tx = col.align === 'left' ? cx + 2 : cx + col.width / 2;
      doc.text(lines, tx, textY, {
        align: col.align === 'left' ? 'left' : 'center',
      });
      cx += col.width;
    });

    y += rowH;
  });

  if (printableRows.length === 0) {
    doc.setDrawColor(...palette.border);
    doc.rect(tableX, y, tableW, 12, 'S');
    doc.setTextColor(...palette.textMuted);
    doc.setFont('helvetica', 'italic');
    doc.text('No papers scheduled yet.', textCenterX, y + 7.2, { align: 'center' });
    y += 12;
  }

  // Instructions block
  if (sheet.instructions.trim()) {
    y += 6;
    const instLines = sheet.instructions
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .flatMap((line) =>
        doc.splitTextToSize(`• ${line.replace(/^[-•*]\s*/, '')}`, tableW - 8) as string[]
      );
    const boxH = Math.max(12, instLines.length * 4.2 + 9);
    if (y + boxH < pageH - 28) {
      doc.setFillColor(...palette.accentBg);
      doc.setDrawColor(...palette.border);
      doc.setLineWidth(0.25);
      doc.roundedRect(tableX, y, tableW, boxH, 1.5, 1.5, 'FD');
      doc.setTextColor(...palette.primary);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('IMPORTANT INSTRUCTIONS:', tableX + 4, y + 5.2);
      doc.setTextColor(...palette.textDark);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.text(instLines, tableX + 4, y + 9.6);
    }
  }

  // Signatures footer near bottom of last page
  const sigY = pageH - 22;
  const sigLineW = 48;
  const leftSigX = margin + 8;
  const rightSigX = pageW - margin - 8 - sigLineW;

  if (stampImg) {
    drawFitImage(doc, stampImg, pageW / 2 - 12, sigY - 17, 24, 20);
  }
  if (principalSigImg) {
    drawFitImage(doc, principalSigImg, rightSigX + 4, sigY - 13, sigLineW - 8, 12);
  }

  doc.setDrawColor(...palette.textDark);
  doc.setLineWidth(0.35);
  doc.line(leftSigX, sigY, leftSigX + sigLineW, sigY);
  doc.line(rightSigX, sigY, rightSigX + sigLineW, sigY);

  doc.setTextColor(...palette.textDark);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(sheet.controllerLabel || 'Controller of Examinations', leftSigX + sigLineW / 2, sigY + 4.5, {
    align: 'center',
  });
  doc.text(sheet.principalLabel || 'Principal', rightSigX + sigLineW / 2, sigY + 4.5, {
    align: 'center',
  });

  const safeFile = (sheet.title || 'Date-Sheet')
    .replace(/[^a-zA-Z0-9\-_ ]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 48);
  doc.save(`${safeFile || 'Date-Sheet'}.pdf`);
}
