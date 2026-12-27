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
} from 'lucide-react';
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
    <div className="flex flex-col bg-white rounded-2xl border border-rose-200 shadow-sm overflow-hidden max-h-[90vh]">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-rose-600 via-red-600 to-orange-500 px-5 py-4 text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
            <PhoneCall className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold leading-tight truncate">{title}</h2>
            <p className="text-[11px] sm:text-xs text-rose-50">
              Sirf fail, absent ya kamzor bachon ki separate list — 1-click Call &amp; PTM WhatsApp invite
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="px-3 py-1 rounded-xl bg-white/20 font-mono-num text-xs font-extrabold">
            {filteredList.length} Students
          </span>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close PTM Call List"
              className="p-1.5 rounded-lg bg-white/20 hover:bg-white/30 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Controls */}
      <div className="no-print p-4 border-b border-slate-200 bg-slate-50 space-y-3 shrink-0">
        {/* PTM Schedule Row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="relative">
            <CalendarClock className="w-3.5 h-3.5 text-rose-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={ptmMeta.date}
              onChange={(e) => updateMeta({ date: e.target.value })}
              placeholder="PTM Date (e.g. Saturday, 30 Dec)"
              className="w-full pl-8 pr-3 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-rose-500"
            />
          </div>
          <input
            type="text"
            value={ptmMeta.time}
            onChange={(e) => updateMeta({ time: e.target.value })}
            placeholder="Timing (e.g. 09:00 AM - 01:00 PM)"
            className="w-full px-3 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-rose-500"
          />
          <input
            type="text"
            value={ptmMeta.note}
            onChange={(e) => updateMeta({ note: e.target.value })}
            placeholder="Short Note / Venue (optional)"
            className="w-full px-3 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-rose-500"
          />
        </div>

        {/* Filters + Exports */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFilterMode('failed_only')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                filterMode === 'failed_only'
                  ? 'bg-red-600 text-white shadow-xs'
                  : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              Fail / Absent Only ({counts.failed})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('weak_40')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                filterMode === 'weak_40'
                  ? 'bg-orange-600 text-white shadow-xs'
                  : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              + Below 40% ({counts.weak40})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('weak_50')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                filterMode === 'weak_50'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              + Below 50% ({counts.weak50})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={filteredList.length === 0}
              onClick={() => downloadPtmExcel({ list: filteredList, phones: phoneMap, ptmMeta })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors disabled:opacity-40 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-40 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
          </div>
        </div>

        {/* Search + Class/Subject filters */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student, roll no, or failed subject..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-rose-500"
            />
          </div>
          {showClassFilter && classes.length > 1 && (
            <select
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                setSubjectFilter('all');
              }}
              className="px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg"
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
              className="px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg"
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
      <div className="overflow-auto flex-1">
        {filteredList.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-2">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Users className="w-6 h-6" />
            </div>
            <p className="text-sm font-extrabold text-slate-900">
              Koi fail ya kamzor student nahi mila!
            </p>
            <p className="text-xs text-slate-500">
              {filterMode === 'failed_only'
                ? 'Shabash! Is selection mein tamam bachay pass hain. Kamzor bachay dekhne ke liye "+ Below 50%" try karein.'
                : 'Filters change karke dobara check karein.'}
            </p>
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-slate-600 font-bold z-10">
              <tr>
                <th className="py-2.5 px-3">Roll</th>
                <th className="py-2.5 px-3">Student</th>
                <th className="py-2.5 px-3">Class</th>
                <th className="py-2.5 px-3 text-right">Marks / %</th>
                <th className="py-2.5 px-3">Failed / Absent Subjects</th>
                <th className="py-2.5 px-3 min-w-[148px]">Parent Phone (auto-save)</th>
                <th className="no-print py-2.5 px-3 text-right">Call / Invite</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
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
                  <tr key={key} className="hover:bg-rose-50/40 align-top">
                    <td className="py-3 px-3 font-mono-num font-bold text-slate-800 whitespace-nowrap">
                      {s.rollNo}
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-bold text-slate-900">{s.name}</p>
                      {s.fatherName && (
                        <p className="text-[11px] text-slate-500">S/O {s.fatherName}</p>
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-700 whitespace-nowrap">
                      Class {schoolClass.name}
                      {schoolClass.section ? ` (${schoolClass.section})` : ''}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                      <p className="font-bold text-slate-900">
                        {result.totalObtained}/{result.totalMax}
                      </p>
                      <p
                        className={`text-[11px] font-bold ${
                          result.passed ? 'text-amber-700' : 'text-red-700'
                        }`}
                      >
                        {result.percentage.toFixed(1)}% · {result.displayStatusLabel || result.statusLabel}
                      </p>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex flex-wrap gap-1">
                        {failedChips.map((subLabel) => (
                          <span
                            key={subLabel}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              result.passed
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-red-50 text-red-700 border border-red-200'
                            }`}
                          >
                            <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                            {subLabel}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => handlePhoneEdit(schoolClass, s.id, s.rollNo, e.target.value)}
                        placeholder="03xx-xxxxxxx"
                        className="w-full px-2.5 py-1.5 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                      />
                    </td>
                    <td className="no-print py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {digits ? (
                          <a
                            href={`tel:+${digits}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors"
                            title={`Call +${digits}`}
                          >
                            <Phone className="w-3.5 h-3.5" />
                            Call
                          </a>
                        ) : null}
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-white bg-gradient-to-r from-[#25D366] to-[#128C7E] hover:opacity-95 rounded-lg transition-opacity"
                          title="Send PTM Invitation on WhatsApp"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          PTM Invite
                        </a>
                        <button
                          type="button"
                          onClick={() => onViewStudentCard(schoolClass.id, s.id)}
                          className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                          title="View Result Card"
                        >
                          <Eye className="w-3.5 h-3.5" />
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
        className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-5"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={onClose}
      >
        <div className="w-full max-w-6xl" onClick={(e) => e.stopPropagation()}>
          {content}
        </div>
      </div>
    );
  }

  return content;
}
