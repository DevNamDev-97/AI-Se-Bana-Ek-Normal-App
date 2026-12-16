import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AppState,
  BatchSession,
  CurrentProjectState,
  LearningMemory,
  OptimalSchedulePlan,
  SampleStyleBlueprint,
  SfxAssetEntry,
  StudioSettings,
} from '../../shared/schemas.ts';

export const ROOT_DIR = process.cwd();
export const DATA_DIR = path.resolve(ROOT_DIR, 'data');
export const WORK_DIR = path.resolve(ROOT_DIR, 'work');
export const SCENES_DIR = path.resolve(WORK_DIR, 'scenes');
export const ASSETS_DIR = path.resolve(ROOT_DIR, 'assets');
export const SFX_DIR = path.resolve(ASSETS_DIR, 'sfx');
export const BGM_STEMS_DIR = path.resolve(ASSETS_DIR, 'bgm_stems');
export const STYLE_BLUEPRINTS_DIR = path.resolve(DATA_DIR, 'style_blueprints');
export const BATCHES_DIR = path.resolve(DATA_DIR, 'batches');
export const SAMPLES_DIR = path.resolve(DATA_DIR, 'samples');

export function ensureDirectories(): void {
  const dirs = [
    DATA_DIR,
    WORK_DIR,
    SCENES_DIR,
    ASSETS_DIR,
    SFX_DIR,
    BGM_STEMS_DIR,
    STYLE_BLUEPRINTS_DIR,
    BATCHES_DIR,
    SAMPLES_DIR,
  ];
  for (const d of dirs) {
    if (!fs.existsSync(d)) {
      fs.mkdirSync(d, { recursive: true });
    }
  }
}

export function safeResolveInDir(baseDir: string, ...segments: string[]): string {
  const normalizedBase = path.resolve(baseDir);
  const resolved = path.resolve(normalizedBase, ...segments);
  if (resolved !== normalizedBase && !resolved.startsWith(normalizedBase + path.sep)) {
    throw new Error(`Path escapes allowed directory: ${segments.join('/')}`);
  }
  return resolved;
}

export function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJsonAtomic(filePath: string, data: unknown): void {
  ensureDirectories();
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function createEmptyProject(): CurrentProjectState {
  const projectId = `short_${Date.now().toString(36)}`;
  return {
    projectId,
    createdAt: new Date().toISOString(),
    currentStage: 1,
    stageStatus: {
      1: 'idle',
      2: 'idle',
      3: 'idle',
      4: 'idle',
      5: 'idle',
      6: 'idle',
    },
    candidates: [],
    selectedCandidate: null,
    scriptDraft: null,
    phrases: null,
    shotPlan: null,
  };
}

const DEPRECATED_GEMINI_MODEL_RE = /^gemini-(?:4-hydrogen|2\.5-flash-lite)$/i;
const DEPRECATED_GROQ_MODEL_RE = /^llama-3\.(?:3-70b-versatile|1-8b-instant)$/i;

export function migrateDeprecatedModelName(model: string): string {
  const trimmed = model.trim();
  if (DEPRECATED_GEMINI_MODEL_RE.test(trimmed)) return 'gemini-4-neon';
  if (DEPRECATED_GROQ_MODEL_RE.test(trimmed)) return 'openai/gpt-oss-120b';
  return trimmed;
}

const LEGACY_INDIAN_EDGE_VOICES = new Set([
  'en-IN-PrabhatNeural',
  'en-IN-NeerjaNeural',
  'hi-IN-MadhurNeural',
  'hi-IN-SwaraNeural',
]);

export const DEFAULT_EDGE_EMMA_VOICE = 'en-US-EmmaMultilingualNeural';

function migratePersistedSettings(
  settingsObj: Record<string, unknown>,
  operationMode: 'manual' | 'auto' = 'manual',
): boolean {
  let changed = false;
  for (const [key, val] of Object.entries(settingsObj)) {
    if (typeof val === 'string') {
      const migrated = migrateDeprecatedModelName(val);
      if (migrated !== val) {
        settingsObj[key] = migrated;
        changed = true;
      }
    }
  }
  // Always upgrade legacy Indian Edge-TTS defaults -> en-US-EmmaMultilingualNeural (Emma Multilingual)
  if (
    typeof settingsObj['edgeTtsMaleVoice'] !== 'string' ||
    !settingsObj['edgeTtsMaleVoice'] ||
    LEGACY_INDIAN_EDGE_VOICES.has(settingsObj['edgeTtsMaleVoice'])
  ) {
    settingsObj['edgeTtsMaleVoice'] = DEFAULT_EDGE_EMMA_VOICE;
    changed = true;
  }
  if (
    typeof settingsObj['edgeTtsFemaleVoice'] !== 'string' ||
    !settingsObj['edgeTtsFemaleVoice'] ||
    LEGACY_INDIAN_EDGE_VOICES.has(settingsObj['edgeTtsFemaleVoice'])
  ) {
    settingsObj['edgeTtsFemaleVoice'] = DEFAULT_EDGE_EMMA_VOICE;
    changed = true;
  }
  // Strict Manual-Mode Credit Lock: NEVER auto-migrate Manual Mode to paid Cartesia/ElevenLabs.
  // Unless the user explicitly locked a paid provider in Stage 3, Manual Mode defaults to free edge_tts.
  if (
    operationMode === 'manual' &&
    settingsObj['ttsProvider'] !== 'edge_tts' &&
    settingsObj['ttsProviderLockedByUser'] !== true
  ) {
    settingsObj['ttsProvider'] = 'edge_tts';
    settingsObj['ttsProviderLockedByUser'] = false;
    changed = true;
  }
  return changed;
}

export function getDefaultSettings(): StudioSettings {
  return {
    omnirouteBaseUrl: process.env['OMNIROUTE_BASE_URL'] || 'http://127.0.0.1:3002/v1',
    omnirouteModel: migrateDeprecatedModelName(process.env['OMNIROUTE_MODEL'] || 'auto'),
    routingMode: 'gemini_first',
    ttsProvider: 'edge_tts',
    ttsProviderLockedByUser: false,
    voiceGender: 'female',
    elevenLabsMaleVoiceId: process.env['ELEVENLABS_MALE_VOICE_ID'] || 'omLr0bN17lYIC1JWLSYV',
    elevenLabsFemaleVoiceId: process.env['ELEVENLABS_FEMALE_VOICE_ID'] || '',
    elevenLabsModelId:
      (process.env['ELEVENLABS_MODEL_ID'] as StudioSettings['elevenLabsModelId']) || 'eleven_v3',
    edgeTtsMaleVoice: DEFAULT_EDGE_EMMA_VOICE,
    edgeTtsFemaleVoice: DEFAULT_EDGE_EMMA_VOICE,
    batchSize: 7,
    resolution: '2k_1440x2560',
    renderFps: 30,
    keepRawFrames: false,
    dynamicBgmEnabled: true,
    sfxEnabled: true,
    bgmVolumeDb: -17,
    sfxVolumeDb: -7,
    duckingThreshold: 0.04,
    duckingRatio: 5,
    timezone: process.env['DEFAULT_TIMEZONE'] || 'Asia/Kolkata',
    defaultCategoryId: '27',
    defaultLanguage: 'en',
    defaultHashtags: ['#Shorts', '#WhatIf', '#Animation', '#Facts', '#Curiosity'],
    activeStyleBlueprintId: null,
  };
}

const APP_STATE_PATH = path.resolve(DATA_DIR, 'app_state.json');
const LEARNING_MEMORY_PATH = path.resolve(DATA_DIR, 'learning_memory.json');
const TOPIC_HISTORY_PATH = path.resolve(DATA_DIR, 'topic_history.json');
const OPTIMAL_SCHEDULE_PATH = path.resolve(DATA_DIR, 'optimal_schedule.json');
const SFX_INDEX_PATH = path.resolve(DATA_DIR, 'sfx_index.json');
export const OAUTH_TOKENS_PATH = path.resolve(DATA_DIR, 'oauth_tokens.json');

let bootInitialized = false;

export function loadAppState(): AppState {
  ensureDirectories();
  const defaults: AppState = {
    operationMode: 'manual',
    batchSize: 1,
    pipelineState: 'IDLE',
    verification: { active: false },
    settings: getDefaultSettings(),
    currentProject: createEmptyProject(),
    activeBatchId: null,
    lastUpdatedAt: new Date().toISOString(),
  };

  const loaded = readJsonFile<Partial<AppState>>(APP_STATE_PATH, {});
  const effectiveMode: 'manual' | 'auto' = !bootInitialized
    ? 'manual'
    : (loaded.operationMode || 'manual');
  const mergedSettings = { ...defaults.settings, ...(loaded.settings || {}) };
  const migratedModels = migratePersistedSettings(
    mergedSettings as unknown as Record<string, unknown>,
    effectiveMode,
  );

  const merged: AppState = {
    ...defaults,
    ...loaded,
    settings: mergedSettings,
    currentProject: loaded.currentProject || defaults.currentProject,
    verification: loaded.verification || { active: false },
  };

  // Strict requirement: ALWAYS default to manual mode (batchSize = 1) on startup
  // and force free edge_tts unless the user explicitly locked another provider.
  if (!bootInitialized) {
    bootInitialized = true;
    merged.operationMode = 'manual';
    merged.batchSize = 1;
    if (merged.settings.ttsProviderLockedByUser !== true) {
      merged.settings.ttsProvider = 'edge_tts';
    }
    if (merged.pipelineState === 'RUNNING') {
      merged.pipelineState = 'PAUSED';
    }
    writeJsonAtomic(APP_STATE_PATH, merged);
  } else if (migratedModels) {
    writeJsonAtomic(APP_STATE_PATH, merged);
  }
  return merged;
}

export function saveAppState(state: AppState): AppState {
  state.lastUpdatedAt = new Date().toISOString();
  writeJsonAtomic(APP_STATE_PATH, state);
  return state;
}

export function updateAppState(mutator: (state: AppState) => void): AppState {
  const state = loadAppState();
  mutator(state);
  return saveAppState(state);
}

export function loadLearningMemory(): LearningMemory {
  ensureDirectories();
  return readJsonFile<LearningMemory>(LEARNING_MEMORY_PATH, {
    updatedAt: new Date().toISOString(),
    ledger: [],
    hookLessons: [],
    pacingTransitionAndBgmLessons: [],
    nextVideoCorrections: [],
    minedViewerQuestions: [],
    evolutionLog: [],
  });
}

export function saveLearningMemory(memory: LearningMemory): LearningMemory {
  memory.updatedAt = new Date().toISOString();
  writeJsonAtomic(LEARNING_MEMORY_PATH, memory);
  return memory;
}

export interface TopicHistoryEntry {
  topic: string;
  normalizedTopic: string;
  createdAt: string;
  youtubeVideoId?: string;
  projectId?: string;
}

export function loadTopicHistory(): TopicHistoryEntry[] {
  ensureDirectories();
  return readJsonFile<TopicHistoryEntry[]>(TOPIC_HISTORY_PATH, []);
}

export function appendTopicHistory(entry: Omit<TopicHistoryEntry, 'normalizedTopic'>): void {
  const list = loadTopicHistory();
  const normalizedTopic = entry.topic
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!list.some((item) => item.normalizedTopic === normalizedTopic)) {
    list.push({ ...entry, normalizedTopic });
    writeJsonAtomic(TOPIC_HISTORY_PATH, list);
  }
}

export function isTopicDuplicate(topic: string, extraExcluded: string[] = []): boolean {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const target = norm(topic);
  const targetTokens = new Set(target.split(' ').filter((w) => w.length > 3));
  const allExisting = [
    ...loadTopicHistory().map((h) => h.normalizedTopic),
    ...extraExcluded.map(norm),
  ];

  for (const existing of allExisting) {
    if (!existing) continue;
    if (existing === target) return true;
    const existingTokens = new Set(existing.split(' ').filter((w) => w.length > 3));
    if (targetTokens.size >= 3 && existingTokens.size >= 3) {
      let overlap = 0;
      for (const tok of targetTokens) {
        if (existingTokens.has(tok)) overlap++;
      }
      const jaccard = overlap / Math.max(1, targetTokens.size + existingTokens.size - overlap);
      if (jaccard >= 0.65) return true;
    }
  }
  return false;
}

export function loadOptimalSchedule(): OptimalSchedulePlan | null {
  ensureDirectories();
  return readJsonFile<OptimalSchedulePlan | null>(OPTIMAL_SCHEDULE_PATH, null);
}

export function saveOptimalSchedule(plan: OptimalSchedulePlan): OptimalSchedulePlan {
  plan.updatedAt = new Date().toISOString();
  writeJsonAtomic(OPTIMAL_SCHEDULE_PATH, plan);
  return plan;
}

export function listStyleBlueprints(): SampleStyleBlueprint[] {
  ensureDirectories();
  const files = fs.readdirSync(STYLE_BLUEPRINTS_DIR).filter((f) => f.endsWith('.json'));
  return files
    .map((f) => readJsonFile<SampleStyleBlueprint | null>(path.join(STYLE_BLUEPRINTS_DIR, f), null))
    .filter((b): b is SampleStyleBlueprint => Boolean(b))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function saveStyleBlueprint(bp: SampleStyleBlueprint): SampleStyleBlueprint {
  const safeId = bp.id.replace(/[^a-zA-Z0-9_-]/g, '');
  const filePath = safeResolveInDir(STYLE_BLUEPRINTS_DIR, `${safeId}.json`);
  writeJsonAtomic(filePath, bp);
  return bp;
}

export function getStyleBlueprint(id: string | null | undefined): SampleStyleBlueprint | null {
  if (!id) return null;
  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) return null;
  const filePath = safeResolveInDir(STYLE_BLUEPRINTS_DIR, `${safeId}.json`);
  return readJsonFile<SampleStyleBlueprint | null>(filePath, null);
}

export function saveBatchSession(batch: BatchSession): BatchSession {
  const safeId = batch.batchId.replace(/[^a-zA-Z0-9_-]/g, '');
  const filePath = safeResolveInDir(BATCHES_DIR, `${safeId}.json`);
  batch.updatedAt = new Date().toISOString();
  writeJsonAtomic(filePath, batch);
  return batch;
}

export function loadBatchSession(batchId: string | null | undefined): BatchSession | null {
  if (!batchId) return null;
  const safeId = batchId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) return null;
  const filePath = safeResolveInDir(BATCHES_DIR, `${safeId}.json`);
  return readJsonFile<BatchSession | null>(filePath, null);
}

export function listBatchSessions(): BatchSession[] {
  ensureDirectories();
  const files = fs.readdirSync(BATCHES_DIR).filter((f) => f.endsWith('.json'));
  return files
    .map((f) => readJsonFile<BatchSession | null>(path.join(BATCHES_DIR, f), null))
    .filter((b): b is BatchSession => Boolean(b))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export function saveSfxIndex(entries: SfxAssetEntry[]): void {
  writeJsonAtomic(SFX_INDEX_PATH, {
    updatedAt: new Date().toISOString(),
    entries,
  });
}

export function loadSfxIndex(): SfxAssetEntry[] {
  const data = readJsonFile<{ entries?: SfxAssetEntry[] }>(SFX_INDEX_PATH, {});
  return data.entries || [];
}
