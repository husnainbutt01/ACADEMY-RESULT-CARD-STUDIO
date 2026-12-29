import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Upload,
} from './Icons';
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
    <div className="excel-panel__box">
      {feedback && (
        <div
          className={`rs-rounded-xl rs-px-4 rs-py-3 rs-text-xs rs-font-bold rs-flex rs-items-center rs-gap-2 rs-border ${
            feedback.type === 'ok'
              ? 'rs-bg-emerald-50 rs-border-emerald-200 rs-text-emerald-900'
              : 'rs-bg-red-50 rs-border-red-200 rs-text-red-800'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="excel-panel__icon" />
          ) : (
            <AlertTriangle className="excel-panel__icon--2" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* EXPORT CARD: Gazette / Award List */}
      <div className="excel-panel__box--2">
        <div className="excel-panel__box--3">
          <div className="excel-panel__box--4">
            <div className="excel-panel__box--5">
              <Download className="excel-panel__icon--3" />
            </div>
            <div>
              <h3 className="excel-panel__subheading">
                Export Gazette / Award List (Excel / CSV)
              </h3>
              <p className="excel-panel__text">
                Poori class ka Gazette ya Award List (Marks, %, Grade, Position, Status, Remarks &amp; Parent WhatsApp) ek click mein download karein.
              </p>
            </div>
          </div>
        </div>

        <div className="excel-panel__box--6">
          <div className="excel-panel__box--7">
            <label
              htmlFor="excel-export-class"
              className="excel-panel__field-label"
            >
              Select Class to Export
            </label>
            <select
              id="excel-export-class"
              value={exportClassId}
              onChange={(e) => setExportClassId(e.target.value)}
              className="excel-panel__select"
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
          <div className="excel-panel__box--8">
            <button
              type="button"
              onClick={() => handleExport('xlsx')}
              disabled={classes.length === 0}
              className="excel-panel__btn"
            >
              <FileSpreadsheet className="excel-panel__icon--4" />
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
              className="excel-panel__btn--2"
            >
              <FileText className="excel-panel__icon--4" />
              Download CSV
            </button>
          </div>
        </div>
      </div>

      {/* IMPORT CARD: Upload Class Excel / CSV */}
      <div className="excel-panel__box--2">
        <div className="excel-panel__box--3">
          <div className="excel-panel__box--4">
            <div className="excel-panel__box--9">
              <Upload className="excel-panel__icon--3" />
            </div>
            <div>
              <h3 className="excel-panel__subheading">
                Bulk Import Class Students &amp; Marks (Excel / CSV)
              </h3>
              <p className="excel-panel__text">
                Pehle se tayyar Excel (.xlsx / .xls) ya CSV sheet upload karke poori class ke naam, roll numbers, parent WhatsApp aur marks ek click mein add karein.
              </p>
            </div>
          </div>
        </div>

        {!isPrincipal ? (
          <div className="excel-panel__box--10">
            Sirf Principal bulk Excel/CSV import kar sakte hain.
          </div>
        ) : classes.length === 0 ? (
          <div className="excel-panel__box--10">
            Import se pehle Dashboard se ek class create karein.
          </div>
        ) : (
          <>
            <div className="excel-panel__box--6">
              <div className="excel-panel__box--7">
                <label
                  htmlFor="excel-import-class"
                  className="excel-panel__field-label"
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
                  className="excel-panel__select--2"
                >
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      Class {cls.name}
                      {cls.section ? ` (${cls.section})` : ''} — {cls.subjects.length} subjects
                    </option>
                  ))}
                </select>
              </div>
              <div className="excel-panel__box--8">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileChange}
                  className="excel-panel__input"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="excel-panel__btn--3"
                >
                  <Upload className="excel-panel__icon--4" />
                  Choose Excel / CSV File
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadTemplate('xlsx')}
                  className="excel-panel__btn--4"
                >
                  <FileSpreadsheet className="excel-panel__icon--4" />
                  Sample Template
                </button>
              </div>
            </div>

            {parsedPreview && (
              <div className="excel-panel__box--11">
                <div className="excel-panel__box--12">
                  <div className="excel-panel__box--13">
                    <p className="excel-panel__text--2">
                      Preview: {parsedPreview.fileName} ({parsedPreview.rows.length} students ready)
                    </p>
                    <p className="excel-panel__text--3">
                      Matched subjects:{' '}
                      {parsedPreview.matchedSubjects.length > 0
                        ? parsedPreview.matchedSubjects.join(', ')
                        : 'None (profiles only)'}
                    </p>
                  </div>
                  <div className="excel-panel__box--14">
                    <button
                      type="button"
                      onClick={() => setParsedPreview(null)}
                      disabled={busyImport}
                      className="excel-panel__btn--5"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmImport}
                      disabled={busyImport || !onBulkImportStudents}
                      className="excel-panel__btn--6"
                    >
                      {busyImport ? (
                        <>
                          <Loader2 className="excel-panel__icon--5" />
                          Importing...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="excel-panel__icon--6" />
                          Import {parsedPreview.rows.length} Students
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {parsedPreview.warnings.length > 0 && (
                  <div className="excel-panel__box--15">
                    {parsedPreview.warnings.map((w, i) => (
                      <p key={i}>• {w}</p>
                    ))}
                  </div>
                )}

                <div className="excel-panel__box--16">
                  <table className="excel-panel__table">
                    <thead className="excel-panel__thead">
                      <tr>
                        <th className="excel-panel__th">Roll #</th>
                        <th className="excel-panel__th">Student Name</th>
                        <th className="excel-panel__th">Father Name</th>
                        <th className="excel-panel__th">Parent WhatsApp</th>
                        <th className="excel-panel__th--2">Marks Filled</th>
                      </tr>
                    </thead>
                    <tbody className="excel-panel__tbody">
                      {parsedPreview.rows.slice(0, 50).map((r, i) => (
                        <tr key={`${r.student.rollNo}_${i}`}>
                          <td className="excel-panel__td font-mono-num">
                            {r.student.rollNo}
                          </td>
                          <td className="excel-panel__td--2">
                            {r.student.name}
                          </td>
                          <td className="excel-panel__td--3">
                            {r.student.fatherName || '—'}
                          </td>
                          <td className="excel-panel__td--4 font-mono-num">
                            {r.parentPhone || '—'}
                          </td>
                          <td className="excel-panel__td--5 font-mono-num">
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
