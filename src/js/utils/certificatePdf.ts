import { jsPDF } from 'jspdf';
import type {
  CardTheme,
  ComputedStudentResult,
  SchoolClass,
  SchoolConfig,
} from '../types/school';
import { getFailStatusLabel } from './calculations';
import { resolveCardTheme } from './cardThemes';
import { drawFittedImage, preloadCardAssets } from './pdfExport';

export type CertificateType = 'combined' | 'character' | 'slc';

export type RelationPrefix = 'S/O' | 'D/O';

export interface CertificateFormData {
  certificateType: CertificateType;
  theme: CardTheme;
  certificateNo: string;
  issueDate: string; // YYYY-MM-DD
  admissionNo: string;
  admissionDate: string; // YYYY-MM-DD or ''
  dateOfBirth: string; // YYYY-MM-DD or ''
  leavingDate: string; // YYYY-MM-DD
  relationPrefix: RelationPrefix;
  reasonForLeaving: string;
  conduct: string;
  includeAcademicSummary: boolean;
  remarks: string;
  affiliationLine: string;
}

export const REASON_PRESETS = [
  'Passed / Completed Final Examination',
  'Higher Studies / College Admission',
  'Parent / Guardian Request',
  'Migration / Relocation',
  'Change of Residence',
];

export const CONDUCT_PRESETS = [
  'Excellent',
  'Very Good',
  'Good',
  'Satisfactory',
];

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDisplayDate(isoDate?: string): string {
  if (!isoDate || !isoDate.trim()) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate.trim();
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const monthIdx = Math.max(0, Math.min(11, Number(match[2]) - 1));
  return `${match[3]} ${months[monthIdx]} ${match[1]}`;
}

export function buildDefaultCertificateData(
  schoolConfig: SchoolConfig,
  result: ComputedStudentResult,
  certificateType: CertificateType = 'combined'
): CertificateFormData {
  const year = new Date().getFullYear();
  const rollClean = (result.student.rollNo || '01').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const prefix = certificateType === 'character' ? 'CHR' : 'SLC';
  const today = getTodayIso();
  return {
    certificateType,
    theme: resolveCardTheme(schoolConfig.cardTheme).id,
    certificateNo: `${prefix}-${year}-${rollClean}`,
    issueDate: today,
    admissionNo: `ADM-${rollClean}`,
    admissionDate: '',
    dateOfBirth: '',
    leavingDate: today,
    relationPrefix: 'S/O',
    reasonForLeaving: result.passed
      ? 'Passed / Completed Final Examination'
      : 'Parent / Guardian Request',
    conduct: 'Excellent',
    includeAcademicSummary: true,
    remarks:
      result.student.remarks?.trim() ||
      'We wish him/her every success in future academic endeavors.',
    affiliationLine: schoolConfig.subtitle || '',
  };
}

export function getCertificateTitle(type: CertificateType): string {
  if (type === 'character') return 'CHARACTER CERTIFICATE';
  if (type === 'slc') return 'SCHOOL LEAVING CERTIFICATE';
  return 'SCHOOL LEAVING & CHARACTER CERTIFICATE';
}

export function getPronouns(relationPrefix: RelationPrefix) {
  const isFemale = relationPrefix === 'D/O';
  return {
    subjectCap: isFemale ? 'She' : 'He',
    subjectLow: isFemale ? 'she' : 'he',
    possessiveCap: isFemale ? 'Her' : 'His',
    possessiveLow: isFemale ? 'her' : 'his',
    objectLow: isFemale ? 'her' : 'him',
  };
}

export async function downloadCertificatePdf(
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  result: ComputedStudentResult,
  form: CertificateFormData,
  autoPrint = false
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const assets = await preloadCardAssets(schoolConfig);
  const theme = resolveCardTheme(form.theme);
  const pageW = 210;
  const pageH = 297;
  const margin = 12;
  const contentW = pageW - margin * 2;
  const innerX = margin + 10;
  const innerW = contentW - 20;
  const s = result.student;
  const pr = getPronouns(form.relationPrefix);
  const failStatusText = getFailStatusLabel(schoolConfig.failStatusLabel);
  const displayStatus =
    result.displayStatusLabel ||
    (result.statusLabel === 'FAIL' ? failStatusText : result.statusLabel);

  // Outer institutional frame
  doc.setDrawColor(...theme.pdfPrimary);
  doc.setLineWidth(1.2);
  doc.rect(margin, margin, contentW, pageH - margin * 2);

  doc.setDrawColor(...theme.pdfInnerBorder);
  doc.setLineWidth(0.45);
  doc.rect(margin + 2.2, margin + 2.2, contentW - 4.4, pageH - margin * 2 - 4.4);

  // Subtle corner square ornaments
  const cornerSize = 4;
  doc.setFillColor(...theme.pdfPrimary);
  doc.rect(margin + 1.1, margin + 1.1, cornerSize, cornerSize, 'F');
  doc.rect(pageW - margin - 1.1 - cornerSize, margin + 1.1, cornerSize, cornerSize, 'F');
  doc.rect(margin + 1.1, pageH - margin - 1.1 - cornerSize, cornerSize, cornerSize, 'F');
  doc.rect(
    pageW - margin - 1.1 - cornerSize,
    pageH - margin - 1.1 - cornerSize,
    cornerSize,
    cornerSize,
    'F'
  );

  // Diagonal school watermark
  doc.setTextColor(238, 241, 245);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(34);
  doc.text((schoolConfig.schoolName || 'SCHOOL').toUpperCase().slice(0, 24), pageW / 2, pageH / 2 + 12, {
    align: 'center',
    angle: 32,
  });

  // Top Header Area
  let y = margin + 12;
  if (assets.logo) {
    drawFittedImage(doc, assets.logo, innerX, y - 1, 22, 22, false);
  }

  const headerCenterX = pageW / 2 + (assets.logo ? 5 : 0);
  const headerTextW = assets.logo ? innerW - 30 : innerW - 8;

  doc.setTextColor(...theme.pdfAccentText);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17.5);
  const schoolNameLines = doc.splitTextToSize(
    (schoolConfig.schoolName || 'Academy').toUpperCase(),
    headerTextW
  );
  doc.text(schoolNameLines.slice(0, 2), headerCenterX, y + 5, { align: 'center' });
  y += Math.min(2, schoolNameLines.length) * 6.5;

  if (form.affiliationLine.trim()) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9.2);
    doc.setTextColor(71, 85, 105);
    doc.text(form.affiliationLine.trim(), headerCenterX, y + 3.2, { align: 'center' });
    y += 5;
  }

  const contactLine = [
    schoolConfig.address,
    schoolConfig.contact ? `Phone: ${schoolConfig.contact}` : '',
  ]
    .filter(Boolean)
    .join('  ·  ');
  if (contactLine) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    const addrLines = doc.splitTextToSize(contactLine, headerTextW);
    doc.text(addrLines.slice(0, 2), headerCenterX, y + 3.2, { align: 'center' });
  }

  y = Math.max(y + 10, margin + 37);

  // Horizontal divider
  doc.setDrawColor(...theme.pdfPrimary);
  doc.setLineWidth(0.5);
  doc.line(innerX, y, innerX + innerW, y);
  y += 6;

  // Certificate Title Banner
  doc.setFillColor(...theme.pdfPrimary);
  doc.rect(innerX, y, innerW, 11, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(getCertificateTitle(form.certificateType), pageW / 2, y + 7.2, {
    align: 'center',
  });
  y += 17;

  // Serial No. & Date Row
  doc.setFontSize(8.8);
  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'bold');
  doc.text('Certificate No:', innerX, y);
  doc.setFont('helvetica', 'normal');
  doc.text(form.certificateNo || '—', innerX + 25, y);

  const issueText = `Date of Issue: ${formatDisplayDate(form.issueDate)}`;
  doc.setFont('helvetica', 'bold');
  doc.text(issueText, innerX + innerW, y, { align: 'right' });

  y += 4;
  doc.setDrawColor(...theme.pdfTableBorder);
  doc.setLineWidth(0.25);
  doc.line(innerX, y, innerX + innerW, y);
  y += 9;

  const classLabel = `${schoolClass.name}${schoolClass.section ? ` (${schoolClass.section})` : ''}`;
  const sessionText = schoolConfig.examSession || String(new Date().getFullYear());

  // Certification Prose Paragraph (for 'character' and 'combined')
  if (form.certificateType === 'character' || form.certificateType === 'combined') {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(form.certificateType === 'character' ? 11.4 : 10.2);
    doc.setTextColor(15, 23, 42);
    const lineHeight = form.certificateType === 'character' ? 7.6 : 6.1;

    const introPara =
      form.certificateType === 'character'
        ? `This is to certify that ${s.name} ${form.relationPrefix} ${s.fatherName || '________________'}, bearing Roll No. ${s.rollNo}${form.admissionNo ? ` (Admission No. ${form.admissionNo})` : ''}, has been a bonafide student of ${schoolConfig.schoolName} in Class ${classLabel} during the academic session ${sessionText}.`
        : `This is to certify that ${s.name} ${form.relationPrefix} ${s.fatherName || '________________'}, bearing Roll No. ${s.rollNo}, was a bonafide student of ${schoolConfig.schoolName} in Class ${classLabel} during the academic session ${sessionText}.`;

    const introLines = doc.splitTextToSize(introPara, innerW);
    doc.text(introLines, innerX, y, { lineHeightFactor: 1.38 });
    y += introLines.length * lineHeight + 4;

    if (form.certificateType === 'character') {
      const dobLine = form.dateOfBirth
        ? `According to the school admission register, ${pr.possessiveLow} date of birth is ${formatDisplayDate(form.dateOfBirth)}. `
        : '';
      const resultPara = form.includeAcademicSummary
        ? `${dobLine}${pr.subjectCap} appeared in ${schoolClass.examTitle} and secured ${result.totalObtained} out of ${result.totalMax} marks (${result.percentage}%), obtaining Grade ${result.grade} (${displayStatus}).`
        : dobLine.trim();
      if (resultPara) {
        const resLines = doc.splitTextToSize(resultPara, innerW);
        doc.text(resLines, innerX, y, { lineHeightFactor: 1.38 });
        y += resLines.length * lineHeight + 4;
      }

      const conductPara = `During ${pr.possessiveLow} stay at this institution, ${pr.possessiveLow} moral character and conduct were found to be ${form.conduct.toUpperCase()}. ${pr.subjectCap} took keen interest in academic as well as co-curricular activities and obeyed all school rules and regulations.`;
      const conductLines = doc.splitTextToSize(conductPara, innerW);
      doc.text(conductLines, innerX, y, { lineHeightFactor: 1.38 });
      y += conductLines.length * lineHeight + 4;
    } else {
      const conductLine = `To the best of our knowledge, ${pr.subjectLow} bears a ${form.conduct.toUpperCase()} moral character and maintained respectful conduct during ${pr.possessiveLow} stay in this institution.`;
      const conductLines = doc.splitTextToSize(conductLine, innerW);
      doc.text(conductLines, innerX, y, { lineHeightFactor: 1.38 });
      y += conductLines.length * lineHeight + 5;
    }
  }

  // Structured Official Record Table (for 'slc' and 'combined', plus compact key block on 'character')
  if (form.certificateType === 'slc' || form.certificateType === 'combined') {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...theme.pdfAccentText);
    doc.text('OFFICIAL STUDENT RECORD PARTICULARS', innerX, y);
    y += 3.5;

    const rows: Array<[string, string]> = [
      ['Student Full Name', s.name],
      ["Father's / Guardian's Name", s.fatherName || '—'],
      ['Admission No. / Roll No.', `${form.admissionNo || '—'}   /   Roll #${s.rollNo}`],
      ['Date of Birth', formatDisplayDate(form.dateOfBirth)],
      ['Class & Section Last Attended', `Class ${classLabel}`],
      ['Academic Session / Exam', `${sessionText} · ${schoolClass.examTitle}`],
      ['Date of Admission', formatDisplayDate(form.admissionDate)],
      ['Date of Leaving', formatDisplayDate(form.leavingDate)],
      ['Reason for Leaving', form.reasonForLeaving || '—'],
      ['Character & Conduct', form.conduct || 'Good'],
    ];

    if (form.includeAcademicSummary) {
      rows.push([
        'Academic Result Summary',
        `${result.totalObtained} / ${result.totalMax} Marks  (${result.percentage}%)  ·  Grade ${result.grade}  ·  ${displayStatus}`,
      ]);
      rows.push([
        'Attendance Record',
        `${result.combinedPresentDays} / ${result.combinedTotalDays} Days (${result.attendancePercentage}%)`,
      ]);
    }

    const labelColW = 62;
    const valColW = innerW - labelColW;
    const rowH = form.certificateType === 'slc' ? 9.2 : 8;

    rows.forEach(([label, val], idx) => {
      if (idx % 2 === 1) {
        doc.setFillColor(...theme.pdfZebraBg);
        doc.rect(innerX, y, innerW, rowH, 'F');
      } else {
        doc.setFillColor(...theme.pdfKpiBg);
        doc.rect(innerX, y, innerW, rowH, 'F');
      }
      doc.setDrawColor(...theme.pdfTableBorder);
      doc.setLineWidth(0.25);
      doc.rect(innerX, y, labelColW, rowH);
      doc.rect(innerX + labelColW, y, valColW, rowH);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(...theme.pdfAccentText);
      doc.text(label, innerX + 3, y + rowH * 0.62);

      doc.setFont('helvetica', idx === 0 ? 'bold' : 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      const valLines = doc.splitTextToSize(val, valColW - 6);
      doc.text(valLines[0] || '—', innerX + labelColW + 3, y + rowH * 0.62);
      y += rowH;
    });

    y += 6;
  } else if (form.includeAcademicSummary) {
    // Character certificate compact KPI box
    const boxW = (innerW - 9) / 4;
    const items = [
      { label: 'MARKS OBTAINED', value: `${result.totalObtained} / ${result.totalMax}` },
      { label: 'PERCENTAGE', value: `${result.percentage}%` },
      { label: 'GRADE', value: result.grade },
      { label: 'CONDUCT', value: form.conduct || 'Excellent' },
    ];
    y += 3;
    items.forEach((item, idx) => {
      const bx = innerX + idx * (boxW + 3);
      doc.setFillColor(...theme.pdfKpiBg);
      doc.setDrawColor(...theme.pdfTableBorder);
      doc.setLineWidth(0.3);
      doc.rect(bx, y, boxW, 16, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(...theme.pdfAccentText);
      doc.text(item.label, bx + boxW / 2, y + 5.5, { align: 'center' });
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(item.value.slice(0, 14), bx + boxW / 2, y + 12, { align: 'center' });
    });
    y += 24;
  }

  // Closing Remarks Box
  if (form.remarks.trim()) {
    doc.setFillColor(...theme.pdfKpiBg);
    doc.setDrawColor(...theme.pdfTableBorder);
    doc.setLineWidth(0.25);
    const remLines = doc.splitTextToSize(form.remarks.trim(), innerW - 8);
    const remH = Math.max(15, remLines.length * 4.8 + 9);
    doc.rect(innerX, y, innerW, remH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...theme.pdfAccentText);
    doc.text('REMARKS & BEST WISHES', innerX + 4, y + 5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(15, 23, 42);
    doc.text(remLines, innerX + 4, y + 10.2);
    y += remH + 6;
  }

  // Declaration footer note
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'This certificate is issued on the basis of official school records. Any alteration renders it invalid.',
    pageW / 2,
    pageH - margin - 42,
    { align: 'center' }
  );

  // Digital Signatures & Official School Stamp pinned cleanly at bottom
  const sigY = pageH - margin - 18;
  doc.setDrawColor(...theme.pdfPrimary);
  doc.setLineWidth(0.35);

  // Left: Class Teacher Signature
  drawFittedImage(doc, assets.teacherSig, innerX + 4, sigY - 16, 42, 14, true);
  doc.line(innerX, sigY, innerX + 50, sigY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...theme.pdfAccentText);
  doc.text(schoolConfig.teacherSignatureLabel || 'Class Teacher', innerX + 25, sigY + 4.8, {
    align: 'center',
  });

  // Center: Official School Stamp
  drawFittedImage(doc, assets.schoolStamp, pageW / 2 - 15, sigY - 22, 30, 20, true);
  doc.line(pageW / 2 - 22, sigY, pageW / 2 + 22, sigY);
  doc.text('Official School Stamp', pageW / 2, sigY + 4.8, { align: 'center' });

  // Right: Principal Signature
  drawFittedImage(doc, assets.principalSig, innerX + innerW - 46, sigY - 16, 42, 14, true);
  doc.line(innerX + innerW - 50, sigY, innerX + innerW, sigY);
  doc.text(
    schoolConfig.principalSignatureLabel || 'Principal / Headmaster',
    innerX + innerW - 25,
    sigY + 4.8,
    { align: 'center' }
  );

  if (autoPrint) {
    doc.autoPrint();
  }

  const safeName = s.name.replace(/[^a-zA-Z0-9_-]/g, '_');
  const filePrefix =
    form.certificateType === 'character'
      ? 'CharacterCertificate'
      : form.certificateType === 'slc'
        ? 'LeavingCertificate_SLC'
        : 'SLC_CharacterCertificate';
  doc.save(`${filePrefix}_${s.rollNo}_${safeName}.pdf`);
}
