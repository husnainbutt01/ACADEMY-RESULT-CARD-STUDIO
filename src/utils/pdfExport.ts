import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { DEFAULT_CREST_PATH } from '../firebase';
import type { ComputedStudentResult, SchoolClass, SchoolConfig } from '../types/school';
import { resolveCardTheme } from './cardThemes';
import { buildPersonalReportData, formatReportNumber } from './personalReportRows';
import {
  formatVerificationCodeDisplay,
  getVerificationCode,
  getVerificationUrl,
  publishVerifiedResultWithStatus,
  publishVerifiedResultsBatch,
  resolveVerificationPrincipalId,
} from './resultVerification';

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

async function generateQrDataUrl(url: string): Promise<string | null> {
  try {
    return await QRCode.toDataURL(url, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#ffffff',
      },
    });
  } catch {
    return null;
  }
}

function drawPersonalReportLandscapePage(
  doc: jsPDF,
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  res: ComputedStudentResult,
  assets?: CardAssets,
  qrInfo?: { dataUrl: string | null; displayCode: string }
) {
  const s = res.student;
  const report = buildPersonalReportData(schoolClass, res);
  const pageW = 297;
  const marginX = 8;
  const startY = 12;
  const totalW = pageW - marginX * 2; // 281mm

  // Reset pure crisp B&W register palette
  doc.setDrawColor(0, 0, 0);
  doc.setTextColor(0, 0, 0);

  let y = startY;

  // 1. Header Band (School Name + Subtitle + Address/Contact)
  const headerH = 22;
  doc.setLineWidth(0.6);
  doc.rect(marginX, y, totalW, headerH);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(schoolConfig.schoolName || 'School Name', pageW / 2, y + 8.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  if (schoolConfig.subtitle) {
    doc.text(schoolConfig.subtitle, pageW / 2, y + 13.8, { align: 'center' });
  }
  const contactDisplay = schoolConfig.contact ? `Contact No:${schoolConfig.contact}` : '';
  const addressLine = [schoolConfig.address?.trim(), contactDisplay].filter(Boolean).join('. ');
  if (addressLine) {
    doc.setFontSize(8.2);
    doc.text(addressLine.slice(0, 140), pageW / 2, y + 18.8, { align: 'center' });
  }
  y += headerH;

  // 2. Title Band
  const titleH = 10.5;
  doc.setLineWidth(0.4);
  doc.rect(marginX, y, totalW, titleH);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(14.5);
  doc.text(
    schoolConfig.reportTitle?.trim() || 'Monthly Student Personal Report',
    pageW / 2,
    y + 7.2,
    { align: 'center' }
  );
  y += titleH;

  // 3. Remarks Strip
  const remH = 6.2;
  doc.rect(marginX, y, totalW, remH);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('Remarks:', marginX + 2, y + 4.3);
  if (report.topRemarks) {
    doc.setFont('helvetica', 'normal');
    doc.text(report.topRemarks.slice(0, 120), marginX + 18, y + 4.3);
  }
  y += remH;

  // 4. Student Bio Block
  const bioH = 12;
  doc.setLineWidth(0.55);
  doc.rect(marginX, y, totalW, bioH);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.text('Name:', marginX + 2, y + 4.8);
  doc.text(s.name || '', marginX + 18, y + 4.8);
  doc.text('Father Name :', marginX + 100, y + 4.8);
  doc.text(s.fatherName || '', marginX + 126, y + 4.8);
  const classDisplay = `${schoolClass.name}${schoolClass.section ? ` (${schoolClass.section})` : ''}`;
  doc.text('Class:', marginX + 2, y + 9.8);
  doc.text(classDisplay, marginX + 18, y + 9.8);
  if (s.rollNo) {
    doc.text(`Roll No: ${s.rollNo}`, marginX + 100, y + 9.8);
  }
  const posText = res.position !== null ? `${res.positionLabel} Position` : '—';
  doc.text(`Class Position: ${posText}`, marginX + 165, y + 9.8);
  y += bioH;

  // 5. Attendance & Remarks Dotted Bar
  const attH = 7;
  const att = report.attendanceLine;
  doc.setLineWidth(0.35);
  doc.rect(marginX, y, totalW, attH);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  const attText = `${att.roundLabel}: Total Days: ${att.totalDays || '.........'}   Total Presents: ${
    att.totalPresents || '.........'
  }   Late coming: ${att.lateComing || '.........'}   Remarks: ${
    att.remarks || '..................................................'
  }`;
  doc.text(attText.slice(0, 165), marginX + 16, y + 4.7);
  y += attH;

  // 6. Spacer Strip
  const spacerH = 4;
  doc.setLineWidth(0.55);
  doc.rect(marginX, y, totalW, spacerH);
  y += spacerH;

  // 7. Main Multi-Month Subject Register Table
  const monthW = 24;
  const grandTotalW = 28;
  const subCount = Math.max(1, report.subjectColumns.length);
  const subBlockW = (totalW - monthW - grandTotalW) / subCount;
  const halfSubW = subBlockW / 2;
  const halfGrandW = grandTotalW / 2;

  const hdr1H = 7.5;
  const hdr2H = 6.2;
  const rowH = 6.5;
  const totalRowH = 7.5;

  // Header Row A (Subjects + Grand Total)
  doc.setLineWidth(0.4);
  doc.rect(marginX, y, monthW, hdr1H);

  let cx = marginX + monthW;
  report.subjectColumns.forEach((col) => {
    doc.setFillColor(255, 255, 255);
    doc.rect(cx, y, subBlockW, hdr1H, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(subCount > 10 ? 6.8 : 7.8);
    doc.text(col.name.slice(0, 18), cx + subBlockW / 2, y + 4.9, { align: 'center' });
    cx += subBlockW;
  });

  doc.setFillColor(184, 189, 196);
  doc.rect(cx, y, grandTotalW, hdr1H, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.text('Grand Total', cx + grandTotalW / 2, y + 4.9, { align: 'center' });
  y += hdr1H;

  // Header Row B (Month | Max. NO | Obt NO)
  doc.setFillColor(255, 255, 255);
  doc.rect(marginX, y, monthW, hdr2H, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.text('Month', marginX + monthW / 2, y + 4.2, { align: 'center' });

  cx = marginX + monthW;
  report.subjectColumns.forEach(() => {
    doc.setFillColor(255, 255, 255);
    doc.rect(cx, y, halfSubW, hdr2H, 'FD');
    doc.setFontSize(subCount > 10 ? 6.0 : 6.7);
    doc.text('Max. NO', cx + halfSubW / 2, y + 4.2, { align: 'center' });

    doc.setFillColor(201, 205, 210);
    doc.rect(cx + halfSubW, y, halfSubW, hdr2H, 'FD');
    doc.text('Obt NO', cx + halfSubW + halfSubW / 2, y + 4.2, { align: 'center' });
    cx += subBlockW;
  });

  doc.setFillColor(201, 205, 210);
  doc.rect(cx, y, halfGrandW, hdr2H, 'FD');
  doc.setFontSize(6.8);
  doc.text('Max. NO', cx + halfGrandW / 2, y + 4.2, { align: 'center' });

  doc.setFillColor(184, 189, 196);
  doc.rect(cx + halfGrandW, y, halfGrandW, hdr2H, 'FD');
  doc.text('Obt NO', cx + halfGrandW + halfGrandW / 2, y + 4.2, { align: 'center' });
  y += hdr2H;

  // Data Rows (11 rows: June–Dec + 4 blank rows)
  doc.setFont('helvetica', 'normal');
  report.rows.forEach((row) => {
    doc.setFillColor(255, 255, 255);
    doc.rect(marginX, y, monthW, rowH, 'FD');
    doc.setFontSize(8.0);
    if (row.monthLabel) {
      doc.text(row.monthLabel, marginX + 1.8, y + 4.4);
    }

    let rx = marginX + monthW;
    row.cells.forEach((cell) => {
      doc.setFillColor(255, 255, 255);
      doc.rect(rx, y, halfSubW, rowH, 'FD');
      doc.setFontSize(subCount > 10 ? 7.0 : 8.0);
      if (cell.maxText) {
        doc.text(cell.maxText, rx + halfSubW / 2, y + 4.4, { align: 'center' });
      }

      doc.setFillColor(255, 255, 255);
      doc.rect(rx + halfSubW, y, halfSubW, rowH, 'FD');
      if (cell.obtText) {
        if (cell.isAbsent) {
          doc.setTextColor(185, 28, 28);
          doc.setFont('helvetica', 'bold');
        }
        doc.text(cell.obtText, rx + halfSubW + halfSubW / 2, y + 4.4, { align: 'center' });
        if (cell.isAbsent) {
          doc.setTextColor(0, 0, 0);
          doc.setFont('helvetica', 'normal');
        }
      }
      rx += subBlockW;
    });

    doc.setFillColor(201, 205, 210);
    doc.rect(rx, y, halfGrandW, rowH, 'FD');
    doc.setFontSize(8.0);
    doc.text(formatReportNumber(row.grandMax), rx + halfGrandW / 2, y + 4.4, { align: 'center' });

    doc.setFillColor(184, 189, 196);
    doc.rect(rx + halfGrandW, y, halfGrandW, rowH, 'FD');
    doc.text(formatReportNumber(row.grandObt), rx + halfGrandW + halfGrandW / 2, y + 4.4, {
      align: 'center',
    });
    y += rowH;
  });

  // Bottom Total Row
  doc.setLineWidth(0.55);
  doc.setFillColor(201, 205, 210);
  doc.rect(marginX, y, monthW, totalRowH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('Total', marginX + 1.8, y + 5.1);

  let tx = marginX + monthW;
  report.subjectColumns.forEach((col) => {
    doc.setFillColor(201, 205, 210);
    doc.rect(tx, y, halfSubW, totalRowH, 'FD');
    doc.setFontSize(subCount > 10 ? 7.2 : 8.2);
    doc.text(formatReportNumber(col.totalMax), tx + halfSubW / 2, y + 5.1, { align: 'center' });

    doc.setFillColor(201, 205, 210);
    doc.rect(tx + halfSubW, y, halfSubW, totalRowH, 'FD');
    doc.text(formatReportNumber(col.totalObt), tx + halfSubW + halfSubW / 2, y + 5.1, {
      align: 'center',
    });
    tx += subBlockW;
  });

  // Solid Black Grand Total Cells (White Bold Text)
  doc.setFillColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);
  doc.rect(tx, y, halfGrandW, totalRowH, 'FD');
  doc.rect(tx + halfGrandW, y, halfGrandW, totalRowH, 'FD');
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.25);
  doc.line(tx + halfGrandW, y, tx + halfGrandW, y + totalRowH);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(8.5);
  doc.text(formatReportNumber(report.grandTotalMax), tx + halfGrandW / 2, y + 5.1, {
    align: 'center',
  });
  doc.text(formatReportNumber(report.grandTotalObt), tx + halfGrandW + halfGrandW / 2, y + 5.1, {
    align: 'center',
  });
  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);

  let bottomY = y + totalRowH;

  // 7b. Summary KPI Strip (Total Marks | Percentage | Grade | Class Position | Status)
  const kpiBandH = 8.5;
  const kpiColW = totalW / 5;
  const pdfKpis = [
    { label: 'Total Marks', value: `${formatReportNumber(report.grandTotalObt)} / ${formatReportNumber(report.grandTotalMax)}` },
    { label: 'Percentage', value: report.grandTotalMax > 0 ? `${res.percentage}%` : '—' },
    { label: 'Grade', value: res.grade || '—' },
    { label: 'Class Position', value: res.position !== null ? `${res.positionLabel}` : '—' },
    { label: 'Result Status', value: res.displayStatusLabel || res.statusLabel },
  ];
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.35);
  pdfKpis.forEach((item, idx) => {
    const kx = marginX + idx * kpiColW;
    doc.rect(kx, bottomY, kpiColW, kpiBandH, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(71, 85, 105);
    doc.text(item.label.toUpperCase(), kx + kpiColW / 2, bottomY + 3.0, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(0, 0, 0);
    doc.text(item.value, kx + kpiColW / 2, bottomY + 6.9, { align: 'center' });
  });
  bottomY += kpiBandH;

  // 8. Official School Stamp, Anti-Fake QR Verification & Principal Signature Footer
  const showStamp = schoolConfig.showSchoolStamp !== false;
  const showPrincipal = schoolConfig.showPrincipalSignature !== false;
  const showQr = Boolean(qrInfo?.dataUrl);
  if (showStamp || showPrincipal || showQr) {
    const sigBandH = 24;
    const sigLineY = bottomY + 17;
    doc.setDrawColor(0, 0, 0);
    doc.setTextColor(0, 0, 0);
    doc.setLineWidth(0.35);
    doc.line(marginX, bottomY, marginX + totalW, bottomY);

    const drawQrBlock = (centerX: number) => {
      if (!qrInfo?.dataUrl) return;
      const qrSize = 15.5;
      const qx = centerX - qrSize / 2;
      const qy = bottomY + 1.4;
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.25);
      doc.rect(qx - 1, qy - 0.8, qrSize + 2, qrSize + 1.6);
      try {
        doc.addImage(qrInfo.dataUrl, 'PNG', qx, qy, qrSize, qrSize);
      } catch {
        // Skip QR image if encoder fails
      }
      doc.setDrawColor(0, 0, 0);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.8);
      doc.setTextColor(15, 23, 42);
      doc.text('SCAN TO VERIFY', centerX, qy + qrSize + 2.9, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.2);
      doc.setTextColor(71, 85, 105);
      doc.text(qrInfo.displayCode, centerX, qy + qrSize + 5.1, { align: 'center' });
      doc.setTextColor(0, 0, 0);
    };

    const drawStampBlock = (centerX: number) => {
      if (assets?.schoolStamp) {
        drawFittedImage(doc, assets.schoolStamp, centerX - 15, bottomY + 2, 30, 14.5, true);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.line(centerX - 24, sigLineY, centerX + 24, sigLineY);
      doc.text('Official School Stamp', centerX, sigLineY + 4.2, { align: 'center' });
    };

    const drawPrincipalBlock = (centerX: number) => {
      if (assets?.principalSig) {
        drawFittedImage(doc, assets.principalSig, centerX - 22, bottomY + 2.5, 44, 14, true);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.line(centerX - 26, sigLineY, centerX + 26, sigLineY);
      doc.text(
        schoolConfig.principalSignatureLabel || 'Principal Signature',
        centerX,
        sigLineY + 4.2,
        { align: 'center' }
      );
    };

    const activeCount = [showStamp, showQr, showPrincipal].filter(Boolean).length;
    if (activeCount === 3) {
      drawStampBlock(marginX + totalW * 0.2);
      drawQrBlock(pageW / 2);
      drawPrincipalBlock(marginX + totalW * 0.8);
    } else if (activeCount === 2) {
      const slots = [marginX + totalW * 0.28, marginX + totalW * 0.72];
      let slotIdx = 0;
      if (showStamp) drawStampBlock(slots[slotIdx++]);
      if (showQr) drawQrBlock(slots[slotIdx++]);
      if (showPrincipal) drawPrincipalBlock(slots[slotIdx++]);
    } else {
      if (showStamp) drawStampBlock(pageW / 2);
      if (showQr) drawQrBlock(pageW / 2);
      if (showPrincipal) drawPrincipalBlock(pageW / 2);
    }

    bottomY += sigBandH;
  }

  // Outer crisp 2px-equivalent border frame around entire card
  const fullH = bottomY - startY;
  doc.setLineWidth(0.65);
  doc.rect(marginX, startY, totalW, fullH);
}

export async function downloadSingleStudentPdf(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  result: ComputedStudentResult,
  autoPrint = false
): Promise<void> {
  const showQr = schoolConfig.showQrCode !== false;
  const code = getVerificationCode(
    resolveVerificationPrincipalId(
      result.student.principalId,
      schoolClass.principalId,
      schoolConfig.principalId
    ),
    schoolClass.id,
    result.student.id
  );
  const verifyUrl = getVerificationUrl(code);
  const [assets, qrDataUrl, publishOutcome] = await Promise.all([
    schoolConfig.showSchoolStamp !== false || schoolConfig.showPrincipalSignature !== false
      ? preloadCardAssets(schoolConfig)
      : Promise.resolve(undefined),
    showQr ? generateQrDataUrl(verifyUrl) : Promise.resolve(null),
    showQr
      ? publishVerifiedResultWithStatus(schoolConfig, schoolClass, result, {
          queueIfOffline: true,
        })
      : Promise.resolve(null),
  ]);
  if (publishOutcome && !publishOutcome.ok && !publishOutcome.queuedOffline) {
    console.warn('[QR Verify] Single PDF export QR sync failed:', publishOutcome);
  }
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  drawPersonalReportLandscapePage(
    doc,
    schoolConfig,
    schoolClass,
    result,
    assets,
    showQr
      ? {
          dataUrl: qrDataUrl,
          displayCode: formatVerificationCodeDisplay(code),
        }
      : undefined
  );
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
  const showQr = schoolConfig.showQrCode !== false;
  const [assets, qrList, bulkOutcome] = await Promise.all([
    schoolConfig.showSchoolStamp !== false || schoolConfig.showPrincipalSignature !== false
      ? preloadCardAssets(schoolConfig)
      : Promise.resolve(undefined),
    showQr
      ? Promise.all(
          results.map(async (res) => {
            const code = getVerificationCode(
              resolveVerificationPrincipalId(
                res.student.principalId,
                schoolClass.principalId,
                schoolConfig.principalId
              ),
              schoolClass.id,
              res.student.id
            );
            const dataUrl = await generateQrDataUrl(getVerificationUrl(code));
            return { dataUrl, displayCode: formatVerificationCodeDisplay(code) };
          })
        )
      : Promise.resolve([]),
    showQr
      ? publishVerifiedResultsBatch(schoolConfig, schoolClass, results, {
          queueIfOffline: true,
        })
      : Promise.resolve(null),
  ]);
  if (bulkOutcome && bulkOutcome.failed > 0 && !bulkOutcome.queuedOffline) {
    console.warn('[QR Verify] Bulk PDF export QR sync reported errors:', bulkOutcome);
  }
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  results.forEach((res, idx) => {
    if (idx > 0) doc.addPage('a4', 'landscape');
    drawPersonalReportLandscapePage(
      doc,
      schoolConfig,
      schoolClass,
      res,
      assets,
      showQr ? qrList[idx] : undefined
    );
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
