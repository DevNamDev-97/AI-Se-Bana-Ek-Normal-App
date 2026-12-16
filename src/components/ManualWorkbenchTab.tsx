import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Film,
  Image as ImageIcon,
  Mic,
  Play,
  RefreshCw,
  Sparkles,
  Upload,
  Volume2,
  Wand2,
} from 'lucide-react';
import {
  BGM_MOODS,
  CAMERA_ARCHETYPES,
  CHARACTER_PLACEMENTS,
  RENDER_FPS_OPTIONS,
  RENDER_RESOLUTIONS,
  TRANSITION_TYPES,
  VISUAL_MODES,
  getRenderResolutionSpec,
  normalizeRenderFps,
  type BgmMood,
  type CameraArchetype,
  type CharacterPlacement,
  type RenderFps,
  type RenderResolutionId,
  type ScriptDraft,
  type ShotPlan,
  type TopicCandidate,
  type TransitionType,
  type TtsProviderMode,
  type VisualMode,
} from '../../shared/schemas.ts';
import { ShortsStageEngine } from '../engine/StageEngine.ts';
import { apiJson, type StudioBootstrap } from '../lib/studioApi.ts';

const TTS_PROVIDER_OPTIONS: Array<{ value: TtsProviderMode; label: string }> = [
  {
    value: 'edge_tts',
    label: 'Edge-TTS (Free — English - United States - Emma Multilingual) [Manual Default]',
  },
  {
    value: 'auto',
    label: 'Auto (Cartesia Skylar Key 1 → Key 2 → ElevenLabs → Free Edge-TTS Emma)',
  },
  { value: 'cartesia_primary', label: 'Cartesia (Primary Key • Skylar)' },
  { value: 'cartesia_backup', label: 'Cartesia (Backup Key • Skylar)' },
  { value: 'elevenlabs', label: 'ElevenLabs' },
];

const STAGE_LABELS = [
  { id: 1 as const, label: '1. Storyline & Dual Hook' },
  { id: 2 as const, label: '2. Script & Meme Beats' },
  { id: 3 as const, label: '3. Voiceover & Timing' },
  { id: 4 as const, label: '4. Shot Plan & BGM Arc' },
  { id: 5 as const, label: '5. 2K Render & Mix' },
  { id: 6 as const, label: '6. YouTube Upload' },
];

export function ManualWorkbenchTab({
  data,
  onRefresh,
  onOpenStageEditor,
}: {
  data: StudioBootstrap;
  onRefresh: () => Promise<void>;
  onOpenStageEditor: () => void;
}) {
  const project = data.state.currentProject;
  const [activeStage, setActiveStage] = useState<1 | 2 | 3 | 4 | 5 | 6>(project.currentStage);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'info' | 'error'; text: string } | null>(null);
  const [nicheFocus, setNicheFocus] = useState('');
  const [stage2Notes, setStage2Notes] = useState('');
  const [stage4Notes, setStage4Notes] = useState('');
  const [promptDrafts, setPromptDrafts] = useState<Record<number, string>>({});
  const [visualGenProgress, setVisualGenProgress] = useState<string | null>(null);
  const [browserRenderPct, setBrowserRenderPct] = useState<number | null>(null);
  const [uploadPublishAt, setUploadPublishAt] = useState(
    data.optimalSchedule?.next7DaySlots?.[0]?.publishAtIsoUtc || '',
  );
  const [uploadPrivacy, setUploadPrivacy] = useState<'private' | 'unlisted' | 'public'>('private');
  const [uploadTitle, setUploadTitle] = useState(project.scriptDraft?.youtubeMetadata.title || '');
  const [uploadDescription, setUploadDescription] = useState(
    project.scriptDraft?.youtubeMetadata.description || '',
  );
  const [ttsProvider, setTtsProvider] = useState<TtsProviderMode>(
    data.state.settings.ttsProvider || 'edge_tts',
  );
  const [renderResolution, setRenderResolution] = useState<RenderResolutionId>(
    data.state.settings.resolution || '2k_1440x2560',
  );
  const [renderFps, setRenderFps] = useState<RenderFps>(
    normalizeRenderFps(data.state.settings.renderFps),
  );

  const offscreenRenderRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (project.scriptDraft) {
      setUploadTitle(project.scriptDraft.youtubeMetadata.title);
      setUploadDescription(project.scriptDraft.youtubeMetadata.description);
    }
  }, [project.scriptDraft]);

  useEffect(() => {
    if (data.state.settings.ttsProvider) {
      setTtsProvider(data.state.settings.ttsProvider);
    }
  }, [data.state.settings.ttsProvider]);

  useEffect(() => {
    if (data.state.settings.resolution) {
      setRenderResolution(data.state.settings.resolution);
    }
    if (data.state.settings.renderFps) {
      setRenderFps(normalizeRenderFps(data.state.settings.renderFps));
    }
  }, [data.state.settings.resolution, data.state.settings.renderFps]);

  useEffect(() => {
    const firstSlot = data.optimalSchedule?.next7DaySlots?.[0]?.publishAtIsoUtc;
    if (!uploadPublishAt && firstSlot) {
      setUploadPublishAt(firstSlot);
    }
  }, [data.optimalSchedule, uploadPublishAt]);

  const runAction = async (key: string, fn: () => Promise<string | void>) => {
    setBusy(key);
    setNotice(null);
    try {
      const msg = await fn();
      await onRefresh();
      if (msg) setNotice({ type: 'info', text: msg });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Operation failed' });
    } finally {
      setBusy(null);
    }
  };

  const handleNewProject = () =>
    runAction('new', async () => {
      await apiJson('/api/workbench/new', { method: 'POST' });
      setActiveStage(1);
      return 'Started a fresh 1-video Manual Workbench session.';
    });

  const handleStage1Generate = () =>
    runAction('s1_gen', async () => {
      const res = await apiJson<{ providerUsed: string }>('/api/workbench/stage1/generate', {
        method: 'POST',
        body: JSON.stringify({ nicheFocus }),
      });
      return `Generated deduplicated What/How/Why candidates via ${res.providerUsed}.`;
    });

  const handleStage1Save = (cand: TopicCandidate, approve: boolean) =>
    runAction('s1_save', async () => {
      await apiJson('/api/workbench/stage1/save', {
        method: 'POST',
        body: JSON.stringify({ selectedCandidate: cand, approve }),
      });
      if (approve) setActiveStage(2);
      return approve ? 'Stage 1 approved. Ready for Script & Meme Beats.' : 'Saved storyline edits.';
    });

  const handleStage2Generate = () =>
    runAction('s2_gen', async () => {
      const res = await apiJson<{ providerUsed: string }>('/api/workbench/stage2/generate', {
        method: 'POST',
        body: JSON.stringify({ customNotes: stage2Notes }),
      });
      return `Credit-guarded script generated via ${res.providerUsed}.`;
    });

  const handleStage2Save = (draft: ScriptDraft, approve: boolean) =>
    runAction('s2_save', async () => {
      await apiJson('/api/workbench/stage2/save', {
        method: 'POST',
        body: JSON.stringify({ scriptDraft: draft, approve }),
      });
      if (approve) setActiveStage(3);
      return approve ? 'Stage 2 approved. Ready for Voiceover synthesis.' : 'Saved script edits.';
    });

  const handleStage3Generate = () =>
    runAction('s3_gen', async () => {
      const res = await apiJson<{ statusBadge?: string; warning?: string }>(
        '/api/workbench/stage3/generate',
        {
          method: 'POST',
          body: JSON.stringify({ ttsProvider }),
        },
      );
      return (
        res.statusBadge ||
        res.warning ||
        'Voiceover synthesized, auto-fitted into [35s–70s], and timed to phrases.json.'
      );
    });

  const handleManualVoiceUpload = async (file: File) => {
    await runAction('s3_upload', async () => {
      const fd = new FormData();
      fd.append('audio', file);
      await apiJson('/api/workbench/stage3/manual-upload', { method: 'POST', body: fd });
      return `Manual voiceover "${file.name}" auto-fitted and timed to phrases.json.`;
    });
  };

  const handleStage4Generate = () =>
    runAction('s4_gen', async () => {
      const res = await apiJson<{
        providerUsed: string;
        sfxStats: { cuesPlaced: number; localCuesUsed: number; proceduralCuesUsed: number };
      }>('/api/workbench/stage4/generate', {
        method: 'POST',
        body: JSON.stringify({ customNotes: stage4Notes }),
      });
      return `Directed dynamic shots via ${res.providerUsed}. Mixed Dynamic BGM + ${res.sfxStats.cuesPlaced} SFX cues (${res.sfxStats.localCuesUsed} local, ${res.sfxStats.proceduralCuesUsed} DSP).`;
    });

  const handleStage4SaveShots = (updatedPlan: ShotPlan, rebuildAudio: boolean, approve: boolean) =>
    runAction('s4_save', async () => {
      await apiJson('/api/workbench/stage4/save-shots', {
        method: 'POST',
        body: JSON.stringify({ shotPlan: updatedPlan, rebuildAudio, approve }),
      });
      if (approve) setActiveStage(5);
      return approve ? 'Stage 4 approved. Ready for Native 2K Render.' : 'Saved shot edits & rebuilt audio.';
    });

  const handleGenerateAllSceneVisuals = (forceRegenerate = false) =>
    runAction('s4_visuals_all', async () => {
      setVisualGenProgress('Generating 9:16 stylized 3D diorama & blueprint backdrops...');
      let pollId: number | undefined;
      try {
        pollId = window.setInterval(async () => {
          try {
            const p = await apiJson<{ active: boolean; message: string }>(
              '/api/shots/visuals-progress',
            );
            if (p.message) setVisualGenProgress(p.message);
          } catch {
            // ignore transient poll errors
          }
        }, 1200);
        const res = await apiJson<{
          generatedCount: number;
          cachedCount: number;
          failedCount: number;
          modelsUsed: string[];
        }>('/api/shots/generate-visuals', {
          method: 'POST',
          body: JSON.stringify({ forceRegenerate }),
        });
        setPromptDrafts({});
        return `Scene visuals ready: ${res.generatedCount} generated, ${res.cachedCount} reused from cache${res.failedCount > 0 ? `, ${res.failedCount} failed` : ''}${res.modelsUsed?.length ? ` (${res.modelsUsed.join(', ')})` : ''}.`;
      } finally {
        if (pollId) window.clearInterval(pollId);
        setVisualGenProgress(null);
      }
    });

  const handleRegenSingleShotVisual = (
    shotIndex: number,
    visualMode: VisualMode,
    characterPlacement: CharacterPlacement,
    fallbackPrompt: string,
  ) =>
    runAction(`s4_regen_${shotIndex}`, async () => {
      const promptToUse = (promptDrafts[shotIndex] ?? fallbackPrompt).trim();
      const res = await apiJson<{ modelUsed: string }>(
        `/api/shots/${shotIndex}/regenerate-visual`,
        {
          method: 'POST',
          body: JSON.stringify({
            sceneImagePrompt: promptToUse,
            visualMode,
            characterPlacement,
          }),
        },
      );
      return `Regenerated Shot #${shotIndex + 1} 9:16 backdrop via ${res.modelUsed}.`;
    });

  const handleUploadSingleShotVisual = (shotIndex: number, file: File) =>
    runAction(`s4_upload_${shotIndex}`, async () => {
      const fd = new FormData();
      fd.append('image', file);
      await apiJson(`/api/shots/${shotIndex}/upload-visual`, {
        method: 'POST',
        body: fd,
      });
      return `Uploaded custom 9:16 backdrop "${file.name}" for Shot #${shotIndex + 1}.`;
    });

  const handleStage5PlaywrightRender = () =>
    runAction('s5_pw', async () => {
      const spec = getRenderResolutionSpec(renderResolution);
      await apiJson('/api/workbench/stage5/render-playwright', {
        method: 'POST',
        body: JSON.stringify({ resolution: renderResolution, fps: renderFps }),
      });
      return `${spec.shortLabel} @ ${renderFps}fps MP4 rendered via Playwright Chromium + ffmpeg and verified cleanly.`;
    });

  /**
   * Real WebGL Frame Capture using the user's browser GPU -> local ffmpeg encode
   */
  const handleStage5BrowserGpuRender = () =>
    runAction('s5_gpu', async () => {
      const plan = project.shotPlan;
      if (!plan) throw new Error('Complete Stage 4 Shot Plan first.');
      if (!offscreenRenderRef.current) throw new Error('Offscreen stage mount unavailable.');

      const start = await apiJson<{
        sessionId: string;
        width: number;
        height: number;
        fps: number;
        totalFrames: number;
        shotPlan: ShotPlan;
      }>('/api/render/browser-session/start', {
        method: 'POST',
        body: JSON.stringify({ resolution: renderResolution, fps: renderFps }),
      });

      const renderPlan = start.shotPlan || plan;
      const engine = new ShortsStageEngine({
        container: offscreenRenderRef.current,
        width: start.width,
        height: start.height,
        captureMode: true,
        showPreviewCaptions: true,
      });

      try {
        engine.setPhrases(project.phrases || null);
        engine.setShotPlan(renderPlan);
        await engine.preloadSceneBackdrops();
        setBrowserRenderPct(1);

        for (let f = 0; f < start.totalFrames; f++) {
          engine.setFrame(f);
          const blob = await engine.captureCompositePngBlob();
          const resp = await fetch(
            `/api/render/browser-session/${encodeURIComponent(start.sessionId)}/frame/${f}`,
            {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'image/png' },
              body: blob,
            },
          );
          if (!resp.ok) throw new Error(`Failed uploading frame ${f}`);
          if (f % 10 === 0 || f === start.totalFrames - 1) {
            setBrowserRenderPct(Math.round(((f + 1) / start.totalFrames) * 90));
          }
        }

        setBrowserRenderPct(94);
        await apiJson(`/api/render/browser-session/${encodeURIComponent(start.sessionId)}/finalize`, {
          method: 'POST',
          body: JSON.stringify({ skipSrtBurnIn: true }),
        });
        setBrowserRenderPct(100);
        return `Browser GPU ${start.width}x${start.height} @ ${start.fps}fps MP4 encoded via local ffmpeg with word-highlighted captions and verified.`;
      } finally {
        engine.dispose();
        setBrowserRenderPct(null);
      }
    });

  const handleStage6Upload = () =>
    runAction('s6_upload', async () => {
      const meta = project.scriptDraft?.youtubeMetadata;
      if (!meta) throw new Error('Missing YouTube metadata from Stage 2.');
      const res = await apiJson<{ uploaded: { youtubeVideoId: string; publishAt: string } }>(
        '/api/workbench/stage6/upload',
        {
          method: 'POST',
          body: JSON.stringify({
            title: uploadTitle.trim() || meta.title,
            description: uploadDescription.trim() || meta.description,
            hashtags: meta.hashtags,
            tags: meta.tags,
            categoryId: meta.categoryId,
            publishAtIsoUtc: uploadPublishAt || undefined,
            privacyStatus: uploadPrivacy,
          }),
        },
      );
      return `Uploaded to YouTube! Video ID: ${res.uploaded.youtubeVideoId} (scheduled: ${res.uploaded.publishAt}).`;
    });

  const selectedCand = project.selectedCandidate;
  const draft = project.scriptDraft;
  const shotPlan = project.shotPlan;

  const updateSelectedCandField = <K extends keyof TopicCandidate>(key: K, val: TopicCandidate[K]) => {
    if (!selectedCand) return;
    void handleStage1Save({ ...selectedCand, [key]: val }, false);
  };

  const updateShotField = <K extends keyof ShotPlan['shots'][number]>(
    shotIdx: number,
    field: K,
    value: ShotPlan['shots'][number][K],
  ) => {
    if (!shotPlan) return;
    const cloned: ShotPlan = {
      ...shotPlan,
      shots: shotPlan.shots.map((s, idx) => (idx === shotIdx ? { ...s, [field]: value } : s)),
    };
    void handleStage4SaveShots(cloned, field === 'bgmMood' || field === 'bgmEnergy', false);
  };

  return (
    <div className="space-y-6">
      {/* Offscreen fixed-size host for optional Browser-GPU 2K capture */}
      <div
        ref={offscreenRenderRef}
        className="fixed -left-[9999px] top-0 pointer-events-none opacity-0"
        aria-hidden="true"
      />

      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-white">Manual Single-Video Workbench</h1>
          <p className="mt-0.5 text-sm text-slate-400">
            Generates strictly 1 Short at a time and pauses cleanly after every stage so you can inspect, edit inline, or regenerate before advancing.
          </p>
        </div>
        <button
          type="button"
          onClick={handleNewProject}
          disabled={Boolean(busy)}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 px-4 py-2 text-sm font-medium text-slate-100 hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className="h-4 w-4" />
          New 1-Video Draft
        </button>
      </div>

      {/* Interactive 6-Stage Stepper */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {STAGE_LABELS.map((st) => {
          const status = project.stageStatus[st.id] || 'idle';
          const isActive = activeStage === st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => setActiveStage(st.id)}
              className={`flex flex-col items-start rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                isActive
                  ? 'border-amber-500/70 bg-amber-500/10 text-white'
                  : 'border-slate-800 bg-[#121826] text-slate-300 hover:border-slate-700'
              }`}
            >
              <span className="text-xs font-semibold truncate w-full">{st.label}</span>
              <span
                className={`mt-1 text-[11px] font-mono ${
                  status === 'approved'
                    ? 'text-emerald-400'
                    : status === 'ready'
                      ? 'text-amber-300'
                      : status === 'error'
                        ? 'text-red-400'
                        : 'text-slate-500'
                }`}
              >
                {status.toUpperCase()}
              </span>
            </button>
          );
        })}
      </div>

      {notice && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            notice.type === 'error'
              ? 'border-red-500/40 bg-red-500/10 text-red-200'
              : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
          }`}
          role={notice.type === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </div>
      )}

      {/* STAGE 1: STORYLINE, DUAL HOOK & MEME/DAD-JOKE SEEDS */}
      {activeStage === 1 && (
        <div className="space-y-6 rounded-xl border border-slate-800 bg-[#121826] p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex-1 min-w-[260px]">
              <label className="block text-xs font-medium text-slate-400 mb-1.5">
                Optional Niche / Curiosity Focus (leave blank for autonomous Self-Learning + Viewer Question selection)
              </label>
              <input
                type="text"
                value={nicheFocus}
                onChange={(e) => setNicheFocus(e.target.value)}
                placeholder="e.g. Why airports design long walks, economics parables, everyday physics..."
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={handleStage1Generate}
              disabled={Boolean(busy)}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-4 w-4" />
              {busy === 's1_gen' ? 'Generating 10 Topics...' : 'Generate 10 What / How / Why Topics'}
            </button>
          </div>

          {project.candidates.length > 0 ? (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="lg:col-span-5 space-y-2 max-h-[460px] overflow-y-auto pr-1">
                {project.candidates.map((cand) => {
                  const isSel = selectedCand?.id === cand.id;
                  return (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() => void handleStage1Save(cand, false)}
                      className={`w-full rounded-lg border p-3.5 text-left transition-colors ${
                        isSel
                          ? 'border-amber-500 bg-amber-500/10'
                          : 'border-slate-800 bg-[#0B0F17] hover:border-slate-700'
                      }`}
                    >
                      <div className="text-xs text-slate-400">
                        {cand.angle.toUpperCase()} · {cand.visualHookCallout}
                      </div>
                      <div className="mt-1 text-sm font-medium text-white">{cand.topic}</div>
                      <div className="mt-1 text-xs text-slate-400 line-clamp-2">{cand.verbalHook}</div>
                    </button>
                  );
                })}
              </div>

              {selectedCand && (
                <div className="lg:col-span-7 space-y-4 border-t border-slate-800 pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                  <h3 className="text-base font-semibold text-white">Inline Edit Selected Storyline</h3>
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Topic Premise</label>
                      <input
                        type="text"
                        defaultValue={selectedCand.topic}
                        key={selectedCand.id + '_topic'}
                        onBlur={(e) => updateSelectedCandField('topic', e.target.value)}
                        className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Verbal Hook (0.0–3.5s, 8–12 words)</label>
                      <input
                        type="text"
                        defaultValue={selectedCand.verbalHook}
                        key={selectedCand.id + '_vh'}
                        onBlur={(e) => updateSelectedCandField('verbalHook', e.target.value)}
                        className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-white"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs text-slate-400 mb-1">Visual Hook Callout (&le;5 words)</label>
                        <input
                          type="text"
                          defaultValue={selectedCand.visualHookCallout}
                          key={selectedCand.id + '_vhc'}
                          onBlur={(e) => updateSelectedCandField('visualHookCallout', e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-400 mb-1">Dad-Joke / Meme Punchline Seed</label>
                        <input
                          type="text"
                          defaultValue={selectedCand.dadJokePunchline}
                          key={selectedCand.id + '_dj'}
                          onBlur={(e) => updateSelectedCandField('dadJokePunchline', e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-white"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Opening Visual Hook (Frames 0–90)</label>
                      <textarea
                        rows={2}
                        defaultValue={selectedCand.visualHook}
                        key={selectedCand.id + '_vis'}
                        onBlur={(e) => updateSelectedCandField('visualHook', e.target.value)}
                        className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-white"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={handleStage1Generate}
                      disabled={Boolean(busy)}
                      className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      Regenerate Stage 1
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleStage1Save(selectedCand, true)}
                      disabled={Boolean(busy)}
                      className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap shrink-0"
                    >
                      <Check className="h-4 w-4" />
                      Approve &amp; Advance to Script
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-800 py-12 text-center text-sm text-slate-400">
              Click <span className="text-slate-200 font-medium">Generate 10 What / How / Why Topics</span> to run the Curiosity Topic &amp; Dual-Hook Engine through your OmniRoute / Free LLM Bridge.
            </div>
          )}
        </div>
      )}

      {/* STAGE 2: CREDIT-SAVER SCRIPT, EMOTION TAGS & DAD-JOKE / MEME BEATS */}
      {activeStage === 2 && (
        <div className="space-y-5 rounded-xl border border-slate-800 bg-[#121826] p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex-1 min-w-[260px]">
              <label className="block text-xs text-slate-400 mb-1.5">
                Optional Director / Joke Rewrite Notes for Stage 2
              </label>
              <input
                type="text"
                value={stage2Notes}
                onChange={(e) => setStage2Notes(e.target.value)}
                placeholder="e.g. Make the second dad joke drier, tighten ending loop..."
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3.5 py-2 text-sm text-white placeholder-slate-500"
              />
            </div>
            <button
              type="button"
              onClick={handleStage2Generate}
              disabled={Boolean(busy) || !selectedCand}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Wand2 className="h-4 w-4" />
              {busy === 's2_gen' ? 'Writing Script...' : draft ? 'Regenerate Script' : 'Generate Guarded Script'}
            </button>
          </div>

          {draft ? (
            <ScriptEditorPanel
              draft={draft}
              busy={Boolean(busy)}
              onSave={(updated, approve) => void handleStage2Save(updated, approve)}
            />
          ) : (
            <div className="rounded-lg border border-dashed border-slate-800 py-10 text-center text-sm text-slate-400">
              {selectedCand
                ? `Selected Topic: "${selectedCand.topic}". Click Generate Guarded Script to write a 100–125 word, <=850 char ElevenLabs credit-safe script.`
                : 'Select and approve a storyline in Stage 1 first.'}
            </div>
          )}
        </div>
      )}

      {/* STAGE 3: VOICEOVER & WORD-LEVEL PHRASES */}
      {activeStage === 3 && (
        <div className="space-y-5 rounded-xl border border-slate-800 bg-[#121826] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-white">Voiceover Synthesis &amp; Manual MP3 Drop-In</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Manual Mode Default: <span className="font-mono text-emerald-300">Edge-TTS Free (English - United States - Emma Multilingual)</span> · Paid Cartesia/ElevenLabs runs ONLY when explicitly selected &amp; clicked · Auto-fit [35.0s–70.0s]
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 hover:bg-slate-700 whitespace-nowrap shrink-0">
                <Upload className="h-4 w-4" />
                Manual MP3/WAV Drop-In
                <input
                  type="file"
                  accept=".mp3,.wav,.m4a,.ogg"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleManualVoiceUpload(f);
                  }}
                />
              </label>
              <button
                type="button"
                onClick={handleStage3Generate}
                disabled={Boolean(busy) || !draft}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Mic className="h-4 w-4" />
                {busy === 's3_gen' ? 'Synthesizing...' : project.phrases ? 'Regenerate Voiceover' : 'Generate Voiceover'}
              </button>
            </div>
          </div>

          {/* TTS Provider Dropdown Menu */}
          <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-800 bg-[#0B0F17] p-4 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-8">
              <label htmlFor="stage3-tts-provider" className="block text-xs font-medium text-slate-300 mb-1.5">
                TTS Provider
              </label>
              <select
                id="stage3-tts-provider"
                value={ttsProvider}
                onChange={(e) => setTtsProvider(e.target.value as TtsProviderMode)}
                disabled={Boolean(busy)}
                className="w-full rounded-lg border border-slate-700 bg-[#121826] px-3.5 py-2 text-sm text-white focus:border-amber-500 focus:outline-none disabled:opacity-50"
              >
                {TTS_PROVIDER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="lg:col-span-4 text-xs text-slate-400 space-y-1 lg:border-l lg:border-slate-800 lg:pl-4">
              <div className="font-medium text-slate-300">Configured Keys</div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px]">
                <span className={data.ttsAvailability?.cartesiaPrimaryConfigured ? 'text-emerald-400' : 'text-slate-500'}>
                  Cartesia #1: {data.ttsAvailability?.cartesiaPrimaryConfigured ? 'READY' : 'NOT SET'}
                </span>
                <span className={data.ttsAvailability?.cartesiaBackupConfigured ? 'text-emerald-400' : 'text-slate-500'}>
                  Cartesia #2: {data.ttsAvailability?.cartesiaBackupConfigured ? 'READY' : 'NOT SET'}
                </span>
                <span className={data.ttsAvailability?.elevenLabsConfigured ? 'text-emerald-400' : 'text-slate-500'}>
                  ElevenLabs: {data.ttsAvailability?.elevenLabsConfigured ? 'READY' : 'NOT SET'}
                </span>
                <span className="text-emerald-400">Edge-TTS: FREE</span>
              </div>
            </div>
          </div>

          {project.phrases && project.voiceAudioUrl ? (
            <div className="space-y-4">
              {(() => {
                const statusBadge =
                  project.voiceStatusBadge ||
                  project.phrases.ttsStatusBadge ||
                  `Synthesized via ${project.phrases.voiceProvider} • ${project.phrases.voiceName}`;
                const isFailover = statusBadge.includes('→');
                return (
                  <div
                    className={`flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                      isFailover
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                        : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        isFailover ? 'bg-amber-400' : 'bg-emerald-400'
                      }`}
                    />
                    <span>{statusBadge}</span>
                  </div>
                );
              })()}

              <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#0B0F17] p-4">
                <div className="text-xs text-slate-300 tabular-nums space-y-1">
                  <div>
                    Provider: <span className="font-mono text-amber-300">{project.phrases.voiceProvider}</span> · Voice: <span className="font-mono text-slate-100">{project.phrases.voiceName}</span> · Gender: {project.phrases.voiceGender}
                  </div>
                  <div>
                    Duration: <span className="font-mono text-emerald-400">{project.phrases.durationSec.toFixed(2)}s</span> · Total Frames (30fps): <span className="font-mono text-slate-100">{project.phrases.totalFrames}</span> · Phrases: {project.phrases.phrases.length}
                  </div>
                </div>
                <audio controls src={project.voiceAudioUrl} className="h-10 w-full max-w-md" />
              </div>

              <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0B0F17] text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="px-3 py-2 font-medium">#</th>
                      <th className="px-3 py-2 font-medium">Time (s)</th>
                      <th className="px-3 py-2 font-medium">Frames</th>
                      <th className="px-3 py-2 font-medium">Phrase</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {project.phrases.phrases.map((p) => (
                      <tr key={p.index} className="hover:bg-slate-800/30">
                        <td className="px-3 py-2 font-mono text-slate-500">{p.index + 1}</td>
                        <td className="px-3 py-2 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                          {p.startSec.toFixed(2)}–{p.endSec.toFixed(2)}s
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                          {p.startFrame}–{p.endFrame}
                        </td>
                        <td className="px-3 py-2 text-slate-100">{p.text}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    runAction('s3_ok', async () => {
                      await apiJson('/api/workbench/stage3/approve', { method: 'POST' });
                      setActiveStage(4);
                    })
                  }
                  disabled={Boolean(busy)}
                  className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap shrink-0"
                >
                  <Check className="h-4 w-4" />
                  Approve &amp; Advance to Shot Director
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-800 py-10 text-center text-sm text-slate-400">
              Choose a TTS provider above and click Generate Voiceover (Cartesia Primary → Cartesia Backup → ElevenLabs → Free Edge-TTS), or drop in your own recorded MP3/WAV file.
            </div>
          )}
        </div>
      )}

      {/* STAGE 4: DYNAMIC DIRECTOR SHOT PLAN, BGM MOOD TIMELINE & SFX CUES */}
      {activeStage === 4 && (
        <div className="space-y-5 rounded-xl border border-slate-800 bg-[#121826] p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex-1 min-w-[260px]">
              <label className="block text-xs text-slate-400 mb-1.5">
                Director Override Notes (cameras, props, transitions, BGM shifts)
              </label>
              <input
                type="text"
                value={stage4Notes}
                onChange={(e) => setStage4Notes(e.target.value)}
                placeholder="e.g. Use chicken_mascot at chalkboard on shot 3, whip_pan_left between reveals..."
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3.5 py-2 text-sm text-white placeholder-slate-500"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {shotPlan && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleGenerateAllSceneVisuals(false)}
                    disabled={Boolean(busy)}
                    className="inline-flex items-center gap-2 rounded-lg border border-sky-500/50 bg-sky-500/15 px-4 py-2 text-sm font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <ImageIcon className="h-4 w-4" />
                    {busy === 's4_visuals_all'
                      ? visualGenProgress || 'Generating 9:16 Visuals...'
                      : 'Generate All Scene Visuals'}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenStageEditor}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 hover:bg-slate-700 whitespace-nowrap shrink-0"
                  >
                    <Play className="h-4 w-4" />
                    Inspect in Live 3D Stage
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleStage4Generate}
                disabled={Boolean(busy) || !project.phrases}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Film className="h-4 w-4" />
                {busy === 's4_gen' ? 'Directing Shots & BGM...' : shotPlan ? 'Regenerate Shot Plan' : 'Direct Dynamic Shot Plan'}
              </button>
            </div>
          </div>

          {shotPlan ? (
            <div className="space-y-5">
              {/* Audio Stems Audition Strip */}
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                {project.bgmAudioUrl && (
                  <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3">
                    <div className="text-xs font-medium text-slate-300 mb-2">Dynamic Scene-Adaptive BGM</div>
                    <audio controls src={project.bgmAudioUrl} className="h-8 w-full" />
                  </div>
                )}
                {project.sfxTimelineUrl && (
                  <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3">
                    <div className="text-xs font-medium text-slate-300 mb-2">Hybrid SFX Timeline</div>
                    <audio controls src={project.sfxTimelineUrl} className="h-8 w-full" />
                  </div>
                )}
                {project.masterAudioUrl && (
                  <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3">
                    <div className="text-xs font-medium text-emerald-300 mb-2">Master Mix (-14 LUFS + Voice Ducking)</div>
                    <audio controls src={project.masterAudioUrl} className="h-8 w-full" />
                  </div>
                )}
              </div>

              {/* Editable Hybrid 2.5D Shot Plan & Visuals Table */}
              <div className="overflow-x-auto rounded-lg border border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0B0F17] text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Shot</th>
                      <th className="px-3 py-2.5 font-medium">9:16 Backdrop</th>
                      <th className="px-3 py-2.5 font-medium">Beat &amp; Scene Visual Prompt</th>
                      <th className="px-3 py-2.5 font-medium">Mode &amp; Placement</th>
                      <th className="px-3 py-2.5 font-medium">Camera &amp; Transition</th>
                      <th className="px-3 py-2.5 font-medium">BGM &amp; Cast</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {shotPlan.shots.map((s) => {
                      const promptVal = promptDrafts[s.shotIndex] ?? s.sceneImagePrompt ?? '';
                      const isRegenThis = busy === `s4_regen_${s.shotIndex}`;
                      const isUploadThis = busy === `s4_upload_${s.shotIndex}`;
                      return (
                      <tr key={s.shotIndex} className="hover:bg-slate-800/25 align-top">
                        <td className="px-3 py-2.5 font-mono text-slate-300 whitespace-nowrap tabular-nums">
                          #{s.shotIndex + 1}
                          <div className="text-[11px] text-slate-500">
                            {s.startFrame}–{s.endFrame}f
                          </div>
                        </td>
                        <td className="px-3 py-2.5 w-[124px]">
                          <div className="flex flex-col items-center gap-1.5">
                            {s.sceneImageUrl ? (
                              <img
                                src={s.sceneImageUrl}
                                alt={`Shot ${s.shotIndex + 1} 9:16 diorama`}
                                className="h-[128px] w-[72px] rounded-md border border-slate-700 object-cover bg-[#0B0F17]"
                              />
                            ) : (
                              <div className="flex h-[128px] w-[72px] flex-col items-center justify-center rounded-md border border-dashed border-slate-700 bg-[#0B0F17] px-1 text-center text-[10px] text-slate-500">
                                <ImageIcon className="h-4 w-4 mb-1 opacity-60" />
                                <span>Not generated</span>
                              </div>
                            )}
                            <div className="flex flex-wrap items-center justify-center gap-1">
                              <button
                                type="button"
                                disabled={Boolean(busy)}
                                onClick={() =>
                                  void handleRegenSingleShotVisual(
                                    s.shotIndex,
                                    s.visualMode || 'diorama_3d',
                                    s.characterPlacement || 'left_foreground',
                                    s.sceneImagePrompt || s.beatSummary,
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/90 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap"
                              >
                                <RefreshCw className={`h-3 w-3 ${isRegenThis ? 'animate-spin' : ''}`} />
                                {isRegenThis ? 'Gen...' : 'Regen Image'}
                              </button>
                              <label
                                className={`inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0B0F17] px-2 py-1 text-[10px] font-medium text-sky-200 hover:bg-slate-800 whitespace-nowrap ${
                                  busy ? 'pointer-events-none opacity-50' : 'cursor-pointer'
                                }`}
                              >
                                <Upload className="h-3 w-3" />
                                {isUploadThis ? 'Saving...' : 'Upload Image'}
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  className="hidden"
                                  disabled={Boolean(busy)}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    e.currentTarget.value = '';
                                    if (f) void handleUploadSingleShotVisual(s.shotIndex, f);
                                  }}
                                />
                              </label>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 min-w-[260px] max-w-[340px]">
                          <div className="text-slate-100 font-medium">{s.beatSummary}</div>
                          {s.spokenText && (
                            <div className="mt-0.5 text-[11px] text-slate-300 italic line-clamp-2">
                              “{s.spokenText}”
                            </div>
                          )}
                          <textarea
                            rows={3}
                            value={promptVal}
                            onChange={(e) =>
                              setPromptDrafts((prev) => ({
                                ...prev,
                                [s.shotIndex]: e.target.value,
                              }))
                            }
                            onBlur={(e) => {
                              const nextVal = e.target.value.trim();
                              if (nextVal && nextVal !== (s.sceneImagePrompt || '').trim()) {
                                updateShotField(s.shotIndex, 'sceneImagePrompt', nextVal);
                              }
                            }}
                            placeholder="9:16 stylized 3D diorama / cutaway / blueprint prompt..."
                            className="mt-1.5 w-full rounded border border-slate-700 bg-[#0B0F17] px-2 py-1.5 text-[11px] text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                          />
                          {s.hudCallout && (
                            <div className="mt-1 font-mono text-[10px] text-amber-300">
                              HUD: {s.hudCallout} {s.isMemePunchline ? '· MEME' : ''}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 space-y-1.5">
                          <div>
                            <div className="text-[10px] text-slate-500 mb-0.5">Visual Mode</div>
                            <select
                              value={s.visualMode || 'diorama_3d'}
                              onChange={(e) =>
                                updateShotField(s.shotIndex, 'visualMode', e.target.value as VisualMode)
                              }
                              className="w-full rounded border border-slate-700 bg-[#0B0F17] px-2 py-1 text-[11px] text-sky-200"
                            >
                              {VISUAL_MODES.map((m) => (
                                <option key={m} value={m}>
                                  {m}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-500 mb-0.5">2D Character</div>
                            <select
                              value={s.characterPlacement || 'left_foreground'}
                              onChange={(e) =>
                                updateShotField(
                                  s.shotIndex,
                                  'characterPlacement',
                                  e.target.value as CharacterPlacement,
                                )
                              }
                              className="w-full rounded border border-slate-700 bg-[#0B0F17] px-2 py-1 text-[11px] text-slate-200"
                            >
                              {CHARACTER_PLACEMENTS.map((cp) => (
                                <option key={cp} value={cp}>
                                  {cp}
                                </option>
                              ))}
                            </select>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 space-y-1.5">
                          <select
                            value={s.whoseViewAndCamera}
                            onChange={(e) =>
                              updateShotField(s.shotIndex, 'whoseViewAndCamera', e.target.value as CameraArchetype)
                            }
                            className="w-full rounded border border-slate-700 bg-[#0B0F17] px-2 py-1 text-[11px] text-slate-200"
                          >
                            {CAMERA_ARCHETYPES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                          <select
                            value={s.transitionOut}
                            onChange={(e) =>
                              updateShotField(s.shotIndex, 'transitionOut', e.target.value as TransitionType)
                            }
                            className="w-full rounded border border-slate-700 bg-[#0B0F17] px-2 py-1 text-[11px] text-slate-300"
                          >
                            {TRANSITION_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3 py-2.5 text-[11px] text-slate-400 space-y-1.5">
                          <select
                            value={s.bgmMood}
                            onChange={(e) =>
                              updateShotField(s.shotIndex, 'bgmMood', e.target.value as BgmMood)
                            }
                            className="w-full rounded border border-slate-700 bg-[#0B0F17] px-2 py-1 text-[11px] text-slate-200"
                          >
                            {BGM_MOODS.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                          <div>
                            Cast: {s.castInShot.map((c) => `${c.archetype}(${c.expression})`).join(', ') || 'Backdrop Only'}
                          </div>
                          <div>SFX: {s.sfxCues.map((c) => c.sfxName).join(', ') || 'None'}</div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => void handleStage4SaveShots(shotPlan, true, false)}
                  disabled={Boolean(busy)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <Volume2 className="h-4 w-4" />
                  Rebuild BGM &amp; SFX Mix
                </button>
                <button
                  type="button"
                  onClick={() => void handleStage4SaveShots(shotPlan, false, true)}
                  disabled={Boolean(busy)}
                  className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap shrink-0"
                >
                  <Check className="h-4 w-4" />
                  Approve &amp; Advance to 2K Render
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-800 py-10 text-center text-sm text-slate-400">
              Complete Stage 3 Voiceover, then click Direct Dynamic Shot Plan to generate frame-accurate shots, transitions, BGM mood timeline, and SFX cues.
            </div>
          )}
        </div>
      )}

      {/* STAGE 5: VIDEO RENDER (2K / 1080p / 720p / 540p & FPS), CONTACT SHEET & AUDIO MASTER */}
      {activeStage === 5 && (() => {
        const activeResSpec = getRenderResolutionSpec(renderResolution);
        const durationSec =
          project.phrases?.durationSec ||
          (shotPlan ? shotPlan.totalFrames / (shotPlan.fps || 30) : 0);
        const estimatedFrames = durationSec > 0 ? Math.max(60, Math.round(durationSec * renderFps)) : 0;
        return (
        <div className="space-y-5 rounded-xl border border-slate-800 bg-[#121826] p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-white">Video Render &amp; Broadcast Mastering</h3>
              <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                Output: <span className="font-mono text-slate-200">{activeResSpec.width}x{activeResSpec.height} @ {renderFps}fps</span>
                {estimatedFrames > 0 ? ` (${estimatedFrames} frames)` : ''} · H.264 CRF {activeResSpec.crf} + AAC 192k 48kHz + Burned-in UTF-8 SRT
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() =>
                  runAction('s5_mix', async () => {
                    await apiJson('/api/workbench/stage5/remix-audio', { method: 'POST' });
                    return 'Re-mastered broadcast audio mix (-14 LUFS with sidechaincompress voice ducking).';
                  })
                }
                disabled={Boolean(busy) || !shotPlan}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-sm text-slate-100 hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Volume2 className="h-4 w-4" />
                Re-Mix Audio
              </button>
              <button
                type="button"
                onClick={handleStage5BrowserGpuRender}
                disabled={Boolean(busy) || !shotPlan}
                className="inline-flex items-center gap-2 rounded-lg border border-amber-500/60 bg-amber-500/15 px-3.5 py-2 text-sm font-medium text-amber-200 hover:bg-amber-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Film className="h-4 w-4" />
                {browserRenderPct !== null ? `Rendering Browser GPU (${browserRenderPct}%)...` : 'Render via Browser GPU + ffmpeg'}
              </button>
              <button
                type="button"
                onClick={handleStage5PlaywrightRender}
                disabled={Boolean(busy) || !shotPlan}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Film className="h-4 w-4" />
                {busy === 's5_pw' ? 'Rendering via Playwright...' : 'Render via Headless Playwright'}
              </button>
            </div>
          </div>

          {/* Render Quality (down to 540p) & FPS Options */}
          <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-800 bg-[#0B0F17] p-4 sm:grid-cols-2 lg:grid-cols-3 lg:items-end">
            <div>
              <label htmlFor="stage5-render-quality" className="block text-xs font-medium text-slate-300 mb-1.5">
                Quality / Resolution (9:16 Portrait)
              </label>
              <select
                id="stage5-render-quality"
                value={renderResolution}
                onChange={(e) => setRenderResolution(e.target.value as RenderResolutionId)}
                disabled={Boolean(busy)}
                className="w-full rounded-lg border border-slate-700 bg-[#121826] px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none disabled:opacity-50"
              >
                {RENDER_RESOLUTIONS.map((resOpt) => (
                  <option key={resOpt.id} value={resOpt.id}>
                    {resOpt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="stage5-render-fps" className="block text-xs font-medium text-slate-300 mb-1.5">
                Frame Rate (FPS)
              </label>
              <select
                id="stage5-render-fps"
                value={renderFps}
                onChange={(e) => setRenderFps(normalizeRenderFps(Number(e.target.value)))}
                disabled={Boolean(busy)}
                className="w-full rounded-lg border border-slate-700 bg-[#121826] px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none disabled:opacity-50"
              >
                {RENDER_FPS_OPTIONS.map((fpsOpt) => (
                  <option key={fpsOpt} value={fpsOpt}>
                    {fpsOpt} fps{fpsOpt === 30 ? ' (Standard Shorts)' : fpsOpt === 60 ? ' (Ultra Smooth)' : fpsOpt === 24 ? ' (Cinematic)' : ' (Fast Preview)'}
                  </option>
                ))}
              </select>
            </div>

            <div className="text-xs text-slate-400 space-y-1 lg:border-l lg:border-slate-800 lg:pl-4 tabular-nums">
              <div className="font-medium text-slate-300">Selected Render Target</div>
              <div className="font-mono text-[11px] text-amber-300">
                {activeResSpec.width}×{activeResSpec.height} · {renderFps} fps · CRF {activeResSpec.crf}
              </div>
              {estimatedFrames > 0 && (
                <div className="text-[11px] text-slate-400">
                  {estimatedFrames} total frames ({durationSec.toFixed(1)}s)
                </div>
              )}
            </div>
          </div>

          {!data.envDiag.chromiumPath && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              Headless Chromium binary was not detected on this machine ({data.envDiag.ffmpegAvailable ? 'ffmpeg IS installed' : 'ffmpeg missing'}). You can either set <span className="font-mono">CHROMIUM_EXECUTABLE_PATH</span> for Playwright headless batching or click <span className="font-semibold">Render via Browser GPU + ffmpeg</span> right now to capture real WebGL frames at {activeResSpec.shortLabel} @ {renderFps}fps directly into local ffmpeg.
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-5">
              {project.finalVideoUrl ? (
                <div className="space-y-3">
                  <video
                    controls
                    src={project.finalVideoUrl}
                    className="mx-auto max-h-[540px] w-auto rounded-lg border border-slate-800 bg-black"
                  />
                  {project.renderVerification && (
                    <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3 text-xs tabular-nums text-slate-300 space-y-1">
                      <div>
                        Verified Output: <span className="font-mono text-emerald-400">{project.renderVerification.width}x{project.renderVerification.height}</span> @ {project.renderVerification.fps}fps · {project.renderVerification.durationSec.toFixed(2)}s
                      </div>
                      <div>
                        Freeze Detections: <span className="font-mono">{project.renderVerification.freezeDetections}</span> · Black Frame Detections: <span className="font-mono">{project.renderVerification.blackDetections}</span>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex h-[360px] items-center justify-center rounded-lg border border-dashed border-slate-800 text-sm text-slate-400 p-6 text-center">
                  Render your Native 2K MP4 to preview video, captions, and ffmpeg verification telemetry here.
                </div>
              )}
            </div>

            <div className="lg:col-span-7 space-y-4">
              {project.contactSheetUrl && (
                <div>
                  <div className="text-xs font-medium text-slate-400 mb-2">2K Contact Sheet (sheet_a.jpg)</div>
                  <img
                    src={project.contactSheetUrl}
                    alt="Rendered 2K contact sheet"
                    referrerPolicy="no-referrer"
                    className="w-full rounded-lg border border-slate-800 bg-black object-contain max-h-[420px]"
                  />
                </div>
              )}

              {project.masterAudioUrl && (
                <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-4">
                  <div className="text-xs font-medium text-slate-300 mb-2">Broadcast Master Audio Preview (-14 LUFS)</div>
                  <audio controls src={project.masterAudioUrl} className="w-full h-9" />
                </div>
              )}

              {project.finalVideoUrl && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      runAction('s5_ok', async () => {
                        await apiJson('/api/workbench/stage5/approve', { method: 'POST' });
                        setActiveStage(6);
                      })
                    }
                    className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap shrink-0"
                  >
                    <Check className="h-4 w-4" />
                    Approve 2K Master &amp; Go to Upload
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
        );
      })()}

      {/* STAGE 6: OFFICIAL YOUTUBE DATA API v3 UPLOAD & SCHEDULE */}
      {activeStage === 6 && (
        <div className="space-y-5 rounded-xl border border-slate-800 bg-[#121826] p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-white">Real YouTube Shorts Upload &amp; Scheduling</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Uploads <span className="font-mono">work/final_2k.mp4</span> via official <span className="font-mono">youtube.videos.insert</span> with <span className="font-mono">selfDeclaredMadeForKids: false</span> &amp; <span className="font-mono">containsSyntheticMedia: true</span>.
              </p>
            </div>
            <div className="text-xs text-slate-300">
              Channel: <span className={data.ytStatus.connected ? 'text-emerald-400 font-medium' : 'text-amber-300 font-medium'}>
                {data.ytStatus.connected ? data.ytStatus.channel?.title : 'Not Connected (Go to Tab 7)'}
              </span>
            </div>
          </div>

          {draft && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">SEO Title (&le;60 chars + #Shorts)</label>
                  <input
                    type="text"
                    value={uploadTitle}
                    onChange={(e) => setUploadTitle(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Description</label>
                  <textarea
                    rows={3}
                    value={uploadDescription}
                    onChange={(e) => setUploadDescription(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-white"
                  />
                </div>
                <div className="text-xs text-slate-400">
                  Hashtags: <span className="text-slate-200">{draft.youtubeMetadata.hashtags.join(' ')}</span>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Scheduled publishAt (ISO-8601 UTC, &ge;15m in future; auto-sets privacyStatus=private)
                  </label>
                  <input
                    type="text"
                    value={uploadPublishAt}
                    onChange={(e) => setUploadPublishAt(e.target.value)}
                    placeholder="2026-12-16T14:00:00.000Z"
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Privacy Status (if immediate upload)</label>
                  <select
                    value={uploadPrivacy}
                    onChange={(e) => setUploadPrivacy(e.target.value as 'private' | 'unlisted' | 'public')}
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-white"
                  >
                    <option value="private">Private / Scheduled</option>
                    <option value="unlisted">Unlisted</option>
                    <option value="public">Public</option>
                  </select>
                </div>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleStage6Upload}
                    disabled={Boolean(busy) || !data.ytStatus.connected || !project.finalVideoUrl}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                  >
                    <Upload className="h-4 w-4" />
                    {busy === 's6_upload' ? 'Uploading 2K Short to YouTube...' : 'Upload & Schedule on Real YouTube Channel'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {project.uploadResult && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm text-emerald-100 space-y-1">
              <div className="font-semibold">Successfully Uploaded to YouTube</div>
              <div className="text-xs font-mono">
                Video ID: {project.uploadResult.youtubeVideoId} · Scheduled: {project.uploadResult.publishAt}
              </div>
              <div className="flex gap-4 pt-1 text-xs">
                <a
                  href={project.uploadResult.studioUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="underline text-amber-300 hover:text-amber-200"
                >
                  Open in YouTube Studio
                </a>
                <a
                  href={project.uploadResult.watchUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="underline text-emerald-300 hover:text-emerald-200"
                >
                  Open Shorts Link
                </a>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ScriptEditorPanel({
  draft,
  busy,
  onSave,
}: {
  draft: ScriptDraft;
  busy: boolean;
  onSave: (updated: ScriptDraft, approve: boolean) => void;
}) {
  const [scriptText, setScriptText] = useState(draft.scriptWithEmotionTags);
  const [title, setTitle] = useState(draft.youtubeMetadata.title);
  const [description, setDescription] = useState(draft.youtubeMetadata.description);

  useEffect(() => {
    setScriptText(draft.scriptWithEmotionTags);
    setTitle(draft.youtubeMetadata.title);
    setDescription(draft.youtubeMetadata.description);
  }, [draft]);

  const clean = scriptText
    .replace(/\[(?:sighs|curious|gasps|laughs|tense|panicked|warmly|whispers|deadpan|excited)\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const wordCount = clean ? clean.split(/\s+/).length : 0;
  const charCount = clean.length;
  const estSec = Math.round((wordCount / 2.15) * 10) / 10;
  const withinGuard = wordCount >= 80 && wordCount <= 155 && charCount <= 850;

  const buildUpdated = (): ScriptDraft => ({
    ...draft,
    scriptWithEmotionTags: scriptText,
    cleanSpokenScript: clean,
    wordCount,
    charCount,
    estimatedDurationSec: estSec,
    youtubeMetadata: {
      ...draft.youtubeMetadata,
      title,
      description,
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums border-b border-slate-800 pb-3">
        <div className="text-slate-300">
          Words: <span className="font-mono text-white">{wordCount}</span> (target 100–125) · Clean Chars:{' '}
          <span className={`font-mono ${charCount <= 850 ? 'text-emerald-400' : 'text-red-400'}`}>{charCount}/850</span>{' '}
          · Est. Duration: <span className="font-mono text-white">{estSec}s</span> (bounds 35–70s)
        </div>
        <div className={withinGuard ? 'text-emerald-400 font-medium' : 'text-amber-300 font-medium'}>
          {withinGuard ? 'Credit-Saver Guard Passed' : 'Outside Credit-Saver Bounds'}
        </div>
      </div>

      <div>
        <label className="block text-xs text-slate-400 mb-1">
          Spoken Script with ElevenLabs v3 Emotion Tags ([curious], [gasps], [laughs], [tense], [warmly])
        </label>
        <textarea
          rows={7}
          value={scriptText}
          onChange={(e) => setScriptText(e.target.value)}
          className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] p-3.5 text-sm leading-relaxed text-white focus:border-amber-500 focus:outline-none"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-300">Copyright-Free Meme &amp; Dad-Joke Beats</div>
          {draft.humorBeats.map((b, i) => (
            <div key={i} className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3 text-xs space-y-1">
              <div className="text-amber-300 font-semibold">{b.hudSticker} · SFX: {b.suggestedSfx}</div>
              <div className="text-slate-100">"{b.line}"</div>
              <div className="text-slate-400">Visual Gag: {b.visualGag}</div>
            </div>
          ))}
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">SEO Title (&le;60 chars + #Shorts)</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">YouTube Description</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-white"
            />
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-3 pt-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => onSave(buildUpdated(), false)}
          className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          Save Script Edits
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onSave(buildUpdated(), true)}
          className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap shrink-0"
        >
          <Check className="h-4 w-4" />
          Approve &amp; Advance to Voiceover
        </button>
      </div>
    </div>
  );
}
