import cookieParser from 'cookie-parser';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  BGM_MOODS,
  RENDER_FPS_OPTIONS,
  RENDER_RESOLUTIONS,
  ShotPlanSchema,
  TTS_PROVIDER_MODES,
  getRenderResolutionSpec,
  normalizeRenderFps,
  retargetShotPlanForRender,
  type BgmMood,
  type CharacterPlacement,
  type RenderFps,
  type RenderResolutionId,
  type ScriptDraft,
  type TopicCandidate,
  type TtsProviderMode,
  type VisualMode,
} from '../shared/schemas.ts';
import { mixAndMasterBroadcastAudio } from './services/audioMixer.ts';
import {
  isBatchActive,
  requestPauseAndSwitchToManual,
  startWeeklyBatchAutomation,
} from './services/batchOrchestrator.ts';
import { clearVerificationFreeze } from './services/captchaGuard.ts';
import { generateCuriosityTopics } from './services/curiosityTopicAgent.ts';
import { buildPlanMarkdown, generateDynamicShotPlan } from './services/directorAgent.ts';
import { composeDynamicBgmWav, renderMoodPreviewWavBuffer } from './services/dynamicBgmComposer.ts';
import {
  getLlmBridgeStatus,
  normalizeShotPlanTimeline,
  pingOmniroute,
  sanitizeOmnirouteUrl,
} from './services/llmBridge.ts';
import {
  finalizeBrowserFrameSession,
  getRenderEnvironmentDiagnostics,
  renderNative2kVideoWithPlaywright,
  saveBrowserFramePng,
  startBrowserFrameSession,
} from './services/renderService.ts';
import { analyzeSampleVideo, listAvailableSampleVideos } from './services/sampleAnalyzer.ts';
import {
  generateSceneVisualsForPlan,
  getImageGenProviderStatus,
  getSceneVisualsProgress,
  regenerateSingleShotVisual,
  saveUploadedShotBackdrop,
} from './services/sceneImageGen.ts';
import { generateGuardedScript, validateScriptGuard } from './services/scriptAgent.ts';
import {
  recordPublishedVideoToLedger,
  syncRealYouTubeMetricsAndLearn,
} from './services/selfLearningEngine.ts';
import {
  renderProceduralSfxWavBuffer,
  renderSfxTimelineWav,
  scanAndIndexSfxLibrary,
} from './services/sfxLibrary.ts';
import {
  SAMPLES_DIR,
  SCENES_DIR,
  SFX_DIR,
  WORK_DIR,
  appendTopicHistory,
  createEmptyProject,
  ensureDirectories,
  listBatchSessions,
  listStyleBlueprints,
  loadAppState,
  loadBatchSession,
  loadLearningMemory,
  loadOptimalSchedule,
  loadTopicHistory,
  migrateDeprecatedModelName,
  safeResolveInDir,
  updateAppState,
  writeJsonAtomic,
} from './services/stateStore.ts';
import {
  fetchElevenLabsAccountVoices,
  generateVoiceover,
  getTtsProvidersAvailability,
  ingestManualVoiceover,
} from './services/ttsService.ts';
import { analyzeOptimalUploadTime } from './services/uploadTimingAgent.ts';
import {
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  disconnectYouTube,
  exchangeCodeAndPersistTokens,
  fetchChannelVideos,
  generateYouTubeAuthUrl,
  getYouTubeStatus,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  uploadShortToYouTube,
} from './services/youtubeService.ts';

const STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

let activeServerPort = Number(process.env['PORT'] || 3000);
let liveRenderProgress: { active: boolean; pct: number; message: string } = {
  active: false,
  pct: 0,
  message: '',
};

export async function createStudioApp() {
  ensureDirectories();
  scanAndIndexSfxLibrary();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '25mb' }));
  app.use(cookieParser());

  // Safe Multer upload instances (strictly confined storage + file size caps)
  const sampleUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, SAMPLES_DIR),
      filename: (_req, file, cb) => {
        const clean = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
        cb(null, `${Date.now()}_${clean}`);
      },
    }),
    limits: { fileSize: 150 * 1024 * 1024 },
  });

  const sfxUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, SFX_DIR),
      filename: (_req, file, cb) => {
        const clean = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
        cb(null, clean);
      },
    }),
    limits: { fileSize: 25 * 1024 * 1024 },
  });

  const voiceUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, WORK_DIR),
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase() || '.mp3';
        cb(null, `manual_voice_${Date.now()}${ext}`);
      },
    }),
    limits: { fileSize: 40 * 1024 * 1024 },
  });

  const sceneImageUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024 },
  });

  // =========================================================================
  // 1. BOOTSTRAP STATE, DIAGNOSTICS & MODE SWITCH
  // =========================================================================
  app.get('/api/state', async (_req, res) => {
    try {
      const state = loadAppState();
      const [llmStatus, envDiag] = await Promise.all([
        getLlmBridgeStatus(),
        getRenderEnvironmentDiagnostics(),
      ]);
      const ytStatus = getYouTubeStatus();
      const memory = loadLearningMemory();
      const optimalSchedule = loadOptimalSchedule();
      const styleBlueprints = listStyleBlueprints();
      const sfxLibrary = scanAndIndexSfxLibrary();
      const activeBatch = state.activeBatchId ? loadBatchSession(state.activeBatchId) : null;

      const sanitizedState = {
        ...state,
        settings: {
          ...state.settings,
          hfToken: undefined,
        },
      };

      res.json({
        state: sanitizedState,
        llmStatus,
        ytStatus,
        envDiag,
        ttsAvailability: getTtsProvidersAvailability(),
        imageGenStatus: getImageGenProviderStatus(),
        memory,
        optimalSchedule,
        styleBlueprints,
        availableSamples: listAvailableSampleVideos(),
        sfxLibrary,
        activeBatch,
        batches: listBatchSessions().slice(0, 10),
        topicHistoryCount: loadTopicHistory().length,
        renderProgress: liveRenderProgress,
        batchRunning: isBatchActive(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load state' });
    }
  });

  app.post('/api/settings', (req, res) => {
    try {
      const incoming = { ...((req.body || {}) as Record<string, unknown>) };
      const clearHfToken = incoming.clearHfToken === true;
      delete incoming.clearHfToken;

      if (typeof incoming.omnirouteBaseUrl === 'string' && incoming.omnirouteBaseUrl.trim()) {
        incoming.omnirouteBaseUrl = sanitizeOmnirouteUrl(incoming.omnirouteBaseUrl);
      }
      if (typeof incoming.omnirouteModel === 'string' && incoming.omnirouteModel.trim()) {
        incoming.omnirouteModel = migrateDeprecatedModelName(incoming.omnirouteModel);
      }
      if (typeof incoming.hfToken === 'string') {
        const trimmedTok = incoming.hfToken.trim();
        if (trimmedTok) {
          incoming.hfToken = trimmedTok;
        } else {
          delete incoming.hfToken;
        }
      } else {
        delete incoming.hfToken;
      }
      if (
        incoming.ttsProvider !== undefined &&
        (typeof incoming.ttsProvider !== 'string' ||
          !(TTS_PROVIDER_MODES as readonly string[]).includes(incoming.ttsProvider))
      ) {
        delete incoming.ttsProvider;
      }
      if (
        incoming.resolution !== undefined &&
        (typeof incoming.resolution !== 'string' ||
          !RENDER_RESOLUTIONS.some((r) => r.id === incoming.resolution))
      ) {
        delete incoming.resolution;
      }
      if (incoming.renderFps !== undefined) {
        const parsedFps = Number(incoming.renderFps);
        if ((RENDER_FPS_OPTIONS as readonly number[]).includes(parsedFps)) {
          incoming.renderFps = parsedFps;
        } else {
          delete incoming.renderFps;
        }
      }
      const updated = updateAppState((draft) => {
        const existingHfToken = draft.settings.hfToken;
        draft.settings = {
          ...draft.settings,
          ...(incoming as Partial<typeof draft.settings>),
        };
        if (clearHfToken) {
          delete draft.settings.hfToken;
        } else if (incoming.hfToken === undefined && existingHfToken) {
          draft.settings.hfToken = existingHfToken;
        }
        if (typeof incoming.ttsProvider === 'string') {
          draft.settings.ttsProviderLockedByUser = incoming.ttsProvider !== 'edge_tts';
        }
        draft.settings.batchSize = Math.max(7, Math.min(14, Number(draft.settings.batchSize) || 7));
      });
      res.json({
        ok: true,
        settings: { ...updated.settings, hfToken: undefined },
        imageGenStatus: getImageGenProviderStatus(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid settings' });
    }
  });

  app.get('/api/llm/ping-omniroute', async (_req, res) => {
    const result = await pingOmniroute();
    const status = await getLlmBridgeStatus();
    res.json({ ping: result, llmStatus: status });
  });

  app.post('/api/mode/manual', (_req, res) => {
    const batch = requestPauseAndSwitchToManual();
    res.json({ ok: true, state: loadAppState(), activeBatch: batch });
  });

  app.post('/api/mode/auto/start', async (req, res) => {
    try {
      const { batchSize, resumeBatchId } = (req.body || {}) as {
        batchSize?: number;
        resumeBatchId?: string;
      };
      const batch = await startWeeklyBatchAutomation({
        batchSize,
        resumeBatchId,
        serverPort: activeServerPort,
      });
      res.json({ ok: true, batch, state: loadAppState() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to start 7-day automation' });
    }
  });

  app.post('/api/verification/resume', (_req, res) => {
    const { resumedBatchId } = clearVerificationFreeze();
    res.json({ ok: true, resumedBatchId, state: loadAppState() });
  });

  // =========================================================================
  // 2. OFFICIAL GOOGLE OAUTH2 & YOUTUBE DATA / ANALYTICS API
  // =========================================================================
  app.get('/api/auth/url', (_req, res) => {
    try {
      const { state, nonce } = createOAuthState();
      res.cookie(STATE_COOKIE_NAME, nonce, {
        ...STATE_COOKIE_OPTIONS,
        maxAge: 10 * 60 * 1000,
      });
      const url = generateYouTubeAuthUrl(state);
      res.json({ url });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'OAuth URL error' });
    }
  });

  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_OPTIONS);

    if (error || !code || !consumeOAuthState(state, stateNonce)) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, error || 'Invalid or expired OAuth state'));
      return;
    }

    try {
      await exchangeCodeAndPersistTokens(code);
      clearVerificationFreeze();
      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      console.error('YouTube OAuth callback error:', err);
      res
        .status(500)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            err instanceof Error ? err.message : 'Token exchange failed',
          ),
        );
    }
  });

  app.get('/api/auth/status', (_req, res) => {
    res.json(getYouTubeStatus());
  });

  app.post('/api/auth/disconnect', (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    disconnectYouTube();
    res.json({ ok: true, ytStatus: getYouTubeStatus() });
  });

  app.get('/api/youtube/videos', async (_req, res) => {
    try {
      const videos = await fetchChannelVideos(25);
      res.json({ videos });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to fetch videos' });
    }
  });

  app.post('/api/learning/sync', async (_req, res) => {
    try {
      const result = await syncRealYouTubeMetricsAndLearn();
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Analytics sync failed' });
    }
  });

  app.post('/api/timing/analyze', async (req, res) => {
    try {
      const { manualOverrideTimeLocal } = (req.body || {}) as {
        manualOverrideTimeLocal?: string;
      };
      const settings = loadAppState().settings;
      const plan = await analyzeOptimalUploadTime(
        manualOverrideTimeLocal === '' ? undefined : manualOverrideTimeLocal,
        settings.batchSize,
      );
      res.json({ plan });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Timing analysis failed' });
    }
  });

  // =========================================================================
  // 3. MANUAL WORKBENCH (1-VIDEO STEP-BY-STEP STAGES 1 -> 6)
  // =========================================================================
  app.post('/api/workbench/new', (_req, res) => {
    const state = updateAppState((draft) => {
      draft.operationMode = 'manual';
      draft.batchSize = 1;
      draft.currentProject = createEmptyProject();
    });
    res.json({ ok: true, project: state.currentProject });
  });

  // Stage 1: Generate 10 What/How/Why candidates with dual hooks
  app.post('/api/workbench/stage1/generate', async (req, res) => {
    try {
      const { nicheFocus } = (req.body || {}) as { nicheFocus?: string };
      updateAppState((d) => {
        d.currentProject.stageStatus[1] = 'running';
        d.currentProject.stageError = undefined;
      });
      const out = await generateCuriosityTopics({ nicheFocus, count: 10 });
      const state = updateAppState((d) => {
        d.currentProject.candidates = out.candidates;
        d.currentProject.selectedCandidate = out.candidates[0] || null;
        d.currentProject.stageStatus[1] = 'ready';
        d.currentProject.currentStage = 1;
      });
      res.json({ ok: true, providerUsed: out.providerUsed, project: state.currentProject });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Stage 1 generation failed';
      updateAppState((d) => {
        d.currentProject.stageStatus[1] = 'error';
        d.currentProject.stageError = msg;
      });
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/workbench/stage1/save', (req, res) => {
    const { selectedCandidate, approve } = req.body as {
      selectedCandidate: TopicCandidate;
      approve?: boolean;
    };
    const state = updateAppState((d) => {
      d.currentProject.selectedCandidate = selectedCandidate;
      d.currentProject.stageStatus[1] = approve ? 'approved' : 'ready';
      if (approve) d.currentProject.currentStage = 2;
    });
    res.json({ ok: true, project: state.currentProject });
  });

  // Stage 2: Credit-Saver Script & Dad-Joke/Meme Layer
  app.post('/api/workbench/stage2/generate', async (req, res) => {
    try {
      const { customNotes } = (req.body || {}) as { customNotes?: string };
      const candidate = loadAppState().currentProject.selectedCandidate;
      if (!candidate) {
        res.status(400).json({ error: 'Select or edit a topic in Stage 1 first.' });
        return;
      }
      updateAppState((d) => {
        d.currentProject.stageStatus[2] = 'running';
        d.currentProject.stageError = undefined;
      });
      const out = await generateGuardedScript({ candidate, customNotes });
      const state = updateAppState((d) => {
        d.currentProject.scriptDraft = out.draft;
        d.currentProject.stageStatus[2] = 'ready';
        d.currentProject.currentStage = 2;
      });
      res.json({ ok: true, providerUsed: out.providerUsed, project: state.currentProject });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Stage 2 script generation failed';
      updateAppState((d) => {
        d.currentProject.stageStatus[2] = 'error';
        d.currentProject.stageError = msg;
      });
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/workbench/stage2/save', (req, res) => {
    const { scriptDraft, approve } = req.body as { scriptDraft: ScriptDraft; approve?: boolean };
    const guard = validateScriptGuard(scriptDraft.scriptWithEmotionTags);
    const updatedDraft: ScriptDraft = {
      ...scriptDraft,
      cleanSpokenScript: guard.cleanText,
      wordCount: guard.wordCount,
      charCount: guard.charCount,
      estimatedDurationSec: guard.estimatedDurationSec,
    };
    const state = updateAppState((d) => {
      d.currentProject.scriptDraft = updatedDraft;
      d.currentProject.stageStatus[2] = approve ? 'approved' : 'ready';
      if (approve) d.currentProject.currentStage = 3;
    });
    res.json({ ok: true, guard, project: state.currentProject });
  });

  // Stage 3: Voiceover (Cartesia Primary/Backup -> ElevenLabs -> Free Edge-TTS / Manual MP3 Drop-In)
  app.get('/api/voices', async (req, res) => {
    const gender = req.query['gender'] === 'male' || req.query['gender'] === 'female'
      ? req.query['gender']
      : undefined;
    const out = await fetchElevenLabsAccountVoices(gender);
    res.json(out);
  });

  app.post('/api/workbench/stage3/generate', async (req, res) => {
    try {
      const currentState = loadAppState();
      const draft = currentState.currentProject.scriptDraft;
      if (!draft) {
        res.status(400).json({ error: 'Complete Stage 2 script first.' });
        return;
      }
      const body = (req.body || {}) as { ttsProvider?: unknown };
      const requestedProvider =
        typeof body.ttsProvider === 'string' &&
        (TTS_PROVIDER_MODES as readonly string[]).includes(body.ttsProvider)
          ? (body.ttsProvider as TtsProviderMode)
          : currentState.settings.ttsProvider || 'edge_tts';

      updateAppState((d) => {
        d.settings.ttsProvider = requestedProvider;
        if (typeof body.ttsProvider === 'string') {
          d.settings.ttsProviderLockedByUser = requestedProvider !== 'edge_tts';
        }
        d.currentProject.stageStatus[3] = 'running';
        d.currentProject.stageError = undefined;
      });
      const out = await generateVoiceover({
        scriptDraft: draft,
        ttsProvider: requestedProvider,
        explicitUserTrigger: true,
      });
      const state = updateAppState((d) => {
        d.currentProject.phrases = out.phrases;
        d.currentProject.voiceAudioUrl = out.voiceAudioUrl;
        d.currentProject.captionsSrtUrl = out.captionsSrtUrl;
        d.currentProject.voiceStatusBadge = out.statusBadge;
        d.currentProject.stageStatus[3] = 'ready';
        d.currentProject.currentStage = 3;
      });
      res.json({
        ok: true,
        statusBadge: out.statusBadge,
        warning: out.warning,
        project: state.currentProject,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Voiceover synthesis failed';
      updateAppState((d) => {
        d.currentProject.stageStatus[3] = 'error';
        d.currentProject.stageError = msg;
      });
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/workbench/stage3/manual-upload', voiceUpload.single('audio'), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No audio file uploaded.' });
        return;
      }
      const draft = loadAppState().currentProject.scriptDraft;
      if (!draft) {
        res.status(400).json({ error: 'Complete Stage 2 script before dropping in manual voiceover.' });
        return;
      }
      const out = await ingestManualVoiceover({
        uploadedFilePath: req.file.path,
        scriptDraft: draft,
        originalName: req.file.originalname,
      });
      const state = updateAppState((d) => {
        d.currentProject.phrases = out.phrases;
        d.currentProject.voiceAudioUrl = out.voiceAudioUrl;
        d.currentProject.captionsSrtUrl = out.captionsSrtUrl;
        d.currentProject.voiceStatusBadge = out.statusBadge;
        d.currentProject.stageStatus[3] = 'ready';
        d.currentProject.currentStage = 3;
      });
      res.json({ ok: true, statusBadge: out.statusBadge, project: state.currentProject });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Manual voiceover ingest failed' });
    }
  });

  app.post('/api/workbench/stage3/approve', (_req, res) => {
    const state = updateAppState((d) => {
      d.currentProject.stageStatus[3] = 'approved';
      d.currentProject.currentStage = 4;
    });
    res.json({ ok: true, project: state.currentProject });
  });

  // Stage 4: Dynamic Director Shot Plan, BGM Mood Timeline & SFX Timeline
  app.post('/api/workbench/stage4/generate', async (req, res) => {
    try {
      const { customNotes } = (req.body || {}) as { customNotes?: string };
      const project = loadAppState().currentProject;
      if (!project.scriptDraft || !project.phrases) {
        res.status(400).json({ error: 'Complete Stage 2 script and Stage 3 voiceover first.' });
        return;
      }
      updateAppState((d) => {
        d.currentProject.stageStatus[4] = 'running';
        d.currentProject.stageError = undefined;
      });
      const dirRes = await generateDynamicShotPlan({
        scriptDraft: project.scriptDraft,
        phrases: project.phrases,
        customNotes,
      });

      // Immediately compose real Dynamic BGM & Hybrid SFX timelines so user can audition in Stage 4!
      const bgmRes = await composeDynamicBgmWav({
        shotPlan: dirRes.shotPlan,
        durationSec: project.phrases.durationSec,
      });
      const sfxRes = await renderSfxTimelineWav({
        shotPlan: dirRes.shotPlan,
        durationSec: project.phrases.durationSec,
      });
      const masterRes = await mixAndMasterBroadcastAudio({
        voiceWavPath: path.join(WORK_DIR, 'voice.wav'),
        bgmWavPath: bgmRes.filePath,
        sfxWavPath: sfxRes.filePath,
      });

      const state = updateAppState((d) => {
        d.currentProject.shotPlan = dirRes.shotPlan;
        d.currentProject.planMarkdown = dirRes.planMarkdown;
        d.currentProject.bgmAudioUrl = `/api/work/bgm_dynamic.wav?t=${Date.now()}`;
        d.currentProject.sfxTimelineUrl = `/api/work/sfx_timeline.wav?t=${Date.now()}`;
        d.currentProject.masterAudioUrl = masterRes.masterAudioUrl;
        d.currentProject.stageStatus[4] = 'ready';
        d.currentProject.currentStage = 4;
      });

      res.json({
        ok: true,
        providerUsed: dirRes.providerUsed,
        sfxStats: {
          cuesPlaced: sfxRes.cuesPlaced,
          localCuesUsed: sfxRes.localCuesUsed,
          proceduralCuesUsed: sfxRes.proceduralCuesUsed,
        },
        project: state.currentProject,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Director shot plan failed';
      updateAppState((d) => {
        d.currentProject.stageStatus[4] = 'error';
        d.currentProject.stageError = msg;
      });
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/workbench/stage4/save-shots', async (req, res) => {
    try {
      const { shotPlan, rebuildAudio, approve } = req.body as {
        shotPlan: unknown;
        rebuildAudio?: boolean;
        approve?: boolean;
      };
      const parsed = ShotPlanSchema.parse(shotPlan);
      const phrases = loadAppState().currentProject.phrases;
      const normalized = phrases ? normalizeShotPlanTimeline(parsed, phrases) : parsed;

      writeJsonAtomic(path.join(WORK_DIR, 'shots.json'), normalized);
      const planMarkdown = buildPlanMarkdown(normalized);
      fs.writeFileSync(path.join(WORK_DIR, 'PLAN.md'), planMarkdown, 'utf8');

      let masterAudioUrl = loadAppState().currentProject.masterAudioUrl;
      if (rebuildAudio && phrases && fs.existsSync(path.join(WORK_DIR, 'voice.wav'))) {
        const bgmRes = await composeDynamicBgmWav({
          shotPlan: normalized,
          durationSec: phrases.durationSec,
        });
        const sfxRes = await renderSfxTimelineWav({
          shotPlan: normalized,
          durationSec: phrases.durationSec,
        });
        const masterRes = await mixAndMasterBroadcastAudio({
          voiceWavPath: path.join(WORK_DIR, 'voice.wav'),
          bgmWavPath: bgmRes.filePath,
          sfxWavPath: sfxRes.filePath,
        });
        masterAudioUrl = masterRes.masterAudioUrl;
      }

      const state = updateAppState((d) => {
        d.currentProject.shotPlan = normalized;
        d.currentProject.planMarkdown = planMarkdown;
        d.currentProject.bgmAudioUrl = `/api/work/bgm_dynamic.wav?t=${Date.now()}`;
        d.currentProject.sfxTimelineUrl = `/api/work/sfx_timeline.wav?t=${Date.now()}`;
        d.currentProject.masterAudioUrl = masterAudioUrl;
        d.currentProject.stageStatus[4] = approve ? 'approved' : 'ready';
        if (approve) d.currentProject.currentStage = 5;
      });
      res.json({ ok: true, project: state.currentProject });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid shot plan update' });
    }
  });

  // Hybrid 2.5D Diorama Scene Image Generation Endpoints (Explicit Manual Click Only — ZERO auto-trigger on boot!)
  app.get('/api/shots/visuals-progress', (_req, res) => {
    res.json(getSceneVisualsProgress());
  });

  app.post('/api/shots/generate-visuals', async (req, res) => {
    try {
      const { forceRegenerate } = (req.body || {}) as { forceRegenerate?: boolean };
      const project = loadAppState().currentProject;
      if (!project.shotPlan) {
        res.status(400).json({ error: 'Generate Stage 4 Shot Plan before creating 9:16 scene visuals.' });
        return;
      }
      const result = await generateSceneVisualsForPlan({
        shotPlan: project.shotPlan,
        forceRegenerate: Boolean(forceRegenerate),
      });
      const state = loadAppState();
      res.json({
        ok: true,
        generatedCount: result.generatedCount,
        cachedCount: result.cachedCount,
        failedCount: result.failedCount,
        errors: result.errors,
        modelsUsed: result.modelsUsed,
        shotPlan: result.shotPlan,
        project: state.currentProject,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Scene visual generation failed',
      });
    }
  });

  app.post('/api/shots/:shotIndex/regenerate-visual', async (req, res) => {
    try {
      const shotIndex = Number(req.params.shotIndex);
      if (!Number.isInteger(shotIndex) || shotIndex < 0) {
        res.status(400).json({ error: 'Invalid shotIndex parameter.' });
        return;
      }
      const body = (req.body || {}) as {
        sceneImagePrompt?: string;
        visualMode?: VisualMode;
        characterPlacement?: CharacterPlacement;
      };
      const result = await regenerateSingleShotVisual({
        shotIndex,
        sceneImagePrompt: body.sceneImagePrompt,
        visualMode: body.visualMode,
        characterPlacement: body.characterPlacement,
      });
      const state = loadAppState();
      res.json({
        ok: true,
        shot: result.shot,
        modelUsed: result.modelUsed,
        shotPlan: result.shotPlan,
        project: state.currentProject,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Single shot visual regeneration failed',
      });
    }
  });

  app.post(
    '/api/shots/:shotIndex/upload-visual',
    sceneImageUpload.single('image'),
    (req, res) => {
      try {
        const shotIndex = Number(req.params.shotIndex);
        if (!Number.isInteger(shotIndex) || shotIndex < 0) {
          res.status(400).json({ error: 'Invalid shotIndex parameter.' });
          return;
        }
        if (!req.file?.buffer || req.file.buffer.length === 0) {
          res.status(400).json({ error: 'No image file uploaded.' });
          return;
        }
        const result = saveUploadedShotBackdrop({
          shotIndex,
          buffer: req.file.buffer,
        });
        const state = loadAppState();
        res.json({
          ok: true,
          shot: result.shot,
          shotPlan: result.shotPlan,
          project: state.currentProject,
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Shot image upload failed',
        });
      }
    },
  );

  // Stage 5: Audio Mix Rebuild + Native 2K Playwright Render + Browser-GPU Frame Streaming
  app.post('/api/workbench/stage5/remix-audio', async (_req, res) => {
    try {
      const project = loadAppState().currentProject;
      if (!project.shotPlan || !project.phrases) {
        res.status(400).json({ error: 'Shot plan & voiceover required to mix audio.' });
        return;
      }
      const bgmRes = await composeDynamicBgmWav({
        shotPlan: project.shotPlan,
        durationSec: project.phrases.durationSec,
      });
      const sfxRes = await renderSfxTimelineWav({
        shotPlan: project.shotPlan,
        durationSec: project.phrases.durationSec,
      });
      const masterRes = await mixAndMasterBroadcastAudio({
        voiceWavPath: path.join(WORK_DIR, 'voice.wav'),
        bgmWavPath: bgmRes.filePath,
        sfxWavPath: sfxRes.filePath,
      });
      const state = updateAppState((d) => {
        d.currentProject.bgmAudioUrl = `/api/work/bgm_dynamic.wav?t=${Date.now()}`;
        d.currentProject.sfxTimelineUrl = `/api/work/sfx_timeline.wav?t=${Date.now()}`;
        d.currentProject.masterAudioUrl = masterRes.masterAudioUrl;
      });
      res.json({ ok: true, project: state.currentProject, masterRes });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Audio mix failed' });
    }
  });

  app.post('/api/workbench/stage5/render-playwright', async (req, res) => {
    try {
      const currentState = loadAppState();
      const project = currentState.currentProject;
      if (!project.shotPlan || !project.phrases) {
        res.status(400).json({ error: 'Complete Stage 4 Shot Plan before rendering video.' });
        return;
      }
      const body = (req.body || {}) as { resolution?: string; fps?: number };
      const chosenResSpec = getRenderResolutionSpec(body.resolution || currentState.settings.resolution);
      const chosenFps: RenderFps = normalizeRenderFps(body.fps ?? currentState.settings.renderFps);

      const masterWav = path.join(WORK_DIR, 'master_audio.wav');
      if (!fs.existsSync(masterWav)) {
        const bgmRes = await composeDynamicBgmWav({
          shotPlan: project.shotPlan,
          durationSec: project.phrases.durationSec,
        });
        const sfxRes = await renderSfxTimelineWav({
          shotPlan: project.shotPlan,
          durationSec: project.phrases.durationSec,
        });
        await mixAndMasterBroadcastAudio({
          voiceWavPath: path.join(WORK_DIR, 'voice.wav'),
          bgmWavPath: bgmRes.filePath,
          sfxWavPath: sfxRes.filePath,
        });
      }

      liveRenderProgress = {
        active: true,
        pct: 1,
        message: `Starting Playwright render (${chosenResSpec.shortLabel} @ ${chosenFps}fps)...`,
      };
      updateAppState((d) => {
        d.settings.resolution = chosenResSpec.id as RenderResolutionId;
        d.settings.renderFps = chosenFps;
        d.currentProject.stageStatus[5] = 'running';
        d.currentProject.stageError = undefined;
      });

      const out = await renderNative2kVideoWithPlaywright({
        shotPlan: project.shotPlan,
        masterAudioPath: masterWav,
        captionsSrtPath: path.join(WORK_DIR, 'captions.srt'),
        serverPort: activeServerPort,
        resolution: chosenResSpec.id,
        fps: chosenFps,
        onProgress: (pct, message) => {
          liveRenderProgress = { active: pct < 100, pct, message };
        },
      });

      const state = updateAppState((d) => {
        d.currentProject.finalVideoUrl = out.finalVideoUrl;
        d.currentProject.contactSheetUrl = out.contactSheetUrl;
        d.currentProject.renderVerification = out.verification;
        d.currentProject.stageStatus[5] = 'ready';
        d.currentProject.currentStage = 5;
      });
      liveRenderProgress = { active: false, pct: 100, message: 'Complete' };
      res.json({ ok: true, project: state.currentProject });
    } catch (err) {
      liveRenderProgress = { active: false, pct: 0, message: '' };
      const msg = err instanceof Error ? err.message : 'Render failed';
      updateAppState((d) => {
        d.currentProject.stageStatus[5] = 'error';
        d.currentProject.stageError = msg;
      });
      res.status(400).json({ error: msg });
    }
  });

  // Browser-GPU Real WebGL Frame Capture Endpoints (exact same Three.js + ffmpeg pipeline)
  app.post('/api/render/browser-session/start', (req, res) => {
    const currentState = loadAppState();
    const project = currentState.currentProject;
    if (!project.shotPlan) {
      res.status(400).json({ error: 'No active shot plan to render.' });
      return;
    }
    const body = (req.body || {}) as { resolution?: string; fps?: number };
    const chosenResSpec = getRenderResolutionSpec(body.resolution || currentState.settings.resolution);
    const chosenFps: RenderFps = normalizeRenderFps(body.fps ?? currentState.settings.renderFps);
    const retargetedPlan = retargetShotPlanForRender(project.shotPlan, chosenResSpec.id, chosenFps);

    updateAppState((d) => {
      d.settings.resolution = chosenResSpec.id as RenderResolutionId;
      d.settings.renderFps = chosenFps;
    });

    const sessionId = startBrowserFrameSession({
      width: retargetedPlan.width,
      height: retargetedPlan.height,
      fps: retargetedPlan.fps,
      crf: chosenResSpec.crf,
    });
    res.json({
      sessionId,
      width: retargetedPlan.width,
      height: retargetedPlan.height,
      fps: retargetedPlan.fps,
      totalFrames: retargetedPlan.totalFrames,
      shotPlan: retargetedPlan,
    });
  });

  app.post(
    '/api/render/browser-session/:sessionId/frame/:frameIndex',
    express.raw({ type: 'image/png', limit: '20mb' }),
    (req, res) => {
      try {
        const sessionId = req.params.sessionId;
        const frameIndex = Number(req.params.frameIndex);
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          res.status(400).json({ error: 'Empty PNG frame payload.' });
          return;
        }
        saveBrowserFramePng(sessionId, frameIndex, req.body);
        res.json({ ok: true });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Frame save failed' });
      }
    },
  );

  app.post('/api/render/browser-session/:sessionId/finalize', async (req, res) => {
    try {
      const project = loadAppState().currentProject;
      if (!project.shotPlan || !project.phrases) {
        res.status(400).json({ error: 'Missing shot plan or audio.' });
        return;
      }
      const masterWav = path.join(WORK_DIR, 'master_audio.wav');
      if (!fs.existsSync(masterWav)) {
        const bgmRes = await composeDynamicBgmWav({
          shotPlan: project.shotPlan,
          durationSec: project.phrases.durationSec,
        });
        const sfxRes = await renderSfxTimelineWav({
          shotPlan: project.shotPlan,
          durationSec: project.phrases.durationSec,
        });
        await mixAndMasterBroadcastAudio({
          voiceWavPath: path.join(WORK_DIR, 'voice.wav'),
          bgmWavPath: bgmRes.filePath,
          sfxWavPath: sfxRes.filePath,
        });
      }
      const body = (req.body || {}) as { skipSrtBurnIn?: boolean };
      const out = await finalizeBrowserFrameSession({
        sessionId: req.params.sessionId,
        masterAudioPath: masterWav,
        captionsSrtPath: path.join(WORK_DIR, 'captions.srt'),
        skipSrtBurnIn: Boolean(body.skipSrtBurnIn),
      });
      const state = updateAppState((d) => {
        d.currentProject.finalVideoUrl = out.finalVideoUrl;
        d.currentProject.contactSheetUrl = out.contactSheetUrl;
        d.currentProject.renderVerification = out.verification;
        d.currentProject.stageStatus[5] = 'ready';
        d.currentProject.currentStage = 5;
      });
      res.json({ ok: true, project: state.currentProject });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Finalize failed' });
    }
  });

  app.post('/api/workbench/stage5/approve', (_req, res) => {
    const state = updateAppState((d) => {
      d.currentProject.stageStatus[5] = 'approved';
      d.currentProject.currentStage = 6;
    });
    res.json({ ok: true, project: state.currentProject });
  });

  // Stage 6: Real YouTube Data API v3 Upload & Schedule
  app.post('/api/workbench/stage6/upload', async (req, res) => {
    try {
      const project = loadAppState().currentProject;
      if (!project.scriptDraft) {
        res.status(400).json({ error: 'Missing script & YouTube metadata.' });
        return;
      }
      const finalVideoPath = path.join(WORK_DIR, 'final_2k.mp4');
      if (!fs.existsSync(finalVideoPath)) {
        res.status(400).json({ error: 'Rendered 2K MP4 not found. Complete Stage 5 render first.' });
        return;
      }

      const { title, description, hashtags, tags, categoryId, publishAtIsoUtc, privacyStatus } =
        (req.body || {}) as {
          title?: string;
          description?: string;
          hashtags?: string[];
          tags?: string[];
          categoryId?: '27' | '24';
          publishAtIsoUtc?: string;
          privacyStatus?: 'private' | 'unlisted' | 'public';
        };

      const meta = project.scriptDraft.youtubeMetadata;
      const finalHashtags = hashtags || meta.hashtags;
      const finalDesc = `${description || meta.description}\n\n${finalHashtags.join(' ')}`;

      updateAppState((d) => {
        d.currentProject.stageStatus[6] = 'running';
        d.currentProject.stageError = undefined;
      });

      const uploaded = await uploadShortToYouTube({
        videoFilePath: finalVideoPath,
        title: title || meta.title,
        description: finalDesc,
        tags: tags || meta.tags,
        categoryId: categoryId || meta.categoryId,
        defaultLanguage: meta.defaultLanguage || 'en',
        publishAtIsoUtc,
        privacyStatus: privacyStatus || 'private',
      });

      appendTopicHistory({
        topic: project.scriptDraft.topic,
        createdAt: new Date().toISOString(),
        youtubeVideoId: uploaded.youtubeVideoId,
        projectId: project.projectId,
      });

      recordPublishedVideoToLedger({
        youtubeVideoId: uploaded.youtubeVideoId,
        title: title || meta.title,
        topic: project.scriptDraft.topic,
        verbalHook: project.scriptDraft.verbalHook,
        visualHook: project.scriptDraft.visualHook,
        humorStyle: project.scriptDraft.humorBeats.map((h) => h.hudSticker).join(', '),
        transitionProfile: project.shotPlan
          ? Array.from(new Set(project.shotPlan.shots.map((s) => s.transitionOut)))
          : [],
        bgmMoodArc: project.shotPlan ? project.shotPlan.shots.map((s) => s.bgmMood) : [],
        avgShotDuration:
          project.shotPlan && project.phrases
            ? Math.round((project.phrases.durationSec / Math.max(1, project.shotPlan.shots.length)) * 100) /
              100
            : 0,
        durationSec: project.phrases?.durationSec || 0,
        voiceGender: project.phrases?.voiceGender || 'male',
        publishedAt: uploaded.publishAt,
        scheduledPublishAt: uploaded.publishAt,
        privacyStatus: uploaded.privacyStatus,
      });

      const state = updateAppState((d) => {
        d.currentProject.uploadResult = {
          ...uploaded,
          uploadedAt: new Date().toISOString(),
        };
        d.currentProject.stageStatus[6] = 'approved';
      });
      res.json({ ok: true, project: state.currentProject, uploaded });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'YouTube upload failed';
      updateAppState((d) => {
        d.currentProject.stageStatus[6] = 'error';
        d.currentProject.stageError = msg;
      });
      res.status(400).json({ error: msg });
    }
  });

  // =========================================================================
  // 4. SAMPLE VIDEO STYLE & TRANSITION CLONER
  // =========================================================================
  app.post('/api/samples/upload', sampleUpload.single('video'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'No video file uploaded.' });
      return;
    }
    res.json({
      ok: true,
      filename: req.file.filename,
      absolutePath: req.file.path,
      availableSamples: listAvailableSampleVideos(),
    });
  });

  app.post('/api/samples/analyze', async (req, res) => {
    try {
      const { sampleId, blueprintName } = (req.body || {}) as {
        sampleId?: string;
        blueprintName?: string;
      };
      const samples = listAvailableSampleVideos();
      const target = sampleId ? samples.find((s) => s.id === sampleId) : samples[0];
      if (!target) {
        res.status(400).json({ error: 'Sample video not found. Upload sample.mp4 first.' });
        return;
      }
      const result = await analyzeSampleVideo({
        videoAbsolutePath: target.absolutePath,
        blueprintName: blueprintName || target.filename,
      });
      res.json({
        ok: true,
        blueprint: result.blueprint,
        providerUsed: result.providerUsed,
        styleBlueprints: listStyleBlueprints(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Sample analysis failed' });
    }
  });

  app.post('/api/samples/select-blueprint', (req, res) => {
    const { blueprintId } = req.body as { blueprintId: string | null };
    const state = updateAppState((d) => {
      d.settings.activeStyleBlueprintId = blueprintId;
    });
    res.json({ ok: true, activeStyleBlueprintId: state.settings.activeStyleBlueprintId });
  });

  app.get('/api/samples/file/:filename', (req, res) => {
    try {
      const target = safeResolveInDir(SAMPLES_DIR, path.basename(req.params.filename));
      if (!fs.existsSync(target)) {
        res.status(404).end();
        return;
      }
      res.sendFile(target);
    } catch {
      res.status(400).end();
    }
  });

  app.get('/api/samples/keyframes/:folder/:file', (req, res) => {
    try {
      const target = safeResolveInDir(
        SAMPLES_DIR,
        path.basename(req.params.folder),
        path.basename(req.params.file),
      );
      if (!fs.existsSync(target)) {
        res.status(404).end();
        return;
      }
      res.sendFile(target);
    } catch {
      res.status(400).end();
    }
  });

  // =========================================================================
  // 5. HYBRID SFX LIBRARY & DYNAMIC BGM MOOD PREVIEWER
  // =========================================================================
  app.get('/api/sfx/list', (_req, res) => {
    res.json({ entries: scanAndIndexSfxLibrary() });
  });

  app.post('/api/sfx/upload', sfxUpload.array('files', 20), (_req, res) => {
    const entries = scanAndIndexSfxLibrary();
    res.json({ ok: true, entries });
  });

  app.delete('/api/sfx/:filename', (req, res) => {
    try {
      const target = safeResolveInDir(SFX_DIR, path.basename(req.params.filename));
      if (fs.existsSync(target)) fs.unlinkSync(target);
      res.json({ ok: true, entries: scanAndIndexSfxLibrary() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Delete failed' });
    }
  });

  app.get('/api/sfx/preview/:tag', (req, res) => {
    try {
      const tag = req.params.tag.toLowerCase().trim();
      const index = scanAndIndexSfxLibrary();
      const local = index.find((e) => e.source === 'local_folder' && e.tag === tag);
      if (local) {
        const abs = safeResolveInDir(SFX_DIR, local.relativePath);
        if (fs.existsSync(abs)) {
          res.sendFile(abs);
          return;
        }
      }
      const wav = renderProceduralSfxWavBuffer(tag);
      res.setHeader('Content-Type', 'audio/wav');
      res.send(wav);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'SFX preview failed' });
    }
  });

  app.get('/api/bgm/preview/:mood', (req, res) => {
    const mood = req.params.mood as BgmMood;
    if (!(BGM_MOODS as readonly string[]).includes(mood)) {
      res.status(400).json({ error: `Unknown BGM mood: ${mood}` });
      return;
    }
    const wav = renderMoodPreviewWavBuffer(mood, 5.0);
    res.setHeader('Content-Type', 'audio/wav');
    res.send(wav);
  });

  // Serve generated 9:16 Hybrid 2.5D scene backdrops cleanly from work/scenes/
  app.use('/work/scenes', express.static(SCENES_DIR));
  app.get('/api/work/scenes/:filename', (req, res) => {
    try {
      const safeName = path.basename(req.params.filename);
      const target = safeResolveInDir(SCENES_DIR, safeName);
      if (!fs.existsSync(target)) {
        res.status(404).json({ error: `Scene backdrop not found: ${safeName}` });
        return;
      }
      res.sendFile(target);
    } catch {
      res.status(400).end();
    }
  });

  // Serve generated work artifacts safely (voice.wav, bgm_dynamic.wav, master_audio.wav, final_2k.mp4, sheet_a.jpg, shots.json, captions.srt)
  app.get('/api/work/:filename', (req, res) => {
    try {
      const safeName = path.basename(req.params.filename);
      const target = safeResolveInDir(WORK_DIR, safeName);
      if (!fs.existsSync(target)) {
        res.status(404).json({ error: `Artifact not found: ${safeName}` });
        return;
      }
      res.sendFile(target);
    } catch {
      res.status(400).end();
    }
  });

  // =========================================================================
  // 6. FRONTEND MOUNT (VITE MIDDLEWARE IN DEV / STATIC DIST IN PROD)
  // =========================================================================
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  return app;
}

export async function startStudioServer() {
  const port = Number(process.env['PORT'] || 3000);
  activeServerPort = port;
  const app = await createStudioApp();
  app.listen(port, '0.0.0.0', () => {
    console.log(`ShortsForge 2K Studio running on http://0.0.0.0:${port}`);
  });
}
