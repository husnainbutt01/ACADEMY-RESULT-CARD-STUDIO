import { BarChart3, BookOpen, ChevronDown, ChevronUp, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SchoolClass, SchoolConfig, StudentRecord } from '../types/school';
import { computeClassResults, getClassRounds, getFailStatusLabel } from '../utils/calculations';

interface PerformanceBarChartProps {
  schoolConfig: SchoolConfig;
  classes: SchoolClass[];
  studentsByClass: Record<string, StudentRecord[]>;
  classFilter: string;
  statusFilter: 'all' | 'PASS' | 'FAIL' | 'ABSENT';
  search: string;
}

type ChartView = 'students' | 'subjects';
type StudentMetric = 'percentage' | 'marks';

interface StudentBarDatum {
  key: string;
  shortLabel: string;
  studentName: string;
  rollNo: string;
  classLabel: string;
  totalObtained: number;
  totalMax: number;
  percentage: number;
  grade: string;
  statusLabel: 'PASS' | 'FAIL' | 'ABSENT';
  displayStatusLabel: string;
  value: number;
  color: string;
}

interface SubjectBarDatum {
  subjectName: string;
  shortLabel: string;
  averagePct: number;
  evaluatedCount: number;
  passedCount: number;
  passRatePct: number;
  highestPct: number;
  lowestPct: number;
  color: string;
}

interface TooltipPayloadEntry<T> {
  payload?: T;
}

interface CustomTooltipProps<T> {
  active?: boolean;
  payload?: TooltipPayloadEntry<T>[];
}

const COLOR_GREEN = '#16a34a';
const COLOR_BLUE = '#2563eb';
const COLOR_RED = '#dc2626';
const COLOR_AMBER = '#f59e0b';

function getStudentBarColor(statusLabel: 'PASS' | 'FAIL' | 'ABSENT', percentage: number): string {
  if (statusLabel === 'ABSENT') return COLOR_AMBER;
  if (statusLabel === 'FAIL') return COLOR_RED;
  if (percentage >= 80) return COLOR_GREEN;
  return COLOR_BLUE;
}

function getSubjectBarColor(averagePct: number, passingPct: number): string {
  if (averagePct >= 75) return COLOR_GREEN;
  if (averagePct >= 50) return COLOR_BLUE;
  if (averagePct >= passingPct) return COLOR_AMBER;
  return COLOR_RED;
}

function truncateLabel(text: string, maxLen: number): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 1))}…`;
}

function StudentTooltip({ active, payload }: CustomTooltipProps<StudentBarDatum>) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  const badgeTone =
    item.statusLabel === 'ABSENT'
      ? 'bg-amber-100 text-amber-800 border-amber-200'
      : item.statusLabel === 'FAIL'
        ? 'bg-rose-100 text-rose-800 border-rose-200'
        : item.percentage >= 80
          ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
          : 'bg-blue-100 text-blue-800 border-blue-200';

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-lg p-3 text-xs min-w-[200px]">
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2 mb-2">
        <div className="min-w-0">
          <div className="font-bold text-slate-900 truncate">{item.studentName}</div>
          <div className="text-[11px] text-slate-500 font-medium">
            Roll #{item.rollNo} · {item.classLabel}
          </div>
        </div>
        <span className={`shrink-0 px-2 py-0.5 rounded-md border text-[10px] font-bold ${badgeTone}`}>
          {item.displayStatusLabel}
        </span>
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500">Marks</span>
          <span className="font-bold text-slate-900 tabular-nums">
            {item.totalObtained} / {item.totalMax}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500">Percentage</span>
          <span className="font-bold text-slate-900 tabular-nums">{item.percentage.toFixed(1)}%</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500">Grade</span>
          <span className="font-bold text-slate-900">{item.grade}</span>
        </div>
      </div>
    </div>
  );
}

function SubjectTooltip({ active, payload }: CustomTooltipProps<SubjectBarDatum>) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-lg p-3 text-xs min-w-[200px]">
      <div className="font-bold text-slate-900 border-b border-slate-100 pb-1.5 mb-2">
        {item.subjectName}
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500">Class Average</span>
          <span className="font-bold text-slate-900 tabular-nums">{item.averagePct.toFixed(1)}%</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500">Pass Rate</span>
          <span className="font-bold text-emerald-700 tabular-nums">
            {item.passRatePct.toFixed(1)}% ({item.passedCount}/{item.evaluatedCount})
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500">Highest / Lowest</span>
          <span className="font-semibold text-slate-700 tabular-nums">
            {item.highestPct.toFixed(1)}% / {item.lowestPct.toFixed(1)}%
          </span>
        </div>
      </div>
    </div>
  );
}

export function PerformanceBarChart({
  schoolConfig,
  classes,
  studentsByClass,
  classFilter,
  statusFilter,
  search,
}: PerformanceBarChartProps) {
  const [chartView, setChartView] = useState<ChartView>('students');
  const [studentMetric, setStudentMetric] = useState<StudentMetric>('percentage');
  const [roundFilter, setRoundFilter] = useState<string>('combined');
  const [collapsed, setCollapsed] = useState(false);

  const selectedClass = useMemo(
    () => (classFilter === 'all' ? null : classes.find((c) => c.id === classFilter) || null),
    [classFilter, classes]
  );

  const roundOptions = useMemo(() => {
    if (selectedClass) {
      return getClassRounds(selectedClass);
    }
    const seen = new Map<string, { id: string; label: string; month?: string }>();
    classes.forEach((cls) => {
      getClassRounds(cls).forEach((round) => {
        if (!seen.has(round.id)) {
          seen.set(round.id, round);
        }
      });
    });
    return Array.from(seen.values());
  }, [classes, selectedClass]);

  useEffect(() => {
    if (roundFilter !== 'combined' && !roundOptions.some((r) => r.id === roundFilter)) {
      setRoundFilter('combined');
    }
  }, [roundFilter, roundOptions]);

  const gradingRules = useMemo(
    () => ({
      failStatusLabel: schoolConfig.failStatusLabel,
      failGradeLabel: schoolConfig.failGradeLabel,
      gradingScale: schoolConfig.gradingScale,
    }),
    [schoolConfig.failGradeLabel, schoolConfig.failStatusLabel, schoolConfig.gradingScale]
  );

  const failStatusLabel = useMemo(
    () => getFailStatusLabel(schoolConfig.failStatusLabel),
    [schoolConfig.failStatusLabel]
  );

  const activePassingPct = selectedClass?.passingPercentage || schoolConfig.passingPercentage || 33;

  const { studentData, subjectData, totalEvaluatedStudents, maxScoreValue } = useMemo(() => {
    const query = search.trim().toLowerCase();
    const targetClasses = selectedClass ? [selectedClass] : classes;
    const students: StudentBarDatum[] = [];
    const subjectBuckets = new Map<
      string,
      {
        subjectName: string;
        pctSum: number;
        evaluatedCount: number;
        passedCount: number;
        highestPct: number;
        lowestPct: number;
      }
    >();

    let highestMaxMarks = 0;

    targetClasses.forEach((schoolClass) => {
      const list = studentsByClass[schoolClass.id] || [];
      if (list.length === 0) return;

      const specificRoundId = roundFilter === 'combined' ? undefined : roundFilter;
      const computedList = computeClassResults(
        schoolClass,
        list,
        schoolConfig.passingPercentage,
        specificRoundId,
        gradingRules
      );

      const classLabel = schoolClass.section
        ? `${schoolClass.name} (${schoolClass.section})`
        : schoolClass.name;

      computedList.forEach((computed) => {
        if (statusFilter !== 'all' && computed.statusLabel !== statusFilter) return;

        const safeName = String(computed?.student?.name || 'Unnamed Student');
        const safeRoll = String(computed?.student?.rollNo || 'N/A');
        const safeClassName = String(schoolClass?.name || 'Class');
        const safeSection = String(schoolClass?.section || '');

        if (query) {
          const matchesSearch =
            safeName.toLowerCase().includes(query) ||
            safeRoll.toLowerCase().includes(query) ||
            safeClassName.toLowerCase().includes(query) ||
            safeSection.toLowerCase().includes(query);
          if (!matchesSearch) return;
        }

        const firstName = safeName.trim().split(/\s+/)[0] || safeRoll;
        const shortLabel = truncateLabel(
          `${safeRoll} ${firstName}`,
          classFilter === 'all' ? 12 : 14
        );

        const safeTotalMax = Number.isFinite(computed?.totalMax) ? computed.totalMax : 0;
        const safeTotalObt = Number.isFinite(computed?.totalObtained) ? computed.totalObtained : 0;
        const safePct = Number.isFinite(computed?.percentage) ? computed.percentage : 0;

        if (safeTotalMax > highestMaxMarks) {
          highestMaxMarks = safeTotalMax;
        }

        students.push({
          key: `${schoolClass.id}:${computed?.student?.id || safeRoll}`,
          shortLabel,
          studentName: safeName,
          rollNo: safeRoll,
          classLabel,
          totalObtained: safeTotalObt,
          totalMax: safeTotalMax,
          percentage: safePct,
          grade: computed?.grade || 'N/A',
          statusLabel: computed?.statusLabel || 'FAIL',
          displayStatusLabel: computed?.displayStatusLabel || computed?.statusLabel || 'FAIL',
          value: studentMetric === 'marks' ? safeTotalObt : safePct,
          color: getStudentBarColor(computed?.statusLabel || 'FAIL', safePct),
        });

        computed.subjectDetails.forEach((detail) => {
          if (detail.maxMarks <= 0) return;
          const bucketKey = detail.subjectName.trim().toLowerCase();
          if (!bucketKey) return;

          const pct = detail.isAbsent ? 0 : detail.percentage;
          const existing = subjectBuckets.get(bucketKey);

          if (existing) {
            existing.pctSum += pct;
            existing.evaluatedCount += 1;
            if (detail.passed) existing.passedCount += 1;
            if (pct > existing.highestPct) existing.highestPct = pct;
            if (pct < existing.lowestPct) existing.lowestPct = pct;
          } else {
            subjectBuckets.set(bucketKey, {
              subjectName: detail.subjectName.trim(),
              pctSum: pct,
              evaluatedCount: 1,
              passedCount: detail.passed ? 1 : 0,
              highestPct: pct,
              lowestPct: pct,
            });
          }
        });
      });
    });

    students.sort((a, b) => {
      if (classFilter === 'all' && a.classLabel !== b.classLabel) {
        return a.classLabel.localeCompare(b.classLabel, undefined, { numeric: true });
      }
      return a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true });
    });

    const subjects: SubjectBarDatum[] = Array.from(subjectBuckets.values())
      .map((bucket) => {
        const avg = bucket.evaluatedCount > 0 ? bucket.pctSum / bucket.evaluatedCount : 0;
        const passRate = bucket.evaluatedCount > 0 ? (bucket.passedCount / bucket.evaluatedCount) * 100 : 0;
        return {
          subjectName: bucket.subjectName,
          shortLabel: truncateLabel(bucket.subjectName, 14),
          averagePct: Number(avg.toFixed(1)),
          evaluatedCount: bucket.evaluatedCount,
          passedCount: bucket.passedCount,
          passRatePct: Number(passRate.toFixed(1)),
          highestPct: Number(bucket.highestPct.toFixed(1)),
          lowestPct: Number(bucket.lowestPct.toFixed(1)),
          color: getSubjectBarColor(avg, activePassingPct),
        };
      })
      .sort((a, b) => b.averagePct - a.averagePct);

    return {
      studentData: students,
      subjectData: subjects,
      totalEvaluatedStudents: students.length,
      maxScoreValue: Math.max(10, Math.ceil(highestMaxMarks / 10) * 10),
    };
  }, [
    activePassingPct,
    classFilter,
    classes,
    gradingRules,
    roundFilter,
    schoolConfig.passingPercentage,
    search,
    selectedClass,
    statusFilter,
    studentMetric,
    studentsByClass,
  ]);

  const activeRoundLabel = useMemo(() => {
    if (roundFilter === 'combined') {
      return roundOptions.length > 1 ? 'All Rounds Combined' : roundOptions[0]?.label || 'Overall Result';
    }
    const found = roundOptions.find((r) => r.id === roundFilter);
    return found ? `${found.label}${found.month ? ` (${found.month})` : ''}` : 'Overall Result';
  }, [roundFilter, roundOptions]);

  const activeScopeLabel = selectedClass
    ? `Class ${selectedClass.name}${selectedClass.section ? ` (${selectedClass.section})` : ''}`
    : 'All Classes';

  const currentBarCount = chartView === 'students' ? studentData.length : subjectData.length;
  const shouldScrollHorizontally =
    (chartView === 'students' && studentData.length > 14) ||
    (chartView === 'subjects' && subjectData.length > 10);
  const fixedChartWidth = shouldScrollHorizontally
    ? Math.max(760, currentBarCount * (chartView === 'students' ? 54 : 84))
    : undefined;

  return (
    <section
      aria-label="Class Performance Overview"
      className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center shrink-0">
            <BarChart3 className="w-4.5 h-4.5 text-[#3d5af1]" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              Class Performance Overview
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {activeScopeLabel} · {activeRoundLabel} · {totalEvaluatedStudents}{' '}
              {totalEvaluatedStudents === 1 ? 'student' : 'students'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Exam / Round Filter */}
          {roundOptions.length > 1 && (
            <select
              aria-label="Filter chart by exam or test round"
              value={roundFilter}
              onChange={(e) => setRoundFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-[#3d5af1]"
            >
              <option value="combined">All Rounds (Combined)</option>
              {roundOptions.map((round) => (
                <option key={round.id} value={round.id}>
                  {round.label}
                  {round.month ? ` (${round.month})` : ''}
                </option>
              ))}
            </select>
          )}

          {/* Metric toggle for student view */}
          {!collapsed && chartView === 'students' && (
            <div
              role="group"
              aria-label="Select student comparison metric"
              className="inline-flex bg-slate-100 border border-slate-200 rounded-lg p-0.5"
            >
              <button
                type="button"
                onClick={() => setStudentMetric('percentage')}
                aria-pressed={studentMetric === 'percentage'}
                className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-colors cursor-pointer ${
                  studentMetric === 'percentage'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                %
              </button>
              <button
                type="button"
                onClick={() => setStudentMetric('marks')}
                aria-pressed={studentMetric === 'marks'}
                className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-colors cursor-pointer ${
                  studentMetric === 'marks'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Marks
              </button>
            </div>
          )}

          {/* View Switcher */}
          {!collapsed && (
            <div
              role="group"
              aria-label="Switch bar chart view"
              className="inline-flex bg-slate-100 border border-slate-200 rounded-lg p-0.5"
            >
              <button
                type="button"
                onClick={() => setChartView('students')}
                aria-pressed={chartView === 'students'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  chartView === 'students'
                    ? 'bg-[#3d5af1] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                Student Marks
              </button>
              <button
                type="button"
                onClick={() => setChartView('subjects')}
                aria-pressed={chartView === 'subjects'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  chartView === 'subjects'
                    ? 'bg-[#3d5af1] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                Subject Averages
              </button>
            </div>
          )}

          {/* Collapse Button */}
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-expanded={!collapsed}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
          >
            {collapsed ? (
              <>
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                Show Chart
              </>
            ) : (
              <>
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                Hide Chart
              </>
            )}
          </button>
        </div>
      </div>

      {/* Body */}
      {!collapsed && (
        <div className="p-4 sm:p-5">
          {currentBarCount === 0 ? (
            <div className="py-12 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50/60">
              <BarChart3 className="w-8 h-8 text-slate-300 mx-auto mb-2" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-700">No chart data matches current filters</p>
              <p className="text-xs text-slate-500 mt-1">
                Try selecting a different class or clearing the search/status filter.
              </p>
            </div>
          ) : (
            <>
              <div className="w-full overflow-x-auto pb-2">
                {chartView === 'students' ? (
                  shouldScrollHorizontally && fixedChartWidth ? (
                    <BarChart
                      width={fixedChartWidth}
                      height={310}
                      data={studentData}
                      margin={{ top: 12, right: 16, left: 0, bottom: 38 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="shortLabel"
                        tick={{ fontSize: 11, fill: '#475569' }}
                        tickLine={false}
                        axisLine={{ stroke: '#cbd5e1' }}
                        interval={0}
                        angle={-28}
                        textAnchor="end"
                        height={52}
                      />
                      <YAxis
                        domain={[0, studentMetric === 'percentage' ? 100 : maxScoreValue]}
                        tickFormatter={(val: number) =>
                          studentMetric === 'percentage' ? `${val}%` : `${val}`
                        }
                        tick={{ fontSize: 11, fill: '#475569' }}
                        tickLine={false}
                        axisLine={false}
                        width={46}
                      />
                      <Tooltip
                        cursor={{ fill: '#f1f5f9' }}
                        content={<StudentTooltip />}
                      />
                      <Bar
                        dataKey="value"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={38}
                      >
                        {studentData.map((entry) => (
                          <Cell key={entry.key} fill={entry.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  ) : (
                    <ResponsiveContainer width="100%" height={310}>
                      <BarChart
                        data={studentData}
                        margin={{ top: 12, right: 16, left: 0, bottom: 38 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis
                          dataKey="shortLabel"
                          tick={{ fontSize: 11, fill: '#475569' }}
                          tickLine={false}
                          axisLine={{ stroke: '#cbd5e1' }}
                          interval={0}
                          angle={studentData.length > 7 ? -22 : 0}
                          textAnchor={studentData.length > 7 ? 'end' : 'middle'}
                          height={52}
                        />
                        <YAxis
                          domain={[0, studentMetric === 'percentage' ? 100 : maxScoreValue]}
                          tickFormatter={(val: number) =>
                            studentMetric === 'percentage' ? `${val}%` : `${val}`
                          }
                          tick={{ fontSize: 11, fill: '#475569' }}
                          tickLine={false}
                          axisLine={false}
                          width={46}
                        />
                        <Tooltip
                          cursor={{ fill: '#f1f5f9' }}
                          content={<StudentTooltip />}
                        />
                        <Bar
                          dataKey="value"
                          radius={[6, 6, 0, 0]}
                          maxBarSize={48}
                        >
                          {studentData.map((entry) => (
                            <Cell key={entry.key} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  )
                ) : shouldScrollHorizontally && fixedChartWidth ? (
                  <BarChart
                    width={fixedChartWidth}
                    height={310}
                    data={subjectData}
                    margin={{ top: 12, right: 16, left: 0, bottom: 38 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="shortLabel"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      tickLine={false}
                      axisLine={{ stroke: '#cbd5e1' }}
                      interval={0}
                      angle={-24}
                      textAnchor="end"
                      height={52}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tickFormatter={(val: number) => `${val}%`}
                      tick={{ fontSize: 11, fill: '#475569' }}
                      tickLine={false}
                      axisLine={false}
                      width={46}
                    />
                    <Tooltip
                      cursor={{ fill: '#f1f5f9' }}
                      content={<SubjectTooltip />}
                    />
                    <Bar dataKey="averagePct" radius={[6, 6, 0, 0]} maxBarSize={52}>
                      {subjectData.map((entry) => (
                        <Cell key={entry.subjectName} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                ) : (
                  <ResponsiveContainer width="100%" height={310}>
                    <BarChart
                      data={subjectData}
                      margin={{ top: 12, right: 16, left: 0, bottom: 38 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="shortLabel"
                        tick={{ fontSize: 11, fill: '#475569' }}
                        tickLine={false}
                        axisLine={{ stroke: '#cbd5e1' }}
                        interval={0}
                        angle={subjectData.length > 6 ? -20 : 0}
                        textAnchor={subjectData.length > 6 ? 'end' : 'middle'}
                        height={52}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tickFormatter={(val: number) => `${val}%`}
                        tick={{ fontSize: 11, fill: '#475569' }}
                        tickLine={false}
                        axisLine={false}
                        width={46}
                      />
                      <Tooltip
                        cursor={{ fill: '#f1f5f9' }}
                        content={<SubjectTooltip />}
                      />
                      <Bar dataKey="averagePct" radius={[6, 6, 0, 0]} maxBarSize={56}>
                        {subjectData.map((entry) => (
                          <Cell key={entry.subjectName} fill={entry.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>

              {/* Legend */}
              <div className="mt-2 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-slate-600">
                {chartView === 'students' ? (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" aria-hidden="true" />
                      Pass (80%+)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-blue-600" aria-hidden="true" />
                      Pass (&lt;80%)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-red-600" aria-hidden="true" />
                      {failStatusLabel}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" aria-hidden="true" />
                      Absent
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" aria-hidden="true" />
                      Strong (75%+)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-blue-600" aria-hidden="true" />
                      Good (50–74%)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" aria-hidden="true" />
                      Pass ({activePassingPct}–49%)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-red-600" aria-hidden="true" />
                      Below Pass (&lt;{activePassingPct}%)
                    </span>
                  </div>
                )}

                {shouldScrollHorizontally && (
                  <span className="text-slate-400">Scroll horizontally to view all bars</span>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
