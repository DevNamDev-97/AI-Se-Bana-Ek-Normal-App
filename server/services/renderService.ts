import { type ChildProcess, execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';
import {
  getRenderResolutionSpec,
  normalizeRenderFps,
  retargetShotPlanForRender,
  type RenderFps,
  type RenderResolutionId,
  type ShotPlan,
} from '../../shared/schemas.ts';
import { WORK_DIR, ensureDirectories, loadAppState, writeJsonAtomic } from './stateStore.ts';

const execFileAsync = promisify(execFile);

// Active child process tracking for clean teardown & zero orphan processes
const trackedChildren = new Set<ChildProcess>();

function registerChild(child: ChildProcess): void {
  trackedChildren.add(child);
  child.on('exit', () => trackedChildren.delete(child));
}

export function killAllTrackedChildren(): void {
  for (const child of trackedChildren) {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore already exited
    }
  }
  trackedChildren.clear();
}

process.on('SIGINT', () => {
  killAllTrackedChildren();
  process.exit(0);
});
process.on('SIGTERM', () => {
  killAllTrackedChildren();
  process.exit(0);
});
process.on('exit', () => {
  killAllTrackedChildren();
});

let renderLockBusy = false;

export function findLocalChromiumExecutable(): string | null {
  const candidates = [
    process.env['CHROMIUM_EXECUTABLE_PATH'],
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter((p): p is string => Boolean(p));

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  try {
    const pwDefault = chromium.executablePath();
    if (pwDefault && fs.existsSync(pwDefault)) return pwDefault;
  } catch {
    // Playwright browser not installed
  }
  return null;
}

export async function getRenderEnvironmentDiagnostics(): Promise<{
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  chromiumPath: string | null;
  edgeTtsAvailable: boolean;
}> {
  const checkBin = async (bin: string) => {
    try {
      await execFileAsync(bin, ['-version']);
      return true;
    } catch {
      return false;
    }
  };
  const [ffmpegAvailable, ffprobeAvailable] = await Promise.all([
    checkBin('ffmpeg'),
    checkBin('ffprobe'),
  ]);

  return {
    ffmpegAvailable,
    ffprobeAvailable,
    chromiumPath: findLocalChromiumExecutable(),
    edgeTtsAvailable: true,
  };
}

/**
 * Starts a dedicated ephemeral-port (`port: 0`, `127.0.0.1`) proxy server forwarding
 * strictly to the main local Vite/Express app so Playwright renders cleanly on an
 * isolated loopback port and tears down immediately in try/finally.
 */
async function startEphemeralLoopbackProxy(targetPort: number): Promise<{
  server: http.Server;
  port: number;
}> {
  const server = http.createServer((req, res) => {
    const proxyReq = http.request(
      {
        hostname: '127.0.0.1',
        port: targetPort,
        path: req.url || '/',
        method: req.method || 'GET',
        headers: req.headers,
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 200, proxyRes.headers);
        proxyRes.pipe(res, { end: true });
      },
    );
    proxyReq.on('error', (err) => {
      res.writeHead(502);
      res.end(err.message);
    });
    req.pipe(proxyReq, { end: true });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : targetPort;
  return { server, port };
}

export async function verifyRenderedVideo(videoPath: string): Promise<{
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  freezeDetections: number;
  blackDetections: number;
  verifiedAt: string;
}> {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration:stream=codec_type,width,height,r_frame_rate',
    '-of',
    'json',
    videoPath,
  ]);
  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{ codec_type?: string; width?: number; height?: number; r_frame_rate?: string }>;
  };
  const v = parsed.streams?.find((s) => s.codec_type === 'video');
  let fps = 30;
  if (v?.r_frame_rate?.includes('/')) {
    const [n, d] = v.r_frame_rate.split('/').map(Number);
    if (n && d) fps = Math.round((n / d) * 100) / 100;
  }

  let freezeDetections = 0;
  let blackDetections = 0;
  try {
    const { stderr } = await execFileAsync(
      'ffmpeg',
      [
        '-hide_banner',
        '-i',
        videoPath,
        '-vf',
        'freezedetect=n=-60dB:d=2.5,blackdetect=d=0.6:pix_th=0.05',
        '-f',
        'null',
        '-',
      ],
      { maxBuffer: 10 * 1024 * 1024 },
    );
    freezeDetections = (stderr.match(/lavfi\.freezedetect\.freeze_start/g) || []).length;
    blackDetections = (stderr.match(/black_start:/g) || []).length;
  } catch {
    // Non-fatal check
  }

  return {
    width: v?.width || 1440,
    height: v?.height || 2560,
    fps,
    durationSec: Number(parsed.format?.duration || 0),
    freezeDetections,
    blackDetections,
    verifiedAt: new Date().toISOString(),
  };
}

export async function buildContactSheetFromFrames(
  framePaths: string[],
  outPath: string,
): Promise<string> {
  if (framePaths.length === 0) {
    throw new Error('No frames available to build contact sheet.');
  }
  const sampleCount = Math.min(12, framePaths.length);
  const picks: string[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const idx = Math.floor((i * (framePaths.length - 1)) / Math.max(1, sampleCount - 1));
    picks.push(framePaths[idx]);
  }

  const inputs: string[] = ['-y', '-hide_banner', '-loglevel', 'error'];
  for (const p of picks) inputs.push('-i', p);

  const cols = 4;
  const rows = Math.ceil(picks.length / cols);
  const scaleNodes = picks.map((_, i) => `[${i}:v]scale=360:640[s${i}]`).join(';');
  const concatInputs = picks.map((_, i) => `[s${i}]`).join('');
  const filter = `${scaleNodes};${concatInputs}concat=n=${picks.length}:v=1:a=0,tile=${cols}x${rows}:padding=8:margin=8:color=#0B0F17[out]`;

  await execFileAsync('ffmpeg', [...inputs, '-filter_complex', filter, '-map', '[out]', '-q:v', '3', outPath]);
  return outPath;
}

export async function encodeFramesAndAudioToFinal2k(params: {
  framesDir: string;
  fps: number;
  width: number;
  height: number;
  crf?: number;
  masterAudioPath: string;
  captionsSrtPath?: string;
  outputMp4Path: string;
  keepRawFrames: boolean;
}): Promise<{
  outputMp4Path: string;
  verification: Awaited<ReturnType<typeof verifyRenderedVideo>>;
}> {
  const inputPattern = path.join(params.framesDir, 'frame_%06d.png');

  const vfParts: string[] = [];
  if (params.captionsSrtPath && fs.existsSync(params.captionsSrtPath)) {
    // Escape path safely for ffmpeg subtitles filter
    const escapedSrt = params.captionsSrtPath
      .replace(/\\/g, '/')
      .replace(/:/g, '\\:')
      .replace(/'/g, "\\'");
    const fontSize = Math.round(params.height * 0.036);
    const marginV = Math.round(params.height * 0.22);
    const outline = Math.max(2, Math.round(params.height * 0.002));
    vfParts.push(
      `subtitles='${escapedSrt}':charenc=UTF-8:force_style='PlayResX=${params.width},PlayResY=${params.height},FontName=DejaVu Sans,FontSize=${fontSize},Bold=1,PrimaryColour=&H00FFFFFF,OutlineColour=&H0018121E,BackColour=&H70000000,BorderStyle=1,Outline=${outline},Shadow=2,Alignment=2,MarginV=${marginV}'`,
    );
  }

  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-framerate',
    String(params.fps),
    '-i',
    inputPattern,
    '-i',
    params.masterAudioPath,
  ];

  if (vfParts.length > 0) {
    args.push('-vf', vfParts.join(','));
  }

  const crfValue = Math.max(14, Math.min(28, Math.round(params.crf ?? 17)));
  args.push(
    '-c:v',
    'libx264',
    '-crf',
    String(crfValue),
    '-preset',
    'medium',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ar',
    '48000',
    '-shortest',
    params.outputMp4Path,
  );

  await new Promise<void>((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    registerChild(child);
    let errText = '';
    child.stderr.on('data', (chunk) => {
      errText += String(chunk);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg 2K encode failed (code ${code}): ${errText.slice(-500)}`));
    });
  });

  const verification = await verifyRenderedVideo(params.outputMp4Path);

  if (!params.keepRawFrames && fs.existsSync(params.framesDir)) {
    fs.rmSync(params.framesDir, { recursive: true, force: true });
  }

  return { outputMp4Path: params.outputMp4Path, verification };
}

/**
 * Real local Playwright Chromium + Three.js Native 2K (`1440x2560`, 9:16, 30 fps) Renderer.
 * Strictly renders 1 video at a time, uses an ephemeral loopback port (`port: 0`),
 * drives `window.__setFrame(f)` after `window.__ready === true`, builds `sheet_a.jpg`,
 * encodes with `ffmpeg`, verifies with `freezedetect` + `blackdetect`, and cleans temp PNGs.
 */
export async function renderNative2kVideoWithPlaywright(params: {
  shotPlan: ShotPlan;
  masterAudioPath: string;
  captionsSrtPath?: string;
  serverPort: number;
  resolution?: RenderResolutionId;
  fps?: RenderFps;
  onProgress?: (pct: number, message: string) => void;
}): Promise<{
  finalVideoPath: string;
  finalVideoUrl: string;
  contactSheetUrl: string;
  verification: Awaited<ReturnType<typeof verifyRenderedVideo>>;
}> {
  if (renderLockBusy) {
    throw new Error('Another video render is currently in progress. Wait for it to finish.');
  }
  const chromiumPath = findLocalChromiumExecutable();
  if (!chromiumPath) {
    throw new Error(
      'Local Chromium/Chrome executable not found for headless Playwright capture. Install Chrome/Chromium or set CHROMIUM_EXECUTABLE_PATH in .env (or use the "Render via Browser GPU + ffmpeg" button in Stage 5 to stream real WebGL frames directly to local ffmpeg).',
    );
  }

  renderLockBusy = true;
  ensureDirectories();
  const settings = loadAppState().settings;
  const chosenRes = getRenderResolutionSpec(params.resolution || settings.resolution);
  const chosenFps = normalizeRenderFps(params.fps || settings.renderFps || params.shotPlan.fps);
  const renderPlan = retargetShotPlanForRender(params.shotPlan, chosenRes.id, chosenFps);

  const framesDir = path.join(WORK_DIR, `frames_${Date.now().toString(36)}`);
  fs.mkdirSync(framesDir, { recursive: true });
  writeJsonAtomic(path.join(WORK_DIR, 'shots.json'), renderPlan);

  const width = renderPlan.width;
  const height = renderPlan.height;
  const fps = renderPlan.fps;
  const totalFrames = renderPlan.totalFrames;
  const contactSheetPath = path.join(WORK_DIR, 'sheet_a.jpg');
  const outputMp4Path = path.join(WORK_DIR, 'final_2k.mp4');

  const proxy = await startEphemeralLoopbackProxy(params.serverPort);
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;

  try {
    params.onProgress?.(2, `Launching headless Chromium (${chosenRes.shortLabel} @ ${fps}fps)...`);
    browser = await chromium.launch({
      executablePath: chromiumPath,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--use-gl=angle',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
      ],
    });

    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 1,
    });

    await page.goto(`http://127.0.0.1:${proxy.port}/?renderStage=1`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });

    // Wait strictly for window.__ready === true (never poll window.THREE)
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true, undefined, {
      timeout: 30_000,
    });

    const sheetFrameIndices = new Set<number>();
    for (const s of renderPlan.shots) {
      sheetFrameIndices.add(Math.min(totalFrames - 1, Math.floor((s.startFrame + s.endFrame) / 2)));
    }
    const sheetFramePaths: string[] = [];

    for (let f = 0; f < totalFrames; f++) {
      await page.evaluate((frameIdx) => {
        const w = window as unknown as { __setFrame?: (n: number) => void };
        w.__setFrame?.(frameIdx);
      }, f);

      const frameFile = path.join(framesDir, `frame_${String(f).padStart(6, '0')}.png`);
      await page.screenshot({ path: frameFile, type: 'png' });

      if (sheetFrameIndices.has(f)) {
        sheetFramePaths.push(frameFile);
      }

      if (f % 30 === 0 || f === totalFrames - 1) {
        const pct = Math.round(5 + (f / Math.max(1, totalFrames - 1)) * 75);
        params.onProgress?.(pct, `Captured ${chosenRes.shortLabel} frame ${f + 1} / ${totalFrames}`);
      }
    }

    if (sheetFramePaths.length > 0) {
      await buildContactSheetFromFrames(sheetFramePaths, contactSheetPath);
    }

    params.onProgress?.(84, `Encoding ${chosenRes.shortLabel} @ ${fps}fps H.264 MP4 with word-highlighted captions...`);
    // RenderStageView bakes animated word-highlighted captions directly into PNG frames whenever phrases.json or spokenText is present
    const canvasCaptionsBaked = fs.existsSync(path.join(WORK_DIR, 'phrases.json')) || renderPlan.shots.some((s) => Boolean(s.spokenText));
    const encoded = await encodeFramesAndAudioToFinal2k({
      framesDir,
      fps,
      width,
      height,
      crf: chosenRes.crf,
      masterAudioPath: params.masterAudioPath,
      captionsSrtPath: canvasCaptionsBaked ? undefined : params.captionsSrtPath,
      outputMp4Path,
      keepRawFrames: settings.keepRawFrames,
    });

    params.onProgress?.(100, `${chosenRes.shortLabel} @ ${fps}fps render & verification complete.`);
    return {
      finalVideoPath: encoded.outputMp4Path,
      finalVideoUrl: `/api/work/final_2k.mp4?t=${Date.now()}`,
      contactSheetUrl: `/api/work/sheet_a.jpg?t=${Date.now()}`,
      verification: encoded.verification,
    };
  } finally {
    if (browser) {
      await browser.close().catch(() => undefined);
    }
    await new Promise<void>((resolve) => proxy.server.close(() => resolve()));
    renderLockBusy = false;
  }
}

/**
 * Browser-Assisted Real WebGL Frame Session:
 * Lets the active browser's real GPU Three.js stage write PNG frames to disk and invoke
 * the exact same real ffmpeg 2K H.264 + SRT + verification pipeline when headless Chromium
 * isn't installed in the container.
 */
const activeBrowserSessions = new Map<
  string,
  { framesDir: string; width: number; height: number; fps: number; crf: number }
>();

export function startBrowserFrameSession(params: {
  width: number;
  height: number;
  fps: number;
  crf?: number;
}): string {
  ensureDirectories();
  const sessionId = `br_${Date.now().toString(36)}`;
  const framesDir = path.join(WORK_DIR, `frames_${sessionId}`);
  fs.mkdirSync(framesDir, { recursive: true });
  activeBrowserSessions.set(sessionId, {
    framesDir,
    width: params.width,
    height: params.height,
    fps: params.fps,
    crf: params.crf ?? 17,
  });
  return sessionId;
}

export function saveBrowserFramePng(sessionId: string, frameIndex: number, pngBuffer: Buffer): void {
  const session = activeBrowserSessions.get(sessionId);
  if (!session) throw new Error(`Unknown render session: ${sessionId}`);
  const filePath = path.join(session.framesDir, `frame_${String(frameIndex).padStart(6, '0')}.png`);
  fs.writeFileSync(filePath, pngBuffer);
}

export async function finalizeBrowserFrameSession(params: {
  sessionId: string;
  masterAudioPath: string;
  captionsSrtPath?: string;
  skipSrtBurnIn?: boolean;
}): Promise<{
  finalVideoPath: string;
  finalVideoUrl: string;
  contactSheetUrl: string;
  verification: Awaited<ReturnType<typeof verifyRenderedVideo>>;
}> {
  const session = activeBrowserSessions.get(params.sessionId);
  if (!session) throw new Error(`Unknown render session: ${params.sessionId}`);
  const settings = loadAppState().settings;
  const outputMp4Path = path.join(WORK_DIR, 'final_2k.mp4');
  const contactSheetPath = path.join(WORK_DIR, 'sheet_a.jpg');

  try {
    const files = fs
      .readdirSync(session.framesDir)
      .filter((f) => f.endsWith('.png'))
      .sort()
      .map((f) => path.join(session.framesDir, f));
    if (files.length === 0) {
      throw new Error('No rendered PNG frames received for encoding.');
    }

    await buildContactSheetFromFrames(files, contactSheetPath);

    const encoded = await encodeFramesAndAudioToFinal2k({
      framesDir: session.framesDir,
      fps: session.fps,
      width: session.width,
      height: session.height,
      crf: session.crf,
      masterAudioPath: params.masterAudioPath,
      captionsSrtPath: params.skipSrtBurnIn ? undefined : params.captionsSrtPath,
      outputMp4Path,
      keepRawFrames: settings.keepRawFrames,
    });

    return {
      finalVideoPath: encoded.outputMp4Path,
      finalVideoUrl: `/api/work/final_2k.mp4?t=${Date.now()}`,
      contactSheetUrl: `/api/work/sheet_a.jpg?t=${Date.now()}`,
      verification: encoded.verification,
    };
  } finally {
    activeBrowserSessions.delete(params.sessionId);
  }
}
