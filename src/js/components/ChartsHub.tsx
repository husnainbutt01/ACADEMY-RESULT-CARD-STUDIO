import {
  ArrowLeft,
  Award,
  BarChart3,
  BookOpen,
  PieChart as PieChartIcon,
  TrendingUp,
  Users,
} from './Icons';
import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ComputedStudentResult, SchoolClass, SchoolConfig, StudentRecord } from '../types/school';
import {
  calculateGrade,
  computeClassResults,
  getClassRounds,
  getFailStatusLabel,
} from '../utils/calculations';
import { ErrorBoundary } from './ErrorBoundary';

export type ChartTabId = 'bar' | 'pie' | 'line';

interface ChartsHubProps {
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  initialChart?: ChartTabId;
  initialClassId?: string;
  onBackToDashboard: () => void;
}

type BarMode = 'students' | 'subjects' | 'classes';
type BarSort = 'marks_desc' | 'marks_asc' | 'roll' | 'name';
type TrendMode = 'terms' | 'subjects';

interface BarItem {
  key: string;
  shortLabel: string;
  title: string;
  subtitle: string;
  marksText: string;
  percentage: number;
  grade: string;
  statusLabel: string;
  isFail: boolean;
  isAbsent: boolean;
  color: string;
}

interface GradeSlice {
  name: string;
  count: number;
  percentage: number;
  avgMarksPct: number;
  color: string;
}

interface TrendPoint {
  label: string;
  studentPct: number;
  classAvgPct: number;
  studentGrade: string;
  classGrade: string;
  diff: number;
}

interface FlatComputed {
  schoolClass: SchoolClass;
  computed: ComputedStudentResult;
}

const COLOR_GREEN = '#12b76a';
const COLOR_BLUE = '#2f6fed';
const COLOR_AMBER = '#f59e0b';
const COLOR_RED = '#ef4444';

function truncate(text: string, maxLen: number): string {
  const clean = String(text || '').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 1))}…`;
}

function getBarColor(isAbsent: boolean, isFail: boolean, pct: number): string {
  if (isAbsent) return COLOR_AMBER;
  if (isFail) return COLOR_RED;
  if (pct >= 80) return COLOR_GREEN;
  return COLOR_BLUE;
}

function getGradeBucket(
  result: ComputedStudentResult
): 'A+' | 'A/B' | 'C/D/E' | 'FAIL' | 'ABSENT' {
  if (result.statusLabel === 'ABSENT') return 'ABSENT';
  if (result.statusLabel === 'FAIL') return 'FAIL';
  const g = String(result.grade || '').toUpperCase().trim();
  if (g === 'A+' || g === 'A*') return 'A+';
  if (g === 'A' || g === 'B+' || g === 'B') return 'A/B';
  return 'C/D/E';
}

interface CustomBarTickProps {
  x?: number;
  y?: number;
  payload?: { value?: string };
  dataMap: Map<string, BarItem>;
}

function CustomBarTick({ x = 0, y = 0, payload, dataMap }: CustomBarTickProps) {
  const label = String(payload?.value || '');
  const item = dataMap.get(label);
  const pctText = item ? `${Math.round(item.percentage)}%` : '';
  const isFail = Boolean(item?.isFail);
  const isAbsent = Boolean(item?.isAbsent);

  return (
    <g transform={`translate(${x},${y})`}>
      <text
        x={0}
        y={16}
        textAnchor="middle"
        fill="#0f172a"
        fontSize={12}
        fontWeight={700}
      >
        {label}
      </text>
      {pctText && (
        <g transform="translate(0,24)">
          {(isFail || isAbsent) && (
            <rect
              x={-20}
              y={0}
              width={40}
              height={18}
              rx={5}
              fill={isFail ? '#fee2e2' : '#fef3c7'}
            />
          )}
          <text
            x={0}
            y={13}
            textAnchor="middle"
            fill={isFail ? '#dc2626' : isAbsent ? '#b45309' : '#64748b'}
            fontSize={11}
            fontWeight={isFail || isAbsent ? 700 : 500}
          >
            {pctText}
          </text>
        </g>
      )}
    </g>
  );
}

interface TooltipPayloadItem<T> {
  payload?: T;
}

function DarkBarTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem<BarItem>[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="charts-hub__box">
      <div className="charts-hub__box--2">
        {item.title}
        {item.subtitle ? <span className="charts-hub__label"> • {item.subtitle}</span> : null}
      </div>
      <div className="charts-hub__box--3">
        {item.marksText} ({item.percentage.toFixed(1)}%)
      </div>
      <div className="charts-hub__box--4">
        <span>Grade:</span>
        <span className="charts-hub__label--2">{item.grade}</span>
        <span>•</span>
        <span
          className={`rs-font-bold ${
            item.isAbsent
              ? 'rs-text-amber-300'
              : item.isFail
                ? 'rs-text-rose-300'
                : 'rs-text-emerald-300'
          }`}
        >
          {item.statusLabel}
        </span>
      </div>
    </div>
  );
}

function DarkPieTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem<GradeSlice>[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="charts-hub__box--5">
      <div className="charts-hub__box--6">
        <span
          className="charts-hub__label--3"
          style={{ backgroundColor: item.color }}
        />
        <span>{item.name}</span>
      </div>
      <div className="charts-hub__box--7">
        {item.count} {item.count === 1 ? 'Student' : 'Students'} ({item.percentage.toFixed(1)}%)
      </div>
      <div className="charts-hub__box--8">
        Average Marks: <span className="charts-hub__label--4">{item.avgMarksPct.toFixed(1)}%</span>
      </div>
    </div>
  );
}

function DarkTrendTooltip({
  active,
  payload,
  compareLabel,
  showCompare,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem<TrendPoint>[];
  compareLabel: string;
  showCompare: boolean;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  const diffSign = item.diff >= 0 ? '+' : '';

  return (
    <div className="charts-hub__box--9">
      <div className="charts-hub__box--10">{item.label}</div>
      {showCompare && (
        <div className="charts-hub__box--11">
          <span className="charts-hub__label--5">
            <span className="charts-hub__label--6" />
            {truncate(compareLabel, 16)}:
          </span>
          <span className="charts-hub__label--7">
            {item.studentPct.toFixed(1)}% ({item.studentGrade})
          </span>
        </div>
      )}
      <div className="charts-hub__box--11">
        <span className="charts-hub__label--5">
          <span className="charts-hub__label--8" />
          Class Avg:
        </span>
        <span className="charts-hub__label--7">
          {item.classAvgPct.toFixed(1)}% ({item.classGrade})
        </span>
      </div>
      {showCompare && (
        <div className="charts-hub__box--12">
          Difference:{' '}
          <span
            className={`rs-font-bold ${
              item.diff >= 0 ? 'rs-text-emerald-300' : 'rs-text-rose-300'
            }`}
          >
            {diffSign}
            {item.diff.toFixed(1)}%
          </span>
        </div>
      )}
    </div>
  );
}

export function ChartsHub({
  schoolConfig,
  classes,
  studentsByClass,
  initialChart = 'bar',
  initialClassId = 'all',
  onBackToDashboard,
}: ChartsHubProps) {
  const [activeChart, setActiveChart] = useState<ChartTabId>(initialChart);
  const [selectedClassId, setSelectedClassId] = useState<string>(initialClassId);
  const [roundFilter, setRoundFilter] = useState<string>('combined');
  const [barMode, setBarMode] = useState<BarMode>(
    initialClassId === 'all' && classes.length > 1 ? 'classes' : 'students'
  );
  const [barSort, setBarSort] = useState<BarSort>('marks_desc');
  const [trendMode, setTrendMode] = useState<TrendMode>('terms');
  const [compareStudentId, setCompareStudentId] = useState<string>('top');

  // Keep selectedClassId valid if classes change
  useEffect(() => {
    if (selectedClassId !== 'all' && !classes.some((c) => c.id === selectedClassId)) {
      setSelectedClassId('all');
    }
  }, [classes, selectedClassId]);

  const selectedClass = useMemo(
    () => (selectedClassId === 'all' ? null : classes.find((c) => c.id === selectedClassId) || null),
    [classes, selectedClassId]
  );

  // Switch bar mode gracefully when changing between All Classes and a specific class
  useEffect(() => {
    if (selectedClass) {
      setBarMode((prev) => (prev === 'classes' ? 'students' : prev));
    } else if (classes.length > 1 && barMode === 'students') {
      // Keep user's explicit selection if they chose students; default on first switch is handled in selector
    }
  }, [classes.length, selectedClass, barMode]);

  const gradingRules = useMemo(
    () => ({
      failStatusLabel: schoolConfig?.failStatusLabel,
      failGradeLabel: schoolConfig?.failGradeLabel,
      gradingScale: schoolConfig?.gradingScale,
    }),
    [schoolConfig?.failGradeLabel, schoolConfig?.failStatusLabel, schoolConfig?.gradingScale]
  );

  const failStatusText = useMemo(
    () => getFailStatusLabel(schoolConfig?.failStatusLabel),
    [schoolConfig?.failStatusLabel]
  );

  const roundOptions = useMemo(() => {
    if (selectedClass) return getClassRounds(selectedClass);
    const seen = new Map<string, { id: string; label: string; month?: string }>();
    classes.forEach((cls) => {
      getClassRounds(cls).forEach((r) => {
        if (!seen.has(r.id)) seen.set(r.id, r);
      });
    });
    return Array.from(seen.values());
  }, [classes, selectedClass]);

  useEffect(() => {
    if (roundFilter !== 'combined' && !roundOptions.some((r) => r.id === roundFilter)) {
      setRoundFilter('combined');
    }
  }, [roundFilter, roundOptions]);

  const targetClasses = useMemo(
    () => (selectedClass ? [selectedClass] : classes),
    [classes, selectedClass]
  );

  const allFlatResults = useMemo<FlatComputed[]>(() => {
    const out: FlatComputed[] = [];
    const specificRoundId = roundFilter === 'combined' ? undefined : roundFilter;
    targetClasses.forEach((cls) => {
      const list = studentsByClass[cls.id] || [];
      if (list.length === 0) return;
      const computed = computeClassResults(
        cls,
        list,
        schoolConfig?.passingPercentage || 33,
        specificRoundId,
        gradingRules
      );
      computed.forEach((c) => out.push({ schoolClass: cls, computed: c }));
    });
    return out;
  }, [targetClasses, studentsByClass, roundFilter, schoolConfig?.passingPercentage, gradingRules]);

  const scopeTitle = selectedClass
    ? `Class ${selectedClass.name}${selectedClass.section ? ` (${selectedClass.section})` : ''}`
    : 'All Classes';

  const termSubtitle = useMemo(() => {
    if (roundFilter === 'combined') {
      return roundOptions.length > 1 ? 'Combined Terms Results' : roundOptions[0]?.label || 'Final Term Results';
    }
    const found = roundOptions.find((r) => r.id === roundFilter);
    return found ? `${found.label}${found.month ? ` (${found.month})` : ''}` : 'Term Results';
  }, [roundFilter, roundOptions]);

  // Overall KPI metrics for current scope
  const scopeStats = useMemo(() => {
    const total = allFlatResults.length;
    if (total === 0) {
      return {
        total: 0,
        passedCount: 0,
        passRate: 0,
        failedCount: 0,
        absentCount: 0,
        avgPct: 0,
        topPerformer: null as FlatComputed | null,
        medianGrade: '—',
      };
    }

    let pctSum = 0;
    let passedCount = 0;
    let failedCount = 0;
    let absentCount = 0;
    let topPerformer: FlatComputed | null = null;

    const sortedPcts: number[] = [];

    allFlatResults.forEach((row) => {
      const pct = Number.isFinite(row.computed.percentage) ? row.computed.percentage : 0;
      pctSum += pct;
      sortedPcts.push(pct);
      if (row.computed.statusLabel === 'PASS') passedCount += 1;
      else if (row.computed.statusLabel === 'ABSENT') absentCount += 1;
      else failedCount += 1;

      if (
        !topPerformer ||
        pct > topPerformer.computed.percentage ||
        (pct === topPerformer.computed.percentage &&
          row.computed.totalObtained > topPerformer.computed.totalObtained)
      ) {
        topPerformer = row;
      }
    });

    sortedPcts.sort((a, b) => a - b);
    const mid = Math.floor(sortedPcts.length / 2);
    const medianPct =
      sortedPcts.length % 2 === 0
        ? (sortedPcts[mid - 1] + sortedPcts[mid]) / 2
        : sortedPcts[mid];

    const passingPct = selectedClass?.passingPercentage || schoolConfig?.passingPercentage || 33;
    const medianGrade = calculateGrade(
      medianPct,
      passingPct,
      schoolConfig?.gradingScale,
      schoolConfig?.failGradeLabel
    );

    return {
      total,
      passedCount,
      passRate: (passedCount / total) * 100,
      failedCount,
      absentCount,
      avgPct: pctSum / total,
      topPerformer,
      medianGrade,
    };
  }, [allFlatResults, selectedClass?.passingPercentage, schoolConfig]);

  // ── 1. BAR CHART DATA ──
  const barData = useMemo<BarItem[]>(() => {
    const items: BarItem[] = [];
    const passingPct = selectedClass?.passingPercentage || schoolConfig?.passingPercentage || 33;

    if (barMode === 'classes' && !selectedClass) {
      classes.forEach((cls) => {
        const rows = allFlatResults.filter((r) => r.schoolClass.id === cls.id);
        if (rows.length === 0) return;
        const avgPct =
          rows.reduce((s, r) => s + (Number.isFinite(r.computed.percentage) ? r.computed.percentage : 0), 0) /
          rows.length;
        const passCount = rows.filter((r) => r.computed.statusLabel === 'PASS').length;
        const classLabel = `${cls.name}${cls.section ? ` (${cls.section})` : ''}`;
        const clsPassing = cls.passingPercentage || passingPct;
        const isFail = avgPct < clsPassing;
        items.push({
          key: cls.id,
          shortLabel: truncate(classLabel, 11),
          title: `Class ${classLabel}`,
          subtitle: `${rows.length} Students`,
          marksText: `Passed: ${passCount}/${rows.length} • Avg`,
          percentage: Number(avgPct.toFixed(1)),
          grade: calculateGrade(
            avgPct,
            clsPassing,
            schoolConfig?.gradingScale,
            schoolConfig?.failGradeLabel
          ),
          statusLabel: isFail ? failStatusText : 'Passed',
          isFail,
          isAbsent: false,
          color: getBarColor(false, isFail, avgPct),
        });
      });
    } else if (barMode === 'subjects') {
      const buckets = new Map<
        string,
        { name: string; pctSum: number; count: number; passCount: number }
      >();
      allFlatResults.forEach(({ computed }) => {
        (computed.subjectDetails || []).forEach((sub) => {
          if (sub.maxMarks <= 0) return;
          const k = String(sub.subjectName || '').trim().toLowerCase();
          if (!k) return;
          const pct = sub.isAbsent ? 0 : Number.isFinite(sub.percentage) ? sub.percentage : 0;
          const cur = buckets.get(k);
          if (cur) {
            cur.pctSum += pct;
            cur.count += 1;
            if (sub.passed) cur.passCount += 1;
          } else {
            buckets.set(k, {
              name: sub.subjectName.trim(),
              pctSum: pct,
              count: 1,
              passCount: sub.passed ? 1 : 0,
            });
          }
        });
      });

      buckets.forEach((b, k) => {
        const avg = b.count > 0 ? b.pctSum / b.count : 0;
        const isFail = avg < passingPct;
        items.push({
          key: k,
          shortLabel: truncate(b.name, 11),
          title: b.name,
          subtitle: `${b.count} Evaluated`,
          marksText: `Pass Rate: ${Math.round((b.passCount / b.count) * 100)}% • Avg`,
          percentage: Number(avg.toFixed(1)),
          grade: calculateGrade(
            avg,
            passingPct,
            schoolConfig?.gradingScale,
            schoolConfig?.failGradeLabel
          ),
          statusLabel: isFail ? 'Needs Focus' : 'Good',
          isFail,
          isAbsent: false,
          color: getBarColor(false, isFail, avg),
        });
      });
    } else {
      // Students mode
      const seenLabels = new Map<string, number>();
      allFlatResults.forEach(({ schoolClass, computed }) => {
        const rawName = String(computed?.student?.name || 'Student').trim();
        const firstName = rawName.split(/\s+/)[0] || rawName;
        let shortLabel = truncate(firstName, 10);
        const dup = seenLabels.get(shortLabel) || 0;
        seenLabels.set(shortLabel, dup + 1);
        if (dup > 0) {
          shortLabel = truncate(`${firstName} ${computed.student.rollNo}`, 11);
        }

        const isAbsent = computed.statusLabel === 'ABSENT';
        const isFail = computed.statusLabel === 'FAIL';
        const pct = Number.isFinite(computed.percentage) ? computed.percentage : 0;
        const classTag = selectedClass ? '' : ` · Class ${schoolClass.name}`;

        items.push({
          key: `${schoolClass.id}:${computed.student.id}`,
          shortLabel,
          title: rawName,
          subtitle: `Roll #${computed.student.rollNo || 'N/A'}${classTag}`,
          marksText: `Marks: ${computed.totalObtained} / ${computed.totalMax}`,
          percentage: Number(pct.toFixed(1)),
          grade: computed.grade || '—',
          statusLabel: isAbsent ? 'Absent' : isFail ? failStatusText : 'Passed',
          isFail,
          isAbsent,
          color: getBarColor(isAbsent, isFail, pct),
        });
      });
    }

    // Apply sort
    items.sort((a, b) => {
      if (barSort === 'marks_desc') return b.percentage - a.percentage;
      if (barSort === 'marks_asc') return a.percentage - b.percentage;
      if (barSort === 'name') return a.title.localeCompare(b.title);
      return a.subtitle.localeCompare(b.subtitle, undefined, { numeric: true });
    });

    return items;
  }, [
    allFlatResults,
    barMode,
    barSort,
    classes,
    failStatusText,
    schoolConfig?.failGradeLabel,
    schoolConfig?.gradingScale,
    schoolConfig?.passingPercentage,
    selectedClass,
  ]);

  const barDataMap = useMemo(() => {
    const m = new Map<string, BarItem>();
    barData.forEach((d) => m.set(d.shortLabel, d));
    return m;
  }, [barData]);

  // ── 2. PIE / DONUT CHART DATA ──
  const gradeSlices = useMemo<GradeSlice[]>(() => {
    const total = allFlatResults.length;
    if (total === 0) return [];

    const buckets: Record<
      'A+' | 'A/B' | 'C/D/E' | 'FAIL' | 'ABSENT',
      { name: string; count: number; pctSum: number; color: string }
    > = {
      'A+': { name: 'Grade A+', count: 0, pctSum: 0, color: COLOR_GREEN },
      'A/B': { name: 'Grade A / B', count: 0, pctSum: 0, color: COLOR_BLUE },
      'C/D/E': { name: 'Grade C / D / E', count: 0, pctSum: 0, color: COLOR_AMBER },
      FAIL: { name: `${failStatusText.charAt(0)}${failStatusText.slice(1).toLowerCase()}`, count: 0, pctSum: 0, color: COLOR_RED },
      ABSENT: { name: 'Absent', count: 0, pctSum: 0, color: '#94a3b8' },
    };

    allFlatResults.forEach(({ computed }) => {
      const key = getGradeBucket(computed);
      buckets[key].count += 1;
      buckets[key].pctSum += Number.isFinite(computed.percentage) ? computed.percentage : 0;
    });

    return (['A+', 'A/B', 'C/D/E', 'FAIL', 'ABSENT'] as const)
      .map((k) => buckets[k])
      .filter((b) => b.count > 0)
      .map((b) => ({
        name: b.name,
        count: b.count,
        percentage: (b.count / total) * 100,
        avgMarksPct: b.count > 0 ? b.pctSum / b.count : 0,
        color: b.color,
      }));
  }, [allFlatResults, failStatusText]);

  // ── 3. LINE / PROGRESS TREND DATA ──
  const classStudentsList = useMemo(
    () => (selectedClass ? allFlatResults.map((r) => r.computed) : []),
    [allFlatResults, selectedClass]
  );

  const selectedCompareStudent = useMemo(() => {
    if (!selectedClass || classStudentsList.length === 0) return null;
    if (compareStudentId === 'none') return null;
    if (compareStudentId === 'top') {
      return [...classStudentsList].sort((a, b) => b.percentage - a.percentage)[0] || null;
    }
    return (
      classStudentsList.find((c) => c.student.id === compareStudentId) ||
      [...classStudentsList].sort((a, b) => b.percentage - a.percentage)[0] ||
      null
    );
  }, [classStudentsList, compareStudentId, selectedClass]);

  const classHasMultipleRounds = Boolean(selectedClass && getClassRounds(selectedClass).length > 1);
  const effectiveTrendMode: TrendMode = selectedClass
    ? classHasMultipleRounds
      ? trendMode
      : 'subjects'
    : 'subjects';

  const trendData = useMemo<{
    points: TrendPoint[];
    studentImprovement: number;
    classImprovement: number;
    subtitle: string;
    showStudentLine: boolean;
  }>(() => {
    const passingPct = selectedClass?.passingPercentage || schoolConfig?.passingPercentage || 33;

    // All Classes selected -> plot each Class Average as a smooth trend line
    if (!selectedClass) {
      const points: TrendPoint[] = classes
        .map((cls) => {
          const rows = allFlatResults.filter((r) => r.schoolClass.id === cls.id);
          if (rows.length === 0) return null;
          const avg =
            rows.reduce((s, r) => s + (Number.isFinite(r.computed.percentage) ? r.computed.percentage : 0), 0) /
            rows.length;
          const clsPassing = cls.passingPercentage || passingPct;
          const clsGrade = calculateGrade(
            avg,
            clsPassing,
            schoolConfig?.gradingScale,
            schoolConfig?.failGradeLabel
          );
          return {
            label: `${cls.name}${cls.section ? ` (${cls.section})` : ''}`,
            studentPct: Number(avg.toFixed(1)),
            classAvgPct: Number(avg.toFixed(1)),
            studentGrade: clsGrade,
            classGrade: clsGrade,
            diff: 0,
          };
        })
        .filter((p): p is TrendPoint => p !== null);

      const classImprovement =
        points.length >= 2 ? points[points.length - 1].classAvgPct - points[0].classAvgPct : 0;

      return {
        points,
        studentImprovement: 0,
        classImprovement: Number(classImprovement.toFixed(1)),
        subtitle: 'Class Average Comparison Across All Classes (Select a class to compare a student)',
        showStudentLine: false,
      };
    }

    const rawStudents = studentsByClass[selectedClass.id] || [];
    if (rawStudents.length === 0) {
      return {
        points: [],
        studentImprovement: 0,
        classImprovement: 0,
        subtitle: `Class ${selectedClass.name} has no students yet`,
        showStudentLine: false,
      };
    }

    const showStudentLine = Boolean(selectedCompareStudent && compareStudentId !== 'none');

    if (effectiveTrendMode === 'terms' && classHasMultipleRounds) {
      const rounds = getClassRounds(selectedClass);
      const points: TrendPoint[] = rounds.map((round) => {
        const computed = computeClassResults(
          selectedClass,
          rawStudents,
          schoolConfig?.passingPercentage || 33,
          round.id,
          gradingRules
        );
        const classAvg =
          computed.length > 0
            ? computed.reduce((s, r) => s + (Number.isFinite(r.percentage) ? r.percentage : 0), 0) /
              computed.length
            : 0;
        const stRow = selectedCompareStudent
          ? computed.find((r) => r.student.id === selectedCompareStudent.student.id)
          : undefined;
        const stPct = stRow && Number.isFinite(stRow.percentage) ? stRow.percentage : classAvg;
        const clsGrade = calculateGrade(
          classAvg,
          passingPct,
          schoolConfig?.gradingScale,
          schoolConfig?.failGradeLabel
        );
        const stGrade = stRow?.grade || clsGrade;

        return {
          label: round.label + (round.month ? ` (${truncate(round.month, 3)})` : ''),
          studentPct: Number(stPct.toFixed(1)),
          classAvgPct: Number(classAvg.toFixed(1)),
          studentGrade: stGrade,
          classGrade: clsGrade,
          diff: Number((stPct - classAvg).toFixed(1)),
        };
      });

      const studentImprovement =
        points.length >= 2 ? points[points.length - 1].studentPct - points[0].studentPct : 0;
      const classImprovement =
        points.length >= 2 ? points[points.length - 1].classAvgPct - points[0].classAvgPct : 0;

      return {
        points,
        studentImprovement: Number(studentImprovement.toFixed(1)),
        classImprovement: Number(classImprovement.toFixed(1)),
        subtitle: `Progress Tracking over Academic Terms · ${scopeTitle}`,
        showStudentLine,
      };
    }

    // Subject-wise comparison for single-term classes or when user toggles By Subjects
    const subjects = Array.isArray(selectedClass.subjects) ? selectedClass.subjects : [];
    const points: TrendPoint[] = subjects
      .map((sub) => {
        const vals: number[] = [];
        let stPct: number | null = null;
        let stGrade = '—';

        classStudentsList.forEach((row) => {
          const d = (row.subjectDetails || []).find((s) => s.subjectId === sub.id);
          if (!d || d.maxMarks <= 0) return;
          const pct = d.isAbsent ? 0 : Number.isFinite(d.percentage) ? d.percentage : 0;
          vals.push(pct);
          if (selectedCompareStudent && row.student.id === selectedCompareStudent.student.id) {
            stPct = pct;
            stGrade = d.grade || '—';
          }
        });

        if (vals.length === 0) return null;
        const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
        const clsGrade = calculateGrade(
          avg,
          passingPct,
          schoolConfig?.gradingScale,
          schoolConfig?.failGradeLabel
        );
        const finalStPct = stPct !== null ? stPct : avg;

        return {
          label: truncate(sub.name, 14),
          studentPct: Number(finalStPct.toFixed(1)),
          classAvgPct: Number(avg.toFixed(1)),
          studentGrade: stPct !== null ? stGrade : clsGrade,
          classGrade: clsGrade,
          diff: Number((finalStPct - avg).toFixed(1)),
        };
      })
      .filter((p): p is TrendPoint => p !== null);

    const avgStudent =
      points.length > 0 ? points.reduce((s, p) => s + p.studentPct, 0) / points.length : 0;
    const avgClass =
      points.length > 0 ? points.reduce((s, p) => s + p.classAvgPct, 0) / points.length : 0;

    return {
      points,
      studentImprovement: Number((avgStudent - avgClass).toFixed(1)),
      classImprovement: Number(avgClass.toFixed(1)),
      subtitle: classHasMultipleRounds
        ? `Subject-wise Comparison · ${scopeTitle} (${termSubtitle})`
        : `Subject-wise Trend · ${scopeTitle} (Add 2+ exam rounds to track term progress)`,
      showStudentLine,
    };
  }, [
    allFlatResults,
    classHasMultipleRounds,
    classStudentsList,
    classes,
    compareStudentId,
    effectiveTrendMode,
    gradingRules,
    schoolConfig,
    scopeTitle,
    selectedClass,
    selectedCompareStudent,
    studentsByClass,
    termSubtitle,
  ]);

  const compareLabel =
    selectedCompareStudent && compareStudentId !== 'none'
      ? `${selectedCompareStudent.student.name}${
          compareStudentId === 'top' ? ' (Top Performer)' : ''
        }`
      : 'Class Average';

  const shouldScrollBars = barData.length > 9;
  const barChartWidth = shouldScrollBars ? Math.max(760, barData.length * 82) : undefined;

  return (
    <div className="charts-hub__box--13">
      {/* Top Bar: Back + Shared Class & Term Selector */}
      <div className="charts-hub__box--14">
        <div className="charts-hub__box--15">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="charts-hub__btn"
          >
            <ArrowLeft className="charts-hub__icon" aria-hidden="true" />
            Dashboard
          </button>
          <div>
            <h1 className="charts-hub__title">
              Charts &amp; Analytics
            </h1>
            <p className="charts-hub__text">
              {scopeTitle} · {scopeStats.total} {scopeStats.total === 1 ? 'student' : 'students'} — Select any chart &amp; class to inspect live data
            </p>
          </div>
        </div>

        <div className="charts-hub__box--16">
          <div className="charts-hub__box--17">
            <label htmlFor="charts-hub-class" className="charts-hub__field-label">
              Class:
            </label>
            <select
              id="charts-hub-class"
              value={selectedClassId}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedClassId(next);
                setCompareStudentId('top');
                if (next === 'all' && classes.length > 1) {
                  setBarMode('classes');
                } else {
                  setBarMode('students');
                }
              }}
              className="charts-hub__box--18"
            >
              <option value="all">All Classes</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  Class {cls.name} {cls.section ? `(${cls.section})` : ''}
                </option>
              ))}
            </select>
          </div>

          {roundOptions.length > 1 && (
            <div className="charts-hub__box--17">
              <label htmlFor="charts-hub-term" className="charts-hub__field-label">
                Term:
              </label>
              <select
                id="charts-hub-term"
                value={roundFilter}
                onChange={(e) => setRoundFilter(e.target.value)}
                className="charts-hub__select"
              >
                <option value="combined">All Terms (Combined)</option>
                {roundOptions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                    {r.month ? ` (${r.month})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* 3 Clickable Chart Type Cards */}
      <div
        role="tablist"
        aria-label="Choose chart type"
        className="charts-hub__box--19"
      >
        {(
          [
            {
              id: 'bar' as const,
              title: 'Bar Chart',
              subtitle: 'Class Performance Overview',
              Icon: BarChart3,
              activeRing: 'rs-border-emerald-500 rs-bg-emerald-50-70 rs-shadow-sm',
              iconBg: 'rs-bg-emerald-600 rs-text-white',
              inactiveIcon: 'rs-bg-emerald-50 rs-text-emerald-700',
            },
            {
              id: 'pie' as const,
              title: 'Pie / Donut Chart',
              subtitle: 'Class Grade Distribution',
              Icon: PieChartIcon,
              activeRing: 'rs-border-blue-500 rs-bg-blue-50-70 rs-shadow-sm',
              iconBg: 'rs-bg-blue-600 rs-text-white',
              inactiveIcon: 'rs-bg-blue-50 rs-text-blue-700',
            },
            {
              id: 'line' as const,
              title: 'Line Chart',
              subtitle: 'Student Progress Trend',
              Icon: TrendingUp,
              activeRing: 'rs-border-indigo-500 rs-bg-indigo-50-70 rs-shadow-sm',
              iconBg: 'rs-bg-indigo-600 rs-text-white',
              inactiveIcon: 'rs-bg-indigo-50 rs-text-indigo-700',
            },
          ] as const
        ).map(({ id, title, subtitle, Icon, activeRing, iconBg, inactiveIcon }) => {
          const isActive = activeChart === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveChart(id)}
              className={`rs-flex rs-items-center rs-gap-3_5 rs-p-4 rs-rounded-2xl rs-border rs-text-left rs-transition-all rs-cursor-pointer ${
                isActive
                  ? activeRing
                  : 'rs-border-slate-200 rs-bg-white rs-h-border-slate-300 rs-h-bg-slate-50-70'
              }`}
            >
              <div
                className={`rs-w-11 rs-h-11 rs-rounded-xl rs-flex rs-items-center rs-justify-center rs-shrink-0 rs-transition-colors ${
                  isActive ? iconBg : inactiveIcon
                }`}
              >
                <Icon className="charts-hub__icon--2" aria-hidden="true" />
              </div>
              <div className="charts-hub__box--20">
                <div className="charts-hub__box--21">{title}</div>
                <div className="charts-hub__box--22">{subtitle}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Empty State if no data */}
      {classes.length === 0 || scopeStats.total === 0 ? (
        <div className="charts-hub__box--23">
          <BarChart3 className="charts-hub__icon--3" aria-hidden="true" />
          <h2 className="charts-hub__heading">
            No Student Results Available for {scopeTitle}
          </h2>
          <p className="charts-hub__text--2">
            Add student results in Method 1, Method 2, or Method 3 — or choose another class above — to view live interactive charts.
          </p>
        </div>
      ) : (
        <ErrorBoundary
          variant="section"
          sectionTitle="Interactive Chart View"
          resetKeys={[activeChart, selectedClassId, roundFilter]}
        >
          {/* ─── VIEW 1: BAR CHART ─── */}
          {activeChart === 'bar' && (
            <section className="charts-hub__section">
              <div className="charts-hub__box--24">
                <div>
                  <h2 className="charts-hub__heading--2">
                    Class Performance Overview
                  </h2>
                  <p className="charts-hub__text--3">
                    {scopeTitle} - {termSubtitle}
                  </p>
                </div>

                <div className="charts-hub__box--25">
                  <div className="charts-hub__box--26">
                    {!selectedClass && (
                      <button
                        type="button"
                        onClick={() => setBarMode('classes')}
                        className={`rs-px-2_5 rs-py-1_5 rs-text-xs rs-font-semibold rs-rounded-lg rs-transition-colors rs-cursor-pointer ${
                          barMode === 'classes'
                            ? 'rs-bg-white rs-text-slate-900 rs-shadow-xs'
                            : 'rs-text-slate-600 rs-h-text-slate-900'
                        }`}
                      >
                        Classes
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setBarMode('students')}
                      className={`rs-inline-flex rs-items-center rs-gap-1 rs-px-2_5 rs-py-1_5 rs-text-xs rs-font-semibold rs-rounded-lg rs-transition-colors rs-cursor-pointer ${
                        barMode === 'students'
                          ? 'rs-bg-white rs-text-slate-900 rs-shadow-xs'
                          : 'rs-text-slate-600 rs-h-text-slate-900'
                      }`}
                    >
                      <Users className="charts-hub__icon--4" aria-hidden="true" />
                      Students
                    </button>
                    <button
                      type="button"
                      onClick={() => setBarMode('subjects')}
                      className={`rs-inline-flex rs-items-center rs-gap-1 rs-px-2_5 rs-py-1_5 rs-text-xs rs-font-semibold rs-rounded-lg rs-transition-colors rs-cursor-pointer ${
                        barMode === 'subjects'
                          ? 'rs-bg-white rs-text-slate-900 rs-shadow-xs'
                          : 'rs-text-slate-600 rs-h-text-slate-900'
                      }`}
                    >
                      <BookOpen className="charts-hub__icon--4" aria-hidden="true" />
                      Subjects
                    </button>
                  </div>

                  <select
                    aria-label="Sort bars by"
                    value={barSort}
                    onChange={(e) => setBarSort(e.target.value as BarSort)}
                    className="charts-hub__select--2"
                  >
                    <option value="marks_desc">Sort by: Marks ↓</option>
                    <option value="marks_asc">Sort by: Marks ↑</option>
                    <option value="roll">Sort by: Roll No</option>
                    <option value="name">Sort by: Name</option>
                  </select>
                </div>
              </div>

              {/* 3 Compact KPI Chips */}
              <div className="charts-hub__box--27">
                <span className="charts-hub__label--9">
                  <BarChart3 className="charts-hub__icon--5" aria-hidden="true" />
                  Average: <strong className="charts-hub__strong">{scopeStats.avgPct.toFixed(1)}%</strong>
                </span>
                <span className="charts-hub__label--9">
                  <TrendingUp className="charts-hub__icon--6" aria-hidden="true" />
                  Passed:{' '}
                  <strong className="charts-hub__strong">
                    {scopeStats.passedCount}/{scopeStats.total} ({Math.round(scopeStats.passRate)}%)
                  </strong>
                </span>
                {scopeStats.topPerformer && (
                  <span className="charts-hub__label--9">
                    <Award className="charts-hub__icon--6" aria-hidden="true" />
                    Top Performer:{' '}
                    <strong className="charts-hub__strong">
                      {truncate(scopeStats.topPerformer.computed.student.name, 16)} (
                      {Math.round(scopeStats.topPerformer.computed.percentage)}%)
                    </strong>
                  </span>
                )}
              </div>

              {/* Bar Chart Canvas */}
              <div className="charts-hub__box--28">
                {shouldScrollBars && barChartWidth ? (
                  <BarChart
                    width={barChartWidth}
                    height={340}
                    data={barData}
                    margin={{ top: 14, right: 18, left: 0, bottom: 50 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="shortLabel"
                      interval={0}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                      tick={<CustomBarTick dataMap={barDataMap} />}
                      height={56}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tickFormatter={(v: number) => `${v}%`}
                      tick={{ fontSize: 12, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                      width={48}
                    />
                    <Tooltip cursor={{ fill: '#f1f5f9' }} content={<DarkBarTooltip />} />
                    <Bar dataKey="percentage" radius={[8, 8, 0, 0]} maxBarSize={68}>
                      {barData.map((entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                ) : (
                  <ResponsiveContainer width="100%" height={340}>
                    <BarChart
                      data={barData}
                      margin={{ top: 14, right: 18, left: 0, bottom: 50 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="shortLabel"
                        interval={0}
                        axisLine={{ stroke: '#cbd5e1' }}
                        tickLine={false}
                        tick={<CustomBarTick dataMap={barDataMap} />}
                        height={56}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tickFormatter={(v: number) => `${v}%`}
                        tick={{ fontSize: 12, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        width={48}
                      />
                      <Tooltip cursor={{ fill: '#f1f5f9' }} content={<DarkBarTooltip />} />
                      <Bar dataKey="percentage" radius={[8, 8, 0, 0]} maxBarSize={74}>
                        {barData.map((entry) => (
                          <Cell key={entry.key} fill={entry.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>

              <div className="charts-hub__box--29">
                <div className="charts-hub__box--30">
                  <span className="charts-hub__label--10">
                    <span className="charts-hub__label--11" /> 80%+ (Top)
                  </span>
                  <span className="charts-hub__label--10">
                    <span className="charts-hub__label--12" /> Pass (&lt;80%)
                  </span>
                  <span className="charts-hub__label--10">
                    <span className="charts-hub__label--13" /> {failStatusText}
                  </span>
                  <span className="charts-hub__label--10">
                    <span className="charts-hub__label--14" /> Absent
                  </span>
                </div>
                {shouldScrollBars && (
                  <span className="charts-hub__label--15">Scroll horizontally to view all bars</span>
                )}
              </div>
            </section>
          )}

          {/* ─── VIEW 2: PIE / DONUT CHART ─── */}
          {activeChart === 'pie' && (
            <section className="charts-hub__section">
              <div className="charts-hub__box--31">
                <div>
                  <h2 className="charts-hub__heading--2">
                    Class Grade Distribution
                  </h2>
                  <p className="charts-hub__text--3">
                    {scopeTitle} - {termSubtitle}
                  </p>
                </div>
                <span className="charts-hub__label--16">
                  Scope: {scopeTitle}
                </span>
              </div>

              <div className="charts-hub__box--32">
                {/* Donut Chart with Centered Total */}
                <div className="charts-hub__box--33">
                  <ResponsiveContainer width="100%" height={300}>
                    <PieChart>
                      <Pie
                        data={gradeSlices}
                        dataKey="count"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={82}
                        outerRadius={122}
                        paddingAngle={3}
                        cornerRadius={6}
                        stroke="none"
                      >
                        {gradeSlices.map((slice) => (
                          <Cell key={slice.name} fill={slice.color} />
                        ))}
                      </Pie>
                      <Tooltip content={<DarkPieTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="charts-hub__box--34">
                    <span className="charts-hub__label--17">
                      {scopeStats.total}
                    </span>
                    <span className="charts-hub__label--18">
                      Total Students
                    </span>
                  </div>
                </div>

                <div className="charts-hub__box--35">
                  {gradeSlices.map((slice) => (
                    <div
                      key={slice.name}
                      className="charts-hub__box--36"
                    >
                      <div className="charts-hub__box--37">
                        <span
                          className="charts-hub__label--19"
                          style={{ backgroundColor: slice.color }}
                        />
                        <span className="charts-hub__label--20">
                          {slice.name} •{' '}
                          <span className="charts-hub__label--21">
                            {slice.count} {slice.count === 1 ? 'Student' : 'Students'}
                          </span>
                        </span>
                      </div>
                      <span className="charts-hub__label--22">
                        ({Math.round(slice.percentage)}%)
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="charts-hub__box--38">
                <span>
                  Pass Rate: <strong className="charts-hub__strong">{Math.round(scopeStats.passRate)}%</strong>
                </span>
                <span className="charts-hub__label--23">|</span>
                <span>
                  Median Grade: <strong className="charts-hub__strong">{scopeStats.medianGrade}</strong>
                </span>
                <span className="charts-hub__label--23">|</span>
                <span>
                  Needs Attention:{' '}
                  <strong className="charts-hub__strong--2">
                    {scopeStats.failedCount + scopeStats.absentCount}{' '}
                    {scopeStats.failedCount + scopeStats.absentCount === 1 ? 'Student' : 'Students'} (
                    {scopeStats.total > 0
                      ? Math.round(
                          ((scopeStats.failedCount + scopeStats.absentCount) / scopeStats.total) * 100
                        )
                      : 0}
                    %)
                  </strong>
                </span>
              </div>
            </section>
          )}

          {/* ─── VIEW 3: LINE / AREA PROGRESS TREND CHART ─── */}
          {activeChart === 'line' && (
            <section className="charts-hub__section">
              <div className="charts-hub__box--39">
                <div>
                  <h2 className="charts-hub__heading--2">
                    Student Progress Trend
                  </h2>
                  <p className="charts-hub__text--3">{trendData.subtitle}</p>
                </div>

                <div className="charts-hub__box--25">
                  {selectedClass && classHasMultipleRounds && (
                    <div className="charts-hub__box--26">
                      <button
                        type="button"
                        onClick={() => setTrendMode('terms')}
                        className={`rs-px-2_5 rs-py-1_5 rs-text-xs rs-font-semibold rs-rounded-lg rs-transition-colors rs-cursor-pointer ${
                          trendMode === 'terms'
                            ? 'rs-bg-white rs-text-slate-900 rs-shadow-xs'
                            : 'rs-text-slate-600 rs-h-text-slate-900'
                        }`}
                      >
                        By Terms
                      </button>
                      <button
                        type="button"
                        onClick={() => setTrendMode('subjects')}
                        className={`rs-px-2_5 rs-py-1_5 rs-text-xs rs-font-semibold rs-rounded-lg rs-transition-colors rs-cursor-pointer ${
                          trendMode === 'subjects'
                            ? 'rs-bg-white rs-text-slate-900 rs-shadow-xs'
                            : 'rs-text-slate-600 rs-h-text-slate-900'
                        }`}
                      >
                        By Subjects
                      </button>
                    </div>
                  )}

                  {selectedClass && classStudentsList.length > 0 && (
                    <select
                      aria-label="Choose student to compare with class average"
                      value={compareStudentId}
                      onChange={(e) => setCompareStudentId(e.target.value)}
                      className="charts-hub__select--3"
                    >
                      <option value="top">Compare: Top Performer vs Class Avg</option>
                      <option value="none">Show Class Average Only</option>
                      {classStudentsList
                        .slice()
                        .sort((a, b) =>
                          String(a.student.rollNo || '').localeCompare(
                            String(b.student.rollNo || ''),
                            undefined,
                            { numeric: true }
                          )
                        )
                        .map((row) => (
                          <option key={row.student.id} value={row.student.id}>
                            Compare: {row.student.name} (#{row.student.rollNo})
                          </option>
                        ))}
                    </select>
                  )}
                </div>
              </div>

              {/* Inline Legend & Improvement Pill */}
              <div className="charts-hub__box--40">
                {trendData.showStudentLine && (
                  <span className="charts-hub__label--24">
                    <span className="charts-hub__label--25">
                      <span className="charts-hub__label--26" />
                      <span className="charts-hub__label--27" />
                      <span className="charts-hub__label--26" />
                    </span>
                    {compareLabel}
                  </span>
                )}
                <span className="charts-hub__label--24">
                  <span className="charts-hub__label--25">
                    <span className="charts-hub__label--28" />
                    <span className="charts-hub__label--29" />
                    <span className="charts-hub__label--28" />
                  </span>
                  Class Average
                </span>

                {trendData.points.length >= 2 && (
                  <span className="charts-hub__label--30">
                    {effectiveTrendMode === 'terms' && classHasMultipleRounds ? (
                      <>
                        Improvement:{' '}
                        {trendData.showStudentLine && (
                          <>
                            <strong
                              className={`rs-ml-1 ${
                                trendData.studentImprovement >= 0 ? 'rs-text-emerald-700' : 'rs-text-rose-700'
                              }`}
                            >
                              {trendData.studentImprovement >= 0 ? '+' : ''}
                              {trendData.studentImprovement}%
                            </strong>{' '}
                            ({truncate(compareLabel, 14)}) |{' '}
                          </>
                        )}
                        <strong
                          className={`rs-ml-1 ${
                            trendData.classImprovement >= 0 ? 'rs-text-blue-700' : 'rs-text-rose-700'
                          }`}
                        >
                          {trendData.classImprovement >= 0 ? '+' : ''}
                          {trendData.classImprovement}%
                        </strong>{' '}
                        (Class Avg)
                      </>
                    ) : trendData.showStudentLine ? (
                      <>
                        Avg Gap vs Class:{' '}
                        <strong
                          className={`rs-ml-1 ${
                            trendData.studentImprovement >= 0 ? 'rs-text-emerald-700' : 'rs-text-rose-700'
                          }`}
                        >
                          {trendData.studentImprovement >= 0 ? '+' : ''}
                          {trendData.studentImprovement}%
                        </strong>
                      </>
                    ) : (
                      <>
                        Overall Average:{' '}
                        <strong className="charts-hub__strong--3">{scopeStats.avgPct.toFixed(1)}%</strong>
                      </>
                    )}
                  </span>
                )}
              </div>

              {trendData.points.length === 0 ? (
                <div className="charts-hub__box--41">
                  No trend data available for the current selection.
                </div>
              ) : (
                <div className="charts-hub__box--42">
                  <ResponsiveContainer width="100%" height={330}>
                    <AreaChart
                      data={trendData.points}
                      margin={{ top: 16, right: 24, left: 0, bottom: 18 }}
                    >
                      <defs>
                        <linearGradient id="trendGreenFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#12b76a" stopOpacity={0.22} />
                          <stop offset="95%" stopColor="#12b76a" stopOpacity={0.01} />
                        </linearGradient>
                        <linearGradient id="trendBlueFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#2f6fed" stopOpacity={0.18} />
                          <stop offset="95%" stopColor="#2f6fed" stopOpacity={0.01} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 12, fill: '#475569', fontWeight: 500 }}
                        axisLine={{ stroke: '#cbd5e1' }}
                        tickLine={false}
                        dy={8}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tickFormatter={(v: number) => `${v}%`}
                        tick={{ fontSize: 12, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        width={48}
                      />
                      <Tooltip
                        cursor={{ stroke: '#94a3b8', strokeDasharray: '4 4', strokeWidth: 1.5 }}
                        content={
                          <DarkTrendTooltip
                            compareLabel={compareLabel}
                            showCompare={trendData.showStudentLine}
                          />
                        }
                      />
                      <Area
                        type="monotone"
                        dataKey="classAvgPct"
                        stroke={COLOR_BLUE}
                        strokeWidth={3}
                        fill="url(#trendBlueFill)"
                        dot={{ r: 5, fill: COLOR_BLUE, stroke: '#ffffff', strokeWidth: 2 }}
                        activeDot={{ r: 7, fill: COLOR_BLUE, stroke: '#ffffff', strokeWidth: 2.5 }}
                      />
                      {trendData.showStudentLine && (
                        <Area
                          type="monotone"
                          dataKey="studentPct"
                          stroke={COLOR_GREEN}
                          strokeWidth={3}
                          fill="url(#trendGreenFill)"
                          dot={{ r: 5, fill: COLOR_GREEN, stroke: '#ffffff', strokeWidth: 2 }}
                          activeDot={{ r: 7, fill: COLOR_GREEN, stroke: '#ffffff', strokeWidth: 2.5 }}
                        />
                      )}
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}

              {!selectedClass && (
                <p className="charts-hub__text--4">
                  Tip: Select any specific <strong>Class</strong> at the top to compare an individual student against the class average.
                </p>
              )}
            </section>
          )}
        </ErrorBoundary>
      )}
    </div>
  );
}
