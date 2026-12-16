import { z } from 'zod';
import type { LearningMemory, VideoLedgerEntry } from '../../shared/schemas.ts';
import { readVideoCommentsReadOnly } from './commentReaderAgent.ts';
import { callLlmJson } from './llmBridge.ts';
import { loadLearningMemory, saveLearningMemory } from './stateStore.ts';
import {
  fetchChannelVideos,
  fetchVideoAnalytics,
  getYouTubeStatus,
} from './youtubeService.ts';

const PostMortemSchema = z.object({
  hookLessons: z.array(z.string()).min(1).max(8),
  pacingTransitionAndBgmLessons: z.array(z.string()).min(1).max(8),
  nextVideoCorrections: z.array(z.string()).min(3).max(6),
  mistakesCaught: z.array(z.string()).min(1).max(6),
});

export function recordPublishedVideoToLedger(entry: VideoLedgerEntry): LearningMemory {
  const memory = loadLearningMemory();
  const existingIdx = memory.ledger.findIndex(
    (v) => v.youtubeVideoId === entry.youtubeVideoId,
  );
  if (existingIdx >= 0) {
    memory.ledger[existingIdx] = { ...memory.ledger[existingIdx], ...entry };
  } else {
    memory.ledger.unshift(entry);
  }
  return saveLearningMemory(memory);
}

export async function syncRealYouTubeMetricsAndLearn(): Promise<{
  syncedCount: number;
  commentsMined: number;
  postMortemRun: boolean;
  providerUsed?: string;
  memory: LearningMemory;
  warning?: string;
}> {
  const ytStatus = getYouTubeStatus();
  if (!ytStatus.connected) {
    throw new Error(
      'YouTube OAuth2 is not connected. Connect your real channel in Tab 7 to sync real Analytics, retention curves, and read-only viewer comments.',
    );
  }

  const memory = loadLearningMemory();
  const channelVideos = await fetchChannelVideos(15);

  let syncedCount = 0;
  let commentsMined = 0;

  for (const vid of channelVideos) {
    let analytics = {
      views: vid.views,
      averageViewDuration: 0,
      averageViewPercentage: 0,
      subscribersGained: 0,
      retentionCurve: [] as Array<{ elapsedRatio: number; audienceWatchRatio: number }>,
    };
    try {
      analytics = await fetchVideoAnalytics(vid.videoId, vid.publishedAt);
    } catch {
      // Newly uploaded or private scheduled video may not have Analytics rows yet
    }

    let comments: VideoLedgerEntry['minedComments'] = [];
    try {
      const mined = await readVideoCommentsReadOnly(vid.videoId, 25);
      commentsMined += mined.length;
      comments = mined.map((c) => ({
        author: c.author,
        text: c.text,
        likeCount: c.likeCount,
        publishedAt: c.publishedAt,
        isQuestion: c.isQuestion,
      }));
    } catch {
      // Comments disabled or unavailable
    }

    const existingIdx = memory.ledger.findIndex((e) => e.youtubeVideoId === vid.videoId);
    const updatedMetrics = {
      views: Math.max(vid.views, analytics.views),
      likes: vid.likes,
      commentsCount: vid.commentsCount,
      averageViewDuration: analytics.averageViewDuration,
      averageViewPercentage: analytics.averageViewPercentage,
      subscribersGained: analytics.subscribersGained,
      retentionCurve: analytics.retentionCurve,
      syncedAt: new Date().toISOString(),
    };

    if (existingIdx >= 0) {
      memory.ledger[existingIdx].title = vid.title;
      memory.ledger[existingIdx].privacyStatus = vid.privacyStatus;
      memory.ledger[existingIdx].scheduledPublishAt = vid.publishAt;
      memory.ledger[existingIdx].metrics = updatedMetrics;
      if (comments.length > 0) memory.ledger[existingIdx].minedComments = comments;
    } else {
      memory.ledger.push({
        youtubeVideoId: vid.videoId,
        title: vid.title,
        topic: vid.title,
        verbalHook: '',
        visualHook: '',
        humorStyle: 'unknown',
        transitionProfile: [],
        bgmMoodArc: [],
        avgShotDuration: 0,
        durationSec: 0,
        voiceGender: 'male',
        publishedAt: vid.publishedAt || new Date().toISOString(),
        scheduledPublishAt: vid.publishAt,
        privacyStatus: vid.privacyStatus,
        metrics: updatedMetrics,
        minedComments: comments,
      });
    }
    syncedCount++;
  }

  saveLearningMemory(memory);

  if (memory.ledger.length === 0) {
    return {
      syncedCount: 0,
      commentsMined: 0,
      postMortemRun: false,
      memory,
      warning: 'No videos found on the connected YouTube channel yet.',
    };
  }

  // Run real LLM post-mortem on the latest synced performance data
  const digest = memory.ledger.slice(0, 10).map((entry) => {
    const curve = entry.metrics?.retentionCurve || [];
    // Compute sharpest drop-off point in retention curve
    let sharpestDrop = 'n/a';
    let maxDropDelta = 0;
    for (let i = 1; i < curve.length; i++) {
      const drop = curve[i - 1].audienceWatchRatio - curve[i].audienceWatchRatio;
      if (drop > maxDropDelta) {
        maxDropDelta = drop;
        sharpestDrop = `${Math.round(curve[i].elapsedRatio * 100)}% mark (-${Math.round(drop * 100)}%)`;
      }
    }
    return {
      videoId: entry.youtubeVideoId,
      title: entry.title,
      verbalHook: entry.verbalHook,
      visualHook: entry.visualHook,
      humorStyle: entry.humorStyle,
      bgmMoodArc: entry.bgmMoodArc,
      transitions: entry.transitionProfile,
      views: entry.metrics?.views ?? 0,
      avgViewPercentage: entry.metrics?.averageViewPercentage ?? 0,
      avgViewDuration: entry.metrics?.averageViewDuration ?? 0,
      subsGained: entry.metrics?.subscribersGained ?? 0,
      sharpestRetentionDrop: sharpestDrop,
      sampleComments: (entry.minedComments || []).slice(0, 6).map((c) => c.text),
    };
  });

  try {
    const llmRes = await callLlmJson({
      taskName: 'self_learning_post_mortem',
      systemPrompt:
        'You are a YouTube Shorts retention analyst and creative director. Analyze real video performance metrics, retention drop-off points, and viewer comments to extract concrete, actionable lessons for the next video. Output strict JSON matching the schema.',
      userPrompt: `Analyze these real published YouTube Shorts metrics and viewer comments:
${JSON.stringify(digest, null, 2)}

Previous lessons:
${JSON.stringify({ hookLessons: memory.hookLessons, nextVideoCorrections: memory.nextVideoCorrections })}

Return JSON with:
- "hookLessons": array of 2-6 specific rules on opening 0-3s hooks based on the data
- "pacingTransitionAndBgmLessons": array of 2-6 rules on pacing, drop-off timestamps, transitions, BGM mood shifts, and dad-joke/meme timing
- "nextVideoCorrections": array of 3-6 mandatory corrective rules to inject into the very next video's topic, hook, script, and director prompts
- "mistakesCaught": array of 1-5 specific flaws observed in recent videos`,
      schema: PostMortemSchema,
    });

    memory.hookLessons = llmRes.data.hookLessons;
    memory.pacingTransitionAndBgmLessons = llmRes.data.pacingTransitionAndBgmLessons;
    memory.nextVideoCorrections = llmRes.data.nextVideoCorrections;
    memory.evolutionLog.unshift({
      id: `evo_${Date.now().toString(36)}`,
      timestamp: new Date().toISOString(),
      analyzedVideoIds: digest.map((d) => d.videoId),
      mistakesCaught: llmRes.data.mistakesCaught,
      correctionsApplied: llmRes.data.nextVideoCorrections,
    });
    memory.evolutionLog = memory.evolutionLog.slice(0, 25);
    saveLearningMemory(memory);

    return {
      syncedCount,
      commentsMined,
      postMortemRun: true,
      providerUsed: `${llmRes.providerUsed}/${llmRes.modelUsed}`,
      memory,
    };
  } catch (err) {
    return {
      syncedCount,
      commentsMined,
      postMortemRun: false,
      memory,
      warning: `Metrics synced from YouTube, but LLM post-mortem skipped: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
