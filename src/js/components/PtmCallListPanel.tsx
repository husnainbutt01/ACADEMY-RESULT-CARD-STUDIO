import {
  AlertTriangle,
  CalendarClock,
  Download,
  Eye,
  FileSpreadsheet,
  MessageCircle,
  Phone,
  PhoneCall,
  Printer,
  Search,
  Users,
  X,
} from './Icons';
import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { useMemo, useState } from 'react';
import type { ComputedStudentResult, SchoolClass, SchoolConfig } from '../types/school';
import {
  buildWhatsAppPtmInviteMessage,
  buildWhatsAppShareUrl,
  getSavedParentPhone,
  normalizeWhatsAppPhone,
  saveParentPhone,
} from '../utils/whatsappShare';

export interface PtmStudentRow {
  schoolClass: SchoolClass;
  result: ComputedStudentResult;
}

interface PtmCallListPanelProps {
  schoolConfig: SchoolConfig;
  rows: PtmStudentRow[];
  classes: SchoolClass[];
  onViewStudentCard: (classId: string, studentId: string) => void;
  title?: string;
  showClassFilter?: boolean;
  onClose?: () => void;
  isModal?: boolean;
}

const PTM_META_KEY = 'ar_ptm_meeting_meta_v1';

interface PtmMeta {
  date: string;
  time: string;
  note: string;
}

function loadPtmMeta(): PtmMeta {
  try {
    const raw = window.localStorage.getItem(PTM_META_KEY);
    if (!raw) return { date: '', time: '09:00 AM - 01:00 PM', note: '' };
    const parsed = JSON.parse(raw);
    return {
      date: typeof parsed?.date === 'string' ? parsed.date : '',
      time: typeof parsed?.time === 'string' ? parsed.time : '09:00 AM - 01:00 PM',
      note: typeof parsed?.note === 'string' ? parsed.note : '',
    };
  } catch {
    return { date: '', time: '09:00 AM - 01:00 PM', note: '' };
  }
}

function savePtmMeta(meta: PtmMeta): void {
  try {
    window.localStorage.setItem(PTM_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

type WeakFilterMode = 'failed_only' | 'weak_40' | 'weak_50';

function downloadPtmPdf(params: {
  schoolConfig: SchoolConfig;
  list: PtmStudentRow[];
  phones: Record<string, string>;
  ptmMeta: PtmMeta;
  heading: string;
}) {
  const { schoolConfig, list, phones, ptmMeta, heading } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = 297;
  const margin = 10;
  const totalW = pageW - margin * 2; // 277mm

  let y = 14;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(schoolConfig.schoolName || 'School Name', pageW / 2, y, { align: 'center' });
  y += 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(185, 28, 28);
  doc.text(heading, pageW / 2, y, { align: 'center' });
  y += 5;

  const metaLine = [
    ptmMeta.date ? `PTM Date: ${ptmMeta.date}` : '',
    ptmMeta.time ? `Time: ${ptmMeta.time}` : '',
    ptmMeta.note ? `Note: ${ptmMeta.note}` : '',
    `Total Students: ${list.length}`,
  ]
    .filter(Boolean)
    .join('   |   ');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(metaLine, pageW / 2, y, { align: 'center' });
  y += 6;

  const cols = [
    { label: 'Roll', w: 16 },
    { label: 'Student Name', w: 42 },
    { label: 'Father Name', w: 36 },
    { label: 'Class', w: 22 },
    { label: 'Marks / %', w: 24 },
    { label: 'Status', w: 18 },
    { label: 'Failed / Absent Subjects', w: 62 },
    { label: 'Parent Phone', w: 28 },
    { label: 'Called / Sign', w: 29 },
  ];

  const drawHeader = (cy: number) => {
    doc.setFillColor(185, 28, 28);
    doc.rect(margin, cy, totalW, 7.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    let cx = margin;
    cols.forEach((c) => {
      doc.text(c.label, cx + 1.5, cy + 5);
      cx += c.w;
    });
    return cy + 7.5;
  };

  y = drawHeader(y);

  list.forEach((item, idx) => {
    if (y > 192) {
      doc.addPage('a4', 'landscape');
      y = drawHeader(12);
    }
    const s = item.result.student;
    const key = `${item.schoolClass.id}:${s.id}`;
    const phone = phones[key] || getSavedParentPhone(item.schoolClass.id, s.id, s.rollNo) || '—';
    const classText = `${item.schoolClass.name}${item.schoolClass.section ? ` (${item.schoolClass.section})` : ''}`;
    const failedText = s.isOverallAbsent
      ? 'Absent from entire exam'
      : item.result.failedSubjects.join(', ') || `Low % (${item.result.percentage.toFixed(1)}%)`;

    if (idx % 2 === 1) {
      doc.setFillColor(254, 242, 242);
      doc.rect(margin, y, totalW, 7.2, 'F');
    }
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, totalW, 7.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(15, 23, 42);
    const values = [
      s.rollNo.slice(0, 8),
      s.name.slice(0, 26),
      (s.fatherName || '—').slice(0, 22),
      classText.slice(0, 14),
      `${item.result.totalObtained}/${item.result.totalMax} (${item.result.percentage.toFixed(0)}%)`,
      item.result.displayStatusLabel || item.result.statusLabel,
      failedText.slice(0, 42),
      phone.slice(0, 18),
      '[  ]  __________',
    ];
    let cx = margin;
    values.forEach((v, ci) => {
      if (ci === 1 || ci === 5) doc.setFont('helvetica', 'bold');
      else doc.setFont('helvetica', 'normal');
      if (ci === 5) doc.setTextColor(185, 28, 28);
      else doc.setTextColor(15, 23, 42);
      doc.text(v, cx + 1.5, y + 4.8);
      cx += cols[ci].w;
    });
    y += 7.2;
  });

  doc.save(`PTM_Call_List_${new Date().toISOString().slice(0, 10)}.pdf`);
}

function downloadPtmExcel(params: {
  list: PtmStudentRow[];
  phones: Record<string, string>;
  ptmMeta: PtmMeta;
}) {
  const { list, phones, ptmMeta } = params;
  const sheetRows = list.map((item, idx) => {
    const s = item.result.student;
    const key = `${item.schoolClass.id}:${s.id}`;
    const phone = phones[key] || getSavedParentPhone(item.schoolClass.id, s.id, s.rollNo);
    const failedText = s.isOverallAbsent
      ? 'Absent from entire exam'
      : item.result.failedSubjects.join(', ') || `Low % (${item.result.percentage.toFixed(1)}%)`;
    return {
      'Sr #': idx + 1,
      'Roll No': s.rollNo,
      'Student Name': s.name,
      'Father Name': s.fatherName || '',
      Class: `${item.schoolClass.name}${item.schoolClass.section ? ` (${item.schoolClass.section})` : ''}`,
      Obtained: item.result.totalObtained,
      'Max Marks': item.result.totalMax,
      'Percentage %': Number(item.result.percentage.toFixed(1)),
      Status: item.result.displayStatusLabel || item.result.statusLabel,
      'Failed / Absent Subjects': failedText,
      'Parent WhatsApp': phone,
      'PTM Date': ptmMeta.date || '',
      'PTM Time': ptmMeta.time || '',
      'Call Status': '',
    };
  });

  const ws = XLSX.utils.json_to_sheet(sheetRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'PTM Call List');
  XLSX.writeFile(wb, `PTM_Call_List_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function PtmCallListPanel({
  schoolConfig,
  rows,
  classes,
  onViewStudentCard,
  title = 'PTM Call List — Fail & Kamzor Bachay',
  showClassFilter = false,
  onClose,
  isModal = false,
}: PtmCallListPanelProps) {
  const [filterMode, setFilterMode] = useState<WeakFilterMode>('failed_only');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [ptmMeta, setPtmMeta] = useState<PtmMeta>(() => loadPtmMeta());
  const [phoneMap, setPhoneMap] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    rows.forEach((item) => {
      const s = item.result.student;
      const saved = getSavedParentPhone(item.schoolClass.id, s.id, s.rollNo);
      if (saved) map[`${item.schoolClass.id}:${s.id}`] = saved;
    });
    return map;
  });

  const updateMeta = (patch: Partial<PtmMeta>) => {
    setPtmMeta((prev) => {
      const next = { ...prev, ...patch };
      savePtmMeta(next);
      return next;
    });
  };

  const handlePhoneEdit = (schoolClass: SchoolClass, studentId: string, rollNo: string, val: string) => {
    const key = `${schoolClass.id}:${studentId}`;
    setPhoneMap((prev) => ({ ...prev, [key]: val }));
    saveParentPhone(schoolClass.id, val, studentId, rollNo);
  };

  const availableSubjects = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((item) => {
      if (classFilter !== 'all' && item.schoolClass.id !== classFilter) return;
      item.result.failedSubjects.forEach((fs) => {
        const base = fs.replace(/\s*\([^)]*\)\s*$/, '').trim();
        if (base) set.add(base);
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [rows, classFilter]);

  const counts = useMemo(() => {
    const scoped = classFilter === 'all' ? rows : rows.filter((r) => r.schoolClass.id === classFilter);
    return {
      failed: scoped.filter((r) => !r.result.passed).length,
      weak40: scoped.filter((r) => !r.result.passed || r.result.percentage < 40).length,
      weak50: scoped.filter((r) => !r.result.passed || r.result.percentage < 50).length,
    };
  }, [rows, classFilter]);

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter((item) => {
        if (classFilter !== 'all' && item.schoolClass.id !== classFilter) return false;
        const r = item.result;
        if (filterMode === 'failed_only' && r.passed) return false;
        if (filterMode === 'weak_40' && r.passed && r.percentage >= 40) return false;
        if (filterMode === 'weak_50' && r.passed && r.percentage >= 50) return false;
        if (subjectFilter !== 'all') {
          const hasSub = r.failedSubjects.some((fs) =>
            fs.toLowerCase().includes(subjectFilter.toLowerCase())
          );
          if (!hasSub) return false;
        }
        if (q) {
          const hay = `${r.student.name} ${r.student.fatherName || ''} ${r.student.rollNo} ${item.schoolClass.name} ${r.failedSubjects.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const clsCmp = a.schoolClass.name.localeCompare(b.schoolClass.name, undefined, { numeric: true });
        if (clsCmp !== 0) return clsCmp;
        return a.result.student.rollNo.localeCompare(b.result.student.rollNo, undefined, { numeric: true });
      });
  }, [rows, classFilter, filterMode, subjectFilter, search]);

  const content = (
    <div className="ptm-list__box">
      {/* Header Banner */}
      <div className="ptm-list__box--2">
        <div className="ptm-list__box--3">
          <div className="ptm-list__box--4">
            <PhoneCall className="ptm-list__icon" />
          </div>
          <div className="ptm-list__box--5">
            <h2 className="ptm-list__heading">{title}</h2>
            <p className="ptm-list__text">
              Sirf fail, absent ya kamzor bachon ki separate list — 1-click Call &amp; PTM WhatsApp invite
            </p>
          </div>
        </div>
        <div className="ptm-list__box--6">
          <span className="ptm-list__label font-mono-num">
            {filteredList.length} Students
          </span>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close PTM Call List"
              className="ptm-list__btn"
            >
              <X className="ptm-list__icon--2" />
            </button>
          )}
        </div>
      </div>

      {/* Controls */}
      <div className="ptm-list__box--7 no-print">
        <div className="ptm-list__box--8">
          <div className="ptm-list__box--9">
            <CalendarClock className="ptm-list__icon--3" />
            <input
              type="text"
              value={ptmMeta.date}
              onChange={(e) => updateMeta({ date: e.target.value })}
              placeholder="PTM Date (e.g. Saturday, 30 Dec)"
              className="ptm-list__input"
            />
          </div>
          <input
            type="text"
            value={ptmMeta.time}
            onChange={(e) => updateMeta({ time: e.target.value })}
            placeholder="Timing (e.g. 09:00 AM - 01:00 PM)"
            className="ptm-list__input--2"
          />
          <input
            type="text"
            value={ptmMeta.note}
            onChange={(e) => updateMeta({ note: e.target.value })}
            placeholder="Short Note / Venue (optional)"
            className="ptm-list__input--2"
          />
        </div>

        {/* Filters + Exports */}
        <div className="ptm-list__box--10">
          <div className="ptm-list__box--11">
            <button
              type="button"
              onClick={() => setFilterMode('failed_only')}
              className={`rs-px-3 rs-py-1_5 rs-text-xs rs-font-bold rs-rounded-lg rs-transition-colors rs-cursor-pointer ${
                filterMode === 'failed_only'
                  ? 'rs-bg-red-600 rs-text-white rs-shadow-xs'
                  : 'rs-bg-white rs-border rs-border-slate-300 rs-text-slate-700 rs-h-bg-slate-100'
              }`}
            >
              Fail / Absent Only ({counts.failed})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('weak_40')}
              className={`rs-px-3 rs-py-1_5 rs-text-xs rs-font-bold rs-rounded-lg rs-transition-colors rs-cursor-pointer ${
                filterMode === 'weak_40'
                  ? 'rs-bg-orange-600 rs-text-white rs-shadow-xs'
                  : 'rs-bg-white rs-border rs-border-slate-300 rs-text-slate-700 rs-h-bg-slate-100'
              }`}
            >
              + Below 40% ({counts.weak40})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('weak_50')}
              className={`rs-px-3 rs-py-1_5 rs-text-xs rs-font-bold rs-rounded-lg rs-transition-colors rs-cursor-pointer ${
                filterMode === 'weak_50'
                  ? 'rs-bg-amber-600 rs-text-white rs-shadow-xs'
                  : 'rs-bg-white rs-border rs-border-slate-300 rs-text-slate-700 rs-h-bg-slate-100'
              }`}
            >
              + Below 50% ({counts.weak50})
            </button>
          </div>

          <div className="ptm-list__box--11">
            <button
              type="button"
              disabled={filteredList.length === 0}
              onClick={() => downloadPtmExcel({ list: filteredList, phones: phoneMap, ptmMeta })}
              className="ptm-list__btn--2"
            >
              <FileSpreadsheet className="ptm-list__icon--4" />
              Excel
            </button>
            <button
              type="button"
              disabled={filteredList.length === 0}
              onClick={() =>
                downloadPtmPdf({
                  schoolConfig,
                  list: filteredList,
                  phones: phoneMap,
                  ptmMeta,
                  heading: title,
                })
              }
              className="ptm-list__btn--3"
            >
              <Download className="ptm-list__icon--4" />
              PTM PDF
            </button>
            <button
              type="button"
              disabled={filteredList.length === 0}
              onClick={() => {
                try {
                  window.print();
                } catch {
                  // Ignore iframe print block
                }
              }}
              className="ptm-list__btn--4"
            >
              <Printer className="ptm-list__icon--4" />
              Print
            </button>
          </div>
        </div>

        {/* Search + Class/Subject filters */}
        <div className="ptm-list__box--11">
          <div className="ptm-list__box--12">
            <Search className="ptm-list__icon--5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student, roll no, or failed subject..."
              className="ptm-list__input--3"
            />
          </div>
          {showClassFilter && classes.length > 1 && (
            <select
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                setSubjectFilter('all');
              }}
              className="ptm-list__select"
            >
              <option value="all">All Classes</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  Class {cls.name} {cls.section ? `(${cls.section})` : ''}
                </option>
              ))}
            </select>
          )}
          {availableSubjects.length > 0 && (
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="ptm-list__select"
            >
              <option value="all">All Failed Subjects</option>
              {availableSubjects.map((sub) => (
                <option key={sub} value={sub}>
                  Failed in: {sub}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Table Body */}
      <div className="ptm-list__box--13">
        {filteredList.length === 0 ? (
          <div className="ptm-list__box--14">
            <div className="ptm-list__box--15">
              <Users className="ptm-list__icon--6" />
            </div>
            <p className="ptm-list__text--2">
              Koi fail ya kamzor student nahi mila!
            </p>
            <p className="ptm-list__text--3">
              {filterMode === 'failed_only'
                ? 'Shabash! Is selection mein tamam bachay pass hain. Kamzor bachay dekhne ke liye "+ Below 50%" try karein.'
                : 'Filters change karke dobara check karein.'}
            </p>
          </div>
        ) : (
          <table className="ptm-list__table">
            <thead className="ptm-list__thead">
              <tr>
                <th className="ptm-list__th">Roll</th>
                <th className="ptm-list__th">Student</th>
                <th className="ptm-list__th">Class</th>
                <th className="ptm-list__th--2">Marks / %</th>
                <th className="ptm-list__th">Failed / Absent Subjects</th>
                <th className="ptm-list__th--3">Parent Phone (auto-save)</th>
                <th className="ptm-list__th--2 no-print">Call / Invite</th>
              </tr>
            </thead>
            <tbody className="ptm-list__tbody">
              {filteredList.map(({ schoolClass, result }) => {
                const s = result.student;
                const key = `${schoolClass.id}:${s.id}`;
                const phone = phoneMap[key] ?? getSavedParentPhone(schoolClass.id, s.id, s.rollNo);
                const digits = normalizeWhatsAppPhone(phone);
                const inviteMsg = buildWhatsAppPtmInviteMessage({
                  schoolConfig,
                  schoolClass,
                  result,
                  ptmDate: ptmMeta.date,
                  ptmTime: ptmMeta.time,
                  ptmNote: ptmMeta.note,
                });
                const waUrl = buildWhatsAppShareUrl(phone, inviteMsg);
                const failedChips = s.isOverallAbsent
                  ? ['Absent (All Exams)']
                  : result.failedSubjects.length > 0
                    ? result.failedSubjects
                    : [`Low % (${result.percentage.toFixed(1)}%)`];

                return (
                  <tr key={key} className="ptm-list__row">
                    <td className="ptm-list__td font-mono-num">
                      {s.rollNo}
                    </td>
                    <td className="ptm-list__td--2">
                      <p className="ptm-list__text--4">{s.name}</p>
                      {s.fatherName && (
                        <p className="ptm-list__text--5">S/O {s.fatherName}</p>
                      )}
                    </td>
                    <td className="ptm-list__td--3">
                      Class {schoolClass.name}
                      {schoolClass.section ? ` (${schoolClass.section})` : ''}
                    </td>
                    <td className="ptm-list__td--4 font-mono-num">
                      <p className="ptm-list__text--4">
                        {result.totalObtained}/{result.totalMax}
                      </p>
                      <p
                        className={`rs-text-11px rs-font-bold ${
                          result.passed ? 'rs-text-amber-700' : 'rs-text-red-700'
                        }`}
                      >
                        {result.percentage.toFixed(1)}% · {result.displayStatusLabel || result.statusLabel}
                      </p>
                    </td>
                    <td className="ptm-list__td--2">
                      <div className="ptm-list__box--16">
                        {failedChips.map((subLabel) => (
                          <span
                            key={subLabel}
                            className={`rs-inline-flex rs-items-center rs-gap-1 rs-px-2 rs-py-0_5 rs-rounded-md rs-text-10px rs-font-bold ${
                              result.passed
                                ? 'rs-bg-amber-50 rs-text-amber-800 rs-border rs-border-amber-200'
                                : 'rs-bg-red-50 rs-text-red-700 rs-border rs-border-red-200'
                            }`}
                          >
                            <AlertTriangle className="ptm-list__icon--7" />
                            {subLabel}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="ptm-list__td--2">
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => handlePhoneEdit(schoolClass, s.id, s.rollNo, e.target.value)}
                        placeholder="03xx-xxxxxxx"
                        className="ptm-list__input--4"
                      />
                    </td>
                    <td className="ptm-list__td--4 no-print">
                      <div className="ptm-list__box--17">
                        {digits ? (
                          <a
                            href={`tel:+${digits}`}
                            className="ptm-list__link"
                            title={`Call +${digits}`}
                          >
                            <Phone className="ptm-list__icon--4" />
                            Call
                          </a>
                        ) : null}
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ptm-list__link--2"
                          title="Send PTM Invitation on WhatsApp"
                        >
                          <MessageCircle className="ptm-list__icon--4" />
                          PTM Invite
                        </a>
                        <button
                          type="button"
                          onClick={() => onViewStudentCard(schoolClass.id, s.id)}
                          className="ptm-list__btn--5"
                          title="View Result Card"
                        >
                          <Eye className="ptm-list__icon--4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );

  if (isModal) {
    return (
      <div
        className="ptm-list__box--18 no-print"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={onClose}
      >
        <div className="ptm-list__box--19" onClick={(e) => e.stopPropagation()}>
          {content}
        </div>
      </div>
    );
  }

  return content;
}
