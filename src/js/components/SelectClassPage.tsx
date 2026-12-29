import { ArrowLeft, Plus } from './Icons';
import { useState } from 'react';
import { DEFAULT_ACADEMY_SUBJECTS } from '../firebase';
import type { SchoolClass, StudentRecord } from '../types/school';

interface SelectClassPageProps {
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  isPrincipal: boolean;
  defaultPassingPercentage: number;
  onSelectClass: (classId: string) => void;
  onOpenNewClassModal: () => void;
  onQuickCreateClass: (
    cls: Omit<SchoolClass, 'id' | 'classKey' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onBackToDashboard: () => void;
}

const STANDARD_PRESET_CLASSES = [
  'ONE',
  'TWO',
  'THREE',
  'FOUR',
  '5TH',
  '6TH',
  '7TH',
  '8TH',
  '9TH',
  '10TH',
  'INTER-I',
  'INTER-II',
];

function normalizeClassLabel(name: string): string {
  const n = name.trim().toLowerCase();
  if (n === '1st' || n === '1' || n === 'one' || n === 'class 1') return 'one';
  if (n === '2nd' || n === '2' || n === 'two' || n === 'class 2') return 'two';
  if (n === '3rd' || n === '3' || n === 'three' || n === 'class 3') return 'three';
  if (n === '4th' || n === '4' || n === 'four' || n === 'class 4') return 'four';
  if (n === '5th' || n === '5' || n === 'five') return '5th';
  if (n === '6th' || n === '6' || n === 'six') return '6th';
  if (n === '7th' || n === '7' || n === 'seven') return '7th';
  if (n === '8th' || n === '8' || n === 'eight') return '8th';
  if (n === '9th' || n === '9' || n === 'nine') return '9th';
  if (n === '10th' || n === '10' || n === 'ten') return '10th';
  if (n === '11th' || n === '11' || n === 'inter-i' || n === 'inter 1' || n === 'first year')
    return 'inter-i';
  if (n === '12th' || n === '12' || n === 'inter-ii' || n === 'inter 2' || n === 'second year')
    return 'inter-ii';
  return n;
}

function formatTileTitle(cls: SchoolClass): string {
  const base = cls.name.trim().toUpperCase();
  return cls.section ? `${base} (${cls.section.toUpperCase()})` : base;
}

export function SelectClassPage({
  classes,
  studentsByClass,
  isPrincipal,
  defaultPassingPercentage,
  onSelectClass,
  onOpenNewClassModal,
  onQuickCreateClass,
  onBackToDashboard,
}: SelectClassPageProps) {
  const [creatingPreset, setCreatingPreset] = useState<string | null>(null);

  const existingNormalized = new Set(classes.map((c) => normalizeClassLabel(c.name)));
  const missingPresets = isPrincipal
    ? STANDARD_PRESET_CLASSES.filter((label) => !existingNormalized.has(normalizeClassLabel(label)))
    : [];

  const handleQuickCreatePreset = async (presetName: string) => {
    setCreatingPreset(presetName);
    try {
      await onQuickCreateClass({
        name: presetName,
        section: '',
        examTitle: 'Monthly Student Personal Report',
        passingPercentage: defaultPassingPercentage || 33,
        resultsLocked: false,
        subjects: DEFAULT_ACADEMY_SUBJECTS.map((s) => ({ ...s })),
        rounds: [{ id: 'round_1', label: 'Round 1', month: 'July' }],
      });
    } finally {
      setCreatingPreset(null);
    }
  };

  return (
    <section className="class-picker__section">
      {/* Top Heading Row matching screenshot */}
      <div className="class-picker__box">
        <div className="class-picker__box--2">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="class-picker__btn"
            aria-label="Back to Dashboard"
          >
            <ArrowLeft className="class-picker__icon" />
          </button>
          <div>
            <h1 className="class-picker__title">
              Select Class
            </h1>
            <p className="class-picker__text">
              Apni class select karein — modern result editor foran khul jayega.
            </p>
          </div>
        </div>

        {isPrincipal && (
          <button
            type="button"
            onClick={onOpenNewClassModal}
            className="class-picker__btn--2"
          >
            <Plus className="class-picker__icon" />
            Add Custom Class
          </button>
        )}
      </div>

      {/* Main Existing Classes 4-Column Vibrant Tile Grid (exact screenshot aesthetic) */}
      {classes.length > 0 ? (
        <div className="class-picker__box--3">
          {classes.map((cls, index) => {
            const tileClass = `class-tile-${index % 8}`;
            const studentCount = (studentsByClass[cls.id] || []).length;
            const roundCount = cls.rounds && cls.rounds.length > 0 ? cls.rounds.length : 1;
            const title = formatTileTitle(cls);

            return (
              <button
                key={cls.id}
                type="button"
                onClick={() => onSelectClass(cls.id)}
                className={`${tileClass} rs-group rs-relative rs-flex rs-flex-col rs-items-center rs-justify-center rs-min-h-108px rs-sm-min-h-126px rs-rounded-2xl rs-px-4 rs-py-5 rs-text-center rs-shadow-0-10px-22px-12px-rgba-15-23-42-0-4 rs-h-translate-y-0_5 rs-h-brightness-105 rs-act-translate-y-0 rs-transition-all rs-duration-150 rs-focus-visible-outline-2 rs-focus-visible-outline-offset-2 rs-focus-visible-outline-3d5af1`}
              >
                <span className="class-picker__label">
                  {title}
                </span>
                <span className="class-picker__label--2">
                  {studentCount} {studentCount === 1 ? 'student' : 'students'} · {roundCount}{' '}
                  {roundCount === 1 ? 'round' : 'rounds'}
                  {cls.resultsLocked ? ' · Locked' : ''}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="class-picker__box--4">
          <h2 className="class-picker__heading">Abhi koi class nahi bani</h2>
          <p className="class-picker__text--2">
            {isPrincipal
              ? 'Neeche di gayi classes mein se kisi par click karke foran add karein ya "Add Custom Class" dabayein.'
              : 'Principal se apni class assign karne ke liye kahein.'}
          </p>
        </div>
      )}

      {/* One-Click Preset Class Creator for Principal */}
      {isPrincipal && missingPresets.length > 0 && (
        <div className="class-picker__box--5">
          <div>
            <h2 className="class-picker__heading--2">
              Quick Add Classes (Ek click mein nayi class banayein)
            </h2>
            <p className="class-picker__text--3">
              Neeche kisi bhi class tile par click karein — subjects ke sath class ban kar foran editor mein khul jayegi.
            </p>
          </div>
          <div className="class-picker__box--3">
            {missingPresets.map((presetName) => {
              const colorIdx = STANDARD_PRESET_CLASSES.indexOf(presetName) % 8;
              const isBusy = creatingPreset === presetName;
              return (
                <button
                  key={presetName}
                  type="button"
                  disabled={creatingPreset !== null}
                  onClick={() => handleQuickCreatePreset(presetName)}
                  className={`class-tile-${colorIdx} rs-relative rs-flex rs-flex-col rs-items-center rs-justify-center rs-min-h-100px rs-sm-min-h-116px rs-rounded-2xl rs-px-4 rs-py-4 rs-text-center rs-opacity-95 rs-h-opacity-100 rs-h-brightness-105 rs-shadow-0-8px-18px-10px-rgba-15-23-42-0-35 rs-h-translate-y-0_5 rs-transition-all rs-duration-150 rs-dis-opacity-50 rs-focus-visible-outline-2 rs-focus-visible-outline-offset-2 rs-focus-visible-outline-3d5af1`}
                >
                  <span className="class-picker__label--3">
                    {isBusy ? 'Creating...' : presetName}
                  </span>
                  <span className="class-picker__label--4">
                    <Plus className="class-picker__icon--2" />
                    Add &amp; Open
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
