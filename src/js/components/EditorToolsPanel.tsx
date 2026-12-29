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
} from './Icons';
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
    <div className="editor-tools__box animate-view-in">
      <div className="editor-tools__box--2">
        <div className="editor-tools__box--3">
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
                className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-3 rs-py-1_5 rs-text-xs rs-font-bold rs-rounded-lg rs-transition-colors rs-whitespace-nowrap rs-shrink-0 ${
                  isActive
                    ? 'rs-bg-slate-900 rs-text-white rs-shadow-sm'
                    : 'rs-text-slate-600 rs-h-bg-slate-200-70 rs-h-text-slate-900'
                }`}
              >
                <Icon className="editor-tools__icon" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="editor-tools__box--4">
          {feedback && (
            <span className="editor-tools__label">
              <Check className="editor-tools__icon" />
              {feedback}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="editor-tools__btn"
            aria-label="Close tools panel"
          >
            <X className="editor-tools__icon--2" />
          </button>
        </div>
      </div>

      {/* Tool Body */}
      <div className="editor-tools__box--5">
        {activeTool === 'import' && (
          <div className="editor-tools__box--6">
            <div className="editor-tools__box--7">
              <div>
                <h3 className="editor-tools__subheading">
                  Bulk Student Import (Excel / WhatsApp Paste)
                </h3>
                <p className="editor-tools__text">
                  Har line par <span className="font-mono-num">Roll, Name, Father Name</span> likhein ya seedha Excel se copy karke paste karein.
                </p>
              </div>
              <textarea
                rows={5}
                value={importRaw}
                onChange={(e) => setImportRaw(e.target.value)}
                placeholder={'101, Ali Ahmed, Muhammad Ahmed\n102, Sara Khan, Imran Khan\n103, Bilal Raza, Tariq Raza'}
                className="editor-tools__textarea font-mono-num"
              />
              <div className="editor-tools__box--8">
                <span className="editor-tools__label--2 font-mono-num">
                  {parsedRows.length} student{parsedRows.length === 1 ? '' : 's'} detected (max 100)
                </span>
                <button
                  type="button"
                  disabled={parsedRows.length === 0 || importing}
                  onClick={handleImportSubmit}
                  className="editor-tools__btn--2 grad-method1"
                >
                  <Upload className="editor-tools__icon" />
                  {importing ? 'Importing...' : `Import ${parsedRows.length} Students`}
                </button>
              </div>
            </div>

            <div className="editor-tools__box--9">
              <p className="editor-tools__text--2">Live Preview</p>
              {parsedRows.length === 0 ? (
                <p className="editor-tools__text--3">
                  Paste student list on the left to preview before importing.
                </p>
              ) : (
                <table className="editor-tools__table">
                  <thead>
                    <tr className="editor-tools__row">
                      <th className="editor-tools__th">Roll</th>
                      <th className="editor-tools__th--2">Name</th>
                      <th className="editor-tools__th--3">Father</th>
                    </tr>
                  </thead>
                  <tbody className="editor-tools__tbody">
                    {parsedRows.map((r, i) => (
                      <tr key={`${r.rollNo}-${i}`}>
                        <td className="editor-tools__td font-mono-num">{r.rollNo}</td>
                        <td className="editor-tools__td--2">{r.name}</td>
                        <td className="editor-tools__td--3">{r.fatherName || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {activeTool === 'grace' && (
          <div className="editor-tools__box--10">
            <div>
              <h3 className="editor-tools__subheading">
                Grace Marks Tool ({activeRound.label} · {activeRound.month})
              </h3>
              <p className="editor-tools__text">
                Sab present students ko extra grace marks dein (marks max total se zyada nahi honge, absent students skip honge).
              </p>
            </div>
            <div className="editor-tools__box--11">
              <div>
                <label className="editor-tools__field-label">Subject</label>
                <select
                  value={graceSubject}
                  onChange={(e) => setGraceSubject(e.target.value)}
                  className="editor-tools__select"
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
                <label className="editor-tools__field-label">
                  Marks (+/-)
                </label>
                <input
                  type="number"
                  min={-20}
                  max={20}
                  value={graceDelta}
                  onChange={(e) => setGraceDelta(Number(e.target.value) || 0)}
                  className="editor-tools__input font-mono-num"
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
                className="editor-tools__btn--2 grad-saved"
              >
                <Award className="editor-tools__icon" />
                Apply to {studentCount} Students
              </button>
            </div>
          </div>
        )}

        {activeTool === 'remarks' && (
          <div className="editor-tools__box--10">
            <div>
              <h3 className="editor-tools__subheading">
                One-Click Auto Remarks ({activeRound.label} · {activeRound.month})
              </h3>
              <p className="editor-tools__text">
                Har student ki percentage, Pass/Fail aur Absent status dekh kar foran smart teacher remarks fill kar dein.
              </p>
            </div>
            <div className="editor-tools__box--12">
              <button
                type="button"
                disabled={studentCount === 0}
                onClick={() => {
                  onAutoFillRemarks('english');
                  showFeedback('English auto remarks sab students par fill ho gaye!');
                }}
                className="editor-tools__btn--3 grad-method1"
              >
                <MessageSquareText className="editor-tools__icon" />
                Auto-Fill English Remarks
              </button>
              <button
                type="button"
                disabled={studentCount === 0}
                onClick={() => {
                  onAutoFillRemarks('urdu');
                  showFeedback('Roman Urdu auto remarks sab students par fill ho gaye!');
                }}
                className="editor-tools__btn--3 grad-activities"
              >
                <MessageSquareText className="editor-tools__icon" />
                Auto-Fill Roman Urdu Remarks
              </button>
            </div>
          </div>
        )}

        {activeTool === 'attendance' && (
          <div className="editor-tools__box--13">
            <div className="editor-tools__box--7">
              <h3 className="editor-tools__subheading">
                Bulk Attendance ({activeRound.label} · {activeRound.month})
              </h3>
              <div className="editor-tools__box--14">
                <div>
                  <label className="editor-tools__field-label--2">
                    Total Days
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={366}
                    value={attTotal}
                    onChange={(e) => setAttTotal(Number(e.target.value) || 0)}
                    className="editor-tools__input--2 font-mono-num"
                  />
                </div>
                <div>
                  <label className="editor-tools__field-label--2">
                    Present (opt)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={366}
                    placeholder="Keep"
                    value={attPresent}
                    onChange={(e) => setAttPresent(e.target.value)}
                    className="editor-tools__input--2 font-mono-num"
                  />
                </div>
                <div>
                  <label className="editor-tools__field-label--2">
                    Late (opt)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={366}
                    placeholder="Keep"
                    value={attLate}
                    onChange={(e) => setAttLate(e.target.value)}
                    className="editor-tools__input--2 font-mono-num"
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
                  className="editor-tools__box--15 grad-method1"
                >
                  Apply All
                </button>
              </div>
            </div>

            {rounds.length > 1 && (
              <div className="editor-tools__box--16">
                <h3 className="editor-tools__subheading">Copy Attendance from Round</h3>
                <div className="editor-tools__box--17">
                  <select
                    value={copyRoundId}
                    onChange={(e) => setCopyRoundId(e.target.value)}
                    className="editor-tools__select"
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
                    className="editor-tools__btn--4"
                  >
                    Copy Now
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTool === 'subjects' && (
          <div className="editor-tools__box--10">
            <div>
              <h3 className="editor-tools__subheading">
                Manage Subjects &amp; Reset Round Marks ({activeRound.label})
              </h3>
              <p className="editor-tools__text">
                Subject ka naam ya passing marks change karein, ya kisi subject ke current round ke marks reset karein.
              </p>
            </div>
            <div className="editor-tools__box--18">
              {subjects.map((sub) => (
                <div
                  key={sub.id}
                  className="editor-tools__box--19"
                >
                  <div className="editor-tools__box--20">
                    <input
                      type="text"
                      value={sub.name}
                      onChange={(e) => onRenameSubject(sub.id, e.target.value)}
                      className="editor-tools__input--3"
                    />
                    <input
                      type="number"
                      min={0}
                      max={500}
                      title="Pass Marks"
                      value={sub.passMarks}
                      onChange={(e) => onUpdateSubjectPass(sub.id, Number(e.target.value) || 0)}
                      className="editor-tools__input--4 font-mono-num"
                    />
                  </div>
                  <div className="editor-tools__box--21">
                    <span className="editor-tools__label--3 font-mono-num">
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
                        className="editor-tools__btn--5"
                      >
                        <AlertTriangle className="editor-tools__icon--3" />
                        Confirm Reset
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={studentCount === 0}
                        onClick={() => setConfirmClearId(sub.id)}
                        className="editor-tools__btn--6"
                      >
                        <Eraser className="editor-tools__icon--3" />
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
          <div className="editor-tools__box--22">
            <div className="editor-tools__box--23">
              <label className="editor-tools__field-label">
                Exam / Report Title
              </label>
              <input
                type="text"
                value={examTitle}
                onChange={(e) => setExamTitle(e.target.value)}
                className="editor-tools__input--5"
              />
            </div>
            <div>
              <label className="editor-tools__field-label">Section</label>
              <input
                type="text"
                placeholder="e.g. Science / Boys"
                value={section}
                onChange={(e) => setSection(e.target.value)}
                className="editor-tools__input--6"
              />
            </div>
            <div className="editor-tools__box--24">
              <div className="editor-tools__box--25">
                <label className="editor-tools__field-label">
                  Passing %
                </label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={passingPct}
                  onChange={(e) => setPassingPct(Number(e.target.value) || 33)}
                  className="editor-tools__input--6 font-mono-num"
                />
              </div>
              <button
                type="button"
                disabled={savingMeta || !examTitle.trim()}
                onClick={handleMetaSave}
                className="editor-tools__btn--7 grad-method1"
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
