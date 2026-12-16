import { useState } from 'react';
import {
  Brain,
  CalendarClock,
  MessageSquare,
  Pause,
  Play,
  RefreshCw,
  Zap,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiJson, type StudioBootstrap } from '../lib/studioApi.ts';

export function BatchLearningTab({
  data,
  onRefresh,
}: {
  data: StudioBootstrap;
  onRefresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'info' | 'error'; text: string } | null>(null);
  const [overrideTime, setOverrideTime] = useState(
    data.optimalSchedule?.manualOverrideTimeLocal || '',
  );
  const [selectedVideoIdx, setSelectedVideoIdx] = useState(0);

  const run = async (key: string, fn: () => Promise<string>) => {
    setBusy(key);
    setFeedback(null);
    try {
      const msg = await fn();
      await onRefresh();
      setFeedback({ type: 'info', text: msg });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Action failed' });
    } finally {
      setBusy(null);
    }
  };

  const batch = data.activeBatch;
  const schedule = data.optimalSchedule;
  const memory = data.memory;
  const videosWithRetention = memory.ledger.filter(
    (v) => (v.metrics?.retentionCurve?.length || 0) > 0,
  );
  const activeRetentionVideo = videosWithRetention[selectedVideoIdx] || memory.ledger[0];

  const retentionChartData = (activeRetentionVideo?.metrics?.retentionCurve || []).map((pt) => ({
    pct: `${Math.round(pt.elapsedRatio * 100)}%`,
    watchRatio: Math.round(pt.audienceWatchRatio * 100),
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-white">
            7-Day Weekly Batch, Self-Learning Brain &amp; AI Upload Timing
          </h1>
          <p className="mt-0.5 text-sm text-slate-400">
            Autonomous multi-video batch engine backed by real YouTube Analytics v2 retention curves and strict read-only comment intelligence.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() =>
              run('sync', async () => {
                const res = await apiJson<{
                  syncedCount: number;
                  commentsMined: number;
                  postMortemRun: boolean;
                  warning?: string;
                }>('/api/learning/sync', { method: 'POST' });
                return (
                  res.warning ||
                  `Synced ${res.syncedCount} real channel videos, mined ${res.commentsMined} clean viewer comments, and updated next-video corrections.`
                );
              })
            }
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-100 hover:bg-slate-700 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-4 w-4 ${busy === 'sync' ? 'animate-spin' : ''}`} />
            Sync Real YouTube Analytics
          </button>

          {data.state.operationMode === 'auto' || data.batchRunning ? (
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() =>
                run('pause', async () => {
                  await apiJson('/api/mode/manual', { method: 'POST' });
                  return 'Pause requested — active atomic step will finish cleanly and switch to Manual Mode.';
                })
              }
              className="inline-flex items-center gap-2 rounded-lg border border-amber-500/60 bg-amber-500/15 px-4 py-2 text-sm font-semibold text-amber-200 hover:bg-amber-500/25 whitespace-nowrap shrink-0"
            >
              <Pause className="h-4 w-4" />
              Pause &amp; Switch to Manual
            </button>
          ) : (
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() =>
                run('start', async () => {
                  await apiJson('/api/mode/auto/start', {
                    method: 'POST',
                    body: JSON.stringify({ batchSize: data.state.settings.batchSize }),
                  });
                  return `Started ${data.state.settings.batchSize}-Day Full Automation Batch.`;
                })
              }
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap shrink-0"
            >
              <Zap className="h-4 w-4" />
              Start Full Automation ({data.state.settings.batchSize}-Day Batch)
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'error'
              ? 'border-red-500/40 bg-red-500/10 text-red-200'
              : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Row 1: Batch Progress + AI Dedicated Daily Upload Time */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Batch Progress Panel */}
        <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#121826] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white">Weekly Batch Queue</h2>
            {batch && batch.status === 'paused' && (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() =>
                  run('resume', async () => {
                    await apiJson('/api/mode/auto/start', {
                      method: 'POST',
                      body: JSON.stringify({ resumeBatchId: batch.batchId }),
                    });
                    return `Resumed batch ${batch.batchId} without duplicating completed uploads.`;
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/30"
              >
                <Play className="h-3.5 w-3.5" />
                Resume Saved Batch
              </button>
            )}
          </div>

          {batch ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between text-xs text-slate-300 tabular-nums">
                <span>
                  Batch <span className="font-mono text-white">{batch.batchId}</span> · Status:{' '}
                  <span className="font-mono text-amber-300">{batch.status.toUpperCase()}</span>
                </span>
                <span>
                  Completed: {batch.items.filter((i) => i.status === 'completed').length} / {batch.batchSize}
                </span>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0B0F17] text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="px-3 py-2">Day</th>
                      <th className="px-3 py-2">Scheduled publishAt (UTC)</th>
                      <th className="px-3 py-2">Topic / Step</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {batch.items.map((item) => (
                      <tr key={item.slotIndex}>
                        <td className="px-3 py-2 font-mono text-slate-300 tabular-nums">
                          +{item.slotIndex}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                          {item.scheduledPublishAt.slice(0, 16).replace('T', ' ')}
                        </td>
                        <td className="px-3 py-2 text-slate-200">
                          <div>{item.topic || 'Awaiting topic generation'}</div>
                          {item.currentStep && (
                            <div className="text-[11px] text-slate-400">{item.currentStep}</div>
                          )}
                          {item.error && <div className="text-[11px] text-red-400">{item.error}</div>}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px]">
                          <span
                            className={
                              item.status === 'completed'
                                ? 'text-emerald-400'
                                : item.status === 'running'
                                  ? 'text-amber-300'
                                  : item.status === 'failed'
                                    ? 'text-red-400'
                                    : 'text-slate-500'
                            }
                          >
                            {item.status.toUpperCase()}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {batch.logs.length > 0 && (
                <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-800 bg-[#0B0F17] p-3 font-mono text-[11px] space-y-1 text-slate-400">
                  {batch.logs.slice(0, 20).map((l, idx) => (
                    <div key={idx}>
                      <span className="text-slate-500">{l.timestamp.slice(11, 19)}</span>{' '}
                      <span
                        className={
                          l.level === 'error'
                            ? 'text-red-400'
                            : l.level === 'warn'
                              ? 'text-amber-300'
                              : 'text-slate-300'
                        }
                      >
                        {l.message}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-800 py-10 text-center text-sm text-slate-400">
              No weekly batch started yet. Connect YouTube OAuth in Tab 7, then click{' '}
              <span className="text-slate-200 font-medium">Start Full Automation</span> when ready.
            </div>
          )}
        </div>

        {/* AI Dedicated Daily Upload Time Card */}
        <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#121826] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-amber-400" />
              AI Dedicated Daily Upload Time
            </h2>
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() =>
                run('timing', async () => {
                  await apiJson('/api/timing/analyze', {
                    method: 'POST',
                    body: JSON.stringify({ manualOverrideTimeLocal: overrideTime }),
                  });
                  return 'Recalculated optimal daily upload time and 7-day publishAt slots.';
                })
              }
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              Recalculate
            </button>
          </div>

          {schedule ? (
            <div className="space-y-3">
              <div className="flex items-baseline justify-between border-b border-slate-800 pb-3">
                <div>
                  <div className="font-mono text-3xl font-bold text-amber-400 tabular-nums">
                    {schedule.dedicatedDailyTimeLocal}
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {schedule.timezone} · {schedule.dataBacked ? `Data-backed (${schedule.sampleVideoCount} Shorts)` : `Baseline (${schedule.sampleVideoCount}/5 Shorts synced)`}
                  </div>
                </div>
              </div>
              <p className="text-xs leading-relaxed text-slate-300">{schedule.reasoning}</p>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="time"
                  value={overrideTime}
                  onChange={(e) => setOverrideTime(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-1.5 font-mono text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() =>
                    run('timing_override', async () => {
                      await apiJson('/api/timing/analyze', {
                        method: 'POST',
                        body: JSON.stringify({ manualOverrideTimeLocal: overrideTime }),
                      });
                      return overrideTime
                        ? `Applied manual daily upload time override (${overrideTime}).`
                        : 'Cleared manual override — reverted to AI timing.';
                    })
                  }
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  Apply Manual Time
                </button>
              </div>

              <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-800 bg-[#0B0F17] divide-y divide-slate-800/70 text-xs">
                {schedule.next7DaySlots.map((slot) => (
                  <div key={slot.dayOffset} className="flex items-center justify-between px-3 py-2 tabular-nums">
                    <span className="text-slate-300">
                      Day +{slot.dayOffset} ({slot.localDateLabel} {slot.localTime})
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {slot.publishAtIsoUtc.slice(0, 16).replace('T', ' ')}Z
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-3 py-6 text-center text-sm text-slate-400">
              <p>Click Recalculate to compute your optimal daily Shorts upload time and 7-day UTC schedule.</p>
              <button
                type="button"
                onClick={() =>
                  run('timing_init', async () => {
                    await apiJson('/api/timing/analyze', { method: 'POST', body: JSON.stringify({}) });
                    return 'Computed optimal daily schedule plan.';
                  })
                }
                className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
              >
                Compute Optimal Daily Time
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Self-Learning Evolution Engine + Real Retention Curve */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-6 rounded-xl border border-slate-800 bg-[#121826] p-5 space-y-4">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Brain className="h-4 w-4 text-amber-400" />
            Self-Learning Memory &amp; Next-Video Corrections
          </h2>

          {memory.nextVideoCorrections.length > 0 ? (
            <div className="space-y-4 text-xs">
              <div>
                <div className="font-medium text-amber-300 mb-1.5">
                  Mandatory Rules Auto-Injected Into Next Video
                </div>
                <ul className="space-y-1.5 text-slate-200 list-disc pl-4">
                  {memory.nextVideoCorrections.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>
              {memory.hookLessons.length > 0 && (
                <div>
                  <div className="font-medium text-slate-300 mb-1">Opening 3-Second Hook Lessons</div>
                  <ul className="space-y-1 text-slate-400 list-disc pl-4">
                    {memory.hookLessons.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                </div>
              )}
              {memory.evolutionLog.length > 0 && (
                <div className="border-t border-slate-800 pt-3">
                  <div className="font-medium text-slate-300 mb-2">Recent Evolution Log</div>
                  {memory.evolutionLog.slice(0, 3).map((ev) => (
                    <div key={ev.id} className="mb-2 rounded-lg border border-slate-800 bg-[#0B0F17] p-3">
                      <div className="font-mono text-[11px] text-slate-500">
                        {ev.timestamp.slice(0, 16).replace('T', ' ')} · Analyzed {ev.analyzedVideoIds.length} video(s)
                      </div>
                      <div className="mt-1 text-slate-300">
                        Mistakes caught: {ev.mistakesCaught.join('; ')}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-800 py-8 text-center text-xs text-slate-400">
              No real YouTube Analytics post-mortem run yet. Connect YouTube OAuth and click{' '}
              <span className="text-slate-200">Sync Real YouTube Analytics</span> to populate verified retention lessons.
            </div>
          )}
        </div>

        {/* Real YouTube Retention Curve + Mined Read-Only Comments */}
        <div className="lg:col-span-6 rounded-xl border border-slate-800 bg-[#121826] p-5 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white">Real Audience Retention Curve</h2>
            {videosWithRetention.length > 1 && (
              <select
                value={selectedVideoIdx}
                onChange={(e) => setSelectedVideoIdx(Number(e.target.value))}
                className="rounded-lg border border-slate-700 bg-[#0B0F17] px-2.5 py-1 text-xs text-slate-200 max-w-[220px]"
              >
                {videosWithRetention.map((v, idx) => (
                  <option key={v.youtubeVideoId} value={idx}>
                    {v.title}
                  </option>
                ))}
              </select>
            )}
          </div>

          {retentionChartData.length > 0 ? (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={retentionChartData}>
                  <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
                  <XAxis dataKey="pct" stroke="#64748B" fontSize={11} />
                  <YAxis stroke="#64748B" fontSize={11} unit="%" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0B0F17',
                      border: '1px solid #334155',
                      fontSize: '12px',
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="watchRatio"
                    stroke="#F59E0B"
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-800 py-8 text-center text-xs text-slate-400">
              Real second-by-second <span className="font-mono">elapsedVideoTimeRatio</span> retention curves appear here once YouTube Analytics v2 returns data for your published Shorts.
            </div>
          )}

          <div className="border-t border-slate-800 pt-4">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2 mb-2.5">
              <MessageSquare className="h-4 w-4 text-slate-400" />
              Read-Only Mined Viewer Questions ({memory.minedViewerQuestions.length})
            </h3>
            {memory.minedViewerQuestions.length > 0 ? (
              <div className="max-h-40 overflow-y-auto divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-[#0B0F17] text-xs">
                {memory.minedViewerQuestions.slice(0, 12).map((q, i) => (
                  <div key={i} className="px-3 py-2">
                    <div className="text-slate-200">{q.question}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {q.author} · Video {q.fromVideoId} · Read-only mined
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-slate-500">
                Zero auto-replies are ever posted. Clean viewer curiosity questions mined via <span className="font-mono">commentThreads.list</span> appear here automatically to fuel future What/How/Why Shorts.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
