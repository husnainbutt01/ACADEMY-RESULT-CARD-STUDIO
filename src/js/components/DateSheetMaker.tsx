import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Edit3,
  Eye,
  Plus,
  Printer,
  Save,
  Sparkles,
  Trash2,
} from './Icons';
import { DEFAULT_CREST_PATH } from '../firebase';
import {
  cacheDateSheets,
  deleteDateSheet,
  fetchDateSheets,
  loadCachedDateSheets,
  saveDateSheet,
} from '../services/schoolService';
import type {
  DateSheetMode,
  DateSheetRecord,
  DateSheetRow,
  DateSheetTheme,
  SchoolClass,
  SchoolConfig,
  StaffUser,
} from '../types/school';
import {
  buildDateSheetWhatsAppText,
  exportDateSheetPdf,
  formatReadableDate,
} from '../utils/dateSheetPdf';

interface DateSheetMakerProps {
  schoolConfig: SchoolConfig;
  staffUser: StaffUser;
  classes: SchoolClass[];
  canUseFirestore: boolean;
  onBackToDashboard: () => void;
  onNotify?: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

const DEFAULT_INSTRUCTIONS = [
  'Students must reach the examination hall 15 minutes before the paper starts.',
  'Bring your own pen, pencil, scale, and geometry box. Borrowing is not allowed.',
  'Mobile phones, smart watches, and unfair material are strictly prohibited.',
  'Roll number slip / school ID card is mandatory for entry into the examination room.',
].join('\n');

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function makeRowId(): string {
  return `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function makeSheetId(): string {
  return `ds_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDayFromIso(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((isoDate || '').trim());
  if (!match) return '';
  const dt = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(dt.getTime())) return '';
  return DAY_NAMES[dt.getDay()];
}

function nextWorkingDate(isoDate: string, skipOffset = 1): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((isoDate || '').trim());
  const base = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date();
  base.setDate(base.getDate() + skipOffset);
  while (base.getDay() === 0) {
    base.setDate(base.getDate() + 1);
  }
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function createEmptyRow(defaults?: Partial<DateSheetRow>): DateSheetRow {
  const date = defaults?.date ?? '';
  return {
    id: makeRowId(),
    date,
    day: defaults?.day ?? (date ? getDayFromIso(date) : ''),
    className: defaults?.className ?? '',
    subject: defaults?.subject ?? '',
    time: defaults?.time ?? '',
    room: defaults?.room ?? '',
    notes: defaults?.notes ?? '',
  };
}

function createBlankSheet(schoolConfig: SchoolConfig, principalId: string): DateSheetRecord {
  const startDate = nextWorkingDate(getTodayIso(), 1);
  return {
    id: makeSheetId(),
    principalId,
    title: schoolConfig.reportTitle ? `${schoolConfig.reportTitle} Date Sheet` : 'Final Term Date Sheet',
    subtitle: schoolConfig.subtitle || '',
    examSession: schoolConfig.examSession || String(new Date().getFullYear()),
    schoolName: schoolConfig.schoolName || 'School Name',
    address: schoolConfig.address || '',
    contact: schoolConfig.contact || '',
    defaultTime: '08:30 AM – 11:30 AM',
    reportingTime: '08:15 AM',
    theme: 'modern-blue',
    mode: 'multi',
    singleClassName: '',
    showLogo: true,
    showStamp: true,
    principalLabel: schoolConfig.principalSignatureLabel || 'Principal',
    controllerLabel: 'Controller of Examinations',
    instructions: DEFAULT_INSTRUCTIONS,
    rows: [
      createEmptyRow({ date: startDate, time: '08:30 AM – 11:30 AM' }),
    ],
  };
}

function formatClassLabel(cls: SchoolClass): string {
  return cls.section ? `${cls.name} (${cls.section})` : cls.name;
}

export function DateSheetMaker({
  schoolConfig,
  staffUser,
  classes,
  canUseFirestore,
  onBackToDashboard,
  onNotify,
}: DateSheetMakerProps) {
  const principalId = staffUser.principalId || staffUser.uid;
  const [savedSheets, setSavedSheets] = useState<DateSheetRecord[]>(() =>
    loadCachedDateSheets(principalId)
  );
  const [draft, setDraft] = useState<DateSheetRecord>(() => {
    const cached = loadCachedDateSheets(principalId);
    return cached[0] ? { ...cached[0], rows: cached[0].rows.map((r) => ({ ...r })) } : createBlankSheet(schoolConfig, principalId);
  });
  const [isNewDoc, setIsNewDoc] = useState<boolean>(() => loadCachedDateSheets(principalId).length === 0);
  const [isDirty, setIsDirty] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<'edit' | 'preview'>('edit');
  const [autoFillClassId, setAutoFillClassId] = useState<string>(() => classes[0]?.id || '');
  const [autoFillStartDate, setAutoFillStartDate] = useState<string>(() =>
    nextWorkingDate(getTodayIso(), 1)
  );
  const [autoFillReplace, setAutoFillReplace] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');

  const notify = useCallback(
    (msg: string, tone: 'success' | 'error' | 'info' = 'info') => {
      setStatusMessage(msg);
      onNotify?.(msg, tone);
    },
    [onNotify]
  );

  // Clear inline status message after 3.5s
  useEffect(() => {
    if (!statusMessage) return;
    const timer = window.setTimeout(() => setStatusMessage(''), 3500);
    return () => window.clearTimeout(timer);
  }, [statusMessage]);

  // Keep autoFillClassId in sync if classes load later
  useEffect(() => {
    if (!autoFillClassId && classes.length > 0) {
      setAutoFillClassId(classes[0].id);
    }
  }, [classes, autoFillClassId]);

  // Load saved date sheets from Firestore once per principalId
  useEffect(() => {
    if (!canUseFirestore || !principalId) return;
    let cancelled = false;
    setLoadingList(true);
    fetchDateSheets(principalId, staffUser.databaseId)
      .then((list) => {
        if (cancelled) return;
        setSavedSheets(list);
        if (list.length > 0 && isNewDoc && !isDirty) {
          setDraft({ ...list[0], rows: list[0].rows.map((r) => ({ ...r })) });
          setIsNewDoc(false);
        }
      })
      .catch(() => {
        // Offline cache already loaded in initial state
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canUseFirestore, principalId, staffUser.databaseId]);

  const updateDraft = (patch: Partial<DateSheetRecord>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setIsDirty(true);
  };

  const updateRow = (rowId: string, patch: Partial<DateSheetRow>) => {
    setDraft((prev) => ({
      ...prev,
      rows: prev.rows.map((r) => {
        if (r.id !== rowId) return r;
        const next = { ...r, ...patch };
        if (Object.prototype.hasOwnProperty.call(patch, 'date')) {
          next.day = patch.date ? getDayFromIso(patch.date) : '';
        }
        return next;
      }),
    }));
    setIsDirty(true);
  };

  const handleAddRow = () => {
    if (draft.rows.length >= 60) {
      notify('Maximum 60 papers allowed per date sheet.', 'info');
      return;
    }
    const lastRow = draft.rows[draft.rows.length - 1];
    const nextDate = lastRow?.date ? nextWorkingDate(lastRow.date, 1) : nextWorkingDate(getTodayIso(), 1);
    const newRow = createEmptyRow({
      date: nextDate,
      className: draft.mode === 'single' ? draft.singleClassName : lastRow?.className || '',
      time: lastRow?.time || draft.defaultTime,
      room: lastRow?.room || '',
    });
    setDraft((prev) => ({ ...prev, rows: [...prev.rows, newRow] }));
    setIsDirty(true);
  };

  const handleDuplicateRow = (rowId: string) => {
    if (draft.rows.length >= 60) {
      notify('Maximum 60 papers allowed per date sheet.', 'info');
      return;
    }
    const idx = draft.rows.findIndex((r) => r.id === rowId);
    if (idx === -1) return;
    const src = draft.rows[idx];
    const copy: DateSheetRow = { ...src, id: makeRowId() };
    const nextRows = [...draft.rows.slice(0, idx + 1), copy, ...draft.rows.slice(idx + 1)];
    setDraft((prev) => ({ ...prev, rows: nextRows }));
    setIsDirty(true);
  };

  const handleDeleteRow = (rowId: string) => {
    setDraft((prev) => {
      const filtered = prev.rows.filter((r) => r.id !== rowId);
      return {
        ...prev,
        rows: filtered.length > 0 ? filtered : [createEmptyRow({ time: prev.defaultTime })],
      };
    });
    setIsDirty(true);
  };

  const handleMoveRow = (rowId: string, dir: -1 | 1) => {
    setDraft((prev) => {
      const idx = prev.rows.findIndex((r) => r.id === rowId);
      const target = idx + dir;
      if (idx === -1 || target < 0 || target >= prev.rows.length) return prev;
      const nextRows = [...prev.rows];
      const [item] = nextRows.splice(idx, 1);
      nextRows.splice(target, 0, item);
      return { ...prev, rows: nextRows };
    });
    setIsDirty(true);
  };

  const handleSortByDate = () => {
    setDraft((prev) => {
      const sorted = [...prev.rows].sort((a, b) => {
        const da = a.date || '9999-99-99';
        const db = b.date || '9999-99-99';
        if (da !== db) return da.localeCompare(db);
        return (a.className || '').localeCompare(b.className || '');
      });
      return { ...prev, rows: sorted };
    });
    setIsDirty(true);
    notify('Rows sorted by date.', 'info');
  };

  const handleAutoFillFromClass = () => {
    const cls = classes.find((c) => c.id === autoFillClassId);
    if (!cls) {
      notify('Please select a class first.', 'info');
      return;
    }
    const subjects = cls.subjects || [];
    if (subjects.length === 0) {
      notify('Selected class has no subjects configured yet.', 'info');
      return;
    }
    const classLabel = formatClassLabel(cls);
    const startDate = autoFillStartDate || nextWorkingDate(getTodayIso(), 1);
    const startValid = getDayFromIso(startDate) === 'Sunday' ? nextWorkingDate(startDate, 1) : startDate;

    let cursorDate = startValid;
    const generated: DateSheetRow[] = subjects.slice(0, 30).map((sub, i) => {
      if (i > 0) cursorDate = nextWorkingDate(cursorDate, 1);
      return createEmptyRow({
        date: cursorDate,
        day: getDayFromIso(cursorDate),
        className: classLabel,
        subject: sub.name,
        time: draft.defaultTime || '08:30 AM – 11:30 AM',
      });
    });

    setDraft((prev) => {
      const existingRows = autoFillReplace
        ? []
        : prev.rows.filter((r) => r.subject.trim() || r.className.trim());
      const combined = [...existingRows, ...generated].slice(0, 60);
      return {
        ...prev,
        singleClassName: prev.mode === 'single' ? classLabel : prev.singleClassName,
        rows: combined,
      };
    });
    setIsDirty(true);
    notify(`Added ${generated.length} papers for ${classLabel} (Sundays skipped).`, 'success');
  };

  const handleApplyDefaultTimeToAll = () => {
    if (!draft.defaultTime.trim()) return;
    setDraft((prev) => ({
      ...prev,
      rows: prev.rows.map((r) => ({ ...r, time: prev.defaultTime })),
    }));
    setIsDirty(true);
    notify('Default timing applied to all papers.', 'info');
  };

  // Detect duplicate class + date clashes
  const clashIds = useMemo(() => {
    const map = new Map<string, string[]>();
    draft.rows.forEach((row) => {
      if (!row.date.trim()) return;
      const clsKey =
        draft.mode === 'single'
          ? (draft.singleClassName || 'single').trim().toLowerCase()
          : (row.className || '').trim().toLowerCase();
      if (!clsKey) return;
      const key = `${row.date.trim()}__${clsKey}`;
      const list = map.get(key) || [];
      list.push(row.id);
      map.set(key, list);
    });
    const flagged = new Set<string>();
    map.forEach((ids) => {
      if (ids.length > 1) ids.forEach((id) => flagged.add(id));
    });
    return flagged;
  }, [draft.rows, draft.mode, draft.singleClassName]);

  const handleSelectSavedSheet = (id: string) => {
    const found = savedSheets.find((s) => s.id === id);
    if (!found) return;
    setDraft({ ...found, rows: found.rows.map((r) => ({ ...r })) });
    setIsNewDoc(false);
    setIsDirty(false);
    setConfirmDeleteId(null);
  };

  const handleNewSheet = () => {
    const fresh = createBlankSheet(schoolConfig, principalId);
    setDraft(fresh);
    setIsNewDoc(true);
    setIsDirty(true);
    setConfirmDeleteId(null);
    notify('New blank date sheet ready.', 'info');
  };

  const handleDuplicateSheet = () => {
    const copy: DateSheetRecord = {
      ...draft,
      id: makeSheetId(),
      title: `${draft.title || 'Date Sheet'} (Copy)`.slice(0, 120),
      rows: draft.rows.map((r) => ({ ...r, id: makeRowId() })),
      createdAt: undefined,
      updatedAt: undefined,
    };
    setDraft(copy);
    setIsNewDoc(true);
    setIsDirty(true);
    notify('Duplicated as a new draft. Click Save to keep it.', 'info');
  };

  const handleSaveSheet = async () => {
    if (!draft.title.trim()) {
      notify('Please enter a date sheet title.', 'error');
      return;
    }
    if (!draft.schoolName.trim()) {
      notify('Please enter a school name.', 'error');
      return;
    }
    setSaving(true);
    try {
      let saved = draft;
      if (canUseFirestore) {
        saved = await saveDateSheet(principalId, draft, {
          isNew: isNewDoc,
          databaseId: staffUser.databaseId,
        });
      }
      setSavedSheets((prev) => {
        const filtered = prev.filter((s) => s.id !== saved.id);
        const updated = [saved, ...filtered];
        cacheDateSheets(principalId, updated);
        return updated;
      });
      setDraft({ ...saved, rows: saved.rows.map((r) => ({ ...r })) });
      setIsNewDoc(false);
      setIsDirty(false);
      notify(canUseFirestore ? 'Date sheet saved to cloud!' : 'Date sheet saved locally.', 'success');
    } catch {
      // Fallback cache so teacher never loses work
      setSavedSheets((prev) => {
        const filtered = prev.filter((s) => s.id !== draft.id);
        const updated = [draft, ...filtered];
        cacheDateSheets(principalId, updated);
        return updated;
      });
      notify('Saved locally. Cloud sync will work once online.', 'info');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteSheet = async (id: string) => {
    setConfirmDeleteId(null);
    try {
      if (canUseFirestore) {
        await deleteDateSheet(principalId, id, staffUser.databaseId);
      }
      const nextList = savedSheets.filter((s) => s.id !== id);
      setSavedSheets(nextList);
      cacheDateSheets(principalId, nextList);
      if (draft.id === id) {
        if (nextList[0]) {
          setDraft({ ...nextList[0], rows: nextList[0].rows.map((r) => ({ ...r })) });
          setIsNewDoc(false);
        } else {
          setDraft(createBlankSheet(schoolConfig, principalId));
          setIsNewDoc(true);
        }
        setIsDirty(false);
      }
      notify('Date sheet deleted.', 'success');
    } catch {
      notify('Could not delete date sheet. Please try again.', 'error');
    }
  };

  const handleDownloadPdf = async () => {
    setExportingPdf(true);
    try {
      await exportDateSheetPdf(draft, schoolConfig);
      notify('PDF downloaded!', 'success');
    } catch {
      notify('PDF export failed. Try Print A4 instead.', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleCopyWhatsApp = async () => {
    const text = buildDateSheetWhatsAppText(draft);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWa(true);
      notify('Copied for WhatsApp! Paste in any class group.', 'success');
      window.setTimeout(() => setCopiedWa(false), 2500);
    } catch {
      notify('Could not copy automatically. Please select preview text.', 'error');
    }
  };

  const printableRows = useMemo(
    () => draft.rows.filter((r) => r.subject.trim() || r.date.trim() || r.className.trim()),
    [draft.rows]
  );
  const showRoomCol = useMemo(() => printableRows.some((r) => r.room.trim()), [printableRows]);
  const showNotesCol = useMemo(() => printableRows.some((r) => r.notes.trim()), [printableRows]);

  const instructionLines = useMemo(
    () =>
      draft.instructions
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
    [draft.instructions]
  );

  const logoSrc = schoolConfig.logoDataUrl || DEFAULT_CREST_PATH;

  return (
    <div className="rs-ds">
      {/* Top Workspace Bar */}
      <div className="rs-ds__topbar rs-ds-no-print">
        <div className="rs-ds__topbar-left">
          <button type="button" onClick={onBackToDashboard} className="rs-ds__back-btn">
            <ArrowLeft className="rs-ds__icon-sm" />
            <span>Dashboard</span>
          </button>
          <div className="rs-ds__title-wrap">
            <div className="rs-ds__title-icon">
              <CalendarDays className="rs-ds__icon-md" />
            </div>
            <div>
              <h1 className="rs-ds__title">Date Sheet Maker</h1>
              <p className="rs-ds__subtitle">
                Build, save, print &amp; share clean exam date sheets in minutes
              </p>
            </div>
          </div>
        </div>

        <div className="rs-ds__topbar-actions">
          <button
            type="button"
            onClick={handleSaveSheet}
            disabled={saving}
            className="rs-ds__btn rs-ds__btn--primary"
          >
            <Save className="rs-ds__icon-sm" />
            <span>{saving ? 'Saving...' : isDirty ? 'Save Sheet' : 'Saved'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={exportingPdf}
            className="rs-ds__btn rs-ds__btn--secondary"
          >
            <Download className="rs-ds__icon-sm" />
            <span>{exportingPdf ? 'Exporting...' : 'PDF'}</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="rs-ds__btn rs-ds__btn--secondary"
          >
            <Printer className="rs-ds__icon-sm" />
            <span>Print A4</span>
          </button>
          <button
            type="button"
            onClick={handleCopyWhatsApp}
            className="rs-ds__btn rs-ds__btn--whatsapp"
          >
            {copiedWa ? <Check className="rs-ds__icon-sm" /> : <Copy className="rs-ds__icon-sm" />}
            <span>{copiedWa ? 'Copied!' : 'WhatsApp'}</span>
          </button>
        </div>
      </div>

      {/* Inline Status / Feedback Banner */}
      {statusMessage && (
        <div className="rs-ds__status rs-ds-no-print" role="status">
          <CheckCircle2 className="rs-ds__icon-sm" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Saved Date Sheets Switcher Bar */}
      <div className="rs-ds__saved-bar rs-ds-no-print">
        <div className="rs-ds__saved-select-wrap">
          <label htmlFor="rs-ds-saved-select" className="rs-ds__label-inline">
            Saved Sheets ({savedSheets.length})
          </label>
          <select
            id="rs-ds-saved-select"
            value={isNewDoc ? '' : draft.id}
            onChange={(e) => {
              if (e.target.value) handleSelectSavedSheet(e.target.value);
            }}
            className="rs-ds__select rs-ds__saved-select"
          >
            {isNewDoc && <option value="">Unsaved Draft — {draft.title || 'Untitled'}</option>}
            {savedSheets.map((sheet) => (
              <option key={sheet.id} value={sheet.id}>
                {sheet.title} {sheet.examSession ? `(${sheet.examSession})` : ''} — {sheet.rows.length} papers
              </option>
            ))}
          </select>
          {loadingList && <span className="rs-ds__muted-note">Syncing...</span>}
        </div>

        <div className="rs-ds__saved-actions">
          <button type="button" onClick={handleNewSheet} className="rs-ds__btn rs-ds__btn--ghost">
            <Plus className="rs-ds__icon-sm" />
            <span>New</span>
          </button>
          <button type="button" onClick={handleDuplicateSheet} className="rs-ds__btn rs-ds__btn--ghost">
            <Copy className="rs-ds__icon-sm" />
            <span>Duplicate</span>
          </button>
          {!isNewDoc &&
            (confirmDeleteId === draft.id ? (
              <div className="rs-ds__confirm-del">
                <span>Delete?</span>
                <button
                  type="button"
                  onClick={() => handleConfirmDeleteSheet(draft.id)}
                  className="rs-ds__btn rs-ds__btn--danger"
                >
                  Yes
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="rs-ds__btn rs-ds__btn--ghost"
                >
                  No
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(draft.id)}
                className="rs-ds__btn rs-ds__btn--ghost rs-ds__btn--danger-text"
              >
                <Trash2 className="rs-ds__icon-sm" />
                <span>Delete</span>
              </button>
            ))}
        </div>
      </div>

      {/* Mobile Edit / Preview Switcher */}
      <div className="rs-ds__mobile-tabs rs-ds-no-print" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mobileView === 'edit'}
          onClick={() => setMobileView('edit')}
          className={`rs-ds__mobile-tab ${mobileView === 'edit' ? 'is-active' : ''}`}
        >
          <Edit3 className="rs-ds__icon-sm" />
          <span>Edit Schedule</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileView === 'preview'}
          onClick={() => setMobileView('preview')}
          className={`rs-ds__mobile-tab ${mobileView === 'preview' ? 'is-active' : ''}`}
        >
          <Eye className="rs-ds__icon-sm" />
          <span>A4 Preview ({printableRows.length})</span>
        </button>
      </div>

      {/* Main Split Workspace */}
      <div className="rs-ds__layout">
        {/* LEFT: Editor Panel */}
        <section
          className={`rs-ds__editor rs-ds-no-print ${mobileView === 'preview' ? 'is-mobile-hidden' : ''}`}
        >
          {/* Card 1: Header & Branding */}
          <div className="rs-ds__card">
            <div className="rs-ds__card-head">
              <h2 className="rs-ds__card-title">Sheet Details &amp; Design</h2>
              <div className="rs-ds__mode-toggle" role="group" aria-label="Sheet mode">
                <button
                  type="button"
                  onClick={() => updateDraft({ mode: 'multi' })}
                  className={`rs-ds__seg-btn ${draft.mode === 'multi' ? 'is-active' : ''}`}
                >
                  Multi-Class
                </button>
                <button
                  type="button"
                  onClick={() => updateDraft({ mode: 'single' })}
                  className={`rs-ds__seg-btn ${draft.mode === 'single' ? 'is-active' : ''}`}
                >
                  Single Class
                </button>
              </div>
            </div>

            <div className="rs-ds__grid-2">
              <label className="rs-ds__field">
                <span>Date Sheet Title</span>
                <input
                  type="text"
                  maxLength={120}
                  value={draft.title}
                  onChange={(e) => updateDraft({ title: e.target.value })}
                  placeholder="e.g. Final Term Date Sheet"
                  className="rs-ds__input"
                />
              </label>
              <label className="rs-ds__field">
                <span>Session / Term</span>
                <input
                  type="text"
                  maxLength={60}
                  value={draft.examSession}
                  onChange={(e) => updateDraft({ examSession: e.target.value })}
                  placeholder="e.g. 2026"
                  className="rs-ds__input"
                />
              </label>
              {draft.mode === 'single' && (
                <label className="rs-ds__field">
                  <span>Class Name</span>
                  <input
                    type="text"
                    maxLength={60}
                    value={draft.singleClassName}
                    onChange={(e) => updateDraft({ singleClassName: e.target.value })}
                    placeholder="e.g. Class 10th (Science)"
                    className="rs-ds__input"
                  />
                </label>
              )}
              <label className="rs-ds__field">
                <span>School Name</span>
                <input
                  type="text"
                  maxLength={120}
                  value={draft.schoolName}
                  onChange={(e) => updateDraft({ schoolName: e.target.value })}
                  placeholder="Your School / Academy Name"
                  className="rs-ds__input"
                />
              </label>
              <label className="rs-ds__field">
                <span>Subtitle / Motto</span>
                <input
                  type="text"
                  maxLength={120}
                  value={draft.subtitle}
                  onChange={(e) => updateDraft({ subtitle: e.target.value })}
                  placeholder="Optional tagline"
                  className="rs-ds__input"
                />
              </label>
              <label className="rs-ds__field">
                <span>Address</span>
                <input
                  type="text"
                  maxLength={180}
                  value={draft.address}
                  onChange={(e) => updateDraft({ address: e.target.value })}
                  placeholder="Campus address"
                  className="rs-ds__input"
                />
              </label>
              <label className="rs-ds__field">
                <span>Contact Number</span>
                <input
                  type="text"
                  maxLength={80}
                  value={draft.contact}
                  onChange={(e) => updateDraft({ contact: e.target.value })}
                  placeholder="e.g. 0300-1234567"
                  className="rs-ds__input"
                />
              </label>
              <label className="rs-ds__field">
                <span>Default Paper Timing</span>
                <div className="rs-ds__inline-input-btn">
                  <input
                    type="text"
                    maxLength={60}
                    value={draft.defaultTime}
                    onChange={(e) => updateDraft({ defaultTime: e.target.value })}
                    placeholder="08:30 AM – 11:30 AM"
                    className="rs-ds__input"
                  />
                  <button
                    type="button"
                    onClick={handleApplyDefaultTimeToAll}
                    className="rs-ds__mini-btn"
                    title="Apply this timing to every row"
                  >
                    <Clock className="rs-ds__icon-xs" />
                    <span>All</span>
                  </button>
                </div>
              </label>
              <label className="rs-ds__field">
                <span>Reporting Time</span>
                <input
                  type="text"
                  maxLength={60}
                  value={draft.reportingTime}
                  onChange={(e) => updateDraft({ reportingTime: e.target.value })}
                  placeholder="08:15 AM"
                  className="rs-ds__input"
                />
              </label>
            </div>

            <div className="rs-ds__style-row">
              <div className="rs-ds__theme-picker">
                <span className="rs-ds__field-label">Theme</span>
                <div className="rs-ds__swatches">
                  {(
                    [
                      { id: 'classic', label: 'Classic B&W' },
                      { id: 'modern-blue', label: 'Modern Blue' },
                      { id: 'formal-green', label: 'Formal Green' },
                    ] as Array<{ id: DateSheetTheme; label: string }>
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => updateDraft({ theme: t.id })}
                      className={`rs-ds__swatch rs-ds__swatch--${t.id} ${draft.theme === t.id ? 'is-active' : ''}`}
                    >
                      <span className="rs-ds__swatch-dot" />
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="rs-ds__toggles">
                <label className="rs-ds__check">
                  <input
                    type="checkbox"
                    checked={draft.showLogo}
                    onChange={(e) => updateDraft({ showLogo: e.target.checked })}
                  />
                  <span>Show Logo</span>
                </label>
                <label className="rs-ds__check">
                  <input
                    type="checkbox"
                    checked={draft.showStamp}
                    onChange={(e) => updateDraft({ showStamp: e.target.checked })}
                  />
                  <span>Show Stamp &amp; Sign</span>
                </label>
              </div>
            </div>
          </div>

          {/* Card 2: One-Click Auto-Fill From Existing Class */}
          {classes.length > 0 && (
            <div className="rs-ds__card rs-ds__card--accent">
              <div className="rs-ds__card-head">
                <h2 className="rs-ds__card-title rs-ds__title-with-icon">
                  <Sparkles className="rs-ds__icon-sm" />
                  <span>Quick Auto-Fill from Class</span>
                </h2>
              </div>
              <p className="rs-ds__helper-text">
                Pick a class and start date — all subjects are added automatically on working days (Sundays skipped).
              </p>
              <div className="rs-ds__autofill-row">
                <select
                  value={autoFillClassId}
                  onChange={(e) => setAutoFillClassId(e.target.value)}
                  className="rs-ds__select"
                  aria-label="Select class to auto-fill"
                >
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {formatClassLabel(cls)} ({cls.subjects?.length || 0} subjects)
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={autoFillStartDate}
                  onChange={(e) => setAutoFillStartDate(e.target.value)}
                  className="rs-ds__input"
                  aria-label="Start date"
                />
                <button
                  type="button"
                  onClick={handleAutoFillFromClass}
                  className="rs-ds__btn rs-ds__btn--primary"
                >
                  <Sparkles className="rs-ds__icon-sm" />
                  <span>Auto-Fill</span>
                </button>
              </div>
              <label className="rs-ds__check rs-ds__check--compact">
                <input
                  type="checkbox"
                  checked={autoFillReplace}
                  onChange={(e) => setAutoFillReplace(e.target.checked)}
                />
                <span>Replace existing papers instead of appending</span>
              </label>
            </div>
          )}

          {/* Card 3: Exam Schedule Rows */}
          <div className="rs-ds__card">
            <div className="rs-ds__card-head">
              <div>
                <h2 className="rs-ds__card-title">Exam Schedule ({draft.rows.length}/60)</h2>
                <p className="rs-ds__helper-text">Day auto-calculates when you pick a date.</p>
              </div>
              <div className="rs-ds__row-head-actions">
                <button type="button" onClick={handleSortByDate} className="rs-ds__btn rs-ds__btn--ghost">
                  <ArrowUpDown className="rs-ds__icon-sm" />
                  <span>Sort</span>
                </button>
                <button type="button" onClick={handleAddRow} className="rs-ds__btn rs-ds__btn--primary">
                  <Plus className="rs-ds__icon-sm" />
                  <span>Add Paper</span>
                </button>
              </div>
            </div>

            {clashIds.size > 0 && (
              <div className="rs-ds__warning" role="alert">
                <AlertTriangle className="rs-ds__icon-sm" />
                <span>
                  Date clash detected: {clashIds.size} rows share the same class and date. Highlighted rows need a quick check.
                </span>
              </div>
            )}

            <div className="rs-ds__rows-list">
              {draft.rows.map((row, index) => {
                const hasClash = clashIds.has(row.id);
                return (
                  <div
                    key={row.id}
                    className={`rs-ds__row-card ${hasClash ? 'is-clash' : ''}`}
                  >
                    <div className="rs-ds__row-card-top">
                      <span className="rs-ds__row-num">#{index + 1}</span>
                      {hasClash && (
                        <span className="rs-ds__clash-tag">
                          <AlertTriangle className="rs-ds__icon-xs" />
                          <span>Clash</span>
                        </span>
                      )}
                      {row.day && <span className="rs-ds__day-tag">{row.day}</span>}
                      <div className="rs-ds__row-tools">
                        <button
                          type="button"
                          onClick={() => handleMoveRow(row.id, -1)}
                          disabled={index === 0}
                          className="rs-ds__icon-btn"
                          title="Move up"
                          aria-label="Move row up"
                        >
                          <ChevronUp className="rs-ds__icon-xs" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveRow(row.id, 1)}
                          disabled={index === draft.rows.length - 1}
                          className="rs-ds__icon-btn"
                          title="Move down"
                          aria-label="Move row down"
                        >
                          <ChevronDown className="rs-ds__icon-xs" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicateRow(row.id)}
                          className="rs-ds__icon-btn"
                          title="Duplicate row"
                          aria-label="Duplicate row"
                        >
                          <Copy className="rs-ds__icon-xs" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRow(row.id)}
                          className="rs-ds__icon-btn rs-ds__icon-btn--danger"
                          title="Delete row"
                          aria-label="Delete row"
                        >
                          <Trash2 className="rs-ds__icon-xs" />
                        </button>
                      </div>
                    </div>

                    <div className="rs-ds__row-fields">
                      <label className="rs-ds__field">
                        <span>Date</span>
                        <input
                          type="date"
                          value={row.date}
                          onChange={(e) => updateRow(row.id, { date: e.target.value })}
                          className="rs-ds__input"
                        />
                      </label>
                      {draft.mode === 'multi' && (
                        <label className="rs-ds__field">
                          <span>Class</span>
                          <input
                            type="text"
                            maxLength={60}
                            value={row.className}
                            onChange={(e) => updateRow(row.id, { className: e.target.value })}
                            placeholder="e.g. 10th Science"
                            className="rs-ds__input"
                          />
                        </label>
                      )}
                      <label className="rs-ds__field">
                        <span>Subject</span>
                        <input
                          type="text"
                          maxLength={80}
                          value={row.subject}
                          onChange={(e) => updateRow(row.id, { subject: e.target.value })}
                          placeholder="e.g. Physics"
                          className="rs-ds__input"
                        />
                      </label>
                      <label className="rs-ds__field">
                        <span>Timing</span>
                        <input
                          type="text"
                          maxLength={60}
                          value={row.time}
                          onChange={(e) => updateRow(row.id, { time: e.target.value })}
                          placeholder={draft.defaultTime || '08:30 AM – 11:30 AM'}
                          className="rs-ds__input"
                        />
                      </label>
                      <label className="rs-ds__field">
                        <span>Room (optional)</span>
                        <input
                          type="text"
                          maxLength={40}
                          value={row.room}
                          onChange={(e) => updateRow(row.id, { room: e.target.value })}
                          placeholder="e.g. Hall A"
                          className="rs-ds__input"
                        />
                      </label>
                      <label className="rs-ds__field">
                        <span>Note / Syllabus</span>
                        <input
                          type="text"
                          maxLength={120}
                          value={row.notes}
                          onChange={(e) => updateRow(row.id, { notes: e.target.value })}
                          placeholder="e.g. Ch 1–5"
                          className="rs-ds__input"
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleAddRow}
              className="rs-ds__add-bottom-btn"
            >
              <Plus className="rs-ds__icon-sm" />
              <span>Add Another Paper</span>
            </button>
          </div>

          {/* Card 4: Instructions & Signatures */}
          <div className="rs-ds__card">
            <h2 className="rs-ds__card-title">Instructions &amp; Signatures</h2>
            <label className="rs-ds__field">
              <span>Instructions (one per line)</span>
              <textarea
                rows={4}
                maxLength={1200}
                value={draft.instructions}
                onChange={(e) => updateDraft({ instructions: e.target.value })}
                className="rs-ds__textarea"
                placeholder="Write exam instructions for students..."
              />
            </label>
            <div className="rs-ds__grid-2 rs-ds__mt-sm">
              <label className="rs-ds__field">
                <span>Left Signature Label</span>
                <input
                  type="text"
                  maxLength={60}
                  value={draft.controllerLabel}
                  onChange={(e) => updateDraft({ controllerLabel: e.target.value })}
                  className="rs-ds__input"
                />
              </label>
              <label className="rs-ds__field">
                <span>Right Signature Label</span>
                <input
                  type="text"
                  maxLength={60}
                  value={draft.principalLabel}
                  onChange={(e) => updateDraft({ principalLabel: e.target.value })}
                  className="rs-ds__input"
                />
              </label>
            </div>
          </div>
        </section>

        {/* RIGHT: Live Print-Ready A4 Preview */}
        <section
          className={`rs-ds__preview-col ${mobileView === 'edit' ? 'is-mobile-hidden' : ''}`}
        >
          <div className="rs-ds__preview-header rs-ds-no-print">
            <span className="rs-ds__preview-label">Live A4 Print Preview</span>
            <span className="rs-ds__preview-count">{printableRows.length} papers</span>
          </div>

          <div className={`rs-ds__sheet rs-ds__sheet--${draft.theme}`}>
            <div className="rs-ds__sheet-inner">
              {/* School Header */}
              <header className="rs-ds__sheet-head">
                {draft.showLogo && (
                  <img
                    src={logoSrc}
                    alt={draft.schoolName || 'School Logo'}
                    className="rs-ds__sheet-logo"
                  />
                )}
                <div className="rs-ds__sheet-head-copy">
                  <h2 className="rs-ds__sheet-school">{draft.schoolName || 'SCHOOL NAME'}</h2>
                  {draft.subtitle && <p className="rs-ds__sheet-sub">{draft.subtitle}</p>}
                  {(draft.address || draft.contact) && (
                    <p className="rs-ds__sheet-meta">
                      {[draft.address, draft.contact ? `Ph: ${draft.contact}` : '']
                        .filter(Boolean)
                        .join(' • ')}
                    </p>
                  )}
                </div>
              </header>

              {/* Title Banner */}
              <div className="rs-ds__sheet-banner">
                <span>
                  {(draft.title || 'EXAM DATE SHEET').toUpperCase()}
                  {draft.examSession ? ` (${draft.examSession})` : ''}
                </span>
              </div>

              {/* Quick Info Bar */}
              {(draft.reportingTime ||
                draft.defaultTime ||
                (draft.mode === 'single' && draft.singleClassName)) && (
                <div className="rs-ds__sheet-infobar">
                  {draft.mode === 'single' && draft.singleClassName && (
                    <span>
                      <strong>Class:</strong> {draft.singleClassName}
                    </span>
                  )}
                  {draft.reportingTime && (
                    <span>
                      <strong>Reporting:</strong> {draft.reportingTime}
                    </span>
                  )}
                  {draft.defaultTime && (
                    <span>
                      <strong>Timing:</strong> {draft.defaultTime}
                    </span>
                  )}
                </div>
              )}

              {/* Schedule Table */}
              <div className="rs-ds__table-wrap">
                <table className="rs-ds__table">
                  <thead>
                    <tr>
                      <th className="is-center">Sr#</th>
                      <th className="is-center">Date</th>
                      <th className="is-center">Day</th>
                      {draft.mode === 'multi' && <th className="is-center">Class</th>}
                      <th>Subject</th>
                      <th className="is-center">Timing</th>
                      {showRoomCol && <th className="is-center">Room</th>}
                      {showNotesCol && <th>Notes</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {printableRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={
                            5 +
                            (draft.mode === 'multi' ? 1 : 0) +
                            (showRoomCol ? 1 : 0) +
                            (showNotesCol ? 1 : 0)
                          }
                          className="rs-ds__empty-cell"
                        >
                          Add papers on the left (or use Auto-Fill) to preview your date sheet.
                        </td>
                      </tr>
                    ) : (
                      printableRows.map((row, idx) => (
                        <tr key={row.id}>
                          <td className="is-center is-bold">{idx + 1}</td>
                          <td className="is-center is-nowrap">{formatReadableDate(row.date)}</td>
                          <td className="is-center">{row.day || '—'}</td>
                          {draft.mode === 'multi' && (
                            <td className="is-center">{row.className || '—'}</td>
                          )}
                          <td className="is-bold">{row.subject || '—'}</td>
                          <td className="is-center is-nowrap">
                            {row.time || draft.defaultTime || '—'}
                          </td>
                          {showRoomCol && <td className="is-center">{row.room || '—'}</td>}
                          {showNotesCol && <td>{row.notes || '—'}</td>}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Instructions Box */}
              {instructionLines.length > 0 && (
                <div className="rs-ds__sheet-instructions">
                  <h3>Important Instructions</h3>
                  <ul>
                    {instructionLines.map((line, i) => (
                      <li key={i}>{line.replace(/^[-•*]\s*/, '')}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Signatures & Stamp Footer */}
              <footer className="rs-ds__sheet-footer">
                <div className="rs-ds__sig-box">
                  <div className="rs-ds__sig-space" />
                  <div className="rs-ds__sig-line">{draft.controllerLabel || 'Controller of Examinations'}</div>
                </div>

                {draft.showStamp && schoolConfig.schoolStampDataUrl && (
                  <img
                    src={schoolConfig.schoolStampDataUrl}
                    alt="School Stamp"
                    className="rs-ds__sheet-stamp"
                  />
                )}

                <div className="rs-ds__sig-box">
                  <div className="rs-ds__sig-space">
                    {draft.showStamp && schoolConfig.principalSignatureDataUrl && (
                      <img
                        src={schoolConfig.principalSignatureDataUrl}
                        alt="Principal Signature"
                        className="rs-ds__sheet-sig-img"
                      />
                    )}
                  </div>
                  <div className="rs-ds__sig-line">{draft.principalLabel || 'Principal'}</div>
                </div>
              </footer>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
