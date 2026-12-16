import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import type {
  PhraseTiming,
  PhrasesFile,
  ScriptDraft,
  TtsProviderMode,
} from '../../shared/schemas.ts';
import { stripEmotionTags } from './scriptAgent.ts';
import {
  WORK_DIR,
  ensureDirectories,
  getStyleBlueprint,
  loadAppState,
  writeJsonAtomic,
} from './stateStore.ts';

const execFileAsync = promisify(execFile);

const CARTESIA_API_BASE = 'https://api.cartesia.ai';
const CARTESIA_VERSION = '2024-11-13';
const CARTESIA_DEFAULT_MODEL = 'sonic-3';

interface CachedCartesiaVoice {
  id: string;
  name: string;
}

// In-memory cache for resolved Cartesia voice UUID so we don't re-fetch /voices on every call
let cachedCartesiaVoice: CachedCartesiaVoice | null = null;

export interface AccountVoice {
  voiceId: string;
  name: string;
  gender: 'male' | 'female' | 'unknown';
  accent?: string;
  previewUrl?: string;
  provider: 'elevenlabs' | 'edge-tts' | 'cartesia';
}

export const DEFAULT_EDGE_TTS_VOICE_ID = 'en-US-EmmaMultilingualNeural';
export const DEFAULT_EDGE_TTS_VOICE_LABEL = 'English - United States - Emma Multilingual';

export const EDGE_TTS_FALLBACKS = {
  male: [
    {
      voiceId: DEFAULT_EDGE_TTS_VOICE_ID,
      name: DEFAULT_EDGE_TTS_VOICE_LABEL,
      gender: 'female' as const,
    },
    { voiceId: 'en-US-AndrewMultilingualNeural', name: 'English - United States - Andrew Multilingual', gender: 'male' as const },
    { voiceId: 'en-US-BrianMultilingualNeural', name: 'English - United States - Brian Multilingual', gender: 'male' as const },
  ],
  female: [
    {
      voiceId: DEFAULT_EDGE_TTS_VOICE_ID,
      name: DEFAULT_EDGE_TTS_VOICE_LABEL,
      gender: 'female' as const,
    },
    { voiceId: 'en-US-AvaMultilingualNeural', name: 'English - United States - Ava Multilingual', gender: 'female' as const },
    { voiceId: 'en-US-AriaNeural', name: 'English - United States - Aria', gender: 'female' as const },
  ],
};

class TtsProviderError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'TtsProviderError';
    this.status = status;
  }
}

export function getTtsProvidersAvailability() {
  return {
    cartesiaPrimaryConfigured: Boolean(process.env['CARTESIA_API_KEY']?.trim()),
    cartesiaBackupConfigured: Boolean(process.env['CARTESIA_API_KEY_2']?.trim()),
    elevenLabsConfigured: Boolean(process.env['ELEVENLABS_API_KEY']?.trim()),
    edgeTtsAvailable: true,
    cartesiaModel: process.env['CARTESIA_MODEL_ID']?.trim() || CARTESIA_DEFAULT_MODEL,
    cartesiaVoiceIdConfigured: Boolean(process.env['CARTESIA_VOICE_ID']?.trim()),
  };
}

export async function fetchElevenLabsAccountVoices(
  genderFilter?: 'male' | 'female',
): Promise<{ configured: boolean; voices: AccountVoice[]; error?: string }> {
  const apiKey = process.env['ELEVENLABS_API_KEY'];
  const edgeList: AccountVoice[] = [
    ...EDGE_TTS_FALLBACKS.male.map((v) => ({ ...v, provider: 'edge-tts' as const })),
    ...EDGE_TTS_FALLBACKS.female.map((v) => ({ ...v, provider: 'edge-tts' as const })),
  ].filter((v) => !genderFilter || v.gender === genderFilter);

  if (!apiKey) {
    return {
      configured: false,
      voices: edgeList,
      error: 'ELEVENLABS_API_KEY is not set in environment secrets. Showing free Edge-TTS fallback voices.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch('https://api.elevenlabs.io/v1/voices', {
      headers: { 'xi-api-key': apiKey },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`ElevenLabs GET /v1/voices returned HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      voices?: Array<{
        voice_id: string;
        name: string;
        labels?: { gender?: string; accent?: string };
        preview_url?: string;
      }>;
    };

    const elevenVoices: AccountVoice[] = (json.voices || [])
      .map((v) => {
        const g = (v.labels?.gender || '').toLowerCase();
        const gender: AccountVoice['gender'] =
          g === 'male' ? 'male' : g === 'female' ? 'female' : 'unknown';
        return {
          voiceId: v.voice_id,
          name: v.name,
          gender,
          accent: v.labels?.accent,
          previewUrl: v.preview_url,
          provider: 'elevenlabs' as const,
        };
      })
      .filter((v) => !genderFilter || v.gender === genderFilter);

    return { configured: true, voices: [...elevenVoices, ...edgeList] };
  } catch (err) {
    return {
      configured: true,
      voices: edgeList,
      error: err instanceof Error ? err.message : 'Failed to fetch ElevenLabs voices',
    };
  } finally {
    clearTimeout(timer);
  }
}

export function resolveEffectiveVoiceGender(): 'male' | 'female' {
  const settings = loadAppState().settings;
  if (settings.voiceGender === 'auto_from_sample') {
    const bp = getStyleBlueprint(settings.activeStyleBlueprintId);
    if (bp?.detectedVoiceGender) return bp.detectedVoiceGender;
    return 'male';
  }
  return settings.voiceGender;
}

async function probeAudioDuration(filePath: string): Promise<number> {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    filePath,
  ]);
  const dur = Number(stdout.trim());
  if (Number.isNaN(dur) || dur <= 0) {
    throw new Error(`Could not determine valid audio duration for ${filePath}`);
  }
  return dur;
}

/**
 * Trim dead leading silence (prevents ~0.4-1.0s caption drift at 0.0s) and apply
 * pitch-preserving ffmpeg atempo auto-fit into strict [35.0s, 70.0s] Shorts bounds
 * without ever cutting or truncating dialogue.
 */
async function convertAndFitVoiceWav(inputPath: string, outputWavPath: string): Promise<number> {
  // First pass: trim tiny dead leading silence so first spoken word begins immediately at ~0.04s
  const trimmedPath = `${outputWavPath}.trimmed.wav`;
  let sourceForFit = inputPath;
  try {
    await execFileAsync('ffmpeg', [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      inputPath,
      '-af',
      'silenceremove=start_periods=1:start_silence=0.04:start_threshold=-42dB',
      '-ac',
      '2',
      '-ar',
      '48000',
      '-c:a',
      'pcm_s16le',
      trimmedPath,
    ]);
    const trimmedDur = await probeAudioDuration(trimmedPath);
    if (trimmedDur > 5.0) {
      sourceForFit = trimmedPath;
    }
  } catch {
    sourceForFit = inputPath;
  }

  const rawDuration = await probeAudioDuration(sourceForFit);
  const filters: string[] = [];

  if (rawDuration < 35.0) {
    let factor = rawDuration / 36.5;
    while (factor < 0.5) {
      filters.push('atempo=0.5');
      factor /= 0.5;
    }
    filters.push(`atempo=${Math.max(0.5, Math.min(1.0, factor)).toFixed(4)}`);
  } else if (rawDuration > 70.0) {
    let factor = rawDuration / 67.5;
    while (factor > 2.0) {
      filters.push('atempo=2.0');
      factor /= 2.0;
    }
    filters.push(`atempo=${Math.max(1.0, Math.min(2.0, factor)).toFixed(4)}`);
  }

  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-i', sourceForFit];
  if (filters.length > 0) {
    args.push('-filter:a', filters.join(','));
  }
  args.push('-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', outputWavPath);

  try {
    await execFileAsync('ffmpeg', args);
  } finally {
    if (fs.existsSync(trimmedPath)) {
      try {
        fs.unlinkSync(trimmedPath);
      } catch {
        // ignore temp cleanup failure
      }
    }
  }
  return probeAudioDuration(outputWavPath);
}

function formatSrtTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(Math.min(999, ms)).padStart(3, '0')}`;
}

export function buildPhrasesAndSrt(params: {
  scriptWithEmotionTags: string;
  durationSec: number;
  fps?: number;
  voiceProvider: string;
  voiceGender: 'male' | 'female';
  voiceName: string;
  audioFile: string;
  ttsStatusBadge?: string;
}): { phrasesFile: PhrasesFile; srtContent: string } {
  const fps = params.fps || 30;
  const totalFrames = Math.max(300, Math.round(params.durationSec * fps));
  const cleanScript = stripEmotionTags(params.scriptWithEmotionTags);

  const rawSentences = cleanScript
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const phraseStrings: string[] = [];
  for (const sent of rawSentences) {
    const words = sent.split(/\s+/);
    if (words.length <= 12) {
      phraseStrings.push(sent);
    } else {
      const mid = Math.ceil(words.length / 2);
      phraseStrings.push(words.slice(0, mid).join(' '));
      phraseStrings.push(words.slice(mid).join(' '));
    }
  }
  if (phraseStrings.length === 0) {
    phraseStrings.push(cleanScript || 'Watch what happens next.');
  }

  const weights = phraseStrings.map((p) =>
    Math.max(8, p.length + (p.endsWith('?') || p.endsWith('!') ? 5 : 2)),
  );
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  let cursorSec = 0;
  const phrases: PhraseTiming[] = phraseStrings.map((text, idx) => {
    const sliceSec = (weights[idx] / totalWeight) * params.durationSec;
    const startSec = Math.round(cursorSec * 1000) / 1000;
    const endSec =
      idx === phraseStrings.length - 1
        ? Math.round(params.durationSec * 1000) / 1000
        : Math.round((cursorSec + sliceSec) * 1000) / 1000;
    cursorSec += sliceSec;

    const wordsList = text.split(/\s+/).filter(Boolean);
    const wordTotalChars = wordsList.reduce((acc, w) => acc + Math.max(2, w.length), 0);
    let wCursor = startSec;
    const words = wordsList.map((word, wIdx) => {
      const wDur = (Math.max(2, word.length) / wordTotalChars) * Math.max(0.05, endSec - startSec);
      const wStart = Math.round(wCursor * 1000) / 1000;
      const wEnd = wIdx === wordsList.length - 1 ? endSec : Math.round((wCursor + wDur) * 1000) / 1000;
      wCursor += wDur;
      return { word, startSec: wStart, endSec: wEnd };
    });

    const startFrame = idx === 0 ? 0 : Math.min(totalFrames - 1, Math.round(startSec * fps));
    const endFrame =
      idx === phraseStrings.length - 1
        ? totalFrames
        : Math.max(startFrame + 1, Math.min(totalFrames, Math.round(endSec * fps)));

    return {
      index: idx,
      text,
      startSec,
      endSec,
      startFrame,
      endFrame,
      words,
    };
  });

  const srtBlocks: string[] = [];
  let srtIndex = 1;
  for (const p of phrases) {
    const chunkSize = 3;
    for (let i = 0; i < p.words.length; i += chunkSize) {
      const slice = p.words.slice(i, i + chunkSize);
      if (slice.length === 0) continue;
      const cStart = slice[0].startSec;
      const cEnd = slice[slice.length - 1].endSec;
      const captionLine = slice.map((w) => w.word).join(' ');
      srtBlocks.push(
        `${srtIndex++}\n${formatSrtTime(cStart)} --> ${formatSrtTime(Math.max(cStart + 0.12, cEnd))}\n${captionLine}\n`,
      );
    }
  }

  const phrasesFile: PhrasesFile = {
    durationSec: Math.round(params.durationSec * 1000) / 1000,
    fps,
    totalFrames,
    voiceProvider: params.voiceProvider,
    voiceGender: params.voiceGender,
    voiceName: params.voiceName,
    audioFile: params.audioFile,
    ttsStatusBadge: params.ttsStatusBadge,
    phrases,
  };

  return { phrasesFile, srtContent: srtBlocks.join('\n') };
}

/**
 * Resolves Cartesia voice UUID:
 * 1. Uses process.env.CARTESIA_VOICE_ID if present.
 * 2. Otherwise returns cached UUID in memory, or fetches GET https://api.cartesia.ai/voices
 *    and finds English voice matching "Skylar - Friendly Guide" (or "Skylar").
 */
async function resolveCartesiaVoice(apiKey: string): Promise<CachedCartesiaVoice> {
  const envVoiceId = process.env['CARTESIA_VOICE_ID']?.trim();
  if (envVoiceId) {
    return { id: envVoiceId, name: 'Skylar' };
  }
  if (cachedCartesiaVoice) {
    return cachedCartesiaVoice;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`${CARTESIA_API_BASE}/voices`, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'X-API-Key': apiKey,
        'Cartesia-Version': CARTESIA_VERSION,
      },
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new TtsProviderError(
        `Cartesia GET /voices HTTP ${res.status}: ${errBody.slice(0, 200)}`,
        res.status,
      );
    }

    const raw = (await res.json()) as
      | Array<{ id?: string; name?: string; language?: string }>
      | { data?: Array<{ id?: string; name?: string; language?: string }>; voices?: Array<{ id?: string; name?: string; language?: string }> };

    const list = Array.isArray(raw) ? raw : raw.data || raw.voices || [];
    const englishVoices = list.filter(
      (v) => v.id && (!v.language || v.language.toLowerCase().startsWith('en')),
    );
    const pool = englishVoices.length > 0 ? englishVoices : list.filter((v) => Boolean(v.id));

    const exactFriendly = pool.find((v) =>
      (v.name || '').toLowerCase().includes('skylar - friendly guide'),
    );
    const partialSkylar = pool.find((v) => (v.name || '').toLowerCase().includes('skylar'));
    const chosen = exactFriendly || partialSkylar || pool[0];

    if (!chosen?.id) {
      throw new TtsProviderError(
        'Cartesia /voices returned no usable English voice. Set CARTESIA_VOICE_ID in environment secrets.',
      );
    }

    cachedCartesiaVoice = {
      id: chosen.id,
      name: chosen.name || 'Skylar',
    };
    return cachedCartesiaVoice;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeCartesiaModelId(rawModel?: string): string {
  const trimmed = (rawModel || '').trim();
  if (!trimmed) return CARTESIA_DEFAULT_MODEL;
  // Normalize friendly display labels like "Sonic 3.6" or "Sonic 3" cleanly if invalid
  if (/\s/.test(trimmed)) {
    return trimmed.toLowerCase().replace(/\s+/g, '-');
  }
  return trimmed;
}

async function callCartesiaTtsBytes(params: {
  apiKey: string;
  transcript: string;
  voiceId: string;
  modelId: string;
}): Promise<Buffer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35_000);
  try {
    const res = await fetch(`${CARTESIA_API_BASE}/tts/bytes`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'X-API-Key': params.apiKey,
        'Cartesia-Version': CARTESIA_VERSION,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model_id: params.modelId,
        transcript: params.transcript,
        voice: {
          mode: 'id',
          id: params.voiceId,
        },
        output_format: {
          container: 'mp3',
          bit_rate: 128000,
          sample_rate: 44100,
        },
        language: 'en',
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new TtsProviderError(
        `Cartesia HTTP ${res.status}: ${errBody.slice(0, 240)}`,
        res.status,
      );
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 512) {
      throw new TtsProviderError('Cartesia returned empty MP3 audio payload.');
    }
    return buf;
  } finally {
    clearTimeout(timer);
  }
}

function assertPaidTtsAuthorized(explicitUserTrigger = false): void {
  const state = loadAppState();
  const isBatchAuto = state.operationMode === 'auto';
  if (!isBatchAuto && explicitUserTrigger !== true) {
    throw new TtsProviderError(
      'Credit Lock: Paid TTS call blocked outside Batch Automation without explicitUserTrigger=true.',
      403,
    );
  }
}

async function synthesizeWithCartesia(params: {
  apiKey: string;
  keyLabel: 'Primary Key' | 'Backup Key';
  cleanText: string;
  outPath: string;
  explicitUserTrigger?: boolean;
}): Promise<{ voiceName: string; modelUsed: string }> {
  assertPaidTtsAuthorized(Boolean(params.explicitUserTrigger));
  if (!params.apiKey) {
    throw new TtsProviderError(`Cartesia ${params.keyLabel} API key is not configured.`, 401);
  }

  const voice = await resolveCartesiaVoice(params.apiKey);
  const rawEnvModel = process.env['CARTESIA_MODEL_ID']?.trim();
  const primaryModel = rawEnvModel || CARTESIA_DEFAULT_MODEL;
  const candidateModels = Array.from(
    new Set([
      primaryModel,
      normalizeCartesiaModelId(primaryModel),
      CARTESIA_DEFAULT_MODEL,
    ]),
  );

  let lastErr: unknown;
  for (const modelId of candidateModels) {
    try {
      const mp3Buf = await callCartesiaTtsBytes({
        apiKey: params.apiKey,
        transcript: params.cleanText,
        voiceId: voice.id,
        modelId,
      });
      fs.writeFileSync(params.outPath, mp3Buf);
      return { voiceName: voice.name, modelUsed: modelId };
    } catch (err) {
      lastErr = err;
      const status = err instanceof TtsProviderError ? err.status : undefined;
      // Only retry with normalized / "sonic-3" fallback if Cartesia rejects the model name (400/404)
      if ((status === 400 || status === 404) && modelId !== CARTESIA_DEFAULT_MODEL) {
        continue;
      }
      throw err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new TtsProviderError('Cartesia synthesis failed.');
}

async function synthesizeWithElevenLabs(params: {
  text: string;
  voiceId: string;
  modelId: string;
  outPath: string;
  explicitUserTrigger?: boolean;
}): Promise<void> {
  assertPaidTtsAuthorized(Boolean(params.explicitUserTrigger));
  const apiKey = process.env['ELEVENLABS_API_KEY']?.trim();
  if (!apiKey) {
    throw new TtsProviderError('ELEVENLABS_API_KEY not configured.', 401);
  }

  const payloadText = params.modelId === 'eleven_v3' ? params.text : stripEmotionTags(params.text);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(params.voiceId)}`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text: payloadText,
          model_id: params.modelId,
          voice_settings: {
            stability: 0.48,
            similarity_boost: 0.78,
            style: 0.35,
            use_speaker_boost: true,
          },
        }),
      },
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new TtsProviderError(
        `ElevenLabs HTTP ${res.status}: ${errBody.slice(0, 220)}`,
        res.status,
      );
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 512) {
      throw new TtsProviderError('ElevenLabs returned empty MP3 audio payload.');
    }
    fs.writeFileSync(params.outPath, buf);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Pure-Node.js Free Edge-TTS synthesis via `msedge-tts` (zero Python dependency).
 */
async function synthesizeWithNodeEdgeTts(params: {
  cleanText: string;
  voiceName: string;
  outPath: string;
}): Promise<void> {
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 12_000,
    synthesisTimeoutMs: 35_000,
  });
  try {
    await tts.setMetadata(params.voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(params.cleanText);
    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      audioStream.on('data', (chunk: Buffer | Uint8Array) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      audioStream.on('error', reject);
      audioStream.on('end', () => resolve());
    });
    const combined = Buffer.concat(chunks);
    if (combined.length < 512) {
      throw new TtsProviderError(`Edge-TTS (${params.voiceName}) returned empty audio stream.`);
    }
    fs.writeFileSync(params.outPath, combined);
  } finally {
    try {
      tts.close();
    } catch {
      // ignore socket already closed
    }
  }
}

function summarizeFailureReason(err: unknown): string {
  const status = err instanceof TtsProviderError ? err.status : undefined;
  if (status === 402) return 'credits exhausted (HTTP 402)';
  if (status === 429) return 'rate/quota limit reached (HTTP 429)';
  if (status === 401) return 'unauthorized / key invalid (HTTP 401)';
  if (status === 403) return 'forbidden / access denied (HTTP 403)';
  if (status) return `HTTP ${status}`;
  return err instanceof Error ? err.message.slice(0, 90) : 'request failed';
}

export async function generateVoiceover(params: {
  scriptDraft: ScriptDraft;
  ttsProvider?: TtsProviderMode;
  explicitUserTrigger?: boolean;
}): Promise<{
  phrases: PhrasesFile;
  voiceAudioUrl: string;
  captionsSrtUrl: string;
  statusBadge: string;
  warning?: string;
}> {
  ensureDirectories();
  const appState = loadAppState();
  const settings = appState.settings;
  const isBatchMode = appState.operationMode === 'auto';
  const explicitUserTrigger = params.explicitUserTrigger === true;

  const requestedMode: TtsProviderMode =
    params.ttsProvider ||
    (isBatchMode ? settings.ttsProvider || 'auto' : settings.ttsProvider || 'edge_tts');

  const rawMp3Path = path.join(WORK_DIR, 'voice_raw.mp3');
  const finalWavPath = path.join(WORK_DIR, 'voice.wav');
  const srtPath = path.join(WORK_DIR, 'captions.srt');
  const phrasesPath = path.join(WORK_DIR, 'phrases.json');

  // STRICT CREDIT-PROTECTION LOCK:
  // If NOT in Batch Automation AND NOT an explicit user button click in Stage 3,
  // NEVER call any paid Cartesia or ElevenLabs API. Reuse existing work/voice.wav if present,
  // otherwise synthesize free Edge-TTS (en-US-EmmaMultilingualNeural).
  if (!isBatchMode && !explicitUserTrigger) {
    if (fs.existsSync(finalWavPath) && fs.existsSync(phrasesPath)) {
      try {
        const cachedPhrases = JSON.parse(fs.readFileSync(phrasesPath, 'utf8')) as PhrasesFile;
        return {
          phrases: cachedPhrases,
          voiceAudioUrl: `/api/work/voice.wav?t=${Date.now()}`,
          captionsSrtUrl: `/api/work/captions.srt?t=${Date.now()}`,
          statusBadge:
            cachedPhrases.ttsStatusBadge ||
            `Reused local work/voice.wav (Credit Lock Active) • ${cachedPhrases.voiceName}`,
        };
      } catch {
        // fall through to free edge_tts below
      }
    }
  }

  const mode: TtsProviderMode =
    !isBatchMode && !explicitUserTrigger ? 'edge_tts' : requestedMode;

  const gender = resolveEffectiveVoiceGender();
  const cleanText = stripEmotionTags(params.scriptDraft.scriptWithEmotionTags);

  const cartesiaPrimaryKey = process.env['CARTESIA_API_KEY']?.trim() || '';
  const cartesiaBackupKey = process.env['CARTESIA_API_KEY_2']?.trim() || '';
  const elevenApiKey = process.env['ELEVENLABS_API_KEY']?.trim() || '';

  const elevenVoiceId =
    gender === 'female'
      ? settings.elevenLabsFemaleVoiceId || ''
      : settings.elevenLabsMaleVoiceId || 'omLr0bN17lYIC1JWLSYV';

  const configuredEdgeVoice =
    gender === 'female' ? settings.edgeTtsFemaleVoice : settings.edgeTtsMaleVoice;
  const edgeVoice =
    configuredEdgeVoice && !/^en-IN-|^hi-IN-/i.test(configuredEdgeVoice)
      ? configuredEdgeVoice
      : DEFAULT_EDGE_TTS_VOICE_ID;

  const chain: Array<'cartesia_primary' | 'cartesia_backup' | 'elevenlabs' | 'edge_tts'> =
    mode === 'auto'
      ? ['cartesia_primary', 'cartesia_backup', 'elevenlabs', 'edge_tts']
      : [mode];

  let providerUsed = '';
  let voiceNameUsed = '';
  let statusBadge = '';
  let warning: string | undefined;
  const failTrail: Array<{ label: string; reason: string; skippedMissing?: boolean }> = [];
  let synthesized = false;

  for (const step of chain) {
    if (step === 'cartesia_primary') {
      if (!cartesiaPrimaryKey) {
        if (mode !== 'auto') {
          throw new Error(
            'CARTESIA_API_KEY is not configured in Settings > Secrets / .env.',
          );
        }
        failTrail.push({
          label: 'Cartesia Key 1',
          reason: 'not configured',
          skippedMissing: true,
        });
        continue;
      }
      try {
        const res = await synthesizeWithCartesia({
          apiKey: cartesiaPrimaryKey,
          keyLabel: 'Primary Key',
          cleanText,
          outPath: rawMp3Path,
          explicitUserTrigger: explicitUserTrigger || isBatchMode,
        });
        providerUsed = `cartesia_primary:${res.modelUsed}`;
        voiceNameUsed = res.voiceName;
        statusBadge = `Synthesized via Cartesia (Primary Key) • ${res.voiceName}`;
        synthesized = true;
        break;
      } catch (err) {
        const reason = summarizeFailureReason(err);
        if (mode !== 'auto') {
          throw new Error(`Cartesia (Primary Key) failed: ${err instanceof Error ? err.message : reason}`);
        }
        failTrail.push({ label: 'Cartesia Key 1', reason });
      }
    } else if (step === 'cartesia_backup') {
      if (!cartesiaBackupKey) {
        if (mode !== 'auto') {
          throw new Error(
            'CARTESIA_API_KEY_2 is not configured in Settings > Secrets / .env.',
          );
        }
        failTrail.push({
          label: 'Cartesia Key 2',
          reason: 'not configured',
          skippedMissing: true,
        });
        continue;
      }
      try {
        const res = await synthesizeWithCartesia({
          apiKey: cartesiaBackupKey,
          keyLabel: 'Backup Key',
          cleanText,
          outPath: rawMp3Path,
          explicitUserTrigger: explicitUserTrigger || isBatchMode,
        });
        providerUsed = `cartesia_backup:${res.modelUsed}`;
        voiceNameUsed = res.voiceName;
        const primaryFail = failTrail.find((f) => f.label === 'Cartesia Key 1');
        if (primaryFail && !primaryFail.skippedMissing) {
          statusBadge = `Cartesia Key 1 limit/error (${primaryFail.reason}) → Switched to Cartesia (Backup Key) • ${res.voiceName}`;
          warning = statusBadge;
        } else {
          statusBadge = `Synthesized via Cartesia (Backup Key) • ${res.voiceName}`;
        }
        synthesized = true;
        break;
      } catch (err) {
        const reason = summarizeFailureReason(err);
        if (mode !== 'auto') {
          throw new Error(`Cartesia (Backup Key) failed: ${err instanceof Error ? err.message : reason}`);
        }
        failTrail.push({ label: 'Cartesia Key 2', reason });
      }
    } else if (step === 'elevenlabs') {
      if (!elevenApiKey || !elevenVoiceId) {
        if (mode !== 'auto') {
          throw new Error(
            !elevenApiKey
              ? 'ELEVENLABS_API_KEY is not configured in Settings > Secrets / .env.'
              : `ElevenLabs ${gender} voice ID is not configured in Tab 6 Settings.`,
          );
        }
        failTrail.push({
          label: 'ElevenLabs',
          reason: !elevenApiKey ? 'not configured' : 'voice ID missing',
          skippedMissing: true,
        });
        continue;
      }
      try {
        await synthesizeWithElevenLabs({
          text: params.scriptDraft.scriptWithEmotionTags,
          voiceId: elevenVoiceId,
          modelId: settings.elevenLabsModelId || 'eleven_v3',
          outPath: rawMp3Path,
          explicitUserTrigger: explicitUserTrigger || isBatchMode,
        });
        providerUsed = `elevenlabs:${settings.elevenLabsModelId || 'eleven_v3'}`;
        voiceNameUsed = elevenVoiceId;
        const activeFails = failTrail.filter((f) => !f.skippedMissing);
        if (activeFails.length > 0) {
          const prev = activeFails.map((f) => `${f.label} (${f.reason})`).join(' & ');
          statusBadge = `${prev} → Switched to ElevenLabs (${settings.elevenLabsModelId || 'eleven_v3'})`;
          warning = statusBadge;
        } else {
          statusBadge = `Synthesized via ElevenLabs • ${settings.elevenLabsModelId || 'eleven_v3'}`;
        }
        synthesized = true;
        break;
      } catch (err) {
        const reason = summarizeFailureReason(err);
        if (mode !== 'auto') {
          throw new Error(`ElevenLabs failed: ${err instanceof Error ? err.message : reason}`);
        }
        failTrail.push({ label: 'ElevenLabs', reason });
      }
    } else if (step === 'edge_tts') {
      const fallbackCandidates = Array.from(
        new Set([
          edgeVoice,
          DEFAULT_EDGE_TTS_VOICE_ID,
          ...EDGE_TTS_FALLBACKS.female.map((v) => v.voiceId),
          ...EDGE_TTS_FALLBACKS.male.map((v) => v.voiceId),
        ]),
      );
      let lastEdgeErr: unknown;
      for (const candidateVoice of fallbackCandidates) {
        try {
          await synthesizeWithNodeEdgeTts({
            cleanText,
            voiceName: candidateVoice,
            outPath: rawMp3Path,
          });
          providerUsed = 'edge-tts';
          voiceNameUsed =
            candidateVoice === DEFAULT_EDGE_TTS_VOICE_ID
              ? `${DEFAULT_EDGE_TTS_VOICE_LABEL} (${candidateVoice})`
              : candidateVoice;
          const activeFails = failTrail.filter((f) => !f.skippedMissing);
          if (activeFails.length > 0) {
            const prev = activeFails.map((f) => `${f.label} (${f.reason})`).join(' → ');
            statusBadge = `${prev} → Switched to Edge-TTS (Free) • ${voiceNameUsed}`;
            warning = statusBadge;
          } else {
            statusBadge = `Synthesized via Edge-TTS (Free) • ${voiceNameUsed}`;
          }
          synthesized = true;
          break;
        } catch (err) {
          lastEdgeErr = err;
        }
      }
      if (!synthesized) {
        const reason = summarizeFailureReason(lastEdgeErr);
        failTrail.push({ label: 'Edge-TTS (Free)', reason });
      }
    }
  }

  if (!synthesized) {
    const details = failTrail.map((f) => `${f.label}: ${f.reason}`).join('; ');
    throw new Error(
      `All configured TTS providers failed (${details}). Configure CARTESIA_API_KEY / CARTESIA_API_KEY_2 / ELEVENLABS_API_KEY in Settings > Secrets, or drop in a manual MP3/WAV voiceover in Stage 3.`,
    );
  }

  const fittedDuration = await convertAndFitVoiceWav(rawMp3Path, finalWavPath);
  const { phrasesFile, srtContent } = buildPhrasesAndSrt({
    scriptWithEmotionTags: params.scriptDraft.scriptWithEmotionTags,
    durationSec: fittedDuration,
    fps: 30,
    voiceProvider: providerUsed,
    voiceGender: gender,
    voiceName: voiceNameUsed,
    audioFile: 'work/voice.wav',
    ttsStatusBadge: statusBadge,
  });

  writeJsonAtomic(phrasesPath, phrasesFile);
  fs.writeFileSync(srtPath, srtContent, 'utf8');

  return {
    phrases: phrasesFile,
    voiceAudioUrl: `/api/work/voice.wav?t=${Date.now()}`,
    captionsSrtUrl: `/api/work/captions.srt?t=${Date.now()}`,
    statusBadge,
    warning,
  };
}

export async function ingestManualVoiceover(params: {
  uploadedFilePath: string;
  scriptDraft: ScriptDraft;
  originalName: string;
}): Promise<{
  phrases: PhrasesFile;
  voiceAudioUrl: string;
  captionsSrtUrl: string;
  statusBadge: string;
}> {
  ensureDirectories();
  const gender = resolveEffectiveVoiceGender();
  const finalWavPath = path.join(WORK_DIR, 'voice.wav');
  const srtPath = path.join(WORK_DIR, 'captions.srt');
  const phrasesPath = path.join(WORK_DIR, 'phrases.json');

  const fittedDuration = await convertAndFitVoiceWav(params.uploadedFilePath, finalWavPath);
  const statusBadge = `Manual Drop-In Audio • ${params.originalName}`;
  const { phrasesFile, srtContent } = buildPhrasesAndSrt({
    scriptWithEmotionTags: params.scriptDraft.scriptWithEmotionTags,
    durationSec: fittedDuration,
    fps: 30,
    voiceProvider: 'manual_drop_in',
    voiceGender: gender,
    voiceName: params.originalName,
    audioFile: 'work/voice.wav',
    ttsStatusBadge: statusBadge,
  });

  writeJsonAtomic(phrasesPath, phrasesFile);
  fs.writeFileSync(srtPath, srtContent, 'utf8');

  return {
    phrases: phrasesFile,
    voiceAudioUrl: `/api/work/voice.wav?t=${Date.now()}`,
    captionsSrtUrl: `/api/work/captions.srt?t=${Date.now()}`,
    statusBadge,
  };
}
