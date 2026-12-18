import {
  AlertTriangle,
  Award,
  CalendarDays,
  Check,
  Eraser,
  MessageSquareText,
  Settings2,
  Sliders,
  Upload,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { RoundConfig, SchoolClass, SubjectConfig } from '../types/school';

export type EditorToolTab =
  | 'import'
  | 'grace'
  | 'remarks'
  | 'attendance'
  | 'subjects'
  | 'settings';

export interface ParsedStudentImport {
  rollNo: string;
  name: string;
  fatherName: string;
}

interface EditorToolsPanelProps {
  activeTool: EditorToolTab;
  onSelectTool: (tab: EditorToolTab) => void;
  onClose: () => void;
  schoolClass: SchoolClass;
  activeRound: RoundConfig;
  rounds: RoundConfig[];
  subjects: SubjectConfig[];
  studentCount: number;
  getRoundSubjectMax: (sub: SubjectConfig) => number;
  onBulkImportStudents: (rows: ParsedStudentImport[]) => Promise<void>;
  onApplyGraceMarks: (targetSubjectId: string | 'all', delta: number) => void;
  onAutoFillRemarks: (style: 'english' | 'urdu') => void;
  onApplyBulkAttendance: (totalDays: number, presentDays?: number, lateDays?: number) => void;
  onCopyAttendanceFromRound: (sourceRoundId: string) => void;
  onClearSubjectMarks: (subjectId: string) => void;
  onRenameSubject: (subjectId: string, newName: string) => void;
  onUpdateSubjectPass: (subjectId: string, passMarks: number) => void;
  onUpdateClassMeta: (updates: {
    examTitle: string;
    passingPercentage: number;
    section: string;
  }) => Promise<void>;
}

const TOOL_TABS: Array<{ id: EditorToolTab; label: string; icon: typeof Upload }> = [
  { id: 'import', label: 'Bulk Import', icon: Upload },
  { id: 'grace', label: 'Grace Marks', icon: Award },
  { id: 'remarks', label: 'Auto Remarks', icon: MessageSquareText },
  { id: 'attendance', label: 'Attendance', icon: CalendarDays },
  { id: 'subjects', label: 'Subjects & Reset', icon: Sliders },
  { id: 'settings', label: 'Exam Settings', icon: Settings2 },
];

export function parseBulkStudentText(raw: string): ParsedStudentImport[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed: ParsedStudentImport[] = [];
  lines.forEach((line, idx) => {
    // Support tab (Excel copy-paste), comma, pipe, or semicolon
    const delimiter = line.includes('\t')
      ? '\t'
      : line.includes(',')
        ? ','
        : line.includes('|')
          ? '|'
          : line.includes(';')
            ? ';'
            : null;

    if (delimiter) {
      const parts = line.split(delimiter).map((p) => p.trim());
      if (parts.length >= 2 && parts[1]) {
        // Skip header row if obvious
        if (
          idx === 0 &&
          /^(roll|sr|no|#)/i.test(parts[0]) &&
          /name/i.test(parts[1])
        ) {
          return;
        }
        parsed.push({
          rollNo: parts[0] || String(idx + 1),
          name: parts[1],
          fatherName: parts[2] || '',
        });
      }
    } else {
      // Single name per line -> auto-generate sequential roll number
      parsed.push({
        rollNo: String(parsed.length + 1),
        name: line,
        fatherName: '',
      });
    }
  });
  return parsed.slice(0, 100);
}

export function EditorToolsPanel({
  activeTool,
  onSelectTool,
  onClose,
  schoolClass,
  activeRound,
  rounds,
  subjects,
  studentCount,
  getRoundSubjectMax,
  onBulkImportStudents,
  onApplyGraceMarks,
  onAutoFillRemarks,
  onApplyBulkAttendance,
  onCopyAttendanceFromRound,
  onClearSubjectMarks,
  onRenameSubject,
  onUpdateSubjectPass,
  onUpdateClassMeta,
}: EditorToolsPanelProps) {
  // Bulk import state
  const [importRaw, setImportRaw] = useState('');
  const [importing, setImporting] = useState(false);

  // Grace marks state
  const [graceSubject, setGraceSubject] = useState<string>('all');
  const [graceDelta, setGraceDelta] = useState(2);

  // Attendance state
  const [attTotal, setAttTotal] = useState(26);
  const [attPresent, setAttPresent] = useState('');
  const [attLate, setAttLate] = useState('');
  const [copyRoundId, setCopyRoundId] = useState(
    rounds.find((r) => r.id !== activeRound.id)?.id || ''
  );

  // Clear subject confirm state
  const [confirmClearId, setConfirmClearId] = useState<string | null>(null);

  // Class settings state
  const [examTitle, setExamTitle] = useState(schoolClass.examTitle);
  const [passingPct, setPassingPct] = useState(schoolClass.passingPercentage);
  const [section, setSection] = useState(schoolClass.section || '');
  const [savingMeta, setSavingMeta] = useState(false);

  // Feedback banner
  const [feedback, setFeedback] = useState<string | null>(null);
  const showFeedback = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 2600);
  };

  const parsedRows = useMemo(() => parseBulkStudentText(importRaw), [importRaw]);

  const handleImportSubmit = async () => {
    if (parsedRows.length === 0) return;
    setImporting(true);
    try {
      await onBulkImportStudents(parsedRows);
      setImportRaw('');
      showFeedback(`${parsedRows.length} students class mein add ho gaye!`);
    } finally {
      setImporting(false);
    }
  };

  const handleMetaSave = async () => {
    if (!examTitle.trim()) return;
    setSavingMeta(true);
    try {
      await onUpdateClassMeta({
        examTitle: examTitle.trim(),
        passingPercentage: Math.min(90, Math.max(1, Number(passingPct) || 33)),
        section: section.trim(),
      });
      showFeedback('Exam settings update ho gayi!');
    } finally {
      setSavingMeta(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden animate-view-in">
      {/* Tool Header Bar */}
      <div className="bg-slate-50 border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {TOOL_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTool === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  onSelectTool(tab.id);
                  setConfirmClearId(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {feedback && (
            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
              <Check className="w-3.5 h-3.5" />
              {feedback}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70"
            aria-label="Close tools panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tool Body */}
      <div className="p-4 sm:p-5">
        {activeTool === 'import' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="space-y-2.5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Bulk Student Import (Excel / WhatsApp Paste)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Har line par <span className="font-mono-num">Roll, Name, Father Name</span> likhein ya seedha Excel se copy karke paste karein.
                </p>
              </div>
              <textarea
                rows={5}
                value={importRaw}
                onChange={(e) => setImportRaw(e.target.value)}
                placeholder={'101, Ali Ahmed, Muhammad Ahmed\n102, Sara Khan, Imran Khan\n103, Bilal Raza, Tariq Raza'}
                className="w-full px-3 py-2.5 text-xs font-mono-num border border-slate-200 rounded-xl focus:outline-none focus:border-[#3d5af1]"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-500 font-mono-num">
                  {parsedRows.length} student{parsedRows.length === 1 ? '' : 's'} detected (max 100)
                </span>
                <button
                  type="button"
                  disabled={parsedRows.length === 0 || importing}
                  onClick={handleImportSubmit}
                  className="grad-method1 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white rounded-xl shadow-sm hover:opacity-95 disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {importing ? 'Importing...' : `Import ${parsedRows.length} Students`}
                </button>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 max-h-56 overflow-y-auto">
              <p className="text-[11px] font-bold text-slate-600 mb-2">Live Preview</p>
              {parsedRows.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  Paste student list on the left to preview before importing.
                </p>
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-1.5 pr-2">Roll</th>
                      <th className="py-1.5 px-2">Name</th>
                      <th className="py-1.5 pl-2">Father</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70">
                    {parsedRows.map((r, i) => (
                      <tr key={`${r.rollNo}-${i}`}>
                        <td className="py-1.5 pr-2 font-mono-num font-semibold">{r.rollNo}</td>
                        <td className="py-1.5 px-2 font-medium text-slate-900">{r.name}</td>
                        <td className="py-1.5 pl-2 text-slate-500">{r.fatherName || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {activeTool === 'grace' && (
          <div className="space-y-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Grace Marks Tool ({activeRound.label} · {activeRound.month})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Sab present students ko extra grace marks dein (marks max total se zyada nahi honge, absent students skip honge).
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Subject</label>
                <select
                  value={graceSubject}
                  onChange={(e) => setGraceSubject(e.target.value)}
                  className="px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl bg-white"
                >
                  <option value="all">All Subjects</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} (Max {getRoundSubjectMax(s)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Marks (+/-)
                </label>
                <input
                  type="number"
                  min={-20}
                  max={20}
                  value={graceDelta}
                  onChange={(e) => setGraceDelta(Number(e.target.value) || 0)}
                  className="w-24 px-3 py-2 text-xs font-mono-num font-bold border border-slate-200 rounded-xl"
                />
              </div>
              <button
                type="button"
                disabled={studentCount === 0 || graceDelta === 0}
                onClick={() => {
                  onApplyGraceMarks(graceSubject, graceDelta);
                  showFeedback(
                    `${graceDelta > 0 ? '+' : ''}${graceDelta} grace marks apply ho gaye (Undo se wapas la sakte hain).`
                  );
                }}
                className="grad-saved inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white rounded-xl shadow-sm hover:opacity-95 disabled:opacity-50"
              >
                <Award className="w-3.5 h-3.5" />
                Apply to {studentCount} Students
              </button>
            </div>
          </div>
        )}

        {activeTool === 'remarks' && (
          <div className="space-y-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                One-Click Auto Remarks ({activeRound.label} · {activeRound.month})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Har student ki percentage, Pass/Fail aur Absent status dekh kar foran smart teacher remarks fill kar dein.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={studentCount === 0}
                onClick={() => {
                  onAutoFillRemarks('english');
                  showFeedback('English auto remarks sab students par fill ho gaye!');
                }}
                className="grad-method1 inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold text-white rounded-xl shadow-sm hover:opacity-95 disabled:opacity-50"
              >
                <MessageSquareText className="w-3.5 h-3.5" />
                Auto-Fill English Remarks
              </button>
              <button
                type="button"
                disabled={studentCount === 0}
                onClick={() => {
                  onAutoFillRemarks('urdu');
                  showFeedback('Roman Urdu auto remarks sab students par fill ho gaye!');
                }}
                className="grad-activities inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold text-white rounded-xl shadow-sm hover:opacity-95 disabled:opacity-50"
              >
                <MessageSquareText className="w-3.5 h-3.5" />
                Auto-Fill Roman Urdu Remarks
              </button>
            </div>
          </div>
        )}

        {activeTool === 'attendance' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900">
                Bulk Attendance ({activeRound.label} · {activeRound.month})
              </h3>
              <div className="flex flex-wrap items-end gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Total Days
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={366}
                    value={attTotal}
                    onChange={(e) => setAttTotal(Number(e.target.value) || 0)}
                    className="w-20 px-2.5 py-2 text-xs font-mono-num border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Present (opt)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={366}
                    placeholder="Keep"
                    value={attPresent}
                    onChange={(e) => setAttPresent(e.target.value)}
                    className="w-20 px-2.5 py-2 text-xs font-mono-num border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Late (opt)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={366}
                    placeholder="Keep"
                    value={attLate}
                    onChange={(e) => setAttLate(e.target.value)}
                    className="w-20 px-2.5 py-2 text-xs font-mono-num border border-slate-200 rounded-xl"
                  />
                </div>
                <button
                  type="button"
                  disabled={studentCount === 0}
                  onClick={() => {
                    onApplyBulkAttendance(
                      attTotal,
                      attPresent !== '' ? Number(attPresent) : undefined,
                      attLate !== '' ? Number(attLate) : undefined
                    );
                    showFeedback('Class attendance update ho gayi!');
                  }}
                  className="grad-method1 px-4 py-2 text-xs font-bold text-white rounded-xl shadow-sm hover:opacity-95 disabled:opacity-50"
                >
                  Apply All
                </button>
              </div>
            </div>

            {rounds.length > 1 && (
              <div className="space-y-2.5 md:border-l md:border-slate-200 md:pl-5">
                <h3 className="text-sm font-bold text-slate-900">Copy Attendance from Round</h3>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={copyRoundId}
                    onChange={(e) => setCopyRoundId(e.target.value)}
                    className="px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl bg-white"
                  >
                    {rounds
                      .filter((r) => r.id !== activeRound.id)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label} ({r.month})
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    disabled={!copyRoundId || studentCount === 0}
                    onClick={() => {
                      onCopyAttendanceFromRound(copyRoundId);
                      showFeedback('Attendance copy ho gayi!');
                    }}
                    className="px-4 py-2 text-xs font-bold text-white bg-slate-900 rounded-xl hover:bg-slate-800 disabled:opacity-50"
                  >
                    Copy Now
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTool === 'subjects' && (
          <div className="space-y-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Manage Subjects &amp; Reset Round Marks ({activeRound.label})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Subject ka naam ya passing marks change karein, ya kisi subject ke current round ke marks reset karein.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {subjects.map((sub) => (
                <div
                  key={sub.id}
                  className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 flex flex-col gap-2"
                >
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={sub.name}
                      onChange={(e) => onRenameSubject(sub.id, e.target.value)}
                      className="flex-1 min-w-0 px-2 py-1 text-xs font-bold text-slate-900 bg-white border border-slate-200 rounded-lg"
                    />
                    <input
                      type="number"
                      min={0}
                      max={500}
                      title="Pass Marks"
                      value={sub.passMarks}
                      onChange={(e) => onUpdateSubjectPass(sub.id, Number(e.target.value) || 0)}
                      className="w-14 px-1.5 py-1 text-xs font-mono-num text-center bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-500 font-mono-num">
                      Max {getRoundSubjectMax(sub)} · Pass {sub.passMarks}
                    </span>
                    {confirmClearId === sub.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClearSubjectMarks(sub.id);
                          setConfirmClearId(null);
                          showFeedback(`${sub.name} ke marks 0 reset ho gaye.`);
                        }}
                        className="inline-flex items-center gap-1 font-bold text-red-700"
                      >
                        <AlertTriangle className="w-3 h-3" />
                        Confirm Reset
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={studentCount === 0}
                        onClick={() => setConfirmClearId(sub.id)}
                        className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:text-red-700 disabled:opacity-40"
                      >
                        <Eraser className="w-3 h-3" />
                        Reset Marks
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTool === 'settings' && (
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Exam / Report Title
              </label>
              <input
                type="text"
                value={examTitle}
                onChange={(e) => setExamTitle(e.target.value)}
                className="w-full px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl focus:outline-none focus:border-[#3d5af1]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Section</label>
              <input
                type="text"
                placeholder="e.g. Science / Boys"
                value={section}
                onChange={(e) => setSection(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-[#3d5af1]"
              />
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Passing %
                </label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={passingPct}
                  onChange={(e) => setPassingPct(Number(e.target.value) || 33)}
                  className="w-full px-3 py-2 text-xs font-mono-num border border-slate-200 rounded-xl focus:outline-none focus:border-[#3d5af1]"
                />
              </div>
              <button
                type="button"
                disabled={savingMeta || !examTitle.trim()}
                onClick={handleMetaSave}
                className="grad-method1 px-4 py-2 text-xs font-bold text-white rounded-xl shadow-sm hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
              >
                {savingMeta ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
