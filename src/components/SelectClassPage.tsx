import { ArrowLeft, Plus } from 'lucide-react';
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
    <section className="max-w-7xl mx-auto py-4 sm:py-6 space-y-8">
      {/* Top Heading Row matching screenshot */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors shrink-0"
            aria-label="Back to Dashboard"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
              Select Class
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Apni class select karein — modern result editor foran khul jayega.
            </p>
          </div>
        </div>

        {isPrincipal && (
          <button
            type="button"
            onClick={onOpenNewClassModal}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl shadow-sm transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add Custom Class
          </button>
        )}
      </div>

      {/* Main Existing Classes 4-Column Vibrant Tile Grid (exact screenshot aesthetic) */}
      {classes.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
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
                className={`${tileClass} group relative flex flex-col items-center justify-center min-h-[108px] sm:min-h-[126px] rounded-2xl px-4 py-5 text-center shadow-[0_10px_22px_-12px_rgba(15,23,42,0.4)] hover:-translate-y-0.5 hover:brightness-105 active:translate-y-0 transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3d5af1]`}
              >
                <span className="text-lg sm:text-xl font-extrabold tracking-wide text-white leading-tight break-words max-w-full drop-shadow-[0_1px_2px_rgba(0,0,0,0.2)]">
                  {title}
                </span>
                <span className="mt-1.5 text-[11px] font-semibold text-white/90 tabular-nums">
                  {studentCount} {studentCount === 1 ? 'student' : 'students'} · {roundCount}{' '}
                  {roundCount === 1 ? 'round' : 'rounds'}
                  {cls.resultsLocked ? ' · Locked' : ''}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
          <h2 className="text-lg font-bold text-slate-900 mb-1">Abhi koi class nahi bani</h2>
          <p className="text-sm text-slate-500">
            {isPrincipal
              ? 'Neeche di gayi classes mein se kisi par click karke foran add karein ya "Add Custom Class" dabayein.'
              : 'Principal se apni class assign karne ke liye kahein.'}
          </p>
        </div>
      )}

      {/* One-Click Preset Class Creator for Principal */}
      {isPrincipal && missingPresets.length > 0 && (
        <div className="pt-4 border-t border-slate-200/80 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-slate-800">
              Quick Add Classes (Ek click mein nayi class banayein)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Neeche kisi bhi class tile par click karein — subjects ke sath class ban kar foran editor mein khul jayegi.
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
            {missingPresets.map((presetName) => {
              const colorIdx = STANDARD_PRESET_CLASSES.indexOf(presetName) % 8;
              const isBusy = creatingPreset === presetName;
              return (
                <button
                  key={presetName}
                  type="button"
                  disabled={creatingPreset !== null}
                  onClick={() => handleQuickCreatePreset(presetName)}
                  className={`class-tile-${colorIdx} relative flex flex-col items-center justify-center min-h-[100px] sm:min-h-[116px] rounded-2xl px-4 py-4 text-center opacity-95 hover:opacity-100 hover:brightness-105 shadow-[0_8px_18px_-10px_rgba(15,23,42,0.35)] hover:-translate-y-0.5 transition-all duration-150 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3d5af1]`}
                >
                  <span className="text-lg sm:text-xl font-extrabold tracking-wide text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.2)]">
                    {isBusy ? 'Creating...' : presetName}
                  </span>
                  <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-white/90">
                    <Plus className="w-3 h-3" />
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
