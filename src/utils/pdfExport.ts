import { jsPDF } from 'jspdf';
import { DEFAULT_CREST_PATH } from '../firebase';
import type { ComputedStudentResult, SchoolClass, SchoolConfig } from '../types/school';

async function loadLogoAsJpeg(src: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.width || 160;
        canvas.height = img.height || 160;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawStudentCardOnPage(
  doc: jsPDF,
  schoolConfig: SchoolConfig,
  schoolClass: SchoolClass,
  res: ComputedStudentResult,
  logoDataUrl: string | null
) {
  const pageW = 210;
  const pageH = 297;
  const margin = 10;
  const contentW = pageW - margin * 2;
  const isMultiRound = res.roundResults.length > 1;

  // Outer institutional frame
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.rect(margin, margin, contentW, pageH - margin * 2);
  doc.setLineWidth(0.2);
  doc.rect(margin + 1.5, margin + 1.5, contentW - 3, pageH - margin * 2 - 3);

  let y = margin + 7;

  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'JPEG', margin + 5, y - 2, 20, 20);
  }

  const headerCenterX = pageW / 2 + (logoDataUrl ? 6 : 0);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(schoolConfig.schoolName.toUpperCase(), headerCenterX, y + 3.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  if (schoolConfig.subtitle) {
    doc.text(schoolConfig.subtitle, headerCenterX, y + 8.5, { align: 'center' });
  }

  const fullAddressLine = [
    schoolConfig.address,
    schoolConfig.contact ? `Contact: ${schoolConfig.contact}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  if (fullAddressLine) {
    const addrLines = doc.splitTextToSize(fullAddressLine, contentW - 34);
    doc.setFontSize(7.5);
    doc.text(addrLines, headerCenterX, y + 13, { align: 'center' });
  }

  y += 22;

  // Report Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(margin + 4, y, contentW - 8, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  const roundBadge =
    !isMultiRound && res.roundResults[0]
      ? `${res.roundResults[0].round.label} (${res.roundResults[0].round.month})`
      : `${res.roundResults.length} Rounds Combined`;
  const bannerTitle = `${schoolConfig.reportTitle} · ${schoolClass.examTitle} · ${roundBadge}`;
  doc.text(bannerTitle, pageW / 2, y + 5.4, { align: 'center' });

  y += 12;

  // Student Info Grid
  const s = res.student;
  doc.setTextColor(15, 23, 42);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.rect(margin + 4, y, contentW - 8, 22);

  const col1X = margin + 7;
  const col2X = margin + 72;
  const col3X = margin + 138;

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.text('Student Name:', col1X, y + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.text(s.name, col1X + 23, y + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.text('Father Name:', col2X, y + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.text(s.fatherName || '—', col2X + 21, y + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.text('Roll No:', col3X, y + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.text(s.rollNo, col3X + 14, y + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.text('Class:', col1X, y + 12.2);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `${schoolClass.name}${schoolClass.section ? ` (${schoolClass.section})` : ''}`,
    col1X + 12,
    y + 12.2
  );

  doc.setFont('helvetica', 'bold');
  doc.text('Position:', col2X, y + 12.2);
  doc.setFont('helvetica', 'normal');
  doc.text(res.positionLabel, col2X + 15, y + 12.2);

  doc.setFont('helvetica', 'bold');
  doc.text('Result:', col3X, y + 12.2);
  doc.setTextColor(
    res.statusLabel === 'PASS' ? 22 : res.statusLabel === 'ABSENT' ? 180 : 185,
    res.statusLabel === 'PASS' ? 163 : res.statusLabel === 'ABSENT' ? 83 : 28,
    res.statusLabel === 'PASS' ? 74 : res.statusLabel === 'ABSENT' ? 9 : 28
  );
  doc.text(res.statusLabel, col3X + 13, y + 12.2);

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

  // If multi-round, draw compact Round-by-Round Monthly Breakdown table first
  if (isMultiRound) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text('ROUND-WISE MONTHLY MARKS BREAKDOWN', tableX, y + 3);
    y += 5;

    const rColW = 30;
    const totColW = 20;
    const pctColW = 13;
    const subCount = res.subjectDetails.length;
    const subColW = (tableW - rColW - totColW - pctColW) / Math.max(1, subCount);

    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(148, 163, 184);
    doc.rect(tableX, y, tableW, 7.5, 'FD');
    doc.setFontSize(6.5);
    doc.text('Round (Month)', tableX + 1.5, y + 5);

    res.subjectDetails.forEach((sd, i) => {
      const sx = tableX + rColW + i * subColW + subColW / 2;
      doc.text(sd.subjectName.slice(0, 9), sx, y + 5, { align: 'center' });
    });
    doc.text('Total', tableX + rColW + subCount * subColW + totColW / 2, y + 5, {
      align: 'center',
    });
    doc.text('%', tableX + tableW - pctColW / 2, y + 5, { align: 'center' });
    y += 7.5;

    doc.setFont('helvetica', 'normal');
    res.roundResults.forEach((rr) => {
      doc.setDrawColor(226, 232, 240);
      doc.rect(tableX, y, tableW, 6.5);
      doc.setTextColor(15, 23, 42);
      doc.text(`${rr.round.label} (${rr.round.month})`.slice(0, 18), tableX + 1.5, y + 4.5);
      rr.subjectDetails.forEach((sd, i) => {
        const sx = tableX + rColW + i * subColW + subColW / 2;
        doc.text(sd.isAbsent ? 'ABS' : `${sd.obtainedMarks}/${sd.maxMarks}`, sx, y + 4.5, {
          align: 'center',
        });
      });
      doc.setFont('helvetica', 'bold');
      doc.text(
        rr.isOverallAbsent ? 'ABS' : `${rr.totalObtained}/${rr.totalMax}`,
        tableX + rColW + subCount * subColW + totColW / 2,
        y + 4.5,
        { align: 'center' }
      );
      doc.setFont('helvetica', 'normal');
      doc.text(`${rr.percentage}%`, tableX + tableW - pctColW / 2, y + 4.5, { align: 'center' });
      y += 6.5;
    });

    y += 4;
  }

  // Subject Summary Marks Table
  const colWidths = [10, 68, 24, 26, 22, 18, tableW - 168];
  const headers = ['#', 'Subject', 'Max', 'Obtained', '%', 'Grade', 'Status'];

  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(148, 163, 184);
  doc.rect(tableX, y, tableW, 7.5, 'FD');
  doc.setTextColor(15, 23, 42);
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

  const rowH = isMultiRound ? 6.2 : 7.5;
  res.subjectDetails.forEach((sub, idx) => {
    doc.setDrawColor(226, 232, 240);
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
      sub.isAbsent ? 'ABSENT' : sub.passed ? 'PASS' : 'FAIL',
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
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(148, 163, 184);
  doc.rect(tableX, y, tableW, 8, 'FD');
  doc.setTextColor(15, 23, 42);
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
    res.statusLabel,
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

  // Summary Metrics Strip
  const boxW = (tableW - 9) / 4;
  const summaryItems = [
    { label: 'Total Marks', value: `${res.totalObtained} / ${res.totalMax}` },
    { label: 'Percentage', value: `${res.percentage}%` },
    { label: 'Overall Grade', value: res.grade },
    { label: 'Class Position', value: res.positionLabel },
  ];

  summaryItems.forEach((item, idx) => {
    const bx = tableX + idx * (boxW + 3);
    doc.setDrawColor(203, 213, 225);
    doc.rect(bx, y, boxW, 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(item.label, bx + boxW / 2, y + 4.3, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(item.value, bx + boxW / 2, y + 10.2, { align: 'center' });
  });

  y += 16;

  // Teacher Remarks Box
  const latestRemarks =
    [...res.roundResults]
      .reverse()
      .find((rr) => rr.remarks.trim().length > 0)?.remarks || s.remarks;

  doc.setDrawColor(203, 213, 225);
  doc.rect(tableX, y, tableW, 16);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Teacher Remarks:', tableX + 3, y + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  const remarkLines = doc.splitTextToSize(
    latestRemarks.trim() || 'No additional remarks recorded.',
    tableW - 8
  );
  doc.text(remarkLines, tableX + 3, y + 10);

  // Signature Area pinned near bottom
  const sigY = pageH - margin - 18;
  doc.setDrawColor(71, 85, 105);
  doc.setLineWidth(0.3);

  doc.line(tableX + 6, sigY, tableX + 58, sigY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(schoolConfig.teacherSignatureLabel || 'Class Teacher Signature', tableX + 32, sigY + 4.5, {
    align: 'center',
  });

  doc.line(pageW / 2 - 20, sigY, pageW / 2 + 20, sigY);
  doc.text('Issue Date / Stamp', pageW / 2, sigY + 4.5, { align: 'center' });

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
  const logo = await loadLogoAsJpeg(schoolConfig.logoDataUrl || DEFAULT_CREST_PATH);
  drawStudentCardOnPage(doc, schoolConfig, schoolClass, result, logo);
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
  const logo = await loadLogoAsJpeg(schoolConfig.logoDataUrl || DEFAULT_CREST_PATH);

  results.forEach((res, idx) => {
    if (idx > 0) doc.addPage('a4', 'portrait');
    drawStudentCardOnPage(doc, schoolConfig, schoolClass, res, logo);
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
  const margin = 14;
  let y = 18;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(schoolConfig.schoolName, 105, y, { align: 'center' });
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(
    `Class ${schoolClass.name} ${schoolClass.section ? `(${schoolClass.section})` : ''} · ${schoolClass.examTitle}`,
    105,
    y,
    { align: 'center' }
  );
  y += 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(reportHeading, margin, y);
  y += 7;

  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, 182, 8, 'F');
  doc.setFontSize(8.5);
  doc.text('Roll #', margin + 2, y + 5.5);
  doc.text('Student Name', margin + 22, y + 5.5);
  doc.text('Marks', margin + 88, y + 5.5);
  doc.text('%', margin + 114, y + 5.5);
  doc.text('Pos / Status', margin + 130, y + 5.5);
  doc.text('Notes', margin + 158, y + 5.5);
  y += 8;

  doc.setFont('helvetica', 'normal');
  results.forEach((r) => {
    if (y > 275) {
      doc.addPage();
      y = 20;
    }
    doc.rect(margin, y, 182, 8);
    doc.text(r.student.rollNo, margin + 2, y + 5.3);
    doc.text(r.student.name.slice(0, 30), margin + 22, y + 5.3);
    doc.text(`${r.totalObtained}/${r.totalMax}`, margin + 88, y + 5.3);
    doc.text(`${r.percentage}%`, margin + 114, y + 5.3);
    doc.text(
      r.passed ? `${r.positionLabel} (${r.grade})` : r.statusLabel,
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
  const logo = await loadLogoAsJpeg(schoolConfig.logoDataUrl || DEFAULT_CREST_PATH);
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
    doc.addImage(logo, 'JPEG', margin + 4, margin + 4, 20, 20);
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
