import { z } from 'zod';
import type { OptimalSchedulePlan } from '../../shared/schemas.ts';
import { callLlmJson } from './llmBridge.ts';
import {
  loadAppState,
  loadLearningMemory,
  loadOptimalSchedule,
  saveOptimalSchedule,
} from './stateStore.ts';

const TimingDecisionSchema = z.object({
  dedicatedDailyTimeLocal: z.string().regex(/^\d{2}:\d{2}$/),
  reasoning: z.string().min(10),
});

function getLocalHourMinute(isoUtc: string, timezone: string): { hour: number; minute: number; label: string } {
  try {
    const dt = new Date(isoUtc);
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = fmt.formatToParts(dt);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '18');
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '30');
    return {
      hour,
      minute,
      label: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    };
  } catch {
    return { hour: 18, minute: 30, label: '18:30' };
  }
}

/**
 * Convert a local YYYY-MM-DD + HH:mm in a given IANA timezone to an exact UTC ISO-8601 string
 * using Intl.DateTimeFormat offset probing (zero external timezone dependencies).
 */
function localDateTimeToUtcIso(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone: string,
): string {
  // Start with UTC guess
  const guessMs = Date.UTC(year, month - 1, day, hour, minute, 0);
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = fmt.formatToParts(new Date(guessMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const tzYear = get('year');
  const tzMonth = get('month');
  const tzDay = get('day');
  const tzHour = get('hour') === 24 ? 0 : get('hour');
  const tzMinute = get('minute');
  const tzSecond = get('second');

  const asUtcMs = Date.UTC(tzYear, tzMonth - 1, tzDay, tzHour, tzMinute, tzSecond);
  const offsetMs = asUtcMs - guessMs;
  const correctedMs = guessMs - offsetMs;

  // Enforce YouTube's strict >= 15 minutes in future rule
  const minFutureMs = Date.now() + 20 * 60 * 1000;
  return new Date(Math.max(correctedMs, minFutureMs)).toISOString();
}

export function buildNextNDaysSlots(
  dedicatedDailyTimeLocal: string,
  timezone: string,
  daysCount = 7,
): OptimalSchedulePlan['next7DaySlots'] {
  const [hStr, mStr] = dedicatedDailyTimeLocal.split(':');
  const hour = Math.max(0, Math.min(23, Number(hStr) || 18));
  const minute = Math.max(0, Math.min(59, Number(mStr) || 30));

  const now = new Date();
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const slots: OptimalSchedulePlan['next7DaySlots'] = [];
  for (let dayOffset = 1; dayOffset <= daysCount; dayOffset++) {
    const targetDay = new Date(now.getTime() + dayOffset * 24 * 60 * 60 * 1000);
    const [y, m, d] = dateFmt.format(targetDay).split('-').map(Number);
    const publishAtIsoUtc = localDateTimeToUtcIso(y, m, d, hour, minute, timezone);
    slots.push({
      dayOffset,
      localDateLabel: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      localTime: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
      publishAtIsoUtc,
    });
  }
  return slots;
}

export async function analyzeOptimalUploadTime(
  manualOverrideTimeLocal?: string,
  daysCount = 7,
): Promise<OptimalSchedulePlan> {
  const settings = loadAppState().settings;
  const timezone = settings.timezone || 'Asia/Kolkata';
  const existing = loadOptimalSchedule();
  const memory = loadLearningMemory();

  const override = manualOverrideTimeLocal ?? existing?.manualOverrideTimeLocal;
  const historical = memory.ledger.filter((v) => Boolean(v.publishedAt));

  let dedicatedDailyTimeLocal = '19:00';
  let dataBacked = false;
  let reasoning =
    `Fewer than 5 historical Shorts synced (${historical.length} available). Using prime evening Shorts scroll window baseline (${dedicatedDailyTimeLocal} ${timezone}) until 5+ real Shorts accumulate Analytics data.`;

  if (historical.length >= 5) {
    dataBacked = true;
    const hourlyBuckets: Record<
      string,
      { count: number; totalViews: number; totalRetention: number; totalSubs: number }
    > = {};

    for (const item of historical) {
      const local = getLocalHourMinute(item.publishedAt, timezone);
      const bucketKey = `${String(local.hour).padStart(2, '0')}:00`;
      if (!hourlyBuckets[bucketKey]) {
        hourlyBuckets[bucketKey] = { count: 0, totalViews: 0, totalRetention: 0, totalSubs: 0 };
      }
      hourlyBuckets[bucketKey].count++;
      hourlyBuckets[bucketKey].totalViews += item.metrics?.views ?? 0;
      hourlyBuckets[bucketKey].totalRetention += item.metrics?.averageViewPercentage ?? 0;
      hourlyBuckets[bucketKey].totalSubs += item.metrics?.subscribersGained ?? 0;
    }

    // Statistical winner first
    let bestHour = '19:00';
    let bestScore = -1;
    for (const [hr, stats] of Object.entries(hourlyBuckets)) {
      const avgViews = stats.totalViews / stats.count;
      const avgRet = stats.totalRetention / stats.count;
      const avgSubs = stats.totalSubs / stats.count;
      const score = avgViews * 0.4 + avgRet * 25 + avgSubs * 40;
      if (score > bestScore) {
        bestScore = score;
        bestHour = hr;
      }
    }
    dedicatedDailyTimeLocal = bestHour;
    reasoning = `Calculated from ${historical.length} real channel videos in ${timezone}: ${bestHour} slot produced the highest composite score across view velocity, average view percentage, and subscribers gained.`;

    // Enhance with LLM reasoning if a route is available
    try {
      const llmRes = await callLlmJson({
        taskName: 'optimal_upload_time_analysis',
        systemPrompt:
          'You are a YouTube Shorts scheduling analyst. Pick the single best dedicated daily publish time (HH:mm in 24-hour format) in the user timezone based on real channel performance buckets. Return JSON only.',
        userPrompt: `Timezone: ${timezone}
Real published video performance buckets by local hour:
${JSON.stringify(hourlyBuckets, null, 2)}

Return JSON:
{
  "dedicatedDailyTimeLocal": "HH:mm",
  "reasoning": "Concise 2-sentence explanation referencing exact hours and performance metrics."
}`,
        schema: TimingDecisionSchema,
      });
      dedicatedDailyTimeLocal = llmRes.data.dedicatedDailyTimeLocal;
      reasoning = llmRes.data.reasoning;
    } catch {
      // Keep statistical winner if LLM offline
    }
  } else if (timezone === 'Asia/Kolkata') {
    dedicatedDailyTimeLocal = '19:30';
    reasoning = `Fewer than 5 historical Shorts synced (${historical.length} available). Using IST peak evening Shorts discovery baseline (19:30 Asia/Kolkata) until 5+ published videos provide real YouTube Analytics retention & velocity data.`;
  }

  const effectiveTime = override && /^\d{2}:\d{2}$/.test(override) ? override : dedicatedDailyTimeLocal;

  const plan: OptimalSchedulePlan = {
    updatedAt: new Date().toISOString(),
    timezone,
    dedicatedDailyTimeLocal: effectiveTime,
    manualOverrideTimeLocal: override && /^\d{2}:\d{2}$/.test(override) ? override : undefined,
    dataBacked,
    sampleVideoCount: historical.length,
    reasoning: override
      ? `Manual override active (${override} ${timezone}). AI recommendation: ${dedicatedDailyTimeLocal} — ${reasoning}`
      : reasoning,
    next7DaySlots: buildNextNDaysSlots(effectiveTime, timezone, Math.max(7, daysCount)),
  };

  return saveOptimalSchedule(plan);
}
