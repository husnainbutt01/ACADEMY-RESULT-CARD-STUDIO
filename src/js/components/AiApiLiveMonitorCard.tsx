import { Activity, ChevronDown, ChevronUp, Cpu, ShieldCheck } from './Icons';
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
      className="ai-monitor__section"
    >
      <div className="ai-monitor__box">
        <div className="ai-monitor__box--2">
          <div className="ai-monitor__box--3">
            <Cpu className="ai-monitor__icon" />
          </div>
          <div className="ai-monitor__box--4">
            <div className="ai-monitor__box--5">
              <h2 className="ai-monitor__heading">
                AI API Live Monitor
              </h2>
              <span className="ai-monitor__label">
                <Activity className="ai-monitor__icon--2" />
                Live Cycle
              </span>
              {exhaustedCount > 0 && (
                <span className="ai-monitor__label--2">
                  {exhaustedCount} Limit Reached
                </span>
              )}
            </div>
            <p className="ai-monitor__text">
              Cycle:{' '}
              <span className="ai-monitor__label--3 font-mono-num">{quotaDateKey}</span> ·
              Resets daily at <strong>1:00 PM PKT</strong> (in{' '}
              <span className="ai-monitor__label--3 font-mono-num">{countdownLabel}</span>)
              {stats.lastActiveModel ? (
                <>
                  {' '}
                  · Last scan:{' '}
                  <span className="ai-monitor__label--4 font-mono-num">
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
          className="ai-monitor__btn"
        >
          {tableExpanded ? (
            <>
              <ChevronUp className="ai-monitor__icon--3" />
              Collapse Models
            </>
          ) : (
            <>
              <ChevronDown className="ai-monitor__icon--3" />
              View All 10 Models
            </>
          )}
        </button>
      </div>

      <div className="ai-monitor__box--6">
        <div className="ai-monitor__box--7">
          <div className="ai-monitor__box--8">
            <span className="ai-monitor__heading font-mono-num">
              {totalUsed.toLocaleString()} / {TOTAL_DAILY_AI_CAPACITY.toLocaleString()} Scans Used
            </span>
            <span className="ai-monitor__label--5 font-mono-num">
              ({capacityPctLabel})
            </span>
          </div>
          <span className="ai-monitor__label--6 font-mono-num">
            {totalRemaining.toLocaleString()} Remaining
          </span>
        </div>
        <div className="ai-monitor__box--9">
          <div
            className={`rs-h-full rs-transition-all rs-duration-300 ${
              capacityPctRaw >= 90
                ? 'rs-bg-rose-600'
                : capacityPctRaw >= 70
                  ? 'rs-bg-amber-500'
                  : 'rs-bg-gradient-to-r rs-from-indigo-600 rs-to-emerald-500'
            }`}
            style={{ width: `${capacityPctBar}%` }}
          />
        </div>
      </div>

      {/* Two Highlighted Status Badges at Top */}
      <div className="ai-monitor__box--10">
        <div className="ai-monitor__box--11">
          <div className="ai-monitor__box--4">
            <p className="ai-monitor__text--2">
              Currently Active Model
            </p>
            <p className="ai-monitor__text--3 font-mono-num">
              {currentlyActiveModel ? currentlyActiveModel.id : 'All Daily Limits Reached'}
            </p>
            <p className="ai-monitor__text--4">
              {currentlyActiveModel
                ? `${currentlyActiveModel.remaining.toLocaleString()} of ${currentlyActiveModel.dailyLimit.toLocaleString()} scans left`
                : 'Waiting for 1:00 PM PKT daily reset'}
            </p>
          </div>
          <span
            className={`rs-px-2_5 rs-py-1 rs-rounded-md rs-text-11px rs-font-extrabold rs-shrink-0 rs-border ${
              currentlyActiveModel
                ? 'rs-bg-emerald-600 rs-text-white rs-border-emerald-700'
                : 'rs-bg-rose-600 rs-text-white rs-border-rose-700'
            }`}
          >
            {currentlyActiveModel ? 'Active' : 'Exhausted'}
          </span>
        </div>

        <div className="ai-monitor__box--12">
          <div className="ai-monitor__box--4">
            <p className="ai-monitor__text--5">
              Next Backup Model
            </p>
            <p className="ai-monitor__text--3 font-mono-num">
              {nextBackupModel ? nextBackupModel.id : 'No Secondary Backup Left'}
            </p>
            <p className="ai-monitor__text--6">
              {nextBackupModel
                ? `${nextBackupModel.remaining.toLocaleString()} of ${nextBackupModel.dailyLimit.toLocaleString()} scans ready`
                : 'Primary model is the last active pool'}
            </p>
          </div>
          <span className="ai-monitor__label--7">
            <ShieldCheck className="ai-monitor__icon--3" />
            {nextBackupModel ? 'Standby' : 'None'}
          </span>
        </div>
      </div>

      {monitorError && (
        <div className="ai-monitor__box--13">
          {monitorError}
        </div>
      )}

      {/* 10-Model Priority Queue Health Table */}
      {tableExpanded && (
        <div className="ai-monitor__box--14">
          <div className="ai-monitor__box--15">
            <table className="ai-monitor__table">
              <thead>
                <tr className="ai-monitor__row">
                  <th className="ai-monitor__th">#</th>
                  <th className="ai-monitor__th--2">Model</th>
                  <th className="ai-monitor__th--3">Used / Limit</th>
                  <th className="ai-monitor__th--3">Remaining</th>
                  <th className="ai-monitor__th--3">Status</th>
                </tr>
              </thead>
              <tbody className="ai-monitor__tbody">
                {modelRows.map((row) => {
                  const isActive = currentlyActiveModel?.id === row.id;
                  const statusLabel = row.limitReached
                    ? 'Limit Reached'
                    : isActive
                      ? 'Active'
                      : 'Standby';
                  const statusBadgeCls = row.limitReached
                    ? 'rs-bg-rose-50 rs-text-rose-700 rs-border-rose-200'
                    : isActive
                      ? 'rs-bg-emerald-50 rs-text-emerald-700 rs-border-emerald-200'
                      : 'rs-bg-blue-50 rs-text-blue-700 rs-border-blue-200';

                  return (
                    <tr
                      key={row.id}
                      className={
                        isActive
                          ? 'rs-bg-emerald-50-35'
                          : row.limitReached
                            ? 'rs-bg-rose-50-25'
                            : 'rs-h-bg-slate-50-70'
                      }
                    >
                      <td className="ai-monitor__td font-mono-num">
                        {row.priority}
                      </td>
                      <td className="ai-monitor__td--2">
                        <div className="ai-monitor__box--16">
                          <span className="ai-monitor__label--8 font-mono-num">
                            {row.id}
                          </span>
                          <span className="ai-monitor__label--9">
                            {row.tier}
                          </span>
                        </div>
                      </td>
                      <td className="ai-monitor__td--3 font-mono-num">
                        {loading ? '—' : row.used.toLocaleString()} /{' '}
                        {row.dailyLimit.toLocaleString()}
                      </td>
                      <td className="ai-monitor__td--4 font-mono-num">
                        <span
                          className={
                            row.limitReached
                              ? 'rs-text-rose-600'
                              : isActive
                                ? 'rs-text-emerald-700'
                                : 'rs-text-slate-700'
                          }
                        >
                          {loading ? '—' : row.remaining.toLocaleString()}
                        </span>
                      </td>
                      <td className="ai-monitor__td--5">
                        <span
                          className={`rs-inline-flex rs-items-center rs-px-2 rs-py-0_5 rs-rounded-md rs-text-11px rs-font-extrabold rs-border ${statusBadgeCls}`}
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
