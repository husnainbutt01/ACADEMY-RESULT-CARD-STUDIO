import { Layers, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { DEFAULT_ACADEMY_SUBJECTS } from '../firebase';
import type { SchoolClass, SubjectConfig } from '../types/school';

interface QuickClassModalProps {
  existingClasses: SchoolClass[];
  currentClass: SchoolClass | null;
  onClose: () => void;
  onCreateClass: (
    cls: Omit<SchoolClass, 'id' | 'classKey' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
}

const PRIMARY_SUBJECTS: SubjectConfig[] = [
  { id: 'urdu', name: 'Urdu', maxMarks: 50, passMarks: 17 },
  { id: 'english', name: 'English', maxMarks: 50, passMarks: 17 },
  { id: 'math', name: 'Math', maxMarks: 50, passMarks: 17 },
  { id: 'islamiat', name: 'Islamiat', maxMarks: 30, passMarks: 10 },
  { id: 'science', name: 'G. Science', maxMarks: 50, passMarks: 17 },
  { id: 'sst', name: 'Social Studies', maxMarks: 30, passMarks: 10 },
  { id: 'computer', name: 'Computer / Nazra', maxMarks: 30, passMarks: 10 },
];

const STANDARD_SCHOOL_CLASSES = [
  'Nursery',
  'Prep',
  '1st',
  '2nd',
  '3rd',
  '4th',
  '5th',
  '6th',
  '7th',
  '8th',
  '9th',
  '10th',
];

export function QuickClassModal({
  existingClasses,
  currentClass,
  onClose,
  onCreateClass,
}: QuickClassModalProps) {
  const [name, setName] = useState('');
  const [section, setSection] = useState('');
  const [examTitle, setExamTitle] = useState(
    currentClass?.examTitle || 'Monthly Student Personal Report'
  );
  const [passingPercentage, setPassingPercentage] = useState(33);
  const [preset, setPreset] = useState<'matric' | 'primary' | 'copy'>('matric');
  const [creating, setCreating] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<string | null>(null);

  const getSubjectsForPreset = (): SubjectConfig[] => {
    if (preset === 'primary') return PRIMARY_SUBJECTS.map((s) => ({ ...s }));
    if (preset === 'copy' && currentClass) {
      return currentClass.subjects.map((s) => ({ ...s }));
    }
    return DEFAULT_ACADEMY_SUBJECTS.map((s) => ({ ...s }));
  };

  const handleCreateSingle = async () => {
    if (!name.trim()) return;
    setCreating(true);
    try {
      await onCreateClass({
        name: name.trim(),
        section: section.trim(),
        examTitle: examTitle.trim() || 'Monthly Assessment',
        passingPercentage: passingPercentage || 33,
        resultsLocked: false,
        subjects: getSubjectsForPreset(),
      });
      onClose();
    } finally {
      setCreating(false);
    }
  };

  const handleCreateAllMissing = async () => {
    const existingNames = new Set(existingClasses.map((c) => c.name.trim().toLowerCase()));
    const missing = STANDARD_SCHOOL_CLASSES.filter(
      (clsName) => !existingNames.has(clsName.toLowerCase())
    );
    if (missing.length === 0) {
      onClose();
      return;
    }

    setCreating(true);
    try {
      for (let i = 0; i < missing.length; i++) {
        const clsName = missing[i];
        setBulkProgress(`Creating Class ${clsName} (${i + 1}/${missing.length})...`);
        const isSenior = clsName === '9th' || clsName === '10th';
        await onCreateClass({
          name: clsName,
          section: isSenior ? 'Science' : '',
          examTitle: examTitle.trim() || 'Monthly Assessment',
          passingPercentage: passingPercentage || 33,
          resultsLocked: false,
          subjects: (isSenior ? DEFAULT_ACADEMY_SUBJECTS : PRIMARY_SUBJECTS).map((s) => ({ ...s })),
        });
      }
      onClose();
    } finally {
      setCreating(false);
      setBulkProgress(null);
    }
  };

  const missingCount = STANDARD_SCHOOL_CLASSES.filter(
    (clsName) => !existingClasses.some((c) => c.name.trim().toLowerCase() === clsName.toLowerCase())
  ).length;

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="animate-view-in bg-white border border-slate-200 rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl">
        <div className="grad-method1 px-6 py-5 text-white flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight">Create New Class</h2>
            <p className="text-xs text-white/85">
              Har class (Nursery se 10th/12th tak) ka alag marksheet aur result card banayein.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-white/80 hover:text-white bg-white/15 hover:bg-white/25 rounded-xl transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Class Name *
            </label>
            <input
              type="text"
              placeholder="e.g. 9th, 5th, Prep"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Section (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. A, Science, Girls"
              value={section}
              onChange={(e) => setSection(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
          <div className="col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Exam / Report Title
            </label>
            <input
              type="text"
              value={examTitle}
              onChange={(e) => setExamTitle(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Subject Template
            </label>
            <select
              value={preset}
              onChange={(e) => setPreset(e.target.value as 'matric' | 'primary' | 'copy')}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-slate-900"
            >
              <option value="matric">9th / 10th (9 Academy Subjects)</option>
              <option value="primary">Nursery – 8th (7 Core Subjects)</option>
              {currentClass && (
                <option value="copy">Copy from Class {currentClass.name}</option>
              )}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Passing %
            </label>
            <input
              type="number"
              min={1}
              max={90}
              value={passingPercentage}
              onChange={(e) => setPassingPercentage(Number(e.target.value) || 33)}
              className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={handleCreateSingle}
          disabled={creating || !name.trim()}
          className="grad-method1 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white rounded-xl shadow-sm hover:opacity-95 transition-opacity disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          {creating && !bulkProgress ? 'Creating Class...' : 'Create This Class'}
        </button>

        {missingCount > 0 && (
          <div className="pt-4 border-t border-slate-200">
            <p className="text-xs text-slate-600 mb-2.5">
              Pooray school ki sab classes ek sath banayein (Nursery, Prep, 1st se 10th tak — {missingCount} classes baqi hain):
            </p>
            <button
              type="button"
              onClick={handleCreateAllMissing}
              disabled={creating}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-slate-900 bg-slate-100 border border-slate-200 rounded-xl hover:bg-slate-200 transition-colors disabled:opacity-50"
            >
              <Layers className="w-4 h-4" />
              {bulkProgress || `Create All ${missingCount} School Classes (Nursery – 10th)`}
            </button>
          </div>
        )}
        </div>
      </div>
    </div>
  );
}
