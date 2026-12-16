import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type { CharacterPlacement, Shot, ShotPlan, VisualMode } from '../../shared/schemas.ts';
import { buildPlanMarkdown } from './directorAgent.ts';
import {
  SCENES_DIR,
  WORK_DIR,
  ensureDirectories,
  loadAppState,
  safeResolveInDir,
  updateAppState,
  writeJsonAtomic,
} from './stateStore.ts';

export const SCENE_STYLE_SUFFIX: Record<VisualMode, string> = {
  diorama_3d:
    'Stylized 3D Blender Eevee miniature diorama environment, Pixar-style smooth rounded bevels, tactile matte clay and glossy PBR materials, vibrant daylight three-point studio lighting, crisp soft shadows, shallow cinematic depth of field, rich environmental detail, empty uninhabited scene, vertical 9:16 composition, ultra clean render, zero typography.',
  macro_cutaway_3d:
    'Stylized 3D Blender Eevee technical macro cutaway render isolated on a sleek dark navy studio background, translucent glass shell revealing detailed brushed metallic and glowing copper internal mechanism cleanly centered, dramatic cyan and warm gold rim lighting, vertical 9:16 composition, crisp studio render, zero text.',
  blueprint_schematic:
    'Minimalist dark cobalt architectural engineering blueprint schematic (#0B2545) with subtle fine technical grid lines, crisp glowing white and electric cyan vector cutaway linework centered cleanly in vertical 9:16 composition, high-contrast modern infographic craft, uncluttered layout.',
  reaction_backdrop:
    'Stylized 3D Blender Eevee softly out-of-focus environmental set background, creamy cinematic bokeh, bright warm-cool studio rim lighting, clean empty background space, vertical 9:16 framing, zero text.',
};

export interface SceneVisualsProgress {
  active: boolean;
  completed: number;
  total: number;
  currentShotIndex: number | null;
  message: string;
}

let visualsProgress: SceneVisualsProgress = {
  active: false,
  completed: 0,
  total: 0,
  currentShotIndex: null,
  message: '',
};

export function getSceneVisualsProgress(): SceneVisualsProgress {
  return { ...visualsProgress };
}

function getHuggingFaceToken(): string {
  const envTok = (process.env['HF_TOKEN'] || process.env['HUGGINGFACE_API_KEY'] || '').trim();
  if (envTok) return envTok;
  try {
    const state = loadAppState();
    const saved = typeof state.settings.hfToken === 'string' ? state.settings.hfToken.trim() : '';
    if (saved) return saved;
  } catch {
    // ignore state read failure
  }
  return '';
}

export function getImageGenProviderStatus(): {
  hfEnvConfigured: boolean;
  hfSavedConfigured: boolean;
  hfReady: boolean;
} {
  const hfEnvConfigured = Boolean(
    (process.env['HF_TOKEN'] || process.env['HUGGINGFACE_API_KEY'] || '').trim(),
  );
  let hfSavedConfigured = false;
  try {
    const state = loadAppState();
    hfSavedConfigured = Boolean(state.settings.hfToken?.trim());
  } catch {
    hfSavedConfigured = false;
  }
  return {
    hfEnvConfigured,
    hfSavedConfigured,
    hfReady: hfEnvConfigured || hfSavedConfigured,
  };
}

function getGeminiImageClient(): GoogleGenAI | null {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function isValidImageBuffer(buf: Buffer): boolean {
  if (!buf || buf.length <= 6144) return false;
  // PNG: 89 50 4E 47
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  // JPEG: FF D8 FF
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  // WebP: RIFF....WEBP
  const isWebp =
    buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
  return isPng || isJpeg || isWebp;
}

export function getShotSceneFilename(shotIndex: number): string {
  return `shot_${String(Math.max(0, Math.floor(shotIndex))).padStart(2, '0')}.png`;
}

export function getShotSceneFilePath(shotIndex: number): string {
  return safeResolveInDir(SCENES_DIR, getShotSceneFilename(shotIndex));
}

export function getShotScenePublicUrl(shotIndex: number, cacheBust = Date.now()): string {
  return `/work/scenes/${getShotSceneFilename(shotIndex)}?t=${cacheBust}`;
}

function buildFinalScenePrompt(
  shot: Pick<Shot, 'visualMode' | 'sceneImagePrompt' | 'beatSummary' | 'spokenText' | 'characterPlacement'>,
): string {
  const mode: VisualMode = shot.visualMode || 'diorama_3d';
  const basePrompt =
    (shot.sceneImagePrompt || '').trim() ||
    (shot.spokenText
      ? `${shot.beatSummary}. Literally depict: ${shot.spokenText}`
      : shot.beatSummary);

  const placementNote =
    shot.characterPlacement === 'left_foreground'
      ? 'Compose the main object slightly toward the right side leaving open space on the lower-left.'
      : shot.characterPlacement === 'right_foreground'
        ? 'Compose the main object slightly toward the left side leaving open space on the lower-right.'
        : shot.characterPlacement === 'center_closeup'
          ? 'Softly blurred centered background bokeh.'
          : 'Center the entire hero object clearly in frame.';

  return `${basePrompt}. ${placementNote} ${SCENE_STYLE_SUFFIX[mode]}`;
}

/**
 * Tier 1: Hugging Face Inference Router (`FLUX.1-schnell`, fallback `FLUX.1-dev` / `SDXL`)
 * Free with `HF_TOKEN` — fast, razor-sharp 768x1344 (9:16) 3D diorama & blueprint renders.
 */
async function synthesizeWithHuggingFace(
  fullPrompt: string,
  seed: number,
): Promise<{ buffer: Buffer; modelUsed: string }> {
  const token = getHuggingFaceToken();
  if (!token) {
    throw new Error('HF_TOKEN not configured');
  }

  const hfModels = [
    { id: 'black-forest-labs/FLUX.1-schnell', steps: 4, guidance: 0 },
    { id: 'stabilityai/stable-diffusion-xl-base-1.0', steps: 22, guidance: 7.0 },
  ];

  const errors: string[] = [];

  for (const model of hfModels) {
    const url = `https://router.huggingface.co/hf-inference/models/${model.id}`;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 75_000);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            Accept: 'image/png',
          },
          body: JSON.stringify({
            inputs: fullPrompt,
            parameters: {
              width: 768,
              height: 1344,
              num_inference_steps: model.steps,
              ...(model.guidance > 0 ? { guidance_scale: model.guidance } : {}),
              seed,
            },
          }),
          signal: controller.signal,
        });

        clearTimeout(timer);

        if (res.status === 503 && attempt === 1) {
          // Cold-start model warmup — wait briefly and retry once
          await new Promise((r) => setTimeout(r, 6500));
          continue;
        }

        if (!res.ok) {
          const errText = (await res.text().catch(() => '')).slice(0, 180);
          errors.push(`hf/${model.id} (${res.status}): ${errText}`);
          break;
        }

        const arrBuf = await res.arrayBuffer();
        const buf = Buffer.from(arrBuf);
        if (!isValidImageBuffer(buf)) {
          errors.push(`hf/${model.id}: invalid image payload (${buf.length} bytes)`);
          break;
        }

        return { buffer: buf, modelUsed: `hf:${model.id}` };
      } catch (err) {
        clearTimeout(timer);
        errors.push(`hf/${model.id}: ${err instanceof Error ? err.message : String(err)}`);
        break;
      }
    }
  }

  throw new Error(errors.join(' | '));
}

/**
 * Tier 2: Pollinations.ai Zero-Key Free Flux Fallback
 */
async function synthesizeWithPollinations(
  fullPrompt: string,
  seed: number,
): Promise<{ buffer: Buffer; modelUsed: string }> {
  const compactPrompt = fullPrompt.replace(/\s+/g, ' ').trim().slice(0, 440);
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(compactPrompt)}?width=768&height=1344&model=flux&nologo=true&enhance=false&seed=${seed}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'ShortsForgeStudio/2.0',
        Accept: 'image/png,image/jpeg,image/webp,*/*',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      throw new Error(`pollinations HTTP ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (!isValidImageBuffer(buf)) {
      throw new Error(`pollinations returned non-image (${buf.length} bytes)`);
    }
    return { buffer: buf, modelUsed: 'pollinations:flux' };
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

/**
 * Tier 3: Gemini Image Fallback (only if HF & Pollinations fail and key has billing quota)
 */
async function synthesizeWithGemini(fullPrompt: string): Promise<{
  buffer: Buffer;
  modelUsed: string;
}> {
  const ai = getGeminiImageClient();
  if (!ai) throw new Error('GEMINI_API_KEY not configured');

  const resp = await ai.models.generateContent({
    model: 'gemini-2.5-flash-image',
    contents: fullPrompt,
    config: {
      responseModalities: ['IMAGE'],
      imageConfig: { aspectRatio: '9:16' },
    },
  });
  const parts = resp.candidates?.[0]?.content?.parts || [];
  for (const part of parts) {
    if (part.inlineData?.data) {
      const buf = Buffer.from(part.inlineData.data, 'base64');
      if (isValidImageBuffer(buf)) {
        return { buffer: buf, modelUsed: 'gemini-2.5-flash-image' };
      }
    }
  }
  throw new Error('gemini-2.5-flash-image returned no image');
}

async function synthesizeSceneImageBuffer(
  fullPrompt: string,
  shotIndex: number,
): Promise<{ buffer: Buffer; modelUsed: string }> {
  const seed = Math.abs(
    crypto
      .createHash('md5')
      .update(`${shotIndex}:${fullPrompt}:${Date.now()}`)
      .digest()
      .readInt32BE(0),
  ) % 1_000_000_000;

  const errors: string[] = [];

  // 1. Hugging Face FLUX.1-schnell (Primary — Free with HF_TOKEN)
  try {
    return await synthesizeWithHuggingFace(fullPrompt, seed);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  // 2. Pollinations.ai Free Flux (Zero-Key Backup)
  try {
    return await synthesizeWithPollinations(fullPrompt, seed);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  // 3. Gemini Image (Optional Paid Tier Fallback)
  try {
    return await synthesizeWithGemini(fullPrompt);
  } catch (err) {
    errors.push(`gemini: ${err instanceof Error ? err.message : String(err)}`);
  }

  throw new Error(`Scene image generation failed (${errors.join(' | ')})`);
}

function writeBufferAtomic(filePath: string, data: Buffer): void {
  ensureDirectories();
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, data);
  fs.renameSync(tmpPath, filePath);
}

export async function generateSingleShotBackdrop(params: {
  shot: Shot;
  forceRegenerate?: boolean;
}): Promise<{ sceneImageUrl: string; modelUsed: string; cached: boolean }> {
  ensureDirectories();
  const targetPath = getShotSceneFilePath(params.shot.shotIndex);

  if (!params.forceRegenerate && fs.existsSync(targetPath) && fs.statSync(targetPath).size > 6144) {
    const mtime = Math.floor(fs.statSync(targetPath).mtimeMs);
    return {
      sceneImageUrl: getShotScenePublicUrl(params.shot.shotIndex, mtime),
      modelUsed: 'disk_cache',
      cached: true,
    };
  }

  const fullPrompt = buildFinalScenePrompt(params.shot);
  const { buffer, modelUsed } = await synthesizeSceneImageBuffer(fullPrompt, params.shot.shotIndex);
  writeBufferAtomic(targetPath, buffer);

  return {
    sceneImageUrl: getShotScenePublicUrl(params.shot.shotIndex, Date.now()),
    modelUsed,
    cached: false,
  };
}

export async function generateSceneVisualsForPlan(params: {
  shotPlan: ShotPlan;
  forceRegenerate?: boolean;
  onProgress?: (completed: number, total: number, message: string) => void;
}): Promise<{
  shotPlan: ShotPlan;
  generatedCount: number;
  cachedCount: number;
  failedCount: number;
  errors: Array<{ shotIndex: number; error: string }>;
  modelsUsed: string[];
}> {
  ensureDirectories();
  const shots = params.shotPlan.shots.map((s) => ({ ...s }));
  const total = shots.length;
  let completed = 0;
  let generatedCount = 0;
  let cachedCount = 0;
  let failedCount = 0;
  const errors: Array<{ shotIndex: number; error: string }> = [];
  const modelsUsed = new Set<string>();

  visualsProgress = {
    active: true,
    completed: 0,
    total,
    currentShotIndex: 0,
    message: `Starting 9:16 diorama visual generation (0/${total})...`,
  };

  const CONCURRENCY = 2;
  let cursor = 0;

  const worker = async () => {
    while (cursor < shots.length) {
      const idx = cursor++;
      const shot = shots[idx];
      visualsProgress = {
        active: true,
        completed,
        total,
        currentShotIndex: shot.shotIndex,
        message: `Generating shot #${shot.shotIndex + 1} (${shot.visualMode}) — ${completed}/${total} done`,
      };
      params.onProgress?.(completed, total, visualsProgress.message);

      try {
        const res = await generateSingleShotBackdrop({
          shot,
          forceRegenerate: params.forceRegenerate,
        });
        shots[idx] = { ...shot, sceneImageUrl: res.sceneImageUrl };
        if (res.cached) cachedCount++;
        else generatedCount++;
        modelsUsed.add(res.modelUsed);
      } catch (err) {
        failedCount++;
        errors.push({
          shotIndex: shot.shotIndex,
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        completed++;
        visualsProgress = {
          active: completed < total,
          completed,
          total,
          currentShotIndex: shot.shotIndex,
          message: `Completed ${completed}/${total} scene visuals`,
        };
        params.onProgress?.(completed, total, visualsProgress.message);
      }

      if (cursor < shots.length) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, shots.length) }, () => worker()));

    const updatedPlan: ShotPlan = { ...params.shotPlan, shots };
    writeJsonAtomic(path.join(WORK_DIR, 'shots.json'), updatedPlan);
    const planMarkdown = buildPlanMarkdown(updatedPlan);
    fs.writeFileSync(path.join(WORK_DIR, 'PLAN.md'), planMarkdown, 'utf8');

    updateAppState((d) => {
      if (d.currentProject.shotPlan) {
        d.currentProject.shotPlan = updatedPlan;
        d.currentProject.planMarkdown = planMarkdown;
      }
    });

    return {
      shotPlan: updatedPlan,
      generatedCount,
      cachedCount,
      failedCount,
      errors,
      modelsUsed: Array.from(modelsUsed),
    };
  } finally {
    visualsProgress = {
      active: false,
      completed,
      total,
      currentShotIndex: null,
      message: completed === total ? 'Scene visuals ready' : 'Scene visual generation stopped',
    };
  }
}

export async function regenerateSingleShotVisual(params: {
  shotIndex: number;
  sceneImagePrompt?: string;
  visualMode?: VisualMode;
  characterPlacement?: CharacterPlacement;
}): Promise<{
  shotPlan: ShotPlan;
  shot: Shot;
  modelUsed: string;
}> {
  const state = loadAppState();
  const plan = state.currentProject.shotPlan;
  if (!plan) {
    throw new Error('No active Shot Plan found. Generate Stage 4 Shot Plan first.');
  }

  const idx = plan.shots.findIndex((s) => s.shotIndex === params.shotIndex);
  if (idx < 0) {
    throw new Error(`Shot #${params.shotIndex + 1} not found in active Shot Plan.`);
  }

  const existing = plan.shots[idx];
  const nextVisualMode = params.visualMode || existing.visualMode || 'diorama_3d';
  const nextPlacement = params.characterPlacement || existing.characterPlacement || 'left_foreground';
  const nextPrompt =
    typeof params.sceneImagePrompt === 'string' && params.sceneImagePrompt.trim().length > 0
      ? params.sceneImagePrompt.trim()
      : existing.sceneImagePrompt;

  const updatedShotDraft: Shot = {
    ...existing,
    visualMode: nextVisualMode,
    characterPlacement: nextPlacement,
    sceneImagePrompt: nextPrompt,
    castInShot:
      nextPlacement === 'none' || nextVisualMode === 'macro_cutaway_3d' || nextVisualMode === 'blueprint_schematic'
        ? []
        : existing.castInShot,
  };

  const res = await generateSingleShotBackdrop({
    shot: updatedShotDraft,
    forceRegenerate: true,
  });

  const finalShot: Shot = {
    ...updatedShotDraft,
    sceneImageUrl: res.sceneImageUrl,
  };

  const updatedPlan: ShotPlan = {
    ...plan,
    shots: plan.shots.map((s, i) => (i === idx ? finalShot : s)),
  };

  writeJsonAtomic(path.join(WORK_DIR, 'shots.json'), updatedPlan);
  const planMarkdown = buildPlanMarkdown(updatedPlan);
  fs.writeFileSync(path.join(WORK_DIR, 'PLAN.md'), planMarkdown, 'utf8');

  updateAppState((d) => {
    d.currentProject.shotPlan = updatedPlan;
    d.currentProject.planMarkdown = planMarkdown;
  });

  return {
    shotPlan: updatedPlan,
    shot: finalShot,
    modelUsed: res.modelUsed,
  };
}

/**
 * Manual Upload Helper: lets Stage 4 accept any user-uploaded PNG/JPG/WebP directly for a shot.
 */
export function saveUploadedShotBackdrop(params: {
  shotIndex: number;
  buffer: Buffer;
}): { shotPlan: ShotPlan; shot: Shot } {
  if (!isValidImageBuffer(params.buffer)) {
    throw new Error('Uploaded file is not a valid PNG, JPEG, or WebP image.');
  }
  const state = loadAppState();
  const plan = state.currentProject.shotPlan;
  if (!plan) throw new Error('No active Shot Plan found.');

  const idx = plan.shots.findIndex((s) => s.shotIndex === params.shotIndex);
  if (idx < 0) throw new Error(`Shot #${params.shotIndex + 1} not found.`);

  const targetPath = getShotSceneFilePath(params.shotIndex);
  writeBufferAtomic(targetPath, params.buffer);
  const url = getShotScenePublicUrl(params.shotIndex, Date.now());

  const finalShot: Shot = { ...plan.shots[idx], sceneImageUrl: url };
  const updatedPlan: ShotPlan = {
    ...plan,
    shots: plan.shots.map((s, i) => (i === idx ? finalShot : s)),
  };

  writeJsonAtomic(path.join(WORK_DIR, 'shots.json'), updatedPlan);
  const planMarkdown = buildPlanMarkdown(updatedPlan);
  fs.writeFileSync(path.join(WORK_DIR, 'PLAN.md'), planMarkdown, 'utf8');
  updateAppState((d) => {
    d.currentProject.shotPlan = updatedPlan;
    d.currentProject.planMarkdown = planMarkdown;
  });

  return { shotPlan: updatedPlan, shot: finalShot };
}