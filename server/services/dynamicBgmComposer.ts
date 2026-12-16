import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { BgmMood, ShotPlan } from '../../shared/schemas.ts';
import { encodeStereoWavPcm16 } from './sfxLibrary.ts';
import { BGM_STEMS_DIR, WORK_DIR, ensureDirectories, safeResolveInDir } from './stateStore.ts';

const execFileAsync = promisify(execFile);
const SAMPLE_RATE = 48000;

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function triangleWave(phase: number): number {
  const norm = ((phase / (2 * Math.PI)) % 1 + 1) % 1;
  return 4 * Math.abs(norm - 0.5) - 1;
}

function sawWave(phase: number): number {
  const norm = ((phase / (2 * Math.PI)) % 1 + 1) % 1;
  return 2 * norm - 1;
}

interface MoodSegment {
  startSample: number;
  endSample: number;
  mood: BgmMood;
  energy: number;
}

async function tryLoadCustomMoodStem(mood: BgmMood): Promise<{
  left: Float32Array;
  right: Float32Array;
} | null> {
  try {
    const moodDir = safeResolveInDir(BGM_STEMS_DIR, mood);
    if (!fs.existsSync(moodDir)) return null;
    const audioFiles = fs
      .readdirSync(moodDir)
      .filter((f) => /\.(wav|mp3|ogg|flac)$/i.test(f))
      .sort();
    if (audioFiles.length === 0) return null;

    const fullPath = safeResolveInDir(moodDir, audioFiles[0]);
    const { stdout } = await execFileAsync(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        fullPath,
        '-f',
        'f32le',
        '-ac',
        '2',
        '-ar',
        String(SAMPLE_RATE),
        'pipe:1',
      ],
      { encoding: 'buffer', maxBuffer: 48 * 1024 * 1024 },
    );
    const buf = stdout as unknown as Buffer;
    const frames = Math.floor(buf.byteLength / 8);
    if (frames < SAMPLE_RATE) return null;
    const left = new Float32Array(frames);
    const right = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
      left[i] = buf.readFloatLE(i * 8);
      right[i] = buf.readFloatLE(i * 8 + 4);
    }
    return { left, right };
  } catch {
    return null;
  }
}

/**
 * Pure-DSP stereo sample generator for each of the 7 dynamic BGM moods.
 * 100% original, 100% copyright-free, musical & scene-adaptive.
 */
function synthesizeMoodBlock(
  mood: BgmMood,
  energy: number,
  numSamples: number,
  globalStartSec: number,
): { left: Float32Array; right: Float32Array } {
  const left = new Float32Array(numSamples);
  const right = new Float32Array(numSamples);

  if (mood === 'silence_punchline') {
    // Intentional crisp comedy cutoff / dead-air stop so the dad joke hits hard!
    return { left, right };
  }

  const durSec = numSamples / SAMPLE_RATE;
  let lpL = 0;
  let lpR = 0;
  let noiseSeed = 918273;
  const nextNoise = () => {
    noiseSeed = (noiseSeed * 1664525 + 1013904223) >>> 0;
    return (noiseSeed / 0xffffffff) * 2 - 1;
  };

  const e = 0.45 + 0.55 * Math.max(0, Math.min(1, energy));

  if (mood === 'curiosity_plucky') {
    // Bright pizzicato / marimba arpeggio (C major 9 / A minor 7 / F major 7 / G6) @ 118 BPM
    const bpm = 118;
    const stepSec = 60 / bpm / 2; // eighth notes
    const progressions = [
      [60, 64, 67, 71, 74, 71, 67, 64],
      [57, 60, 64, 67, 72, 67, 64, 60],
      [53, 57, 60, 64, 69, 64, 60, 57],
      [55, 59, 62, 67, 71, 67, 62, 59],
    ];
    const bassRoots = [48, 45, 41, 43];

    for (let i = 0; i < numSamples; i++) {
      const t = globalStartSec + i / SAMPLE_RATE;
      const stepIdx = Math.floor(t / stepSec);
      const stepLocal = t - stepIdx * stepSec;
      const barIdx = Math.floor(stepIdx / 8) % progressions.length;
      const noteMidi = progressions[barIdx][stepIdx % 8];
      const freq = midiToHz(noteMidi);

      // Marimba/pizzicato pluck envelope
      const pluckEnv = Math.exp(-stepLocal * 13.5) * Math.min(1, stepLocal * 400);
      const pluck =
        (Math.sin(2 * Math.PI * freq * t) * 0.72 +
          triangleWave(2 * Math.PI * freq * 2 * t) * 0.22 +
          Math.sin(2 * Math.PI * freq * 4 * t) * 0.08 * Math.exp(-stepLocal * 25)) *
        pluckEnv;

      // Soft pulsing bass on beats 0 & 4
      const beatLocal = t % (stepSec * 4);
      const bassFreq = midiToHz(bassRoots[barIdx]);
      const bassEnv = Math.exp(-beatLocal * 4.2) * Math.min(1, beatLocal * 200);
      const bass = Math.sin(2 * Math.PI * bassFreq * t) * bassEnv * 0.42;

      // Subtle shaker click on off-beats
      const offBeat = stepIdx % 2 === 1 ? nextNoise() * Math.exp(-stepLocal * 55) * 0.06 : 0;

      const pan = stepIdx % 2 === 0 ? -0.22 : 0.22;
      const l = (pluck * (0.65 - pan) + bass + offBeat) * 0.55 * e;
      const r = (pluck * (0.65 + pan) + bass + offBeat) * 0.55 * e;
      left[i] = l;
      right[i] = r;
    }
    return { left, right };
  }

  if (mood === 'suspense_tension') {
    // Low-pass sub-bass drone (D minor) + tense clockwork tick + slow dissonant pad swell
    const tickSec = 0.5;
    for (let i = 0; i < numSamples; i++) {
      const t = globalStartSec + i / SAMPLE_RATE;
      const localU = i / Math.max(1, numSamples);
      const swell = 0.5 + 0.5 * localU;

      // Sub drone D1 + A1 + Eb2 tension
      const sub =
        Math.sin(2 * Math.PI * 36.71 * t) * 0.52 +
        Math.sin(2 * Math.PI * 73.42 * t) * 0.28 +
        sawWave(2 * Math.PI * 77.78 * t) * 0.14 * swell;

      // Low-pass filter the drone
      const cutoff = 0.025 + 0.045 * swell;
      lpL += cutoff * (sub - lpL);
      lpR += cutoff * ((sub + Math.sin(2 * Math.PI * 155.56 * t) * 0.08 * swell) - lpR);

      // Crisp ticking percussion
      const tickLocal = t % tickSec;
      const tickEnv = Math.exp(-tickLocal * 75);
      const tickFreq = Math.floor(t / tickSec) % 2 === 0 ? 1100 : 880;
      const tick = (Math.sin(2 * Math.PI * tickFreq * tickLocal) * 0.4 + nextNoise() * 0.25) * tickEnv * 0.25;

      left[i] = (lpL * 0.72 + tick * 0.85) * e;
      right[i] = (lpR * 0.72 + tick * 1.05) * e;
    }
    return { left, right };
  }

  if (mood === 'dramatic_riser') {
    // Accelerating pitch sweep riser + filtered noise swell + sub-impact hit near end
    let phase = 0;
    for (let i = 0; i < numSamples; i++) {
      const localT = i / SAMPLE_RATE;
      const u = i / Math.max(1, numSamples);
      const impactStart = 0.88;

      if (u < impactStart) {
        const ru = u / impactStart;
        const freq = 95 + 520 * Math.pow(ru, 2.2);
        phase += (2 * Math.PI * freq) / SAMPLE_RATE;
        const raw = sawWave(phase) * 0.45 + Math.sin(phase * 0.5) * 0.35 + nextNoise() * 0.32 * ru;
        const cutoff = 0.02 + 0.25 * ru * ru;
        lpL += cutoff * (raw - lpL);
        lpR += cutoff * ((raw + Math.sin(phase * 1.008) * 0.2) - lpR);
        // Accelerating pulse
        const pulseRate = 2 + 12 * ru;
        const pulse = 0.6 + 0.4 * Math.sin(2 * Math.PI * pulseRate * localT);
        left[i] = lpL * (0.2 + 0.75 * ru) * pulse * e;
        right[i] = lpR * (0.2 + 0.75 * ru) * pulse * e;
      } else {
        const dt = (u - impactStart) * durSec;
        const hitFreq = 45 + 95 * Math.exp(-dt * 12);
        phase += (2 * Math.PI * hitFreq) / SAMPLE_RATE;
        const impact = Math.tanh(Math.sin(phase) * 2.1) * Math.exp(-dt * 4.5) * 0.82;
        left[i] = impact * e;
        right[i] = impact * e;
      }
    }
    return { left, right };
  }

  if (mood === 'comic_meme') {
    // Bouncy staccato tuba/synth bass + quirky playful off-beat plucks @ 128 BPM
    const stepSec = 60 / 128 / 2;
    const bassPattern = [48, 0, 55, 0, 52, 53, 55, 0];
    const leadPattern = [0, 72, 0, 76, 75, 0, 79, 76];

    for (let i = 0; i < numSamples; i++) {
      const t = globalStartSec + i / SAMPLE_RATE;
      const stepIdx = Math.floor(t / stepSec);
      const stepLocal = t - stepIdx * stepSec;

      const bNote = bassPattern[stepIdx % bassPattern.length];
      let bass = 0;
      if (bNote > 0) {
        const bf = midiToHz(bNote);
        const env = Math.exp(-stepLocal * 11) * Math.min(1, stepLocal * 300);
        bass = (triangleWave(2 * Math.PI * bf * t) * 0.7 + Math.sin(2 * Math.PI * bf * t) * 0.5) * env * 0.45;
      }

      const lNote = leadPattern[stepIdx % leadPattern.length];
      let lead = 0;
      if (lNote > 0) {
        const lf = midiToHz(lNote) * (1 + 0.03 * Math.exp(-stepLocal * 25)); // quirky pitch bend
        const env = Math.exp(-stepLocal * 16) * Math.min(1, stepLocal * 350);
        lead = Math.sin(2 * Math.PI * lf * t) * env * 0.42;
      }

      left[i] = (bass + lead * 0.8) * e;
      right[i] = (bass + lead * 1.15) * e;
    }
    return { left, right };
  }

  if (mood === 'emotional_warm') {
    // Warm Major-7th electric piano / soft pad chords (Fmaj7 -> Cmaj7 -> G6 -> Am9)
    const barSec = 2.4;
    const chords = [
      [53, 57, 60, 64, 69],
      [48, 52, 55, 59, 64],
      [55, 59, 62, 64, 67],
      [57, 60, 64, 67, 71],
    ];
    for (let i = 0; i < numSamples; i++) {
      const t = globalStartSec + i / SAMPLE_RATE;
      const barIdx = Math.floor(t / barSec) % chords.length;
      const barLocal = t % barSec;
      const chord = chords[barIdx];

      const env = Math.min(1, barLocal * 4.5) * Math.exp(-barLocal * 0.45);
      const lfo = 1 + 0.08 * Math.sin(2 * Math.PI * 1.8 * t);
      let sumL = 0;
      let sumR = 0;
      for (let c = 0; c < chord.length; c++) {
        const f = midiToHz(chord[c]);
        const s = Math.sin(2 * Math.PI * f * t) + 0.18 * Math.sin(2 * Math.PI * f * 2 * t) * Math.exp(-barLocal * 2);
        const stereo = c % 2 === 0 ? 0.6 : 0.4;
        sumL += s * stereo;
        sumR += s * (1 - stereo);
      }
      left[i] = (sumL / chord.length) * env * lfo * 0.62 * e;
      right[i] = (sumR / chord.length) * env * lfo * 0.62 * e;
    }
    return { left, right };
  }

  // epic_payoff: Energetic harmonic resolution + driving pulse @ 124 BPM
  const beatSec = 60 / 124;
  const chords = [
    [48, 55, 60, 64, 67, 72],
    [45, 52, 57, 60, 64, 69],
    [41, 48, 53, 57, 60, 65],
    [43, 50, 55, 59, 62, 67],
  ];
  for (let i = 0; i < numSamples; i++) {
    const t = globalStartSec + i / SAMPLE_RATE;
    const beatIdx = Math.floor(t / beatSec);
    const beatLocal = t % beatSec;
    const barIdx = Math.floor(beatIdx / 4) % chords.length;
    const chord = chords[barIdx];

    // Driving punch kick on every beat
    const kickFreq = 48 + 90 * Math.exp(-beatLocal * 28);
    const kick = Math.sin(2 * Math.PI * kickFreq * beatLocal) * Math.exp(-beatLocal * 11) * 0.45;

    // Uplifting chord shimmer
    let padL = 0;
    let padR = 0;
    const pump = 0.55 + 0.45 * Math.min(1, beatLocal * 7);
    for (let c = 0; c < chord.length; c++) {
      const f = midiToHz(chord[c]);
      const v = triangleWave(2 * Math.PI * f * t) * 0.45 + Math.sin(2 * Math.PI * f * t) * 0.55;
      padL += v * (c % 2 === 0 ? 0.62 : 0.38);
      padR += v * (c % 2 === 0 ? 0.38 : 0.62);
    }

    const shimmerArp =
      Math.sin(2 * Math.PI * midiToHz(chord[beatIdx % chord.length] + 12) * t) *
      Math.exp(-(t % (beatSec / 2)) * 12) *
      0.22;

    left[i] = (kick + (padL / chord.length) * 0.55 * pump + shimmerArp * 0.8) * e;
    right[i] = (kick + (padR / chord.length) * 0.55 * pump + shimmerArp * 1.1) * e;
  }
  return { left, right };
}

/**
 * Generates a custom 100% copyright-free scene-adaptive stereo 48kHz WAV soundtrack
 * aligned frame-for-frame to every shot's bgmMood and bgmEnergy in shots.json,
 * with 350ms smooth crossfades between moods and sharp 20ms cuts for silence_punchline.
 */
export async function composeDynamicBgmWav(params: {
  shotPlan: ShotPlan;
  durationSec: number;
  outPath?: string;
}): Promise<{ filePath: string; moodTimeline: Array<{ shotIndex: number; mood: BgmMood; energy: number; startSec: number; endSec: number }> }> {
  ensureDirectories();
  const outPath = params.outPath || path.join(WORK_DIR, 'bgm_dynamic.wav');
  const fps = params.shotPlan.fps || 30;
  const totalSamples = Math.max(SAMPLE_RATE, Math.ceil(params.durationSec * SAMPLE_RATE));

  const outL = new Float32Array(totalSamples);
  const outR = new Float32Array(totalSamples);

  const segments: MoodSegment[] = params.shotPlan.shots.map((shot) => ({
    startSample: Math.max(0, Math.min(totalSamples - 1, Math.round((shot.startFrame / fps) * SAMPLE_RATE))),
    endSample: Math.max(1, Math.min(totalSamples, Math.round((shot.endFrame / fps) * SAMPLE_RATE))),
    mood: shot.bgmMood,
    energy: shot.bgmEnergy,
  }));

  const stemCache = new Map<BgmMood, { left: Float32Array; right: Float32Array } | null>();
  const crossfadeSamples = Math.round(0.35 * SAMPLE_RATE); // 350ms crossfade
  const punchlineCutSamples = Math.round(0.02 * SAMPLE_RATE); // sharp 20ms gate for silence_punchline

  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    const seg = segments[sIdx];
    const isSilence = seg.mood === 'silence_punchline';
    const fadeIn = isSilence ? punchlineCutSamples : crossfadeSamples;
    const fadeOut = isSilence ? punchlineCutSamples : crossfadeSamples;

    const paddedStart = Math.max(0, seg.startSample - (sIdx > 0 && !isSilence ? Math.floor(fadeIn / 2) : 0));
    const paddedEnd = Math.min(totalSamples, seg.endSample + (sIdx < segments.length - 1 && !isSilence ? Math.floor(fadeOut / 2) : 0));
    const blockLen = Math.max(1, paddedEnd - paddedStart);

    // Check if user dropped custom royalty-free stems into assets/bgm_stems/<mood>/
    if (!stemCache.has(seg.mood)) {
      stemCache.set(seg.mood, await tryLoadCustomMoodStem(seg.mood));
    }
    const customStem = stemCache.get(seg.mood);

    const block = customStem
      ? (() => {
          const left = new Float32Array(blockLen);
          const right = new Float32Array(blockLen);
          const stemLen = customStem.left.length;
          for (let i = 0; i < blockLen; i++) {
            const srcIdx = (paddedStart + i) % stemLen;
            left[i] = customStem.left[srcIdx] * (0.5 + 0.5 * seg.energy);
            right[i] = customStem.right[srcIdx] * (0.5 + 0.5 * seg.energy);
          }
          return { left, right };
        })()
      : synthesizeMoodBlock(seg.mood, seg.energy, blockLen, paddedStart / SAMPLE_RATE);

    // Apply silence_punchline crisp gate on existing mix if entering silence
    if (isSilence) {
      for (let i = seg.startSample; i < seg.endSample; i++) {
        const distFromStart = i - seg.startSample;
        const gate = distFromStart < punchlineCutSamples ? 1 - distFromStart / punchlineCutSamples : 0;
        outL[i] *= gate;
        outR[i] *= gate;
      }
      continue;
    }

    for (let i = 0; i < blockLen; i++) {
      let env = 1;
      if (sIdx > 0 && i < fadeIn) {
        env *= i / fadeIn;
      }
      if (sIdx < segments.length - 1 && blockLen - i < fadeOut) {
        env *= (blockLen - i) / fadeOut;
      }
      // Gentle intro/outro fade at very start and end of video
      const globalIdx = paddedStart + i;
      if (globalIdx < SAMPLE_RATE * 0.25) {
        env *= globalIdx / (SAMPLE_RATE * 0.25);
      }
      if (totalSamples - globalIdx < SAMPLE_RATE * 0.4) {
        env *= (totalSamples - globalIdx) / (SAMPLE_RATE * 0.4);
      }

      outL[globalIdx] += block.left[i] * env;
      outR[globalIdx] += block.right[i] * env;
    }
  }

  // Soft-clip mastering safety
  for (let i = 0; i < totalSamples; i++) {
    outL[i] = Math.tanh(outL[i] * 0.9);
    outR[i] = Math.tanh(outR[i] * 0.9);
  }

  const wavBuffer = encodeStereoWavPcm16(outL, outR, SAMPLE_RATE);
  fs.writeFileSync(outPath, wavBuffer);

  return {
    filePath: outPath,
    moodTimeline: params.shotPlan.shots.map((s) => ({
      shotIndex: s.shotIndex,
      mood: s.bgmMood,
      energy: s.bgmEnergy,
      startSec: Math.round((s.startFrame / fps) * 100) / 100,
      endSec: Math.round((s.endFrame / fps) * 100) / 100,
    })),
  };
}

export function renderMoodPreviewWavBuffer(mood: BgmMood, durationSec = 5.5): Buffer {
  const numSamples = Math.round(durationSec * SAMPLE_RATE);
  const block = synthesizeMoodBlock(mood, 0.78, numSamples, 0);
  // Smooth start & end fade
  const fade = Math.round(0.15 * SAMPLE_RATE);
  for (let i = 0; i < numSamples; i++) {
    const env =
      i < fade ? i / fade : numSamples - i < fade ? (numSamples - i) / fade : 1;
    block.left[i] = Math.tanh(block.left[i] * env);
    block.right[i] = Math.tanh(block.right[i] * env);
  }
  return encodeStereoWavPcm16(block.left, block.right, SAMPLE_RATE);
}
