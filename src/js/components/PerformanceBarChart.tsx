import { BarChart3, BookOpen, ChevronDown, ChevronUp, Users } from './Icons';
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
      ? 'rs-bg-amber-100 rs-text-amber-800 rs-border-amber-200'
      : item.statusLabel === 'FAIL'
        ? 'rs-bg-rose-100 rs-text-rose-800 rs-border-rose-200'
        : item.percentage >= 80
          ? 'rs-bg-emerald-100 rs-text-emerald-800 rs-border-emerald-200'
          : 'rs-bg-blue-100 rs-text-blue-800 rs-border-blue-200';

  return (
    <div className="perf-chart__box">
      <div className="perf-chart__box--2">
        <div className="perf-chart__box--3">
          <div className="perf-chart__box--4">{item.studentName}</div>
          <div className="perf-chart__box--5">
            Roll #{item.rollNo} · {item.classLabel}
          </div>
        </div>
        <span className={`rs-shrink-0 rs-px-2 rs-py-0_5 rs-rounded-md rs-border rs-text-10px rs-font-bold ${badgeTone}`}>
          {item.displayStatusLabel}
        </span>
      </div>
      <div className="perf-chart__box--6">
        <div className="perf-chart__box--7">
          <span className="perf-chart__label">Marks</span>
          <span className="perf-chart__label--2">
            {item.totalObtained} / {item.totalMax}
          </span>
        </div>
        <div className="perf-chart__box--7">
          <span className="perf-chart__label">Percentage</span>
          <span className="perf-chart__label--2">{item.percentage.toFixed(1)}%</span>
        </div>
        <div className="perf-chart__box--7">
          <span className="perf-chart__label">Grade</span>
          <span className="perf-chart__label--3">{item.grade}</span>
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
    <div className="perf-chart__box">
      <div className="perf-chart__box--8">
        {item.subjectName}
      </div>
      <div className="perf-chart__box--6">
        <div className="perf-chart__box--7">
          <span className="perf-chart__label">Class Average</span>
          <span className="perf-chart__label--2">{item.averagePct.toFixed(1)}%</span>
        </div>
        <div className="perf-chart__box--7">
          <span className="perf-chart__label">Pass Rate</span>
          <span className="perf-chart__label--4">
            {item.passRatePct.toFixed(1)}% ({item.passedCount}/{item.evaluatedCount})
          </span>
        </div>
        <div className="perf-chart__box--7">
          <span className="perf-chart__label">Highest / Lowest</span>
          <span className="perf-chart__label--5">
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
      className="perf-chart__section"
    >
      {/* Header */}
      <div className="perf-chart__box--9">
        <div className="perf-chart__box--10">
          <div className="perf-chart__box--11">
            <BarChart3 className="perf-chart__icon" aria-hidden="true" />
          </div>
          <div>
            <h2 className="perf-chart__heading">
              Class Performance Overview
            </h2>
            <p className="perf-chart__text">
              {activeScopeLabel} · {activeRoundLabel} · {totalEvaluatedStudents}{' '}
              {totalEvaluatedStudents === 1 ? 'student' : 'students'}
            </p>
          </div>
        </div>

        <div className="perf-chart__box--12">
          {/* Exam / Round Filter */}
          {roundOptions.length > 1 && (
            <select
              aria-label="Filter chart by exam or test round"
              value={roundFilter}
              onChange={(e) => setRoundFilter(e.target.value)}
              className="perf-chart__select"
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
              className="perf-chart__box--13"
            >
              <button
                type="button"
                onClick={() => setStudentMetric('percentage')}
                aria-pressed={studentMetric === 'percentage'}
                className={`rs-px-2_5 rs-py-1 rs-text-11px rs-font-bold rs-rounded-md rs-transition-colors rs-cursor-pointer ${
                  studentMetric === 'percentage'
                    ? 'rs-bg-white rs-text-slate-900 rs-shadow-sm'
                    : 'rs-text-slate-600 rs-h-text-slate-900'
                }`}
              >
                %
              </button>
              <button
                type="button"
                onClick={() => setStudentMetric('marks')}
                aria-pressed={studentMetric === 'marks'}
                className={`rs-px-2_5 rs-py-1 rs-text-11px rs-font-bold rs-rounded-md rs-transition-colors rs-cursor-pointer ${
                  studentMetric === 'marks'
                    ? 'rs-bg-white rs-text-slate-900 rs-shadow-sm'
                    : 'rs-text-slate-600 rs-h-text-slate-900'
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
              className="perf-chart__box--13"
            >
              <button
                type="button"
                onClick={() => setChartView('students')}
                aria-pressed={chartView === 'students'}
                className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-2_5 rs-py-1 rs-text-xs rs-font-semibold rs-rounded-md rs-transition-colors rs-cursor-pointer ${
                  chartView === 'students'
                    ? 'rs-bg-3d5af1 rs-text-white rs-shadow-sm'
                    : 'rs-text-slate-600 rs-h-text-slate-900'
                }`}
              >
                <Users className="perf-chart__icon--2" aria-hidden="true" />
                Student Marks
              </button>
              <button
                type="button"
                onClick={() => setChartView('subjects')}
                aria-pressed={chartView === 'subjects'}
                className={`rs-inline-flex rs-items-center rs-gap-1_5 rs-px-2_5 rs-py-1 rs-text-xs rs-font-semibold rs-rounded-md rs-transition-colors rs-cursor-pointer ${
                  chartView === 'subjects'
                    ? 'rs-bg-3d5af1 rs-text-white rs-shadow-sm'
                    : 'rs-text-slate-600 rs-h-text-slate-900'
                }`}
              >
                <BookOpen className="perf-chart__icon--2" aria-hidden="true" />
                Subject Averages
              </button>
            </div>
          )}

          {/* Collapse Button */}
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-expanded={!collapsed}
            className="perf-chart__btn"
          >
            {collapsed ? (
              <>
                <ChevronDown className="perf-chart__icon--2" aria-hidden="true" />
                Show Chart
              </>
            ) : (
              <>
                <ChevronUp className="perf-chart__icon--2" aria-hidden="true" />
                Hide Chart
              </>
            )}
          </button>
        </div>
      </div>

      {/* Body */}
      {!collapsed && (
        <div className="perf-chart__box--14">
          {currentBarCount === 0 ? (
            <div className="perf-chart__box--15">
              <BarChart3 className="perf-chart__icon--3" aria-hidden="true" />
              <p className="perf-chart__text--2">No chart data matches current filters</p>
              <p className="perf-chart__text--3">
                Try selecting a different class or clearing the search/status filter.
              </p>
            </div>
          ) : (
            <>
              <div className="perf-chart__box--16">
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
              <div className="perf-chart__box--17">
                {chartView === 'students' ? (
                  <div className="perf-chart__box--18">
                    <span className="perf-chart__label--6">
                      <span className="perf-chart__label--7" aria-hidden="true" />
                      Pass (80%+)
                    </span>
                    <span className="perf-chart__label--6">
                      <span className="perf-chart__label--8" aria-hidden="true" />
                      Pass (&lt;80%)
                    </span>
                    <span className="perf-chart__label--6">
                      <span className="perf-chart__label--9" aria-hidden="true" />
                      {failStatusLabel}
                    </span>
                    <span className="perf-chart__label--6">
                      <span className="perf-chart__label--10" aria-hidden="true" />
                      Absent
                    </span>
                  </div>
                ) : (
                  <div className="perf-chart__box--18">
                    <span className="perf-chart__label--6">
                      <span className="perf-chart__label--7" aria-hidden="true" />
                      Strong (75%+)
                    </span>
                    <span className="perf-chart__label--6">
                      <span className="perf-chart__label--8" aria-hidden="true" />
                      Good (50–74%)
                    </span>
                    <span className="perf-chart__label--6">
                      <span className="perf-chart__label--10" aria-hidden="true" />
                      Pass ({activePassingPct}–49%)
                    </span>
                    <span className="perf-chart__label--6">
                      <span className="perf-chart__label--9" aria-hidden="true" />
                      Below Pass (&lt;{activePassingPct}%)
                    </span>
                  </div>
                )}

                {shouldScrollHorizontally && (
                  <span className="perf-chart__label--11">Scroll horizontally to view all bars</span>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
