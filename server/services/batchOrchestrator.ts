import path from 'node:path';
import type { BatchSession } from '../../shared/schemas.ts';
import { mixAndMasterBroadcastAudio } from './audioMixer.ts';
import { isVerificationChallengeError } from './captchaGuard.ts';
import { generateCuriosityTopics } from './curiosityTopicAgent.ts';
import { generateDynamicShotPlan } from './directorAgent.ts';
import { composeDynamicBgmWav } from './dynamicBgmComposer.ts';
import { renderNative2kVideoWithPlaywright } from './renderService.ts';
import { generateSceneVisualsForPlan } from './sceneImageGen.ts';
import { generateGuardedScript } from './scriptAgent.ts';
import {
  recordPublishedVideoToLedger,
  syncRealYouTubeMetricsAndLearn,
} from './selfLearningEngine.ts';
import { renderSfxTimelineWav } from './sfxLibrary.ts';
import {
  WORK_DIR,
  appendTopicHistory,
  createEmptyProject,
  loadAppState,
  loadBatchSession,
  saveBatchSession,
  updateAppState,
} from './stateStore.ts';
import { generateVoiceover } from './ttsService.ts';
import { analyzeOptimalUploadTime } from './uploadTimingAgent.ts';
import { getYouTubeStatus, uploadShortToYouTube } from './youtubeService.ts';

let pauseRequested = false;
let batchRunning = false;

export function isBatchActive(): boolean {
  return batchRunning;
}

export function requestPauseAndSwitchToManual(): BatchSession | null {
  pauseRequested = true;
  const state = updateAppState((draft) => {
    draft.operationMode = 'manual';
    draft.batchSize = 1;
    if (draft.pipelineState === 'RUNNING') {
      draft.pipelineState = 'PAUSED';
    }
  });

  if (state.activeBatchId) {
    const batch = loadBatchSession(state.activeBatchId);
    if (batch && batch.status === 'running') {
      batch.status = 'paused';
      batch.logs.push({
        timestamp: new Date().toISOString(),
        level: 'info',
        message: 'Pause requested — finishing active atomic step cleanly and switching to Manual Mode.',
      });
      return saveBatchSession(batch);
    }
    return batch;
  }
  return null;
}

function logBatch(batch: BatchSession, level: 'info' | 'warn' | 'error', message: string): void {
  batch.logs.unshift({ timestamp: new Date().toISOString(), level, message });
  batch.logs = batch.logs.slice(0, 120);
  saveBatchSession(batch);
}

export async function startWeeklyBatchAutomation(params: {
  batchSize?: number;
  serverPort: number;
  resumeBatchId?: string;
}): Promise<BatchSession> {
  if (batchRunning) {
    const existing = loadBatchSession(loadAppState().activeBatchId);
    if (existing) return existing;
  }

  const ytStatus = getYouTubeStatus();
  if (!ytStatus.connected) {
    throw new Error(
      'YouTube OAuth2 is not connected. Connect your real channel in Tab 7 before starting 7-Day Full Automation.',
    );
  }

  const state = loadAppState();
  const size = Math.max(7, Math.min(14, params.batchSize || state.settings.batchSize || 7));

  let batch: BatchSession | null = params.resumeBatchId
    ? loadBatchSession(params.resumeBatchId)
    : null;

  const schedulePlan = await analyzeOptimalUploadTime(undefined, size);

  if (!batch) {
    const batchId = `batch_${Date.now().toString(36)}`;
    batch = {
      batchId,
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      batchSize: size,
      status: 'running',
      activeSlotIndex: 1,
      items: schedulePlan.next7DaySlots.slice(0, size).map((slot) => ({
        slotIndex: slot.dayOffset,
        scheduledPublishAt: slot.publishAtIsoUtc,
        status: 'pending',
      })),
      logs: [],
    };
    logBatch(
      batch,
      'info',
      `Initialized ${size}-Day Weekly Batch (${batchId}). Dedicated daily slot: ${schedulePlan.dedicatedDailyTimeLocal} ${schedulePlan.timezone}.`,
    );
  } else {
    batch.status = 'running';
    logBatch(batch, 'info', `Resumed batch ${batch.batchId} from slot ${batch.activeSlotIndex}/${batch.batchSize}.`);
  }

  pauseRequested = false;
  updateAppState((draft) => {
    draft.operationMode = 'auto';
    draft.batchSize = batch!.batchSize;
    draft.pipelineState = 'RUNNING';
    draft.activeBatchId = batch!.batchId;
  });

  // Launch asynchronous autonomous loop (non-blocking HTTP response)
  void runBatchLoop(batch.batchId, params.serverPort);
  return batch;
}

async function runBatchLoop(batchId: string, serverPort: number): Promise<void> {
  batchRunning = true;
  const batchTopicsUsed: string[] = [];

  try {
    let batch = loadBatchSession(batchId);
    if (!batch) return;

    // Seed batchTopicsUsed with any already-completed slots on resume
    for (const item of batch.items) {
      if (item.topic) batchTopicsUsed.push(item.topic);
    }

    // Step 0: Pull real YouTube Analytics, retention curves & read-only comments -> Self-Learning Evolution
    logBatch(batch, 'info', 'Syncing real YouTube Analytics, retention curves & read-only comments...');
    try {
      const learnRes = await syncRealYouTubeMetricsAndLearn();
      logBatch(
        batch,
        'info',
        `Self-learning sync complete: ${learnRes.syncedCount} videos synced, ${learnRes.commentsMined} clean comments mined.`,
      );
    } catch (err) {
      if (isVerificationChallengeError(err)) return;
      logBatch(
        batch,
        'warn',
        `Analytics pre-sync note: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    for (let i = 0; i < batch.items.length; i++) {
      batch = loadBatchSession(batchId);
      if (!batch) return;
      const item = batch.items[i];
      if (item.status === 'completed') continue;

      if (pauseRequested || loadAppState().operationMode === 'manual') {
        batch.status = 'paused';
        logBatch(batch, 'info', `Paused cleanly before slot ${item.slotIndex}/${batch.batchSize}.`);
        return;
      }

      batch.activeSlotIndex = item.slotIndex;
      item.status = 'running';
      item.error = undefined;

      const project = createEmptyProject();
      item.projectId = project.projectId;
      saveBatchSession(batch);

      try {
        // 1. Unique What/How/Why topic + dual hook
        item.currentStep = 'Stage 1: Generating unique What/How/Why topic & dual hook';
        saveBatchSession(batch);
        const topicRes = await generateCuriosityTopics({
          excludeTopics: batchTopicsUsed,
          count: 8,
        });
        const chosen = topicRes.candidates[0];
        if (!chosen) throw new Error('No unique topic candidates returned.');
        item.topic = chosen.topic;
        batchTopicsUsed.push(chosen.topic);
        logBatch(batch, 'info', `Slot ${item.slotIndex}: Selected topic "${chosen.topic}" (${topicRes.providerUsed})`);

        if (pauseRequested) {
          item.status = 'paused';
          batch.status = 'paused';
          saveBatchSession(batch);
          return;
        }

        // 2. Credit-Saver Script + Dad Joke / Meme Beats
        item.currentStep = 'Stage 2: Writing credit-guarded script & meme beats';
        saveBatchSession(batch);
        const scriptRes = await generateGuardedScript({ candidate: chosen });

        // 3. Voiceover + Phrases + SRT (7-Day Batch Auto uses Cartesia Skylar first -> Edge-TTS Emma fallback)
        item.currentStep = 'Stage 3: Synthesizing voiceover & timing phrases';
        saveBatchSession(batch);
        const voiceRes = await generateVoiceover({
          scriptDraft: scriptRes.draft,
          ttsProvider: 'auto',
          explicitUserTrigger: true,
        });

        // 4. Dynamic Director Shot Plan + 9:16 Hybrid 2.5D Diorama Backdrops
        item.currentStep = 'Stage 4: Directing dynamic shots, transitions & BGM timeline';
        saveBatchSession(batch);
        const dirRes = await generateDynamicShotPlan({
          scriptDraft: scriptRes.draft,
          phrases: voiceRes.phrases,
        });

        item.currentStep = 'Stage 4B: Generating 9:16 stylized 3D diorama & blueprint backdrops';
        saveBatchSession(batch);
        const visualsRes = await generateSceneVisualsForPlan({
          shotPlan: dirRes.shotPlan,
          forceRegenerate: true,
        });
        const finalShotPlan = visualsRes.shotPlan;
        logBatch(
          batch,
          'info',
          `Slot ${item.slotIndex}: Generated ${visualsRes.generatedCount} 9:16 scene visuals (${visualsRes.failedCount} fallbacks).`,
        );

        // 5. Compose Dynamic BGM + Hybrid SFX + Broadcast Mix + Native 2K Render
        item.currentStep = 'Stage 5: Composing Dynamic BGM, SFX DSP & rendering Native 2K MP4';
        saveBatchSession(batch);
        const bgmRes = await composeDynamicBgmWav({
          shotPlan: finalShotPlan,
          durationSec: voiceRes.phrases.durationSec,
        });
        const sfxRes = await renderSfxTimelineWav({
          shotPlan: finalShotPlan,
          durationSec: voiceRes.phrases.durationSec,
        });
        const masterRes = await mixAndMasterBroadcastAudio({
          voiceWavPath: path.join(WORK_DIR, 'voice.wav'),
          bgmWavPath: bgmRes.filePath,
          sfxWavPath: sfxRes.filePath,
        });
        const renderRes = await renderNative2kVideoWithPlaywright({
          shotPlan: finalShotPlan,
          masterAudioPath: masterRes.masterWavPath,
          captionsSrtPath: path.join(WORK_DIR, 'captions.srt'),
          serverPort,
        });

        // 6. Real YouTube Data API v3 Scheduled Upload
        item.currentStep = `Stage 6: Uploading & scheduling for ${item.scheduledPublishAt}`;
        saveBatchSession(batch);
        const descFull = `${scriptRes.draft.youtubeMetadata.description}\n\n${scriptRes.draft.youtubeMetadata.hashtags.join(' ')}`;
        const uploadRes = await uploadShortToYouTube({
          videoFilePath: renderRes.finalVideoPath,
          title: scriptRes.draft.youtubeMetadata.title,
          description: descFull,
          tags: scriptRes.draft.youtubeMetadata.tags,
          categoryId: scriptRes.draft.youtubeMetadata.categoryId,
          defaultLanguage: scriptRes.draft.youtubeMetadata.defaultLanguage,
          publishAtIsoUtc: item.scheduledPublishAt,
          privacyStatus: 'private',
        });

        item.youtubeVideoId = uploadRes.youtubeVideoId;
        item.status = 'completed';
        item.currentStep = 'Uploaded & Scheduled';

        appendTopicHistory({
          topic: chosen.topic,
          createdAt: new Date().toISOString(),
          youtubeVideoId: uploadRes.youtubeVideoId,
          projectId: project.projectId,
        });

        recordPublishedVideoToLedger({
          youtubeVideoId: uploadRes.youtubeVideoId,
          title: scriptRes.draft.youtubeMetadata.title,
          topic: chosen.topic,
          verbalHook: scriptRes.draft.verbalHook,
          visualHook: scriptRes.draft.visualHook,
          humorStyle: scriptRes.draft.humorBeats.map((h) => h.hudSticker).join(', '),
          transitionProfile: Array.from(new Set(dirRes.shotPlan.shots.map((s) => s.transitionOut))),
          bgmMoodArc: dirRes.shotPlan.shots.map((s) => s.bgmMood),
          avgShotDuration:
            Math.round((voiceRes.phrases.durationSec / Math.max(1, dirRes.shotPlan.shots.length)) * 100) /
            100,
          durationSec: voiceRes.phrases.durationSec,
          voiceGender: voiceRes.phrases.voiceGender,
          publishedAt: uploadRes.publishAt,
          scheduledPublishAt: uploadRes.publishAt,
          privacyStatus: uploadRes.privacyStatus,
        });

        logBatch(
          batch,
          'info',
          `Slot ${item.slotIndex}/${batch.batchSize} COMPLETED -> YouTube ID ${uploadRes.youtubeVideoId} scheduled for ${uploadRes.publishAt}.`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (isVerificationChallengeError(err) || loadAppState().pipelineState === 'AWAITING_VERIFICATION') {
          item.status = 'paused';
          batch.status = 'awaiting_verification';
          logBatch(batch, 'warn', `Slot ${item.slotIndex} paused awaiting interactive verification: ${msg}`);
          return;
        }
        item.status = 'failed';
        item.error = msg;
        logBatch(batch, 'error', `Slot ${item.slotIndex} failed: ${msg}`);
        // Pause batch cleanly so user can inspect and fix in Manual Mode
        batch.status = 'paused';
        saveBatchSession(batch);
        updateAppState((draft) => {
          draft.operationMode = 'manual';
          draft.batchSize = 1;
          draft.pipelineState = 'PAUSED';
        });
        return;
      }
    }

    batch = loadBatchSession(batchId);
    if (batch) {
      batch.status = 'completed';
      logBatch(batch, 'info', `All ${batch.batchSize} Shorts completed and scheduled on YouTube!`);
      updateAppState((draft) => {
        draft.operationMode = 'manual';
        draft.batchSize = 1;
        draft.pipelineState = 'IDLE';
      });
    }
  } finally {
    batchRunning = false;
  }
}
