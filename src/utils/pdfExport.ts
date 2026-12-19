import { jsPDF } from 'jspdf';
import { DEFAULT_CREST_PATH } from '../firebase';
import type { ComputedStudentResult, SchoolClass, SchoolConfig } from '../types/school';
import { formatGradeScaleDisplay, getFailStatusLabel } from './calculations';
import { resolveCardTheme, resolveResultStyle } from './cardThemes';

interface LoadedPdfImage {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
  width: number;
  height: number;
}

export interface CardAssets {
  logo: LoadedPdfImage | null;
  teacherSig: LoadedPdfImage | null;
  schoolStamp: LoadedPdfImage | null;
  principalSig: LoadedPdfImage | null;
}

async function loadImageForPdf(src: string, preserveAlpha = false): Promise<LoadedPdfImage | null> {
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
        const isPngData = preserveAlpha && src.startsWith('data:image/png;base64,');
        if (!isPngData) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
        }
        ctx.drawImage(img, 0, 0, w, h);
        if (isPngData) {
          resolve({
            dataUrl: canvas.toDataURL('image/png'),
            format: 'PNG',
            width: w,
            height: h,
          });
        } else {
          resolve({
            dataUrl: canvas.toDataURL('image/jpeg', 0.9),
            format: 'JPEG',
            width: w,
            height: h,
          });
        }
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export function drawFittedImage(
  doc: jsPDF,
  asset: LoadedPdfImage | null,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  alignBottom = false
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
    const dx = boxX + (boxW - drawW) / 2;
    const dy = alignBottom ? boxY + (boxH - drawH) : boxY + (boxH - drawH) / 2;
    doc.addImage(asset.dataUrl, asset.format, dx, dy, drawW, drawH);
  } catch {
    // Gracefully skip corrupt/unsupported image formats so PDF download never fails
  }
}

export async function preloadCardAssets(schoolConfig: SchoolConfig): Promise<CardAssets> {
  const [logo, teacherSig, schoolStamp, principalSig] = await Promise.all([
    loadImageForPdf(schoolConfig.logoDataUrl || DEFAULT_CREST_PATH, false),
    schoolConfig.teacherSignatureDataUrl
      ? loadImageForPdf(schoolConfig.teacherSignatureDataUrl, true)
      : Promise.resolve(null),
    schoolConfig.schoolStampDataUrl
      ? loadImageForPdf(schoolConfig.schoolStampDataUrl, true)
      : Promise.resolve(null),
    schoolConfig.principalSignatureDataUrl
      ? loadImageForPdf(schoolConfig.principalSignatureDataUrl, true)
      : Promise.resolve(null),
  ]);
  return { logo, teacherSig, schoolStamp, principalSig };
}

function drawStudentCardOnPage(
  doc: jsPDF,
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  res: ComputedStudentResult,
  assets: CardAssets
) {
  const pageW = 210;
  const pageH = 297;
  const margin = 10;
  const contentW = pageW - margin * 2;
  const isMultiRound = res.roundResults.length > 1;
  const theme = resolveCardTheme(schoolConfig.cardTheme);
  const style = resolveResultStyle(schoolConfig.resultStyle);
  const passingPct = Number.isFinite(schoolClass.passingPercentage)
    ? schoolClass.passingPercentage
    : Number.isFinite(schoolConfig.passingPercentage)
      ? schoolConfig.passingPercentage
      : 33;
  const failStatusText = getFailStatusLabel(schoolConfig.failStatusLabel);
  const overallDisplayStatus =
    res.displayStatusLabel || (res.statusLabel === 'FAIL' ? failStatusText : res.statusLabel);
  const compactSubFail = failStatusText.length > 7 ? failStatusText.slice(0, 6) : failStatusText;

  // Outer institutional frame with selected theme colors
  doc.setDrawColor(...theme.pdfPrimary);
  doc.setLineWidth(0.8);
  doc.rect(margin, margin, contentW, pageH - margin * 2);

  doc.setDrawColor(...theme.pdfInnerBorder);
  doc.setLineWidth(0.3);
  doc.rect(margin + 1.6, margin + 1.6, contentW - 3.2, pageH - margin * 2 - 3.2);

  // Top accent strip
  doc.setFillColor(...theme.pdfPrimary);
  doc.rect(margin + 1.6, margin + 1.6, contentW - 3.2, 2.2, 'F');

  // Subtle diagonal school watermark for Transcript style (drawn behind content)
  if (style === 'transcript') {
    doc.setTextColor(235, 238, 242);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(34);
    doc.text(schoolConfig.schoolName.toUpperCase().slice(0, 26), pageW / 2, pageH / 2 + 12, {
      align: 'center',
      angle: 32,
    });
  }

  let y = margin + 8;

  // School Logo
  if (assets.logo) {
    drawFittedImage(doc, assets.logo, margin + 5, y - 1, 20, 20, false);
  }

  // Right status stamp badge for Transcript style
  if (style === 'transcript') {
    const badgeColor: [number, number, number] =
      res.statusLabel === 'PASS'
        ? [4, 120, 87]
        : res.statusLabel === 'ABSENT'
          ? [217, 119, 6]
          : [185, 28, 28];
    doc.setFillColor(...badgeColor);
    doc.roundedRect(pageW - margin - 26, y + 3, 20, 7, 1, 1, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text(overallDisplayStatus.slice(0, 12), pageW - margin - 16, y + 7.6, { align: 'center' });
  }

  const headerCenterX = pageW / 2 + (assets.logo ? (style === 'transcript' ? 0 : 5) : 0);
  doc.setTextColor(...theme.pdfAccentText);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15.5);
  doc.text(schoolConfig.schoolName.toUpperCase(), headerCenterX, y + 3.8, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  if (schoolConfig.subtitle) {
    doc.text(schoolConfig.subtitle, headerCenterX, y + 8.8, { align: 'center' });
  }

  const fullAddressLine = [
    schoolConfig.address,
    schoolConfig.contact ? `Phone: ${schoolConfig.contact}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  if (fullAddressLine) {
    const addrLines = doc.splitTextToSize(fullAddressLine, contentW - 52);
    doc.setFontSize(7.5);
    doc.text(addrLines, headerCenterX, y + 13.4, { align: 'center' });
  }

  y += 22;

  // Report Banner
  doc.setFillColor(...theme.pdfPrimary);
  doc.rect(margin + 4, y, contentW - 8, 8.2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  const roundBadge =
    !isMultiRound && res.roundResults[0]
      ? `${res.roundResults[0].round.label} (${res.roundResults[0].round.month})`
      : `${res.roundResults.length} Rounds Combined`;
  const headingPrefix =
    style === 'transcript' ? 'OFFICIAL ACADEMIC TRANSCRIPT' : schoolConfig.reportTitle.toUpperCase();
  const sessionSuffix = schoolConfig.examSession ? ` (${schoolConfig.examSession})` : '';
  const bannerTitle = `${headingPrefix} · ${schoolClass.examTitle} · ${roundBadge}${sessionSuffix}`;
  doc.text(bannerTitle.slice(0, 96), pageW / 2, y + 5.5, { align: 'center' });

  y += 12;

  // Student Info Grid
  const s = res.student;
  doc.setTextColor(15, 23, 42);
  doc.setDrawColor(...theme.pdfTableBorder);
  doc.setLineWidth(0.25);
  doc.rect(margin + 4, y, contentW - 8, 22);

  const col1X = margin + 7;
  const col2X = margin + 72;
  const col3X = margin + 138;

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...theme.pdfAccentText);
  doc.text('Student Name:', col1X, y + 5.5);
  doc.setTextColor(15, 23, 42);
  doc.text(s.name, col1X + 23, y + 5.5);

  doc.setTextColor(...theme.pdfAccentText);
  doc.text('Father Name:', col2X, y + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(s.fatherName || '—', col2X + 21, y + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...theme.pdfAccentText);
  doc.text('Roll No:', col3X, y + 5.5);
  doc.setTextColor(15, 23, 42);
  doc.text(s.rollNo, col3X + 14, y + 5.5);

  doc.setTextColor(...theme.pdfAccentText);
  doc.text('Class:', col1X, y + 12.2);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(
    `${schoolClass.name}${schoolClass.section ? ` (${schoolClass.section})` : ''}`,
    col1X + 12,
    y + 12.2
  );

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...theme.pdfAccentText);
  doc.text('Position:', col2X, y + 12.2);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(res.positionLabel, col2X + 15, y + 12.2);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...theme.pdfAccentText);
  doc.text('Result:', col3X, y + 12.2);
  doc.setTextColor(
    res.statusLabel === 'PASS' ? 22 : res.statusLabel === 'ABSENT' ? 180 : 185,
    res.statusLabel === 'PASS' ? 163 : res.statusLabel === 'ABSENT' ? 83 : 28,
    res.statusLabel === 'PASS' ? 74 : res.statusLabel === 'ABSENT' ? 9 : 28
  );
  doc.text(overallDisplayStatus.slice(0, 16), col3X + 13, y + 12.2);

  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'bold');
  doc.text('Attendance:', col1X, y + 18.8);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Total Days: ${res.combinedTotalDays}   |   Present: ${res.combinedPresentDays} (${res.attendancePercentage}%)   |   Late Coming: ${res.combinedLateDays}`,
    col1X + 20,
    y + 18.8
  );

  y += 26;

  const tableX = margin + 4;
  const tableW = contentW - 8;

  // Multi-round breakdown matrix
  if (isMultiRound) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...theme.pdfAccentText);
    doc.text('ROUND-WISE MONTHLY MARKS BREAKDOWN', tableX, y + 3);
    y += 4.8;

    const rColW = 30;
    const totColW = 20;
    const pctColW = 13;
    const subCount = res.subjectDetails.length;
    const subColW = (tableW - rColW - totColW - pctColW) / Math.max(1, subCount);

    doc.setFillColor(...theme.pdfHeaderBg);
    doc.setDrawColor(...theme.pdfTableBorder);
    doc.rect(tableX, y, tableW, 7.2, 'FD');
    doc.setTextColor(...theme.pdfHeaderText);
    doc.setFontSize(6.5);
    doc.text('Round (Month)', tableX + 1.5, y + 4.8);

    res.subjectDetails.forEach((sd, i) => {
      const sx = tableX + rColW + i * subColW + subColW / 2;
      doc.text(sd.subjectName.slice(0, 9), sx, y + 4.8, { align: 'center' });
    });
    doc.text('Total', tableX + rColW + subCount * subColW + totColW / 2, y + 4.8, {
      align: 'center',
    });
    doc.text('%', tableX + tableW - pctColW / 2, y + 4.8, { align: 'center' });
    y += 7.2;

    doc.setFont('helvetica', 'normal');
    res.roundResults.forEach((rr, rIdx) => {
      if (rIdx % 2 === 1) {
        doc.setFillColor(...theme.pdfZebraBg);
        doc.rect(tableX, y, tableW, 6.2, 'F');
      }
      doc.setDrawColor(...theme.pdfTableBorder);
      doc.rect(tableX, y, tableW, 6.2);
      doc.setTextColor(15, 23, 42);
      doc.text(`${rr.round.label} (${rr.round.month})`.slice(0, 18), tableX + 1.5, y + 4.3);
      rr.subjectDetails.forEach((sd, i) => {
        const sx = tableX + rColW + i * subColW + subColW / 2;
        doc.text(sd.isAbsent ? 'ABS' : `${sd.obtainedMarks}/${sd.maxMarks}`, sx, y + 4.3, {
          align: 'center',
        });
      });
      doc.setFont('helvetica', 'bold');
      doc.text(
        rr.isOverallAbsent ? 'ABS' : `${rr.totalObtained}/${rr.totalMax}`,
        tableX + rColW + subCount * subColW + totColW / 2,
        y + 4.3,
        { align: 'center' }
      );
      doc.setFont('helvetica', 'normal');
      doc.text(`${rr.percentage}%`, tableX + tableW - pctColW / 2, y + 4.3, { align: 'center' });
      y += 6.2;
    });

    y += 4;
  }

  const rowH = isMultiRound ? 6.2 : 7.5;
  const latestRemarks =
    [...res.roundResults]
      .reverse()
      .find((rr) => rr.remarks.trim().length > 0)?.remarks || s.remarks;

  if (style === 'compact') {
    // COMPACT SUMMARY WITH VISUAL SCORE BARS & GRADE KEY
    const colWidths = [56, 26, 68, 16, tableW - 166];
    const headers = ['Subject', 'Marks', 'Performance Bar', 'Grade', 'Status'];

    doc.setFillColor(...theme.pdfHeaderBg);
    doc.setDrawColor(...theme.pdfTableBorder);
    doc.rect(tableX, y, tableW, 7.5, 'FD');
    doc.setTextColor(...theme.pdfHeaderText);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);

    let cx = tableX;
    headers.forEach((h, i) => {
      const center = i === 1 || i === 3 || i === 4;
      doc.text(h, center ? cx + colWidths[i] / 2 : cx + 2.5, y + 5.1, {
        align: center ? 'center' : 'left',
      });
      cx += colWidths[i];
    });
    y += 7.5;

    res.subjectDetails.forEach((sub, idx) => {
      if (idx % 2 === 1) {
        doc.setFillColor(...theme.pdfZebraBg);
        doc.rect(tableX, y, tableW, rowH, 'F');
      }
      doc.setDrawColor(...theme.pdfTableBorder);
      doc.rect(tableX, y, tableW, rowH);

      let rx = tableX;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text(sub.subjectName.slice(0, 28), rx + 2.5, y + rowH * 0.67);
      rx += colWidths[0];

      doc.setFont('helvetica', 'normal');
      doc.text(
        sub.isAbsent ? 'ABS' : `${sub.obtainedMarks} / ${sub.maxMarks}`,
        rx + colWidths[1] / 2,
        y + rowH * 0.67,
        { align: 'center' }
      );
      rx += colWidths[1];

      // Progress Bar
      const barTrackX = rx + 2.5;
      const barTrackW = colWidths[2] - 18;
      const barTrackH = 2.6;
      const barTrackY = y + (rowH - barTrackH) / 2;
      doc.setFillColor(226, 232, 240);
      doc.rect(barTrackX, barTrackY, barTrackW, barTrackH, 'F');
      const pct = Math.max(0, Math.min(100, sub.isAbsent ? 0 : sub.percentage));
      if (pct > 0) {
        if (sub.passed) doc.setFillColor(...theme.pdfBarFill);
        else doc.setFillColor(220, 38, 38);
        doc.rect(barTrackX, barTrackY, (barTrackW * pct) / 100, barTrackH, 'F');
      }
      doc.setFontSize(7);
      doc.setTextColor(51, 65, 85);
      doc.text(sub.isAbsent ? '—' : `${sub.percentage}%`, rx + colWidths[2] - 2.5, y + rowH * 0.67, {
        align: 'right',
      });
      rx += colWidths[2];

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text(sub.grade, rx + colWidths[3] / 2, y + rowH * 0.67, { align: 'center' });
      rx += colWidths[3];

      if (sub.isAbsent) doc.setTextColor(180, 83, 9);
      else if (sub.passed) doc.setTextColor(22, 163, 74);
      else doc.setTextColor(185, 28, 28);
      doc.setFontSize(7.2);
      doc.text(sub.isAbsent ? 'ABS' : sub.passed ? 'PASS' : compactSubFail, rx + colWidths[4] / 2, y + rowH * 0.67, {
        align: 'center',
      });

      y += rowH;
    });

    // Grand Total Row
    doc.setFillColor(...theme.pdfTotalBg);
    doc.setDrawColor(...theme.pdfPrimary);
    doc.rect(tableX, y, tableW, 8, 'FD');
    doc.setTextColor(...theme.pdfAccentText);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.3);
    doc.text('GRAND TOTAL', tableX + 2.5, y + 5.4);
    doc.text(
      res.statusLabel === 'ABSENT' ? 'ABS' : `${res.totalObtained} / ${res.totalMax}`,
      tableX + colWidths[0] + colWidths[1] / 2,
      y + 5.4,
      { align: 'center' }
    );
    doc.text(
      `Overall: ${res.percentage}%  ·  Position: ${res.positionLabel}`,
      tableX + colWidths[0] + colWidths[1] + 2.5,
      y + 5.4
    );
    doc.text(res.grade, tableX + colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3] / 2, y + 5.4, {
      align: 'center',
    });
    doc.text(overallDisplayStatus.slice(0, 12), tableX + tableW - colWidths[4] / 2, y + 5.4, { align: 'center' });

    y += 12;

    // Side-by-side Remarks & Grade Key
    const remW = tableW * 0.6 - 1.5;
    const keyW = tableW - remW - 3;

    doc.setFillColor(...theme.pdfKpiBg);
    doc.setDrawColor(...theme.pdfTableBorder);
    doc.rect(tableX, y, remW, 20, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...theme.pdfAccentText);
    doc.text('TEACHER REMARKS', tableX + 3, y + 5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    doc.text(
      doc.splitTextToSize(latestRemarks.trim() || 'No additional remarks recorded.', remW - 6),
      tableX + 3,
      y + 10
    );

    const keyX = tableX + remW + 3;
    doc.setDrawColor(...theme.pdfTableBorder);
    doc.rect(keyX, y, keyW, 20);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...theme.pdfAccentText);
    doc.text('GRADING SCALE', keyX + 3, y + 5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(51, 65, 85);
    const scaleItems = formatGradeScaleDisplay(
      schoolConfig.gradingScale,
      passingPct,
      schoolConfig.failGradeLabel
    );
    const scaleLines = doc.splitTextToSize(
      scaleItems.map((item) => `${item.grade} ${item.range}`).join('   |   '),
      keyW - 6
    );
    doc.text(scaleLines.slice(0, 3), keyX + 3, y + 10);
  } else if (style === 'transcript') {
    // ACADEMIC TRANSCRIPT STYLE (Code | Subject | Max | Pass | Obt | Grade | Result)
    const colWidths = [18, 66, 18, 18, 22, 16, tableW - 158];
    const headers = ['CODE', 'SUBJECT TITLE', 'MAX', 'PASS', 'OBTAINED', 'GRADE', 'RESULT'];

    doc.setFillColor(...theme.pdfHeaderBg);
    doc.setDrawColor(...theme.pdfTableBorder);
    doc.rect(tableX, y, tableW, 7.6, 'FD');
    doc.setTextColor(...theme.pdfHeaderText);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.3);

    let cx = tableX;
    headers.forEach((h, i) => {
      const center = i !== 1;
      doc.text(h, center ? cx + colWidths[i] / 2 : cx + 2.5, y + 5.1, {
        align: center ? 'center' : 'left',
      });
      cx += colWidths[i];
    });
    y += 7.6;

    res.subjectDetails.forEach((sub, idx) => {
      if (idx % 2 === 1) {
        doc.setFillColor(...theme.pdfZebraBg);
        doc.rect(tableX, y, tableW, rowH, 'F');
      }
      doc.setDrawColor(...theme.pdfTableBorder);
      doc.rect(tableX, y, tableW, rowH);

      const code = `SUB-${String(idx + 1).padStart(2, '0')}`;
      const passMark = Math.ceil((sub.maxMarks * passingPct) / 100);
      const cells = [
        code,
        sub.subjectName,
        String(sub.maxMarks),
        String(passMark),
        sub.isAbsent ? 'ABS' : String(sub.obtainedMarks),
        sub.grade,
        sub.isAbsent ? 'ABSENT' : sub.passed ? 'PASS' : failStatusText.slice(0, 12),
      ];

      let rx = tableX;
      cells.forEach((val, i) => {
        if (i === 6) {
          doc.setFont('helvetica', 'bold');
          if (sub.isAbsent) doc.setTextColor(180, 83, 9);
          else if (sub.passed) doc.setTextColor(22, 163, 74);
          else doc.setTextColor(185, 28, 28);
        } else if (i === 0) {
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(100, 116, 139);
        } else {
          doc.setFont('helvetica', i === 1 || i === 4 ? 'bold' : 'normal');
          doc.setTextColor(15, 23, 42);
        }
        doc.setFontSize(i === 0 ? 7 : 8);
        const center = i !== 1;
        doc.text(val, center ? rx + colWidths[i] / 2 : rx + 2.5, y + rowH * 0.67, {
          align: center ? 'center' : 'left',
        });
        rx += colWidths[i];
      });
      y += rowH;
    });

    // Aggregate Total Row
    doc.setFillColor(...theme.pdfTotalBg);
    doc.setDrawColor(...theme.pdfPrimary);
    doc.rect(tableX, y, tableW, 8, 'FD');
    doc.setTextColor(...theme.pdfAccentText);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.text('AGGREGATE TOTAL', tableX + colWidths[0] + 2.5, y + 5.4);
    doc.text(
      String(res.totalMax),
      tableX + colWidths[0] + colWidths[1] + colWidths[2] / 2,
      y + 5.4,
      { align: 'center' }
    );
    doc.text(
      String(Math.ceil((res.totalMax * passingPct) / 100)),
      tableX + colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3] / 2,
      y + 5.4,
      { align: 'center' }
    );
    doc.text(
      res.statusLabel === 'ABSENT' ? 'ABS' : String(res.totalObtained),
      tableX + colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3] + colWidths[4] / 2,
      y + 5.4,
      { align: 'center' }
    );
    doc.text(
      res.grade,
      tableX +
        colWidths[0] +
        colWidths[1] +
        colWidths[2] +
        colWidths[3] +
        colWidths[4] +
        colWidths[5] / 2,
      y + 5.4,
      { align: 'center' }
    );
    doc.text(overallDisplayStatus.slice(0, 12), tableX + tableW - colWidths[6] / 2, y + 5.4, { align: 'center' });

    y += 12;

    // Official Summary Strip
    doc.setFillColor(...theme.pdfKpiBg);
    doc.setDrawColor(...theme.pdfTableBorder);
    doc.rect(tableX, y, tableW, 11, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...theme.pdfAccentText);
    doc.text(
      `PERCENTAGE: ${res.percentage}%     |     GRADE: ${res.grade}     |     POSITION: ${res.positionLabel}`,
      tableX + 4,
      y + 7
    );
    const pillColor: [number, number, number] =
      res.statusLabel === 'PASS'
        ? [4, 120, 87]
        : res.statusLabel === 'ABSENT'
          ? [217, 119, 6]
          : [185, 28, 28];
    doc.setFillColor(...pillColor);
    doc.roundedRect(tableX + tableW - 44, y + 2, 41, 7, 1, 1, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(7.2);
    doc.text(`OFFICIAL: ${overallDisplayStatus}`.slice(0, 24), tableX + tableW - 23.5, y + 6.7, { align: 'center' });

    y += 15;

    // Formal Evaluation Remarks
    doc.setDrawColor(...theme.pdfTableBorder);
    doc.rect(tableX, y, tableW, 15);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...theme.pdfAccentText);
    doc.text('EVALUATION REMARKS & CONDUCT', tableX + 3, y + 4.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    doc.text(
      doc.splitTextToSize(
        latestRemarks.trim() || 'Satisfactory academic performance and conduct.',
        tableW - 6
      ),
      tableX + 3,
      y + 9.8
    );
  } else {
    // STANDARD SHEET (Default)
    const colWidths = [10, 68, 24, 26, 22, 18, tableW - 168];
    const headers = ['#', 'Subject', 'Max', 'Obtained', '%', 'Grade', 'Status'];

    doc.setFillColor(...theme.pdfHeaderBg);
    doc.setDrawColor(...theme.pdfTableBorder);
    doc.rect(tableX, y, tableW, 7.5, 'FD');
    doc.setTextColor(...theme.pdfHeaderText);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);

    let cx = tableX;
    headers.forEach((h, i) => {
      const align = i >= 2 ? 'center' : 'left';
      const tx = align === 'center' ? cx + colWidths[i] / 2 : cx + 2.5;
      doc.text(h, tx, y + 5.2, { align });
      cx += colWidths[i];
    });
    y += 7.5;

    res.subjectDetails.forEach((sub, idx) => {
      if (idx % 2 === 1) {
        doc.setFillColor(...theme.pdfZebraBg);
        doc.rect(tableX, y, tableW, rowH, 'F');
      }
      doc.setDrawColor(...theme.pdfTableBorder);
      doc.rect(tableX, y, tableW, rowH);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);

      let rx = tableX;
      const cells = [
        String(idx + 1),
        sub.subjectName,
        String(sub.maxMarks),
        sub.isAbsent ? 'ABS' : String(sub.obtainedMarks),
        sub.isAbsent ? '—' : `${sub.percentage}%`,
        sub.grade,
        sub.isAbsent ? 'ABSENT' : sub.passed ? 'PASS' : failStatusText.slice(0, 12),
      ];

      cells.forEach((val, i) => {
        if (i === 6) {
          doc.setFont('helvetica', 'bold');
          if (sub.isAbsent) doc.setTextColor(180, 83, 9);
          else if (sub.passed) doc.setTextColor(22, 163, 74);
          else doc.setTextColor(185, 28, 28);
        } else {
          doc.setFont('helvetica', i === 1 ? 'bold' : 'normal');
          doc.setTextColor(15, 23, 42);
        }

        const align = i >= 2 ? 'center' : 'left';
        const tx = align === 'center' ? rx + colWidths[i] / 2 : rx + 2.5;
        doc.text(val, tx, y + rowH * 0.68, { align });
        rx += colWidths[i];
      });

      y += rowH;
    });

    // Grand Total Row
    doc.setFillColor(...theme.pdfTotalBg);
    doc.setDrawColor(...theme.pdfPrimary);
    doc.rect(tableX, y, tableW, 8, 'FD');
    doc.setTextColor(...theme.pdfAccentText);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('GRAND TOTAL', tableX + colWidths[0] + 2.5, y + 5.5);
    doc.text(String(res.totalMax), tableX + colWidths[0] + colWidths[1] + colWidths[2] / 2, y + 5.5, {
      align: 'center',
    });
    doc.text(
      res.statusLabel === 'ABSENT' ? 'ABS' : String(res.totalObtained),
      tableX + colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3] / 2,
      y + 5.5,
      { align: 'center' }
    );
    doc.text(
      `${res.percentage}%`,
      tableX + colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3] + colWidths[4] / 2,
      y + 5.5,
      { align: 'center' }
    );
    doc.text(
      res.grade,
      tableX +
        colWidths[0] +
        colWidths[1] +
        colWidths[2] +
        colWidths[3] +
        colWidths[4] +
        colWidths[5] / 2,
      y + 5.5,
      { align: 'center' }
    );
    doc.text(
      overallDisplayStatus.slice(0, 12),
      tableX +
        colWidths[0] +
        colWidths[1] +
        colWidths[2] +
        colWidths[3] +
        colWidths[4] +
        colWidths[5] +
        colWidths[6] / 2,
      y + 5.5,
      { align: 'center' }
    );

    y += 12;

    // Summary KPI Strip
    const boxW = (tableW - 9) / 4;
    const summaryItems = [
      { label: 'TOTAL MARKS', value: `${res.totalObtained} / ${res.totalMax}` },
      { label: 'PERCENTAGE', value: `${res.percentage}%` },
      { label: 'OVERALL GRADE', value: res.grade },
      { label: 'CLASS POSITION', value: res.positionLabel },
    ];

    summaryItems.forEach((item, idx) => {
      const bx = tableX + idx * (boxW + 3);
      doc.setFillColor(...theme.pdfKpiBg);
      doc.setDrawColor(...theme.pdfTableBorder);
      doc.rect(bx, y, boxW, 13, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(...theme.pdfAccentText);
      doc.text(item.label, bx + boxW / 2, y + 4.3, { align: 'center' });
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(item.value, bx + boxW / 2, y + 10.2, { align: 'center' });
    });

    y += 16;

    // Teacher Remarks Box
    doc.setDrawColor(...theme.pdfTableBorder);
    doc.rect(tableX, y, tableW, 16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...theme.pdfAccentText);
    doc.text('Teacher Remarks:', tableX + 3, y + 5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    const remarkLines = doc.splitTextToSize(
      latestRemarks.trim() || 'No additional remarks recorded.',
      tableW - 8
    );
    doc.text(remarkLines, tableX + 3, y + 10);
  }

  // Digital Signatures & Official School Stamp pinned near bottom
  const sigY = pageH - margin - 16;
  doc.setDrawColor(...theme.pdfPrimary);
  doc.setLineWidth(0.32);

  // Left: Class Teacher Signature
  drawFittedImage(doc, assets.teacherSig, tableX + 10, sigY - 15, 44, 14, true);
  doc.line(tableX + 6, sigY, tableX + 58, sigY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...theme.pdfAccentText);
  doc.text(schoolConfig.teacherSignatureLabel || 'Class Teacher Signature', tableX + 32, sigY + 4.5, {
    align: 'center',
  });

  // Center: Official School Stamp
  drawFittedImage(doc, assets.schoolStamp, pageW / 2 - 14, sigY - 19, 28, 18, true);
  doc.line(pageW / 2 - 22, sigY, pageW / 2 + 22, sigY);
  doc.text('Issue Date / School Stamp', pageW / 2, sigY + 4.5, { align: 'center' });

  // Right: Principal Signature
  drawFittedImage(doc, assets.principalSig, tableX + tableW - 54, sigY - 15, 44, 14, true);
  doc.line(tableX + tableW - 58, sigY, tableX + tableW - 6, sigY);
  doc.text(
    schoolConfig.principalSignatureLabel || 'Principal Signature',
    tableX + tableW - 32,
    sigY + 4.5,
    { align: 'center' }
  );
}

export async function downloadSingleStudentPdf(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  result: ComputedStudentResult,
  autoPrint = false
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const assets = await preloadCardAssets(schoolConfig);
  drawStudentCardOnPage(doc, schoolConfig, schoolClass, result, assets);
  if (autoPrint) {
    doc.autoPrint();
  }
  const safeName = result.student.name.replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`ResultCard_${result.student.rollNo}_${safeName}.pdf`);
}

export async function downloadClassBulkPdf(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  results: ComputedStudentResult[],
  autoPrint = false
): Promise<void> {
  if (results.length === 0) return;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const assets = await preloadCardAssets(schoolConfig);

  results.forEach((res, idx) => {
    if (idx > 0) doc.addPage('a4', 'portrait');
    drawStudentCardOnPage(doc, schoolConfig, schoolClass, res, assets);
  });

  if (autoPrint) {
    doc.autoPrint();
  }

  const safeClass = schoolClass.name.replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`Class_${safeClass}_All_Result_Cards.pdf`);
}

export async function downloadSummaryPdf(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  results: ComputedStudentResult[],
  reportHeading: string
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const theme = resolveCardTheme(schoolConfig.cardTheme);
  const margin = 14;
  let y = 18;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...theme.pdfAccentText);
  doc.text(schoolConfig.schoolName, 105, y, { align: 'center' });
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Class ${schoolClass.name} ${schoolClass.section ? `(${schoolClass.section})` : ''} · ${schoolClass.examTitle}`,
    105,
    y,
    { align: 'center' }
  );
  y += 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...theme.pdfAccentText);
  doc.text(reportHeading, margin, y);
  y += 7;

  doc.setFillColor(...theme.pdfHeaderBg);
  doc.rect(margin, y, 182, 8, 'F');
  doc.setTextColor(...theme.pdfHeaderText);
  doc.setFontSize(8.5);
  doc.text('Roll #', margin + 2, y + 5.5);
  doc.text('Student Name', margin + 22, y + 5.5);
  doc.text('Marks', margin + 88, y + 5.5);
  doc.text('%', margin + 114, y + 5.5);
  doc.text('Pos / Status', margin + 130, y + 5.5);
  doc.text('Notes', margin + 158, y + 5.5);
  y += 8;

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  results.forEach((r) => {
    if (y > 275) {
      doc.addPage();
      y = 20;
    }
    doc.setDrawColor(...theme.pdfTableBorder);
    doc.rect(margin, y, 182, 8);
    doc.text(r.student.rollNo, margin + 2, y + 5.3);
    doc.text(r.student.name.slice(0, 30), margin + 22, y + 5.3);
    doc.text(`${r.totalObtained}/${r.totalMax}`, margin + 88, y + 5.3);
    doc.text(`${r.percentage}%`, margin + 114, y + 5.3);
    doc.text(
      r.passed ? `${r.positionLabel} (${r.grade})` : r.displayStatusLabel || r.statusLabel,
      margin + 130,
      y + 5.3
    );
    const note = r.passed ? 'Passed' : r.failedSubjects.slice(0, 2).join(', ');
    doc.text(note.slice(0, 22), margin + 158, y + 5.3);
    y += 8;
  });

  const safeClass = schoolClass.name.replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`Class_${safeClass}_${reportHeading.replace(/\s+/g, '_')}.pdf`);
}

export interface AcademyBackupClassSection {
  schoolClass: SchoolClass;
  results: ComputedStudentResult[];
}

export async function downloadAcademyBackupPdf(params: {
  academyName: string;
  schoolConfig: SchoolConfig;
  ownerName: string;
  ownerEmail: string;
  roleLabel: string;
  statusLabel: string;
  expiryLabel: string;
  sections: AcademyBackupClassSection[];
}): Promise<void> {
  const {
    academyName,
    schoolConfig,
    ownerName,
    ownerEmail,
    roleLabel,
    statusLabel,
    expiryLabel,
    sections,
  } = params;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const logo = await loadImageForPdf(schoolConfig.logoDataUrl || DEFAULT_CREST_PATH, false);
  const pageW = 210;
  const margin = 12;
  const contentW = pageW - margin * 2;

  const totalStudents = sections.reduce((sum, s) => sum + s.results.length, 0);
  const totalPassed = sections.reduce(
    (sum, s) => sum + s.results.filter((r) => r.statusLabel === 'PASS').length,
    0
  );
  const totalFailed = sections.reduce(
    (sum, s) => sum + s.results.filter((r) => r.statusLabel === 'FAIL').length,
    0
  );
  const totalAbsent = sections.reduce(
    (sum, s) => sum + s.results.filter((r) => r.statusLabel === 'ABSENT').length,
    0
  );

  // Header Banner
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.rect(margin, margin, contentW, 28);

  if (logo) {
    drawFittedImage(doc, logo, margin + 4, margin + 4, 20, 20, false);
  }

  const centerX = pageW / 2 + (logo ? 8 : 0);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text((academyName || schoolConfig.schoolName).toUpperCase(), centerX, margin + 9, {
    align: 'center',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('ADMIN BACKUP REPORT — REGISTERED ACADEMY RECORDS & RESULTS', centerX, margin + 15, {
    align: 'center',
  });
  doc.setFontSize(7.5);
  doc.text(
    `Generated: ${new Date().toLocaleString()}   |   Session: ${schoolConfig.examSession || '—'}`,
    centerX,
    margin + 21,
    { align: 'center' }
  );

  let y = margin + 33;

  // Account Details Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.rect(margin, y, contentW, 18, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.text('Account Holder:', margin + 4, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.text(`${ownerName} (${ownerEmail})`.slice(0, 62), margin + 30, y + 6);

  doc.setFont('helvetica', 'bold');
  doc.text('Role:', margin + 132, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.text(roleLabel, margin + 143, y + 6);

  doc.setFont('helvetica', 'bold');
  doc.text('Status:', margin + 4, y + 13);
  doc.setFont('helvetica', 'normal');
  doc.text(statusLabel, margin + 18, y + 13);

  doc.setFont('helvetica', 'bold');
  doc.text('Validity / Expiry:', margin + 62, y + 13);
  doc.setFont('helvetica', 'normal');
  doc.text(expiryLabel, margin + 90, y + 13);

  doc.setFont('helvetica', 'bold');
  doc.text('Classes:', margin + 132, y + 13);
  doc.setFont('helvetica', 'normal');
  doc.text(String(sections.length), margin + 148, y + 13);

  y += 22;

  // Summary KPI Strip
  const kpiW = (contentW - 9) / 4;
  const kpis = [
    { label: 'Total Students', value: String(totalStudents) },
    { label: 'Passed', value: String(totalPassed) },
    { label: 'Failed', value: String(totalFailed) },
    { label: 'Absent', value: String(totalAbsent) },
  ];
  kpis.forEach((item, idx) => {
    const bx = margin + idx * (kpiW + 3);
    doc.setDrawColor(203, 213, 225);
    doc.rect(bx, y, kpiW, 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(item.label, bx + kpiW / 2, y + 4.2, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(item.value, bx + kpiW / 2, y + 9.6, { align: 'center' });
  });

  y += 18;

  if (sections.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text('Is account ke liye abhi koi classes ya results mojood nahi hain.', margin, y + 6);
  }

  const colW = [14, 44, 34, 22, 14, 14, 16, contentW - 158];
  const headers = ['Roll', 'Student Name', 'Father Name', 'Marks', '%', 'Grd', 'Status', 'Remarks / Fail'];

  const drawTableHeader = (currY: number) => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(148, 163, 184);
    doc.rect(margin, currY, contentW, 7, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(15, 23, 42);
    let cx = margin;
    headers.forEach((h, i) => {
      const center = i === 3 || i === 4 || i === 5 || i === 6;
      doc.text(h, center ? cx + colW[i] / 2 : cx + 1.5, currY + 4.8, {
        align: center ? 'center' : 'left',
      });
      cx += colW[i];
    });
    return currY + 7;
  };

  for (const section of sections) {
    if (y > 245) {
      doc.addPage('a4', 'portrait');
      y = margin + 4;
    }

    const cls = section.schoolClass;
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, y, contentW, 7.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    const clsTitle = `Class ${cls.name}${cls.section ? ` (${cls.section})` : ''}  ·  ${cls.examTitle}`;
    doc.text(clsTitle.slice(0, 80), margin + 3, y + 5.1);
    doc.setFontSize(7.5);
    doc.text(`${section.results.length} students`, margin + contentW - 3, y + 5.1, {
      align: 'right',
    });
    y += 7.5;

    if (section.results.length === 0) {
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, contentW, 8);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text('Is class mein abhi koi student result saved nahi hai.', margin + 3, y + 5.2);
      y += 12;
      continue;
    }

    y = drawTableHeader(y);

    for (const r of section.results) {
      if (y > 278) {
        doc.addPage('a4', 'portrait');
        y = margin + 4;
        y = drawTableHeader(y);
      }

      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, contentW, 6.4);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(15, 23, 42);

      const noteText =
        r.statusLabel === 'PASS'
          ? r.student.remarks || r.positionLabel
          : r.statusLabel === 'ABSENT'
            ? 'Absent'
            : r.failedSubjects.join(', ') || r.student.remarks || 'Failed';

      const vals = [
        r.student.rollNo.slice(0, 8),
        r.student.name.slice(0, 26),
        (r.student.fatherName || '—').slice(0, 20),
        r.statusLabel === 'ABSENT' ? 'ABS' : `${r.totalObtained}/${r.totalMax}`,
        `${r.percentage}%`,
        r.grade,
        r.statusLabel,
        noteText.slice(0, 20),
      ];

      let rx = margin;
      vals.forEach((v, i) => {
        const center = i === 3 || i === 4 || i === 5 || i === 6;
        if (i === 6) {
          doc.setFont('helvetica', 'bold');
          if (r.statusLabel === 'PASS') doc.setTextColor(22, 163, 74);
          else if (r.statusLabel === 'ABSENT') doc.setTextColor(180, 83, 9);
          else doc.setTextColor(185, 28, 28);
        } else {
          doc.setFont('helvetica', i === 1 ? 'bold' : 'normal');
          doc.setTextColor(15, 23, 42);
        }
        doc.text(v, center ? rx + colW[i] / 2 : rx + 1.5, y + 4.4, {
          align: center ? 'center' : 'left',
        });
        rx += colW[i];
      });
      y += 6.4;
    }

    y += 6;
  }

  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `${academyName || schoolConfig.schoolName} — Backup PDF  ·  Page ${p} of ${pageCount}`,
      pageW / 2,
      291,
      { align: 'center' }
    );
  }

  const safeAcademy = (academyName || schoolConfig.schoolName)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 40);
  const dateStamp = new Date().toISOString().slice(0, 10);
  doc.save(`Backup_${safeAcademy}_${dateStamp}.pdf`);
}
