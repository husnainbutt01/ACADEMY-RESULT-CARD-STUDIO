import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Upload,
} from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';
import type { SchoolClass, SchoolConfig, StudentRecord } from '../types/school';
import {
  downloadSampleImportTemplate,
  exportAllClassesGazetteWorkbook,
  exportClassGazette,
  parseExcelStudentsFile,
  type ParsedExcelImportRow,
} from '../utils/excelService';
import { saveParentPhone } from '../utils/whatsappShare';

interface ExcelBulkPanelProps {
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  isPrincipal: boolean;
  onBulkImportStudents?: (
    classId: string,
    students: Array<Omit<StudentRecord, 'id' | 'classId' | 'createdAt' | 'updatedAt'>>
  ) => Promise<StudentRecord[] | void>;
}

export function ExcelBulkPanel({
  schoolConfig,
  classes,
  studentsByClass,
  isPrincipal,
  onBulkImportStudents,
}: ExcelBulkPanelProps) {
  const [exportClassId, setExportClassId] = useState<string>(classes[0]?.id || 'all');
  const [importClassId, setImportClassId] = useState<string>(classes[0]?.id || '');
  const [parsedPreview, setParsedPreview] = useState<{
    rows: ParsedExcelImportRow[];
    matchedSubjects: string[];
    warnings: string[];
    fileName: string;
  } | null>(null);
  const [busyImport, setBusyImport] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedExportClass = classes.find((c) => c.id === exportClassId) || null;
  const selectedImportClass = classes.find((c) => c.id === importClassId) || classes[0] || null;

  const handleExport = (format: 'xlsx' | 'csv') => {
    setFeedback(null);
    if (classes.length === 0) {
      setFeedback({ type: 'err', text: 'Pehle kam az kam ek class banayein.' });
      return;
    }
    try {
      if (exportClassId === 'all' && format === 'xlsx') {
        exportAllClassesGazetteWorkbook(schoolConfig, classes, studentsByClass);
        setFeedback({
          type: 'ok',
          text: `All Classes Gazette Workbook (${classes.length} classes) download ho gaya!`,
        });
        return;
      }
      const target = selectedExportClass || classes[0];
      const list = studentsByClass[target.id] || [];
      exportClassGazette(schoolConfig, target, list, format);
      setFeedback({
        type: 'ok',
        text: `Class ${target.name} Gazette / Award List (.${format}) download ho gaya!`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Export karte waqt error aya.',
      });
    }
  };

  const handleDownloadTemplate = (format: 'xlsx' | 'csv') => {
    if (!selectedImportClass) {
      setFeedback({ type: 'err', text: 'Pehle target class select karein.' });
      return;
    }
    downloadSampleImportTemplate(selectedImportClass, format);
    setFeedback({
      type: 'ok',
      text: `Class ${selectedImportClass.name} sample template (.${format}) download ho gaya!`,
    });
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedImportClass) return;
    setFeedback(null);
    try {
      const result = await parseExcelStudentsFile(file, selectedImportClass);
      setParsedPreview({ ...result, fileName: file.name });
    } catch (err) {
      setParsedPreview(null);
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Excel/CSV file read nahi ho saki.',
      });
    }
  };

  const handleConfirmImport = async () => {
    if (!selectedImportClass || !parsedPreview || !onBulkImportStudents || busyImport) return;
    setBusyImport(true);
    setFeedback(null);
    try {
      const created = await onBulkImportStudents(
        selectedImportClass.id,
        parsedPreview.rows.map((r) => r.student)
      );

      // Save imported Parent WhatsApp numbers keyed by both rollNo and created student id
      parsedPreview.rows.forEach((row, idx) => {
        if (!row.parentPhone) return;
        const createdId = Array.isArray(created) ? created[idx]?.id : undefined;
        saveParentPhone(selectedImportClass.id, row.parentPhone, createdId, row.student.rollNo);
      });

      const count = parsedPreview.rows.length;
      setParsedPreview(null);
      setFeedback({
        type: 'ok',
        text: `${count} students Class ${selectedImportClass.name} mein successfully import ho gaye! (Parent WhatsApp numbers bhi save ho gaye.)`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Students import karte waqt error aya.',
      });
    } finally {
      setBusyImport(false);
    }
  };

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-bold flex items-center gap-2 border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* EXPORT CARD: Gazette / Award List */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Export Gazette / Award List (Excel / CSV)
              </h3>
              <p className="text-xs text-slate-600">
                Poori class ka Gazette ya Award List (Marks, %, Grade, Position, Status, Remarks &amp; Parent WhatsApp) ek click mein download karein.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1">
            <label
              htmlFor="excel-export-class"
              className="block text-xs font-bold text-slate-700 mb-1"
            >
              Select Class to Export
            </label>
            <select
              id="excel-export-class"
              value={exportClassId}
              onChange={(e) => setExportClassId(e.target.value)}
              className="w-full px-3 py-2 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-emerald-600"
            >
              <option value="all">All Classes Workbook (.xlsx — separate sheet per class)</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  Class {cls.name}
                  {cls.section ? ` (${cls.section})` : ''} —{' '}
                  {studentsByClass[cls.id]?.length || 0} students
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleExport('xlsx')}
              disabled={classes.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 rounded-xl shadow-xs transition-all disabled:opacity-45 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Download Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => handleExport('csv')}
              disabled={classes.length === 0 || exportClassId === 'all'}
              title={
                exportClassId === 'all'
                  ? 'Single class select karein CSV download ke liye'
                  : 'Download class CSV'
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors disabled:opacity-45 cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              Download CSV
            </button>
          </div>
        </div>
      </div>

      {/* IMPORT CARD: Upload Class Excel / CSV */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white flex items-center justify-center shrink-0">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Bulk Import Class Students &amp; Marks (Excel / CSV)
              </h3>
              <p className="text-xs text-slate-600">
                Pehle se tayyar Excel (.xlsx / .xls) ya CSV sheet upload karke poori class ke naam, roll numbers, parent WhatsApp aur marks ek click mein add karein.
              </p>
            </div>
          </div>
        </div>

        {!isPrincipal ? (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs font-semibold text-amber-900">
            Sirf Principal bulk Excel/CSV import kar sakte hain.
          </div>
        ) : classes.length === 0 ? (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs font-semibold text-amber-900">
            Import se pehle Dashboard se ek class create karein.
          </div>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1">
                <label
                  htmlFor="excel-import-class"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Target Class for Import
                </label>
                <select
                  id="excel-import-class"
                  value={importClassId || classes[0]?.id || ''}
                  onChange={(e) => {
                    setImportClassId(e.target.value);
                    setParsedPreview(null);
                  }}
                  className="w-full px-3 py-2 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                >
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      Class {cls.name}
                      {cls.section ? ` (${cls.section})` : ''} — {cls.subjects.length} subjects
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 rounded-xl shadow-xs transition-all cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  Choose Excel / CSV File
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadTemplate('xlsx')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  Sample Template
                </button>
              </div>
            </div>

            {parsedPreview && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/40 overflow-hidden">
                <div className="px-4 py-3 border-b border-blue-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs">
                    <p className="font-extrabold text-slate-900">
                      Preview: {parsedPreview.fileName} ({parsedPreview.rows.length} students ready)
                    </p>
                    <p className="text-[11px] text-slate-600">
                      Matched subjects:{' '}
                      {parsedPreview.matchedSubjects.length > 0
                        ? parsedPreview.matchedSubjects.join(', ')
                        : 'None (profiles only)'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setParsedPreview(null)}
                      disabled={busyImport}
                      className="px-3 py-1.5 text-xs font-bold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmImport}
                      disabled={busyImport || !onBulkImportStudents}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-extrabold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 rounded-lg shadow-xs disabled:opacity-50 cursor-pointer"
                    >
                      {busyImport ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Importing...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Import {parsedPreview.rows.length} Students
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {parsedPreview.warnings.length > 0 && (
                  <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-[11px] font-semibold text-amber-900 space-y-0.5">
                    {parsedPreview.warnings.map((w, i) => (
                      <p key={i}>• {w}</p>
                    ))}
                  </div>
                )}

                <div className="overflow-x-auto max-h-60 overflow-y-auto bg-white">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                      <tr>
                        <th className="py-2 px-3">Roll #</th>
                        <th className="py-2 px-3">Student Name</th>
                        <th className="py-2 px-3">Father Name</th>
                        <th className="py-2 px-3">Parent WhatsApp</th>
                        <th className="py-2 px-3 text-right">Marks Filled</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parsedPreview.rows.slice(0, 50).map((r, i) => (
                        <tr key={`${r.student.rollNo}_${i}`}>
                          <td className="py-1.5 px-3 font-mono-num font-bold text-slate-700">
                            {r.student.rollNo}
                          </td>
                          <td className="py-1.5 px-3 font-semibold text-slate-900">
                            {r.student.name}
                          </td>
                          <td className="py-1.5 px-3 text-slate-600">
                            {r.student.fatherName || '—'}
                          </td>
                          <td className="py-1.5 px-3 font-mono-num text-emerald-700">
                            {r.parentPhone || '—'}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono-num text-slate-700">
                            {Object.keys(r.student.marks).length} /{' '}
                            {selectedImportClass?.subjects.length || 0}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
