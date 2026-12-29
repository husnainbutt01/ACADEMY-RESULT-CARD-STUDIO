import { Layers, Plus, X } from './Icons';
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
    <div className="quick-class__box no-print">
      <div className="quick-class__box--2 animate-view-in">
        <div className="quick-class__box--3 grad-method1">
          <div>
            <h2 className="quick-class__heading">Create New Class</h2>
            <p className="quick-class__text">
              Har class (Nursery se 10th/12th tak) ka alag marksheet aur result card banayein.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="quick-class__btn"
          >
            <X className="quick-class__icon" />
          </button>
        </div>

        <div className="quick-class__box--4">

        <div className="quick-class__box--5">
          <div>
            <label className="quick-class__field-label">
              Class Name *
            </label>
            <input
              type="text"
              placeholder="e.g. 9th, 5th, Prep"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="quick-class__input"
            />
          </div>
          <div>
            <label className="quick-class__field-label">
              Section (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. A, Science, Girls"
              value={section}
              onChange={(e) => setSection(e.target.value)}
              className="quick-class__input"
            />
          </div>
          <div className="quick-class__box--6">
            <label className="quick-class__field-label">
              Exam / Report Title
            </label>
            <input
              type="text"
              value={examTitle}
              onChange={(e) => setExamTitle(e.target.value)}
              className="quick-class__input"
            />
          </div>
          <div>
            <label className="quick-class__field-label">
              Subject Template
            </label>
            <select
              value={preset}
              onChange={(e) => setPreset(e.target.value as 'matric' | 'primary' | 'copy')}
              className="quick-class__select"
            >
              <option value="matric">9th / 10th (9 Academy Subjects)</option>
              <option value="primary">Nursery – 8th (7 Core Subjects)</option>
              {currentClass && (
                <option value="copy">Copy from Class {currentClass.name}</option>
              )}
            </select>
          </div>
          <div>
            <label className="quick-class__field-label">
              Passing %
            </label>
            <input
              type="number"
              min={1}
              max={90}
              value={passingPercentage}
              onChange={(e) => setPassingPercentage(Number(e.target.value) || 33)}
              className="quick-class__input font-mono-num"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={handleCreateSingle}
          disabled={creating || !name.trim()}
          className="quick-class__btn--2 grad-method1"
        >
          <Plus className="quick-class__icon--2" />
          {creating && !bulkProgress ? 'Creating Class...' : 'Create This Class'}
        </button>

        {missingCount > 0 && (
          <div className="quick-class__box--7">
            <p className="quick-class__text--2">
              Pooray school ki sab classes ek sath banayein (Nursery, Prep, 1st se 10th tak — {missingCount} classes baqi hain):
            </p>
            <button
              type="button"
              onClick={handleCreateAllMissing}
              disabled={creating}
              className="quick-class__btn--3"
            >
              <Layers className="quick-class__icon--2" />
              {bulkProgress || `Create All ${missingCount} School Classes (Nursery – 10th)`}
            </button>
          </div>
        )}
        </div>
      </div>
    </div>
  );
}
