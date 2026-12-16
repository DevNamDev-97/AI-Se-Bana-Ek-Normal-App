import type {
  AppState,
  BatchSession,
  LearningMemory,
  OptimalSchedulePlan,
  SampleStyleBlueprint,
  SfxAssetEntry,
} from '../../shared/schemas.ts';

export interface LlmProviderStatus {
  id: 'omniroute' | 'openrouter' | 'gemini' | 'groq';
  name: string;
  tier: 1 | 2;
  configured: boolean;
  status: 'CONNECTED' | 'OFFLINE' | 'CONFIGURED' | 'NOT_CONFIGURED';
  model: string;
  endpoint?: string;
  latencyMs?: number;
  lastError?: string;
}

export interface StudioBootstrap {
  state: AppState;
  llmStatus: {
    routingMode: string;
    providers: LlmProviderStatus[];
  };
  ytStatus: {
    credentialsConfigured: boolean;
    connected: boolean;
    redirectUri: string;
    scopes: string[];
    channel: {
      id: string;
      title: string;
      customUrl: string;
      subscriberCount: number;
      videoCount: number;
      connectedAt: string;
    } | null;
  };
  envDiag: {
    ffmpegAvailable: boolean;
    ffprobeAvailable: boolean;
    chromiumPath: string | null;
    edgeTtsAvailable: boolean;
  };
  ttsAvailability: {
    cartesiaPrimaryConfigured: boolean;
    cartesiaBackupConfigured: boolean;
    elevenLabsConfigured: boolean;
    edgeTtsAvailable: boolean;
    cartesiaModel: string;
    cartesiaVoiceIdConfigured: boolean;
  };
  imageGenStatus?: {
    hfEnvConfigured: boolean;
    hfSavedConfigured: boolean;
    hfReady: boolean;
  };
  memory: LearningMemory;
  optimalSchedule: OptimalSchedulePlan | null;
  styleBlueprints: SampleStyleBlueprint[];
  availableSamples: Array<{
    id: string;
    filename: string;
    relativeUrl: string;
    absolutePath: string;
    sizeBytes: number;
  }>;
  sfxLibrary: SfxAssetEntry[];
  activeBatch: BatchSession | null;
  batches: BatchSession[];
  topicHistoryCount: number;
  renderProgress: { active: boolean; pct: number; message: string };
  batchRunning: boolean;
}

export async function apiJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      ...(options?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(options?.headers || {}),
    },
    ...options,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}
