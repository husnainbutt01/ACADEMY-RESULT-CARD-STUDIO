import { Activity, ChevronDown, ChevronUp, Cpu, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  AI_MODEL_QUOTA_LIST,
  TOTAL_DAILY_AI_CAPACITY,
  getActiveQuotaDateKey,
  getNextQuotaResetCountdown,
  normalizeAiQuotaStatsDoc,
  subscribeToAiQuotaStats,
  type AiQuotaStatsDoc,
} from '../utils/aiQuotaMonitor';

interface AiApiLiveMonitorCardProps {
  defaultExpanded?: boolean;
}

export function AiApiLiveMonitorCard({ defaultExpanded = true }: AiApiLiveMonitorCardProps) {
  const [quotaDateKey, setQuotaDateKey] = useState<string>(() => getActiveQuotaDateKey());
  const [countdownLabel, setCountdownLabel] = useState<string>(
    () => getNextQuotaResetCountdown().label
  );
  const [stats, setStats] = useState<AiQuotaStatsDoc>(() =>
    normalizeAiQuotaStatsDoc(getActiveQuotaDateKey(), null)
  );
  const [loading, setLoading] = useState(true);
  const [monitorError, setMonitorError] = useState<string | null>(null);
  const [tableExpanded, setTableExpanded] = useState(defaultExpanded);

  // Automatically roll over at 1:00 PM PKT (08:00 UTC) and update countdown every minute
  useEffect(() => {
    const tick = () => {
      const nextKey = getActiveQuotaDateKey();
      setQuotaDateKey((prev) => (prev === nextKey ? prev : nextKey));
      setCountdownLabel(getNextQuotaResetCountdown().label);
    };
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Subscribe live to ai_quota_stats/{quotaDateKey} on primaryDb
  useEffect(() => {
    setLoading(true);
    setMonitorError(null);
    const unsubscribe = subscribeToAiQuotaStats(
      quotaDateKey,
      (docData) => {
        setStats(docData);
        setLoading(false);
        setMonitorError(null);
      },
      (err) => {
        setLoading(false);
        setMonitorError(err.message || 'Unable to sync AI quota monitor.');
      }
    );
    return () => unsubscribe();
  }, [quotaDateKey]);

  const modelRows = useMemo(() => {
    return AI_MODEL_QUOTA_LIST.map((spec, index) => {
      const entry = stats.models[spec.id] || { used: 0, exhausted: false };
      const used = Math.max(0, entry.used);
      const limitReached = Boolean(entry.exhausted) || used >= spec.dailyLimit;
      const remaining = limitReached ? 0 : Math.max(0, spec.dailyLimit - used);
      return {
        priority: index + 1,
        ...spec,
        used,
        exhausted: Boolean(entry.exhausted),
        limitReached,
        remaining,
      };
    });
  }, [stats.models]);

  const { currentlyActiveModel, nextBackupModel } = useMemo(() => {
    const available = modelRows.filter((row) => !row.limitReached);
    return {
      currentlyActiveModel: available[0] || null,
      nextBackupModel: available[1] || null,
    };
  }, [modelRows]);

  const totalUsed = Math.max(0, stats.totalUsed);
  const totalRemaining = Math.max(0, TOTAL_DAILY_AI_CAPACITY - totalUsed);
  const capacityPctRaw = (totalUsed / TOTAL_DAILY_AI_CAPACITY) * 100;
  const capacityPctBar = Math.min(100, Math.max(0, capacityPctRaw));
  const capacityPctLabel =
    capacityPctRaw > 0 && capacityPctRaw < 0.1
      ? '<0.1%'
      : `${capacityPctRaw.toFixed(capacityPctRaw >= 10 ? 0 : 1)}%`;

  const exhaustedCount = modelRows.filter((m) => m.limitReached).length;

  return (
    <section
      aria-label="AI API Live Monitor"
      className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Cpu className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                AI API Live Monitor
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
                <Activity className="w-3 h-3" />
                Live Cycle
              </span>
              {exhaustedCount > 0 && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200">
                  {exhaustedCount} Limit Reached
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Cycle:{' '}
              <span className="font-mono-num font-bold text-slate-700">{quotaDateKey}</span> ·
              Resets daily at <strong>1:00 PM PKT</strong> (in{' '}
              <span className="font-mono-num font-bold text-slate-700">{countdownLabel}</span>)
              {stats.lastActiveModel ? (
                <>
                  {' '}
                  · Last scan:{' '}
                  <span className="font-mono-num font-bold text-indigo-700">
                    {stats.lastActiveModel}
                  </span>
                </>
              ) : null}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setTableExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-extrabold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl border border-slate-200 transition-colors shrink-0"
        >
          {tableExpanded ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              Collapse Models
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              View All 10 Models
            </>
          )}
        </button>
      </div>

      {/* Overall Daily Capacity Bar */}
      <div className="bg-slate-50/90 border border-slate-200 rounded-2xl p-3.5 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <span className="text-sm sm:text-base font-extrabold text-slate-900 font-mono-num">
              {totalUsed.toLocaleString()} / {TOTAL_DAILY_AI_CAPACITY.toLocaleString()} Scans Used
            </span>
            <span className="text-xs font-bold text-slate-500 font-mono-num">
              ({capacityPctLabel})
            </span>
          </div>
          <span className="text-xs sm:text-sm font-extrabold text-emerald-700 font-mono-num">
            {totalRemaining.toLocaleString()} Remaining
          </span>
        </div>
        <div className="h-2.5 w-full bg-slate-200 rounded-md overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              capacityPctRaw >= 90
                ? 'bg-rose-600'
                : capacityPctRaw >= 70
                  ? 'bg-amber-500'
                  : 'bg-gradient-to-r from-indigo-600 to-emerald-500'
            }`}
            style={{ width: `${capacityPctBar}%` }}
          />
        </div>
      </div>

      {/* Two Highlighted Status Badges at Top */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="border border-emerald-200 bg-emerald-50/60 rounded-2xl p-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">
              Currently Active Model
            </p>
            <p className="text-sm font-extrabold text-slate-900 font-mono-num truncate mt-0.5">
              {currentlyActiveModel ? currentlyActiveModel.id : 'All Daily Limits Reached'}
            </p>
            <p className="text-[11px] text-emerald-800/80 mt-0.5">
              {currentlyActiveModel
                ? `${currentlyActiveModel.remaining.toLocaleString()} of ${currentlyActiveModel.dailyLimit.toLocaleString()} scans left`
                : 'Waiting for 1:00 PM PKT daily reset'}
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-md text-[11px] font-extrabold shrink-0 border ${
              currentlyActiveModel
                ? 'bg-emerald-600 text-white border-emerald-700'
                : 'bg-rose-600 text-white border-rose-700'
            }`}
          >
            {currentlyActiveModel ? 'Active' : 'Exhausted'}
          </span>
        </div>

        <div className="border border-blue-200 bg-blue-50/60 rounded-2xl p-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700">
              Next Backup Model
            </p>
            <p className="text-sm font-extrabold text-slate-900 font-mono-num truncate mt-0.5">
              {nextBackupModel ? nextBackupModel.id : 'No Secondary Backup Left'}
            </p>
            <p className="text-[11px] text-blue-800/80 mt-0.5">
              {nextBackupModel
                ? `${nextBackupModel.remaining.toLocaleString()} of ${nextBackupModel.dailyLimit.toLocaleString()} scans ready`
                : 'Primary model is the last active pool'}
            </p>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-extrabold shrink-0 bg-blue-600 text-white border border-blue-700">
            <ShieldCheck className="w-3.5 h-3.5" />
            {nextBackupModel ? 'Standby' : 'None'}
          </span>
        </div>
      </div>

      {monitorError && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs font-semibold text-amber-800">
          {monitorError}
        </div>
      )}

      {/* 10-Model Priority Queue Health Table */}
      {tableExpanded && (
        <div className="border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-3 w-12 text-center">#</th>
                  <th className="py-2.5 px-3">Model</th>
                  <th className="py-2.5 px-3 text-right">Used / Limit</th>
                  <th className="py-2.5 px-3 text-right">Remaining</th>
                  <th className="py-2.5 px-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {modelRows.map((row) => {
                  const isActive = currentlyActiveModel?.id === row.id;
                  const statusLabel = row.limitReached
                    ? 'Limit Reached'
                    : isActive
                      ? 'Active'
                      : 'Standby';
                  const statusBadgeCls = row.limitReached
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : isActive
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-blue-50 text-blue-700 border-blue-200';

                  return (
                    <tr
                      key={row.id}
                      className={
                        isActive
                          ? 'bg-emerald-50/35'
                          : row.limitReached
                            ? 'bg-rose-50/25'
                            : 'hover:bg-slate-50/70'
                      }
                    >
                      <td className="py-2 px-3 text-center font-mono-num font-bold text-slate-400">
                        {row.priority}
                      </td>
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono-num font-bold text-slate-900 truncate">
                            {row.id}
                          </span>
                          <span className="hidden sm:inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
                            {row.tier}
                          </span>
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right font-mono-num font-bold text-slate-800 whitespace-nowrap">
                        {loading ? '—' : row.used.toLocaleString()} /{' '}
                        {row.dailyLimit.toLocaleString()}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-num font-extrabold whitespace-nowrap">
                        <span
                          className={
                            row.limitReached
                              ? 'text-rose-600'
                              : isActive
                                ? 'text-emerald-700'
                                : 'text-slate-700'
                          }
                        >
                          {loading ? '—' : row.remaining.toLocaleString()}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-extrabold border ${statusBadgeCls}`}
                        >
                          {statusLabel}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
