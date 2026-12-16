import { useEffect, useRef, useState } from 'react';
import { Captions, Pause, Play, Save, SkipBack, Trash2, Volume2, VolumeX } from 'lucide-react';
import {
  ATMOSPHERE_TYPES,
  BGM_MOODS,
  CAMERA_ARCHETYPES,
  CAMERA_MOTIONS,
  CHARACTER_ARCHETYPES,
  CHARACTER_EXPRESSIONS,
  CHARACTER_PLACEMENTS,
  CHARACTER_POSES,
  ENVIRONMENT_PRESETS,
  GROUND_STYLES,
  HAND_PROPS,
  PROP_KINDS,
  SHOT_FOCUS_TARGETS,
  TRANSITION_TYPES,
  VISUAL_MODES,
  type AtmosphereType,
  type BgmMood,
  type CameraArchetype,
  type CameraMotion,
  type CharacterArchetype,
  type CharacterExpression,
  type CharacterPlacement,
  type CharacterPose,
  type EnvironmentPreset,
  type GroundStyle,
  type HandProp,
  type ShotFocusTarget,
  type ShotPlan,
  type TransitionType,
  type VisualMode,
} from '../../shared/schemas.ts';
import { ShortsStageEngine } from '../engine/StageEngine.ts';
import { apiJson, type StudioBootstrap } from '../lib/studioApi.ts';

const REFERENCE_STAGE_DEMO_PLAN: ShotPlan = {
  title: '3D Studio Craft Calibration Preview',
  fps: 30,
  width: 720,
  height: 1280,
  totalFrames: 420,
  palette: {
    skyTop: '#3B82F6',
    skyHorizon: '#E0F2FE',
    inkHex: '#1F1A16',
    accentHex: '#F5C542',
    groundHex: '#CBD5E1',
  },
  shots: [
    {
      shotIndex: 0,
      startFrame: 0,
      endFrame: 105,
      beatSummary: 'Expressive 2D character holding a coin beside a sculpted vehicle on a sunlit road',
      spokenText: 'Crisp 2D illustrated characters standing inside rich 3D environments.',
      visualMode: 'diorama_3d',
      sceneImagePrompt: 'Sunlit stylized 3D miniature street scene with a compact blue hatchback parked on the right, clean breathing room on the left foreground, EMPTY SCENE WITH ZERO PEOPLE, ZERO CHARACTERS, ZERO TEXT, ZERO WATERMARKS.',
      characterPlacement: 'left_foreground',
      environmentPreset: 'ASPHALT_ROAD_OUTDOOR',
      atmosphere: 'warm_day',
      groundStyle: 'studio_minimal',
      whoseViewAndCamera: 'SIDE_PROFILE_ACTION',
      cameraMotion: 'slow_push_in',
      focusTarget: 'hero_prop',
      transitionIn: 'hard_cut',
      transitionOut: 'whip_pan_left',
      transitionFrames: 8,
      bgmMood: 'curiosity_plucky',
      bgmEnergy: 0.72,
      hudCallout: '',
      isMemePunchline: false,
      castInShot: [
        {
          id: 'calib_hero_1',
          name: 'Host',
          archetype: 'male_protagonist',
          expression: 'curious',
          pose: 'point',
          position: [-0.78, 0, 0.35],
          facingYaw: 0.2,
          scale: 1.0,
          shirtColor: '#2563EB',
          propInHand: 'coin',
          mountRelation: 'grounded',
        },
      ],
      objectsAndProps: [
        {
          id: 'car_calib_1',
          kind: 'car_hatchback',
          label: 'COMPACT HATCHBACK',
          position: [0.65, 0, -1.6],
          rotationY: -0.42,
          scale: 0.95,
          colorHex: '#3B82F6',
          animation: 'spring_pop',
        },
      ],
      sfxCues: [{ frameOffset: 5, sfxName: 'pop', volume: 0.5 }],
    },
    {
      shotIndex: 1,
      startFrame: 105,
      endFrame: 210,
      beatSummary: 'X-ray cutaway revealing a coin sliding through a pulsing copper magnetic sensor coil and diverter',
      spokenText: 'Inside the X-ray cutaway, a copper magnetic sensor scans the sliding coin.',
      visualMode: 'macro_cutaway_3d',
      sceneImagePrompt: 'Stylized 3D macro cutaway of an internal mechanical coin validator showing a glowing copper magnetic sensor coil and angled chute centered in 9:16 framing, NO PEOPLE, NO CHARACTERS, NO GARBLED TEXT, NO WATERMARKS.',
      characterPlacement: 'none',
      environmentPreset: 'DARK_TECH_BLUEPRINT_STUDIO',
      atmosphere: 'dramatic_spotlight',
      groundStyle: 'studio_minimal',
      whoseViewAndCamera: 'CUTAWAY_CROSS_SECTION',
      cameraMotion: 'smooth_orbit',
      focusTarget: 'hero_prop',
      transitionIn: 'whip_pan_left',
      transitionOut: 'whip_pan_right',
      transitionFrames: 8,
      bgmMood: 'suspense_tension',
      bgmEnergy: 0.8,
      hudCallout: '',
      isMemePunchline: false,
      castInShot: [],
      objectsAndProps: [
        {
          id: 'xray_calib_1',
          kind: 'vending_coin_xray',
          label: 'COPPER SENSOR',
          position: [0, 0, -1.55],
          rotationY: 0.08,
          scale: 1.05,
          colorHex: '#DC2626',
          secondaryHex: '#FACC15',
          animation: 'none',
        },
      ],
      sfxCues: [{ frameOffset: 8, sfxName: 'ding', volume: 0.45 }],
    },
    {
      shotIndex: 2,
      startFrame: 210,
      endFrame: 315,
      beatSummary: 'Tight skeptical reaction beat in a crisp seamless studio cyclorama',
      spokenText: 'Not even close. Here is the actual mechanical trick.',
      visualMode: 'reaction_backdrop',
      sceneImagePrompt: 'Softly blurred warm-cool stylized 3D studio bokeh backdrop with clean open center framing, EMPTY SCENE WITH ZERO PEOPLE, ZERO CHARACTERS, ZERO TEXT, ZERO WATERMARKS.',
      characterPlacement: 'center_closeup',
      environmentPreset: 'STUDIO_CYCLORAMA_CLEAN',
      atmosphere: 'warm_day',
      groundStyle: 'studio_minimal',
      whoseViewAndCamera: 'TIGHT_REACTION_CU',
      cameraMotion: 'impact_shake',
      focusTarget: 'character',
      transitionIn: 'zoom_punch_in',
      transitionOut: 'whip_pan_right',
      transitionFrames: 6,
      bgmMood: 'silence_punchline',
      bgmEnergy: 0.0,
      hudCallout: 'NOT EVEN CLOSE',
      isMemePunchline: true,
      castInShot: [
        {
          id: 'calib_hero_2',
          name: 'Host',
          archetype: 'female_protagonist',
          expression: 'skeptical',
          pose: 'deadpan_blink',
          position: [0, 0, 0.2],
          facingYaw: 0,
          scale: 1.0,
          shirtColor: '#F59E0B',
          propInHand: 'none',
          mountRelation: 'grounded',
        },
      ],
      objectsAndProps: [
        {
          id: 'gears_calib_2',
          kind: 'interlocking_gears',
          position: [0, 0, -2.6],
          rotationY: 0,
          scale: 0.9,
          colorHex: '#F59E0B',
          secondaryHex: '#38BDF8',
          animation: 'none',
        },
      ],
      sfxCues: [{ frameOffset: 4, sfxName: 'vine_boom', volume: 0.6 }],
    },
    {
      shotIndex: 3,
      startFrame: 315,
      endFrame: 420,
      beatSummary: 'Meshed interlocking gears & titanium shield payoff in dark blueprint lighting',
      spokenText: 'Every future topic renders with zero pedestals and zero edge clipping.',
      visualMode: 'blueprint_schematic',
      sceneImagePrompt: 'Clean minimalist dark-blue architectural engineering blueprint schematic of interlocking precision gears centered on cobalt grid paper, NO PEOPLE, NO CHARACTERS, NO GARBLED TEXT, NO WATERMARKS.',
      characterPlacement: 'none',
      environmentPreset: 'DARK_TECH_BLUEPRINT_STUDIO',
      atmosphere: 'dramatic_spotlight',
      groundStyle: 'studio_minimal',
      whoseViewAndCamera: 'HERO_OBJECT_MACRO_INSERT',
      cameraMotion: 'bullet_time_arc',
      focusTarget: 'hero_prop',
      transitionIn: 'whip_pan_right',
      transitionOut: 'hard_cut',
      transitionFrames: 8,
      bgmMood: 'epic_payoff',
      bgmEnergy: 0.85,
      hudCallout: 'STUDIO READY',
      isMemePunchline: false,
      castInShot: [],
      objectsAndProps: [
        {
          id: 'gears_calib_3',
          kind: 'interlocking_gears',
          label: 'MESHED GEARS',
          position: [0, 0, -1.6],
          rotationY: 0,
          scale: 1.1,
          colorHex: '#F59E0B',
          secondaryHex: '#38BDF8',
          animation: 'spring_pop',
        },
      ],
      sfxCues: [{ frameOffset: 6, sfxName: 'ding', volume: 0.55 }],
    },
  ],
};

export function LiveStageTab({
  data,
  onRefresh,
}: {
  data: StudioBootstrap;
  onRefresh: () => Promise<void>;
}) {
  const projectPlan = data.state.currentProject.shotPlan;
  const projectPhrases = data.state.currentProject.phrases;
  const projectAudioUrl =
    data.state.currentProject.masterAudioUrl || data.state.currentProject.voiceAudioUrl || null;
  const [localPlan, setLocalPlan] = useState<ShotPlan | null>(projectPlan);
  const [usingCalibrationScene, setUsingCalibrationScene] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [muted, setMuted] = useState(false);
  const [frame, setFrame] = useState(0);
  const [audioDurationSec, setAudioDurationSec] = useState<number | null>(null);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const stageHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ShortsStageEngine | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const frameRef = useRef(frame);
  frameRef.current = frame;

  const activePlan = localPlan || (usingCalibrationScene ? REFERENCE_STAGE_DEMO_PLAN : null);
  const syncedAudioUrl = !usingCalibrationScene && projectPlan ? projectAudioUrl : null;
  const displayTotalDurationSec =
    audioDurationSec && Number.isFinite(audioDurationSec) && audioDurationSec > 1
      ? audioDurationSec
      : !usingCalibrationScene && projectPhrases?.durationSec
        ? projectPhrases.durationSec
        : activePlan
          ? activePlan.totalFrames / (activePlan.fps || 30)
          : 0;

  useEffect(() => {
    if (projectPlan) {
      setLocalPlan(projectPlan);
      setUsingCalibrationScene(false);
    }
  }, [projectPlan]);

  // Mount WebGL StageEngine once
  useEffect(() => {
    if (!stageHostRef.current) return;
    const engine = new ShortsStageEngine({
      container: stageHostRef.current,
      width: 540,
      height: 960,
      captureMode: false,
      showPreviewCaptions: true,
    });
    engineRef.current = engine;
    engine.setPhrases(projectPhrases || null);
    if (activePlan) {
      engine.setShotPlan(activePlan);
      engine.setFrame(frameRef.current);
    }
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setPhrases(usingCalibrationScene ? null : projectPhrases || null);
    }
  }, [projectPhrases, usingCalibrationScene]);

  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setShowPreviewCaptions(showCaptions);
    }
  }, [showCaptions]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.muted = muted;
    }
  }, [muted]);

  useEffect(() => {
    if (engineRef.current && activePlan) {
      const clamped = Math.min(frameRef.current, Math.max(0, activePlan.totalFrames - 1));
      if (clamped !== frameRef.current) setFrame(clamped);
      engineRef.current.setShotPlan(activePlan);
      engineRef.current.setFrame(clamped);
      void engineRef.current.preloadSceneBackdrops().then(() => {
        if (engineRef.current) {
          const fps = activePlan.fps || 30;
          engineRef.current.setFrame(frameRef.current, frameRef.current / fps);
        }
      });
    }
  }, [activePlan]);

  useEffect(() => {
    if (!playing && engineRef.current && activePlan) {
      const fps = activePlan.fps || 30;
      engineRef.current.setFrame(frame, frame / fps);
    }
  }, [frame, activePlan, playing]);

  // Helper to seek both visual frame & synced audio element cleanly
  const seekToFrame = (targetFrame: number) => {
    const fps = activePlan?.fps || 30;
    const clamped = activePlan
      ? Math.max(0, Math.min(activePlan.totalFrames - 1, Math.round(targetFrame)))
      : 0;
    const exactSec = clamped / fps;
    setFrame(clamped);
    setCurrentTimeSec(exactSec);
    if (engineRef.current && activePlan) {
      engineRef.current.setFrame(clamped, exactSec);
    }
    if (audioRef.current && syncedAudioUrl) {
      try {
        audioRef.current.currentTime = exactSec;
      } catch {
        // ignore audio not yet loaded
      }
    }
  };

  // Zero-lag frame-locked playback: drives StageEngine.setFrame(nextF, audioEl.currentTime)
  // directly inside requestAnimationFrame so captions & word highlights NEVER lag ~1s behind audio!
  useEffect(() => {
    const audioEl = audioRef.current;
    if (!playing || !activePlan) {
      if (audioEl && !audioEl.paused) {
        audioEl.pause();
      }
      return;
    }

    const fps = activePlan.fps || 30;
    if (audioEl && syncedAudioUrl) {
      audioEl.muted = muted;
      const startSec = frameRef.current / fps;
      if (Math.abs(audioEl.currentTime - startSec) > 0.12) {
        try {
          audioEl.currentTime = startSec;
        } catch {
          // ignore
        }
      }
      audioEl.play().catch(() => {
        // autoplay fallback handled by raf below
      });

      let rafId = 0;
      let lastUiSync = 0;
      const tick = (now: number) => {
        if (!audioEl.paused && !audioEl.ended) {
          const exactSec = audioEl.currentTime;
          const nextF = Math.min(activePlan.totalFrames - 1, Math.floor(exactSec * fps));
          // Push exact audio time directly into WebGL + 2D caption canvas with 0 React latency!
          engineRef.current?.setFrame(nextF, exactSec);
          if (now - lastUiSync > 50 || nextF !== frameRef.current) {
            lastUiSync = now;
            setFrame(nextF);
            setCurrentTimeSec(exactSec);
          }
          rafId = window.requestAnimationFrame(tick);
        } else if (audioEl.ended) {
          audioEl.currentTime = 0;
          engineRef.current?.setFrame(0, 0);
          setFrame(0);
          setCurrentTimeSec(0);
          setPlaying(false);
        }
      };
      rafId = window.requestAnimationFrame(tick);
      return () => {
        window.cancelAnimationFrame(rafId);
        audioEl.pause();
      };
    }

    const interval = window.setInterval(() => {
      setFrame((prev) => {
        const next = prev + 1 >= activePlan.totalFrames ? 0 : prev + 1;
        const sec = next / fps;
        engineRef.current?.setFrame(next, sec);
        setCurrentTimeSec(sec);
        return next;
      });
    }, 1000 / fps);
    return () => window.clearInterval(interval);
  }, [playing, activePlan, syncedAudioUrl]);

  const activeShot =
    activePlan?.shots.find((s) => frame >= s.startFrame && frame < s.endFrame) ||
    activePlan?.shots[0];

  const patchActiveShot = (updater: (shot: ShotPlan['shots'][number]) => ShotPlan['shots'][number]) => {
    if (!activePlan || !activeShot) return;
    const updated: ShotPlan = {
      ...activePlan,
      shots: activePlan.shots.map((s) => (s.shotIndex === activeShot.shotIndex ? updater(s) : s)),
    };
    setLocalPlan(updated);
    setUsingCalibrationScene(false);
  };

  const handleSaveToProject = async () => {
    if (!localPlan) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      await apiJson('/api/workbench/stage4/save-shots', {
        method: 'POST',
        body: JSON.stringify({ shotPlan: localPlan, rebuildAudio: true, approve: false }),
      });
      await onRefresh();
      setStatusMsg('Saved shot, camera, transition & BGM overrides to work/shots.json and rebuilt BGM/SFX.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-white">Live 3D Stage, Transition &amp; Shot Editor</h1>
          <p className="mt-0.5 text-sm text-slate-400">
            Deterministic 9:16 Three.js studio engine featuring articulated 3D toon rigs with crisp ink outlines, 3-point lighting, procedural 3D props, and horizontal-FOV safe framing.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {!activePlan && (
            <button
              type="button"
              onClick={() => {
                setUsingCalibrationScene(true);
                setFrame(0);
              }}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-sm text-slate-100 hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              Load Calibration Preview Scene
            </button>
          )}
          {projectPlan && localPlan && (
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveToProject}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Shot Overrides & Rebuild Audio'}
            </button>
          )}
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-200">
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Live 9:16 Three.js Viewport + Scrubber */}
        <div className="lg:col-span-5 flex flex-col items-center rounded-xl border border-slate-800 bg-[#121826] p-5 space-y-4">
          <div className="relative aspect-[9/16] w-full max-w-[330px] overflow-hidden rounded-lg border border-slate-700 bg-black">
            <div ref={stageHostRef} className="h-full w-full" />
            {!activePlan && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0B0F17]/95 p-6 text-center text-xs text-slate-400 space-y-3">
                <p>No active Shot Plan generated in Stage 4 yet.</p>
                <button
                  type="button"
                  onClick={() => {
                    setUsingCalibrationScene(true);
                    setFrame(0);
                  }}
                  className="rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                >
                  Load Calibration Preview Scene
                </button>
              </div>
            )}
          </div>

          {activePlan && (
            <div className="w-full space-y-2.5">
              {syncedAudioUrl && (
                <audio
                  key={syncedAudioUrl}
                  ref={audioRef}
                  src={syncedAudioUrl}
                  preload="auto"
                  onLoadedMetadata={(e) => {
                    const dur = e.currentTarget.duration;
                    if (Number.isFinite(dur) && dur > 0) setAudioDurationSec(dur);
                  }}
                  onDurationChange={(e) => {
                    const dur = e.currentTarget.duration;
                    if (Number.isFinite(dur) && dur > 0) setAudioDurationSec(dur);
                  }}
                  className="hidden"
                />
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => seekToFrame(0)}
                  className="rounded-lg border border-slate-700 bg-[#0B0F17] p-2 text-slate-200 hover:bg-slate-800"
                  aria-label="Reset to frame 0"
                >
                  <SkipBack className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {playing ? 'Pause' : 'Play'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowCaptions((c) => !c)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium ${
                    showCaptions
                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                      : 'border-slate-700 bg-[#0B0F17] text-slate-400 hover:text-slate-200'
                  }`}
                  title="Toggle floating outlined captions"
                >
                  <Captions className="h-3.5 w-3.5" />
                  CC
                </button>
                {syncedAudioUrl && (
                  <button
                    type="button"
                    onClick={() => setMuted((m) => !m)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-2 text-xs font-medium ${
                      muted
                        ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                        : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    }`}
                    title={muted ? 'Unmute saved voiceover track' : 'Mute to run visual mute-test'}
                  >
                    {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                    {muted ? 'Muted' : 'Audio'}
                  </button>
                )}
                <span className="ml-auto font-mono text-xs text-slate-300 tabular-nums">
                  {currentTimeSec.toFixed(2)}s / {displayTotalDurationSec.toFixed(2)}s · F {frame}/{activePlan.totalFrames - 1}
                </span>
              </div>
              {syncedAudioUrl && (data.state.currentProject.voiceStatusBadge || projectPhrases?.ttsStatusBadge) && (
                <div className="text-[11px] text-slate-400 truncate">
                  Saved Audio Track: <span className="text-emerald-300">{data.state.currentProject.voiceStatusBadge || projectPhrases?.ttsStatusBadge}</span>
                </div>
              )}

              <input
                type="range"
                min={0}
                max={Math.max(1, activePlan.totalFrames - 1)}
                value={frame}
                onChange={(e) => {
                  setPlaying(false);
                  seekToFrame(Number(e.target.value));
                }}
                className="w-full accent-amber-500"
              />
            </div>
          )}
        </div>

        {/* Active Shot Inspector */}
        <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#121826] p-5 space-y-4">
          {activePlan && activeShot ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Shot #{activeShot.shotIndex + 1} Inspector
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                    Frames {activeShot.startFrame}–{activeShot.endFrame} · {activeShot.beatSummary}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activePlan.shots.map((s) => (
                    <button
                      key={s.shotIndex}
                      type="button"
                      onClick={() => {
                        setPlaying(false);
                        seekToFrame(s.startFrame + 8);
                      }}
                      className={`rounded px-2.5 py-1 font-mono text-xs ${
                        s.shotIndex === activeShot.shotIndex
                          ? 'bg-amber-500 text-slate-950 font-semibold'
                          : 'bg-[#0B0F17] text-slate-300 border border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      S{s.shotIndex + 1}
                    </button>
                  ))}
                </div>
              </div>

              {activeShot.spokenText && (
                <div className="rounded-lg border border-slate-800 bg-[#0B0F17] px-3.5 py-2.5 text-xs text-amber-200/95">
                  <span className="text-[11px] uppercase tracking-wider text-slate-400 mr-2">Narration:</span>
                  “{activeShot.spokenText}”
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Hybrid 2.5D Visual Mode</label>
                  <select
                    value={activeShot.visualMode || 'diorama_3d'}
                    onChange={(e) =>
                      patchActiveShot((s) => ({
                        ...s,
                        visualMode: e.target.value as VisualMode,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                  >
                    {VISUAL_MODES.map((vm) => (
                      <option key={vm} value={vm}>{vm}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">2D Character Placement</label>
                  <select
                    value={activeShot.characterPlacement || 'none'}
                    onChange={(e) =>
                      patchActiveShot((s) => ({
                        ...s,
                        characterPlacement: e.target.value as CharacterPlacement,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                  >
                    {CHARACTER_PLACEMENTS.map((cp) => (
                      <option key={cp} value={cp}>{cp}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Camera Archetype</label>
                  <select
                    value={activeShot.whoseViewAndCamera}
                    onChange={(e) =>
                      patchActiveShot((s) => ({
                        ...s,
                        whoseViewAndCamera: e.target.value as CameraArchetype,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                  >
                    {CAMERA_ARCHETYPES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Camera Focus Target</label>
                  <select
                    value={activeShot.focusTarget || 'hero_prop'}
                    onChange={(e) =>
                      patchActiveShot((s) => ({
                        ...s,
                        focusTarget: e.target.value as ShotFocusTarget,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                  >
                    {SHOT_FOCUS_TARGETS.map((ft) => (
                      <option key={ft} value={ft}>{ft}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">3D Environment Preset</label>
                  <select
                    value={activeShot.environmentPreset || 'STUDIO_CYCLORAMA_CLEAN'}
                    onChange={(e) =>
                      patchActiveShot((s) => ({
                        ...s,
                        environmentPreset: e.target.value as EnvironmentPreset,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                  >
                    {ENVIRONMENT_PRESETS.map((env) => (
                      <option key={env} value={env}>{env}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Camera Motion Curve</label>
                  <select
                    value={activeShot.cameraMotion || 'slow_push_in'}
                    onChange={(e) =>
                      patchActiveShot((s) => ({
                        ...s,
                        cameraMotion: e.target.value as CameraMotion,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                  >
                    {CAMERA_MOTIONS.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Sky &amp; Lighting Atmosphere</label>
                  <select
                    value={activeShot.atmosphere}
                    onChange={(e) =>
                      patchActiveShot((s) => ({
                        ...s,
                        atmosphere: e.target.value as AtmosphereType,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                  >
                    {ATMOSPHERE_TYPES.map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Legacy Floor / Setting Style</label>
                  <select
                    value={activeShot.groundStyle}
                    onChange={(e) =>
                      patchActiveShot((s) => ({
                        ...s,
                        groundStyle: e.target.value as GroundStyle,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                  >
                    {GROUND_STYLES.map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Transition In</label>
                  <select
                    value={activeShot.transitionIn}
                    onChange={(e) =>
                      patchActiveShot((s) => ({
                        ...s,
                        transitionIn: e.target.value as TransitionType,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                  >
                    {TRANSITION_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Transition Out</label>
                  <select
                    value={activeShot.transitionOut}
                    onChange={(e) =>
                      patchActiveShot((s) => ({
                        ...s,
                        transitionOut: e.target.value as TransitionType,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                  >
                    {TRANSITION_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Dynamic BGM Mood</label>
                  <select
                    value={activeShot.bgmMood}
                    onChange={(e) =>
                      patchActiveShot((s) => ({ ...s, bgmMood: e.target.value as BgmMood }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                  >
                    {BGM_MOODS.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Upper-Safe HUD / Meme Banner</label>
                  <input
                    type="text"
                    value={activeShot.hudCallout || ''}
                    onChange={(e) =>
                      patchActiveShot((s) => ({ ...s, hudCallout: e.target.value }))
                    }
                    placeholder="<= 5 words curiosity hook or meme punchline"
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              {/* Cast Expression, Pose & Hand Prop Overrides */}
              {activeShot.castInShot.length > 0 && (
                <div className="border-t border-slate-800 pt-4 space-y-2">
                  <div className="text-xs font-medium text-slate-300">Cast Acting, Expressions &amp; Hand Props</div>
                  {activeShot.castInShot.map((char, cIdx) => (
                    <div
                      key={char.id}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs"
                    >
                      <span className="text-slate-200 font-medium mr-auto">
                        {char.name}
                      </span>
                      <select
                        value={char.archetype}
                        onChange={(e) =>
                          patchActiveShot((s) => ({
                            ...s,
                            castInShot: s.castInShot.map((c, idx) =>
                              idx === cIdx
                                ? { ...c, archetype: e.target.value as CharacterArchetype }
                                : c,
                            ),
                          }))
                        }
                        className="rounded border border-slate-700 bg-[#121826] px-2 py-1 text-xs text-amber-200"
                        title="Character Species / Archetype"
                      >
                        {CHARACTER_ARCHETYPES.map((arch) => (
                          <option key={arch} value={arch}>{arch}</option>
                        ))}
                      </select>
                      <select
                        value={char.expression}
                        onChange={(e) =>
                          patchActiveShot((s) => ({
                            ...s,
                            castInShot: s.castInShot.map((c, idx) =>
                              idx === cIdx
                                ? { ...c, expression: e.target.value as CharacterExpression }
                                : c,
                            ),
                          }))
                        }
                        className="rounded border border-slate-700 bg-[#121826] px-2 py-1 text-xs text-white"
                        title="Facial Expression"
                      >
                        {CHARACTER_EXPRESSIONS.map((ex) => (
                          <option key={ex} value={ex}>{ex}</option>
                        ))}
                      </select>
                      <select
                        value={char.pose}
                        onChange={(e) =>
                          patchActiveShot((s) => ({
                            ...s,
                            castInShot: s.castInShot.map((c, idx) =>
                              idx === cIdx
                                ? { ...c, pose: e.target.value as CharacterPose }
                                : c,
                            ),
                          }))
                        }
                        className="rounded border border-slate-700 bg-[#121826] px-2 py-1 text-xs text-white"
                        title="Body Pose"
                      >
                        {CHARACTER_POSES.map((p) => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>
                      <select
                        value={char.propInHand}
                        onChange={(e) =>
                          patchActiveShot((s) => ({
                            ...s,
                            castInShot: s.castInShot.map((c, idx) =>
                              idx === cIdx
                                ? { ...c, propInHand: e.target.value as HandProp }
                                : c,
                            ),
                          }))
                        }
                        className="rounded border border-slate-700 bg-[#121826] px-2 py-1 text-xs text-white"
                        title="Held Prop"
                      >
                        {HAND_PROPS.map((hp) => (
                          <option key={hp} value={hp}>{hp}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          patchActiveShot((s) => ({
                            ...s,
                            castInShot: s.castInShot.filter((_, idx) => idx !== cIdx),
                          }))
                        }
                        className="rounded border border-slate-700 p-1 text-slate-400 hover:border-red-500/50 hover:text-red-300"
                        title="Remove character from this shot (prop-only focus)"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* 3D Props Inline Editor */}
              <div className="border-t border-slate-800 pt-4 space-y-2">
                <div className="text-xs font-medium text-slate-300">
                  3D Storytelling Props ({activeShot.objectsAndProps.length})
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {activeShot.objectsAndProps.map((obj, oIdx) => (
                    <div
                      key={obj.id}
                      className="flex flex-col gap-1.5 rounded-lg border border-slate-800 bg-[#0B0F17] p-2.5 text-xs"
                    >
                      <select
                        value={obj.kind}
                        onChange={(e) =>
                          patchActiveShot((s) => ({
                            ...s,
                            objectsAndProps: s.objectsAndProps.map((o, idx) =>
                              idx === oIdx ? { ...o, kind: e.target.value } : o,
                            ),
                          }))
                        }
                        className="w-full rounded border border-slate-700 bg-[#121826] px-2 py-1 font-mono text-xs text-white"
                      >
                        {!PROP_KINDS.includes(obj.kind as (typeof PROP_KINDS)[number]) && (
                          <option value={obj.kind}>{obj.kind}</option>
                        )}
                        {PROP_KINDS.map((pk) => (
                          <option key={pk} value={pk}>{pk}</option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={obj.label || ''}
                        onChange={(e) =>
                          patchActiveShot((s) => ({
                            ...s,
                            objectsAndProps: s.objectsAndProps.map((o, idx) =>
                              idx === oIdx ? { ...o, label: e.target.value } : o,
                            ),
                          }))
                        }
                        placeholder="In-world 3D label (e.g. WALLET IN PAIN)"
                        className="w-full rounded border border-slate-700 bg-[#121826] px-2 py-1 text-xs text-amber-200 placeholder:text-slate-500"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-sm text-slate-400">
              Load the Calibration Preview Scene or direct a Shot Plan in Stage 4 to scrub and edit 3D shots live.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
