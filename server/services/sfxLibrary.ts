import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  PROCEDURAL_SFX_NAMES,
  type ProceduralSfxName,
  type SfxAssetEntry,
  type ShotPlan,
} from '../../shared/schemas.ts';
import {
  SFX_DIR,
  WORK_DIR,
  ensureDirectories,
  safeResolveInDir,
  saveSfxIndex,
} from './stateStore.ts';

const execFileAsync = promisify(execFile);
const SAMPLE_RATE = 48000;

export function encodeStereoWavPcm16(left: Float32Array, right: Float32Array, sampleRate = SAMPLE_RATE): Buffer {
  const numSamples = Math.min(left.length, right.length);
  const dataSize = numSamples * 4; // 2 channels * 2 bytes
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(2, 22); // Stereo
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 4, 28); // Byte rate
  buffer.writeUInt16LE(4, 32); // Block align
  buffer.writeUInt16LE(16, 34); // Bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    buffer.writeInt16LE(Math.round(l * 32767), offset);
    buffer.writeInt16LE(Math.round(r * 32767), offset + 2);
    offset += 4;
  }
  return buffer;
}

function deterministicNoise(seedRef: { s: number }): number {
  seedRef.s = (seedRef.s * 1664525 + 1013904223) >>> 0;
  return (seedRef.s / 0xffffffff) * 2 - 1;
}

/**
 * Built-in pure-DSP 48kHz stereo procedural SFX synthesizer (100% copyright-free)
 */
export function synthesizeProceduralSfxSamples(name: string): {
  left: Float32Array;
  right: Float32Array;
} {
  const key = name.toLowerCase().trim();
  const seed = { s: 42197 };

  const make = (durSec: number, fn: (t: number, i: number, n: number) => [number, number]) => {
    const n = Math.max(1, Math.round(durSec * SAMPLE_RATE));
    const left = new Float32Array(n);
    const right = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const [l, r] = fn(i / SAMPLE_RATE, i, n);
      left[i] = Math.max(-0.98, Math.min(0.98, l));
      right[i] = Math.max(-0.98, Math.min(0.98, r));
    }
    return { left, right };
  };

  if (key === 'whoosh' || key === 'whip_snap') {
    const dur = key === 'whip_snap' ? 0.28 : 0.42;
    let lpL = 0;
    let lpR = 0;
    return make(dur, (t) => {
      const u = t / dur;
      const env = Math.sin(Math.PI * u) ** 1.4;
      const cutoff = key === 'whip_snap' ? 0.04 + 0.35 * Math.sin(Math.PI * u) : 0.02 + 0.16 * Math.sin(Math.PI * u);
      const nL = deterministicNoise(seed);
      const nR = deterministicNoise(seed);
      lpL += cutoff * (nL - lpL);
      lpR += cutoff * (nR - lpR);
      const snap = key === 'whip_snap' && u > 0.45 && u < 0.62 ? Math.sin(2 * Math.PI * 1250 * t) * Math.exp(-(u - 0.45) * 45) * 0.6 : 0;
      const pan = Math.sin((u - 0.5) * Math.PI);
      return [(lpL * 0.75 + snap) * env * (0.75 - 0.25 * pan), (lpR * 0.75 + snap) * env * (0.75 + 0.25 * pan)];
    });
  }

  if (key === 'vine_boom' || key === 'impact_boom') {
    const dur = key === 'vine_boom' ? 1.15 : 0.75;
    let phase = 0;
    return make(dur, (t) => {
      const freq = key === 'vine_boom' ? 42 + 88 * Math.exp(-t * 9.5) : 52 + 120 * Math.exp(-t * 14);
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const sub = Math.tanh(Math.sin(phase) * 2.4) * Math.exp(-t * 2.8);
      const punch = deterministicNoise(seed) * Math.exp(-t * 42) * 0.45;
      const v = (sub * 0.85 + punch) * Math.min(1, t * 220);
      return [v, v];
    });
  }

  if (key === 'pop') {
    const dur = 0.14;
    let phase = 0;
    return make(dur, (t) => {
      const freq = 260 + 520 * Math.exp(-t * 28);
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const v = Math.sin(phase) * Math.exp(-t * 32) * 0.85;
      return [v, v];
    });
  }

  if (key === 'ding' || key === 'shimmer_chime') {
    const dur = key === 'shimmer_chime' ? 0.95 : 0.65;
    const base = key === 'shimmer_chime' ? 1046.5 : 1318.5;
    return make(dur, (t) => {
      const env = Math.exp(-t * 5.2) * Math.min(1, t * 350);
      const s1 = Math.sin(2 * Math.PI * base * t);
      const s2 = Math.sin(2 * Math.PI * base * 2.003 * t) * 0.4;
      const s3 = Math.sin(2 * Math.PI * base * 3.0 * t) * 0.18;
      const l = (s1 + s2 + s3) * env * 0.48;
      const r = (s1 + s2 * 0.9 + s3 * 1.1) * env * 0.48;
      return [l, r];
    });
  }

  if (key === 'cartoon_boing') {
    const dur = 0.58;
    let phase = 0;
    return make(dur, (t) => {
      const wobble = 190 + 180 * Math.sin(2 * Math.PI * 11 * t) * Math.exp(-t * 3.2) + 160 * (t / dur);
      phase += (2 * Math.PI * Math.max(90, wobble)) / SAMPLE_RATE;
      const v = (Math.sin(phase) + 0.35 * Math.sin(phase * 2)) * Math.exp(-t * 3.5) * 0.65;
      return [v, v];
    });
  }

  if (key === 'record_scratch') {
    const dur = 0.44;
    let phase = 0;
    return make(dur, (t) => {
      const u = t / dur;
      const freq = u < 0.5 ? 240 + 1400 * u : 1100 - 1500 * (u - 0.5);
      phase += (2 * Math.PI * Math.max(120, freq)) / SAMPLE_RATE;
      const grit = deterministicNoise(seed) * 0.25;
      const env = Math.sin(Math.PI * u) ** 0.7;
      const v = (Math.tanh(Math.sin(phase) * 3.5) * 0.55 + grit) * env;
      return [v, v * 0.92];
    });
  }

  if (key === 'crickets') {
    const dur = 1.1;
    return make(dur, (t) => {
      const chirpCycle = (t * 2.4) % 1;
      const pulse = chirpCycle < 0.35 ? Math.max(0, Math.sin(2 * Math.PI * 18 * chirpCycle)) : 0;
      const carrier = Math.sin(2 * Math.PI * 4250 * t) * 0.5 + Math.sin(2 * Math.PI * 4420 * t) * 0.3;
      const v = carrier * pulse * 0.38;
      return [v * 0.9, v];
    });
  }

  if (key === 'rimshot') {
    const dur = 0.78;
    return make(dur, (t) => {
      // ba-dum-tss: snare @ 0.0s, tom @ 0.16s, cymbal @ 0.32s
      let v = 0;
      if (t < 0.16) {
        v += (Math.sin(2 * Math.PI * 210 * t) * 0.5 + deterministicNoise(seed) * 0.4) * Math.exp(-t * 26);
      }
      if (t >= 0.16 && t < 0.34) {
        const dt = t - 0.16;
        v += Math.sin(2 * Math.PI * (140 - dt * 160) * dt) * Math.exp(-dt * 20) * 0.7;
      }
      if (t >= 0.32) {
        const dt = t - 0.32;
        v += deterministicNoise(seed) * Math.exp(-dt * 7.5) * 0.55;
      }
      return [v * 0.8, v * 0.8];
    });
  }

  if (key === 'water_drop') {
    const dur = 0.22;
    let phase = 0;
    return make(dur, (t) => {
      const freq = 420 + 1600 * (t / dur) ** 1.8;
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const v = Math.sin(phase) * Math.sin(Math.PI * (t / dur)) * 0.75;
      return [v, v];
    });
  }

  if (key === 'rain_burst') {
    const dur = 0.9;
    let lp = 0;
    return make(dur, (t) => {
      const n = deterministicNoise(seed);
      lp += 0.15 * (n - lp);
      const env = Math.sin(Math.PI * (t / dur)) ** 0.8;
      return [lp * env * 0.5, lp * env * 0.5];
    });
  }

  if (key === 'electric_hum') {
    const dur = 0.7;
    return make(dur, (t) => {
      const env = Math.sin(Math.PI * (t / dur)) ** 0.6;
      const v =
        (Math.sin(2 * Math.PI * 110 * t) * 0.45 +
          Math.sin(2 * Math.PI * 220 * t) * 0.25 +
          Math.sin(2 * Math.PI * 330 * t) * 0.15) *
        env *
        0.65;
      return [v, v];
    });
  }

  // footstep or default tap
  const dur = 0.15;
  return make(dur, (t) => {
    const v = (Math.sin(2 * Math.PI * 120 * t) * 0.6 + deterministicNoise(seed) * 0.35) * Math.exp(-t * 36);
    return [v, v];
  });
}

function walkAudioFiles(dir: string, root: string): SfxAssetEntry[] {
  if (!fs.existsSync(dir)) return [];
  const results: SfxAssetEntry[] = [];
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) {
      results.push(...walkAudioFiles(full, root));
    } else if (/\.(wav|mp3|ogg)$/i.test(item.name)) {
      const rel = path.relative(root, full).replace(/\\/g, '/');
      const base = path.basename(item.name, path.extname(item.name));
      const tag = base
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
      const stat = fs.statSync(full);
      results.push({
        name: base,
        tag: tag || 'sfx',
        filename: item.name,
        relativePath: rel,
        source: 'local_folder',
        sizeBytes: stat.size,
      });
    }
  }
  return results;
}

export function scanAndIndexSfxLibrary(): SfxAssetEntry[] {
  ensureDirectories();
  const localFiles = walkAudioFiles(SFX_DIR, SFX_DIR);
  const localTagSet = new Set(localFiles.map((f) => f.tag));

  const fallbacks: SfxAssetEntry[] = PROCEDURAL_SFX_NAMES.filter(
    (name) => !localTagSet.has(name),
  ).map((name) => ({
    name,
    tag: name,
    filename: `${name}.wav (DSP)`,
    relativePath: `procedural:${name}`,
    source: 'procedural_fallback',
  }));

  const combined = [...localFiles, ...fallbacks];
  saveSfxIndex(combined);
  return combined;
}

export function renderProceduralSfxWavBuffer(name: ProceduralSfxName | string): Buffer {
  const { left, right } = synthesizeProceduralSfxSamples(name);
  return encodeStereoWavPcm16(left, right, SAMPLE_RATE);
}

async function decodeLocalAudioToFloat32Stereo(filePath: string): Promise<{
  left: Float32Array;
  right: Float32Array;
}> {
  const { stdout } = await execFileAsync(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      filePath,
      '-f',
      'f32le',
      '-ac',
      '2',
      '-ar',
      String(SAMPLE_RATE),
      'pipe:1',
    ],
    { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024 },
  );

  const buf = stdout as unknown as Buffer;
  const totalFloats = Math.floor(buf.byteLength / 4);
  const frames = Math.floor(totalFloats / 2);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    left[i] = buf.readFloatLE(i * 8);
    right[i] = buf.readFloatLE(i * 8 + 4);
  }
  return { left, right };
}

/**
 * Renders the complete frame-synced SFX stereo timeline track (`work/sfx_timeline.wav`),
 * pulling real local files from `assets/sfx/` first and seamlessly synthesizing
 * procedural DSP fallbacks whenever a cue is not in `assets/sfx/`.
 */
export async function renderSfxTimelineWav(params: {
  shotPlan: ShotPlan;
  durationSec: number;
  outPath?: string;
}): Promise<{ filePath: string; cuesPlaced: number; localCuesUsed: number; proceduralCuesUsed: number }> {
  ensureDirectories();
  const outPath = params.outPath || path.join(WORK_DIR, 'sfx_timeline.wav');
  const index = scanAndIndexSfxLibrary();
  const localMap = new Map<string, SfxAssetEntry>();
  for (const e of index) {
    if (e.source === 'local_folder') {
      localMap.set(e.tag.toLowerCase(), e);
    }
  }

  const totalSamples = Math.max(SAMPLE_RATE, Math.ceil(params.durationSec * SAMPLE_RATE));
  const outL = new Float32Array(totalSamples);
  const outR = new Float32Array(totalSamples);

  const decodedCache = new Map<string, { left: Float32Array; right: Float32Array }>();
  let cuesPlaced = 0;
  let localCuesUsed = 0;
  let proceduralCuesUsed = 0;

  for (const shot of params.shotPlan.shots) {
    for (const cue of shot.sfxCues || []) {
      const absFrame = shot.startFrame + cue.frameOffset;
      const startSample = Math.round((absFrame / (params.shotPlan.fps || 30)) * SAMPLE_RATE);
      if (startSample < 0 || startSample >= totalSamples) continue;

      const tag = cue.sfxName.toLowerCase().trim();
      let clip = decodedCache.get(tag);
      const localEntry = localMap.get(tag);

      if (!clip) {
        if (localEntry) {
          try {
            const absLocal = safeResolveInDir(SFX_DIR, localEntry.relativePath);
            clip = await decodeLocalAudioToFloat32Stereo(absLocal);
          } catch {
            clip = synthesizeProceduralSfxSamples(tag);
          }
        } else {
          clip = synthesizeProceduralSfxSamples(tag);
        }
        decodedCache.set(tag, clip);
      }

      if (localEntry) localCuesUsed++;
      else proceduralCuesUsed++;

      const gain = Math.max(0.1, Math.min(0.85, cue.volume ?? 0.5));
      const maxLen = Math.min(clip.left.length, totalSamples - startSample);
      for (let i = 0; i < maxLen; i++) {
        outL[startSample + i] += clip.left[i] * gain;
        outR[startSample + i] += clip.right[i] * gain;
      }
      cuesPlaced++;
    }
  }

  // Soft-clip safety limiter
  for (let i = 0; i < totalSamples; i++) {
    outL[i] = Math.tanh(outL[i]);
    outR[i] = Math.tanh(outR[i]);
  }

  const wavBuf = encodeStereoWavPcm16(outL, outR, SAMPLE_RATE);
  fs.writeFileSync(outPath, wavBuf);

  return { filePath: outPath, cuesPlaced, localCuesUsed, proceduralCuesUsed };
}
