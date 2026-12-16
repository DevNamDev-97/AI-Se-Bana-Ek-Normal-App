import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import {
  ATMOSPHERE_TYPES,
  TRANSITION_TYPES,
  type SampleStyleBlueprint,
} from '../../shared/schemas.ts';
import { callLlmJson } from './llmBridge.ts';
import {
  ROOT_DIR,
  SAMPLES_DIR,
  safeResolveInDir,
  saveStyleBlueprint,
  updateAppState,
} from './stateStore.ts';

const execFileAsync = promisify(execFile);

const VisionBlueprintSchema = z.object({
  visualDNA: z.object({
    paletteHex: z.array(z.string()).min(3),
    skyTopHex: z.string(),
    skyHorizonHex: z.string(),
    inkOutlineHex: z.string(),
    inkThicknessPx: z.number().min(2).max(16),
    atmosphere: z.enum(ATMOSPHERE_TYPES),
    characterProportions: z.string(),
    cameraFramingMix: z.array(z.string()).min(2),
  }),
  transitionDNA: z.object({
    primaryTransitions: z.array(z.enum(TRANSITION_TYPES)).min(2),
    typicalFrameDuration: z.number().int().min(4).max(18),
    syncedSfxCues: z.array(z.string()).min(2),
  }),
  editingRhythm: z.object({
    pacingNotes: z.string(),
  }),
  hookAndNarrativeDNA: z.object({
    openingHookPattern: z.string(),
    storyArcStructure: z.string(),
    payoffStyle: z.string(),
  }),
  captionStyle: z.object({
    fontName: z.string(),
    position: z.string(),
    outlineStyle: z.string(),
  }),
  craftProfile: z.object({
    lightingRig: z.string(),
    materialRoughnessRange: z.tuple([z.number(), z.number()]),
    cameraMicroFloatAmp: z.number(),
    springEasingTension: z.number(),
    outlineWeight: z.number(),
    floatingCaptions: z.boolean(),
  }),
  detectedVoiceGender: z.enum(['male', 'female']),
});

export function listAvailableSampleVideos(): Array<{
  id: string;
  filename: string;
  relativeUrl: string;
  absolutePath: string;
  sizeBytes: number;
}> {
  const results: Array<{
    id: string;
    filename: string;
    relativeUrl: string;
    absolutePath: string;
    sizeBytes: number;
  }> = [];

  // Check attached workspace sample video(s) in public/assets/aistudio/
  const attachedDir = path.resolve(ROOT_DIR, 'public/assets/aistudio');
  if (fs.existsSync(attachedDir)) {
    for (const f of fs.readdirSync(attachedDir)) {
      if (/\.(mp4|mov|webm|mkv)$/i.test(f)) {
        const abs = path.join(attachedDir, f);
        const stat = fs.statSync(abs);
        results.push({
          id: `attached_${f.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
          filename: f,
          relativeUrl: `/assets/aistudio/${encodeURIComponent(f)}`,
          absolutePath: abs,
          sizeBytes: stat.size,
        });
      }
    }
  }

  // Check uploaded samples in data/samples/
  if (fs.existsSync(SAMPLES_DIR)) {
    for (const f of fs.readdirSync(SAMPLES_DIR)) {
      if (/\.(mp4|mov|webm|mkv)$/i.test(f)) {
        const abs = path.join(SAMPLES_DIR, f);
        const stat = fs.statSync(abs);
        results.push({
          id: `sample_${f.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
          filename: f,
          relativeUrl: `/api/samples/file/${encodeURIComponent(f)}`,
          absolutePath: abs,
          sizeBytes: stat.size,
        });
      }
    }
  }

  return results;
}

async function probeVideo(videoPath: string): Promise<{
  width: number;
  height: number;
  durationSec: number;
  fps: number;
  videoCodec: string;
  audioCodec: string;
}> {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration:stream=codec_type,codec_name,width,height,r_frame_rate',
    '-of',
    'json',
    videoPath,
  ]);
  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
    }>;
  };
  const vStream = parsed.streams?.find((s) => s.codec_type === 'video');
  const aStream = parsed.streams?.find((s) => s.codec_type === 'audio');

  let fps = 30;
  if (vStream?.r_frame_rate && vStream.r_frame_rate.includes('/')) {
    const [num, den] = vStream.r_frame_rate.split('/').map(Number);
    if (num && den) fps = Math.round((num / den) * 100) / 100;
  }

  return {
    width: vStream?.width || 1080,
    height: vStream?.height || 1920,
    durationSec: Number(parsed.format?.duration || 60),
    fps,
    videoCodec: vStream?.codec_name || 'h264',
    audioCodec: aStream?.codec_name || 'aac',
  };
}

async function detectSceneCuts(videoPath: string): Promise<number[]> {
  try {
    const { stderr } = await execFileAsync(
      'ffmpeg',
      [
        '-hide_banner',
        '-i',
        videoPath,
        '-vf',
        "select='gt(scene,0.3)',showinfo",
        '-f',
        'null',
        '-',
      ],
      { maxBuffer: 10 * 1024 * 1024 },
    );
    const cuts: number[] = [];
    const regex = /pts_time:([0-9.]+)/g;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(stderr)) !== null) {
      const t = Number(m[1]);
      if (!Number.isNaN(t) && (cuts.length === 0 || t - cuts[cuts.length - 1] > 0.35)) {
        cuts.push(Math.round(t * 100) / 100);
      }
    }
    return cuts;
  } catch {
    return [];
  }
}

async function measureAudioRmsDb(videoPath: string): Promise<number | undefined> {
  try {
    const { stderr } = await execFileAsync(
      'ffmpeg',
      ['-hide_banner', '-i', videoPath, '-af', 'volumedetect', '-f', 'null', '-'],
      { maxBuffer: 4 * 1024 * 1024 },
    );
    const m = stderr.match(/mean_volume:\s*(-?[0-9.]+)\s*dB/);
    return m ? Number(m[1]) : undefined;
  } catch {
    return undefined;
  }
}

async function extractKeyframes(
  videoPath: string,
  durationSec: number,
  cuts: number[],
  outDir: string,
): Promise<Array<{ timestamp: number; filePath: string; relativeUrl: string }>> {
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  // Build 12-14 keyframe timestamps including pre-cut and post-cut transition pairs
  const timestamps: number[] = [0.25];
  if (cuts.length >= 3) {
    const step = Math.max(1, Math.floor(cuts.length / 5));
    for (let i = 0; i < cuts.length && timestamps.length < 12; i += step) {
      const c = cuts[i];
      if (c > 0.4) timestamps.push(Math.max(0.1, c - 0.12)); // pre-cut
      if (c + 0.15 < durationSec) timestamps.push(Math.min(durationSec - 0.1, c + 0.15)); // post-cut
    }
  }
  while (timestamps.length < 12) {
    const t = Math.round(((timestamps.length / 12) * Math.max(2, durationSec - 0.5)) * 100) / 100;
    if (!timestamps.some((existing) => Math.abs(existing - t) < 0.3)) {
      timestamps.push(t);
    } else {
      break;
    }
  }
  timestamps.sort((a, b) => a - b);

  const extracted: Array<{ timestamp: number; filePath: string; relativeUrl: string }> = [];
  const folderName = path.basename(outDir);

  for (let i = 0; i < Math.min(14, timestamps.length); i++) {
    const ts = timestamps[i];
    const filename = `kf_${String(i + 1).padStart(2, '0')}.jpg`;
    const filePath = path.join(outDir, filename);
    try {
      await execFileAsync('ffmpeg', [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-ss',
        String(ts),
        '-i',
        videoPath,
        '-frames:v',
        '1',
        '-vf',
        'scale=360:-1',
        '-q:v',
        '4',
        filePath,
      ]);
      if (fs.existsSync(filePath)) {
        extracted.push({
          timestamp: ts,
          filePath,
          relativeUrl: `/api/samples/keyframes/${encodeURIComponent(folderName)}/${filename}`,
        });
      }
    } catch {
      // Skip unreadable timestamp
    }
  }
  return extracted;
}

export async function analyzeSampleVideo(params: {
  videoAbsolutePath: string;
  blueprintName?: string;
}): Promise<{ blueprint: SampleStyleBlueprint; providerUsed: string }> {
  if (!fs.existsSync(params.videoAbsolutePath)) {
    throw new Error(`Sample video not found: ${params.videoAbsolutePath}`);
  }

  const probe = await probeVideo(params.videoAbsolutePath);
  const cuts = await detectSceneCuts(params.videoAbsolutePath);
  const avgRmsDb = await measureAudioRmsDb(params.videoAbsolutePath);

  const blueprintId = `style_${Date.now().toString(36)}`;
  const kfDir = safeResolveInDir(SAMPLES_DIR, `keyframes_${blueprintId}`);
  const keyframes = await extractKeyframes(params.videoAbsolutePath, probe.durationSec, cuts, kfDir);

  if (keyframes.length === 0) {
    throw new Error('ffprobe/ffmpeg could not extract any keyframes from the sample video.');
  }

  // Send up to 10 keyframes (including transition pairs) to vision-capable LLM Bridge
  const visionImages = keyframes.slice(0, 10).map((kf) => ({
    mimeType: 'image/jpeg',
    data: fs.readFileSync(kf.filePath).toString('base64'),
  }));

  const avgShotDurationSec =
    cuts.length > 0
      ? Math.round((probe.durationSec / (cuts.length + 1)) * 100) / 100
      : Math.round((probe.durationSec / 10) * 100) / 100;
  const cutsPerMinute = Math.round(((cuts.length + 1) / Math.max(1, probe.durationSec)) * 60);

  const llmRes = await callLlmJson({
    taskName: 'sample_video_style_cloner',
    requireVision: true,
    imagesBase64: visionImages,
    systemPrompt: `You are a lead 3D animation art director and Short-form retention editor. Analyze the attached chronological keyframes (including pre-cut/post-cut transition pairs) from a reference YouTube Short to extract ONLY abstract cinematography, 3-point lighting, material roughness, smooth 3D geometry finish, spring easing, camera safe-zone pacing, transition rhythm, and caption typography. STRICT ANTI-CLONING RULE: NEVER extract, mention, or hardcode the reference video's topic, script lines, jokes, character outfits, or specific props. Output STRICT JSON only.`,
    userPrompt: `Video technical telemetry from ffprobe/ffmpeg:
- Resolution: ${probe.width}x${probe.height} @ ${probe.fps} fps
- Duration: ${probe.durationSec.toFixed(2)}s
- Detected scene cuts (${cuts.length} cuts): ${cuts.slice(0, 30).join(', ')}
- Avg shot duration: ${avgShotDurationSec}s (${cutsPerMinute} cuts/min)
- Mean audio loudness: ${avgRmsDb !== undefined ? `${avgRmsDb} dB` : 'unknown'}

Allowed atmosphere values: ${ATMOSPHERE_TYPES.join(', ')}
Allowed transition values: ${TRANSITION_TYPES.join(', ')}

Return STRICT JSON matching this exact structure (abstract CRAFT & FINISHING parameters only — zero story/topic/prop references):
{
  "visualDNA": {
    "paletteHex": ["#58A6F5", "#F5C542", "#241726", "#E8C38E", "#52A84D"],
    "skyTopHex": "#4C9BF2",
    "skyHorizonHex": "#B6DCFF",
    "inkOutlineHex": "#241726",
    "inkThicknessPx": 6,
    "atmosphere": "warm_day",
    "characterProportions": "Stylized 3D toon articulated rigs with crisp ink outlines, expressive 3D eyes/brows, subtle squash-and-stretch, and soft ground contact shadows",
    "cameraFramingMix": ["HERO_OBJECT_MACRO_INSERT", "ESTABLISHING_WIDE", "SIDE_BY_SIDE_COMPARISON", "PROTAGONIST_MCU", "TIGHT_REACTION_CU"]
  },
  "transitionDNA": {
    "primaryTransitions": ["whip_pan_left", "zoom_punch_in", "camera_glide", "hard_cut"],
    "typicalFrameDuration": 10,
    "syncedSfxCues": ["whoosh", "whip_snap", "pop", "ding"]
  },
  "editingRhythm": {
    "pacingNotes": "Fast visual escalation every 2.5-3.8 seconds with clean whip-pan scene changes, hero macro inserts, and spring-eased reaction close-ups"
  },
  "hookAndNarrativeDNA": {
    "openingHookPattern": "Immediate visual curiosity hook paired with clear 3D focal subject in frame 1",
    "storyArcStructure": "Curiosity hook -> visual mechanism escalation -> twist -> memorable payoff",
    "payoffStyle": "Clear visual resolution pulling back to balanced 9:16 overview"
  },
  "captionStyle": {
    "fontName": "Bold Sans-Serif",
    "position": "lower-center safe zone (no dark box)",
    "outlineStyle": "floating bold white/gold fill with crisp dark ink outline and drop shadow"
  },
  "craftProfile": {
    "lightingRig": "3-point studio lighting (warm directional key with soft contact shadows, cool hemisphere fill, subtle rim)",
    "materialRoughnessRange": [0.35, 0.72],
    "cameraMicroFloatAmp": 0.032,
    "springEasingTension": 1.7,
    "outlineWeight": 1.03,
    "floatingCaptions": true
  },
  "detectedVoiceGender": "male"
}`,
    preprocess: (raw) => {
      if (!raw || typeof raw !== 'object') return raw;
      const obj = raw as Record<string, unknown>;
      const vis = (obj.visualDNA && typeof obj.visualDNA === 'object' ? obj.visualDNA : {}) as Record<string, unknown>;
      const tx = (obj.transitionDNA && typeof obj.transitionDNA === 'object' ? obj.transitionDNA : {}) as Record<string, unknown>;
      const atmStr = String(vis.atmosphere || 'warm_day').toLowerCase();
      const atmosphere =
        ATMOSPHERE_TYPES.find((a) => a === atmStr || atmStr.includes(a)) || 'warm_day';
      const rawTx = Array.isArray(tx.primaryTransitions) ? tx.primaryTransitions.map(String) : [];
      const snappedTx = Array.from(
        new Set(
          rawTx
            .map((t) => TRANSITION_TYPES.find((v) => v === t.toLowerCase() || t.toLowerCase().includes(v)))
            .filter((v): v is (typeof TRANSITION_TYPES)[number] => Boolean(v)),
        ),
      );
      while (snappedTx.length < 2) {
        for (const fb of ['whip_pan_left', 'zoom_punch_in', 'hard_cut'] as const) {
          if (!snappedTx.includes(fb)) snappedTx.push(fb);
          if (snappedTx.length >= 2) break;
        }
      }
      const palette = Array.isArray(vis.paletteHex) && vis.paletteHex.length >= 3
        ? vis.paletteHex.map(String)
        : ['#58A6F5', '#F5C542', '#241726', '#E8C38E'];
      const framing = Array.isArray(vis.cameraFramingMix) && vis.cameraFramingMix.length >= 2
        ? vis.cameraFramingMix.map(String)
        : ['ESTABLISHING_WIDE', 'PROTAGONIST_MCU'];
      const sfx = Array.isArray(tx.syncedSfxCues) && tx.syncedSfxCues.length >= 2
        ? tx.syncedSfxCues.map(String)
        : ['whoosh', 'pop'];
      const genderRaw = String(obj.detectedVoiceGender || 'male').toLowerCase();
      const rawCraft = (obj.craftProfile && typeof obj.craftProfile === 'object' ? obj.craftProfile : {}) as Record<string, unknown>;
      const rawRough = Array.isArray(rawCraft.materialRoughnessRange) && rawCraft.materialRoughnessRange.length >= 2
        ? [
            Math.max(0.05, Math.min(0.9, Number(rawCraft.materialRoughnessRange[0]) || 0.35)),
            Math.max(0.2, Math.min(0.98, Number(rawCraft.materialRoughnessRange[1]) || 0.72)),
          ] as [number, number]
        : [0.35, 0.72] as [number, number];
      return {
        ...obj,
        visualDNA: {
          ...vis,
          paletteHex: palette,
          skyTopHex: String(vis.skyTopHex || '#58A6F5'),
          skyHorizonHex: String(vis.skyHorizonHex || '#B8DCFF'),
          inkOutlineHex: String(vis.inkOutlineHex || '#241726'),
          inkThicknessPx: Math.max(2, Math.min(16, Number(vis.inkThicknessPx) || 6)),
          atmosphere,
          characterProportions: String(
            vis.characterProportions ||
              'Stylized 3D toon articulated rigs with crisp ink outlines, 3D eyes/brows, and soft ground contact shadows',
          ),
          cameraFramingMix: framing,
        },
        transitionDNA: {
          primaryTransitions: snappedTx,
          typicalFrameDuration: Math.max(4, Math.min(18, Math.round(Number(tx.typicalFrameDuration) || 10))),
          syncedSfxCues: sfx,
        },
        craftProfile: {
          lightingRig: String(
            rawCraft.lightingRig ||
              '3-point studio lighting (warm directional key with soft contact shadows, cool hemisphere fill, subtle rim)',
          ),
          materialRoughnessRange: rawRough,
          cameraMicroFloatAmp: Math.max(0.01, Math.min(0.08, Number(rawCraft.cameraMicroFloatAmp) || 0.032)),
          springEasingTension: Math.max(1.1, Math.min(2.6, Number(rawCraft.springEasingTension) || 1.7)),
          outlineWeight: Math.max(1.01, Math.min(1.06, Number(rawCraft.outlineWeight) || 1.03)),
          floatingCaptions: rawCraft.floatingCaptions !== false,
        },
        detectedVoiceGender: genderRaw.includes('female') ? 'female' : 'male',
      };
    },
    schema: VisionBlueprintSchema,
  });

  const blueprint: SampleStyleBlueprint = {
    id: blueprintId,
    name: params.blueprintName || path.basename(params.videoAbsolutePath),
    sourceVideoPath: params.videoAbsolutePath,
    createdAt: new Date().toISOString(),
    metadata: {
      width: probe.width,
      height: probe.height,
      durationSec: probe.durationSec,
      fps: probe.fps,
      audioCodec: probe.audioCodec,
      videoCodec: probe.videoCodec,
      avgRmsDb,
      detectedSceneCuts: cuts,
      keyframes: keyframes.map((k) => k.relativeUrl),
    },
    visualDNA: llmRes.data.visualDNA,
    transitionDNA: llmRes.data.transitionDNA,
    editingRhythm: {
      avgShotDurationSec,
      cutsPerMinute,
      pacingNotes: llmRes.data.editingRhythm.pacingNotes,
    },
    hookAndNarrativeDNA: llmRes.data.hookAndNarrativeDNA,
    captionStyle: llmRes.data.captionStyle,
    craftProfile: llmRes.data.craftProfile,
    detectedVoiceGender: llmRes.data.detectedVoiceGender,
  };

  saveStyleBlueprint(blueprint);
  updateAppState((draft) => {
    draft.settings.activeStyleBlueprintId = blueprint.id;
  });

  return {
    blueprint,
    providerUsed: `${llmRes.providerUsed}/${llmRes.modelUsed}`,
  };
}
