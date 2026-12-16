import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  BGM_MOODS,
  GEMINI_MODEL_CHAIN,
  GROQ_MODEL_CHAIN,
  PROCEDURAL_SFX_NAMES,
  TRANSITION_TYPES,
  resolveNonOverlappingShotLayout,
  type BgmMood,
  type PhrasesFile,
  type ShotPlan,
  type TransitionType,
} from '../../shared/schemas.ts';
import { isVerificationChallengeError, triggerVerificationFreeze } from './captchaGuard.ts';
import { loadAppState, loadSfxIndex, migrateDeprecatedModelName } from './stateStore.ts';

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

export interface LlmCallOptions<T> {
  taskName: string;
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T>;
  preprocess?: (raw: unknown) => unknown;
  imagesBase64?: Array<{ mimeType: string; data: string }>;
  requireVision?: boolean;
}

export interface LlmCallResult<T> {
  data: T;
  providerUsed: string;
  modelUsed: string;
  attempts: number;
}

let roundRobinCursor = 0;

function isValidLocalOmnirouteUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    // OmniRoute is explicitly a local proxy bridge; block cloud metadata and external untrusted hosts
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '0.0.0.0';
  } catch {
    return false;
  }
}

export function sanitizeOmnirouteUrl(rawUrl: string): string {
  const trimmed = (rawUrl || 'http://127.0.0.1:3002/v1').trim().replace(/\/+$/, '');
  if (!isValidLocalOmnirouteUrl(trimmed)) {
    throw new Error(
      'OmniRoute Base URL must point to a local loopback address (http://127.0.0.1:<port>/v1 or http://localhost:<port>/v1).',
    );
  }
  const parsed = new URL(trimmed);
  if (parsed.hostname === '0.0.0.0') {
    parsed.hostname = '127.0.0.1';
  }
  return parsed.toString().replace(/\/+$/, '');
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function extractAndRepairJson(rawText: string): unknown {
  let cleaned = rawText.trim();
  // Strip markdown code fences if present
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  // Attempt direct parse first
  try {
    return JSON.parse(cleaned);
  } catch {
    // Extract outermost JSON object or array
    const firstBrace = cleaned.indexOf('{');
    const firstBracket = cleaned.indexOf('[');
    let start = -1;
    let end = -1;
    if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
      start = firstBrace;
      end = cleaned.lastIndexOf('}');
    } else if (firstBracket !== -1) {
      start = firstBracket;
      end = cleaned.lastIndexOf(']');
    }
    if (start !== -1 && end > start) {
      let candidate = cleaned.slice(start, end + 1);
      // Repair common LLM JSON glitches: trailing commas before } or ]
      candidate = candidate.replace(/,\s*([}\]])/g, '$1');
      // Replace raw unescaped control chars inside strings
      candidate = candidate.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
      return JSON.parse(candidate);
    }
    throw new Error(`Response did not contain parseable JSON. Snippet: ${cleaned.slice(0, 180)}`);
  }
}

async function callOpenAICompatible(params: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  imagesBase64?: Array<{ mimeType: string; data: string }>;
  extraHeaders?: Record<string, string>;
  timeoutMs?: number;
  omitResponseFormat?: boolean;
}): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 30_000);
  try {
    const userContent =
      params.imagesBase64 && params.imagesBase64.length > 0
        ? [
            { type: 'text', text: params.userPrompt },
            ...params.imagesBase64.map((img) => ({
              type: 'image_url',
              image_url: { url: `data:${img.mimeType};base64,${img.data}` },
            })),
          ]
        : params.userPrompt;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(params.extraHeaders || {}),
    };
    if (params.apiKey) {
      headers['Authorization'] = `Bearer ${params.apiKey}`;
    }

    const sysPrompt = /json/i.test(params.systemPrompt)
      ? params.systemPrompt
      : `${params.systemPrompt}\nRespond ONLY with valid JSON.`;

    const payload: Record<string, unknown> = {
      model: params.model,
      temperature: 0.7,
      messages: [
        { role: 'system', content: sysPrompt },
        { role: 'user', content: userContent },
      ],
    };
    if (!params.omitResponseFormat) {
      payload['response_format'] = { type: 'json_object' };
    }

    const res = await fetch(`${params.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      // Some free OpenRouter/Groq models reject response_format: json_object with HTTP 400 — retry cleanly without it
      if (
        res.status === 400 &&
        !params.omitResponseFormat &&
        /response_format|json_validate_failed|json_object|unsupported/i.test(errText)
      ) {
        return callOpenAICompatible({ ...params, omitResponseFormat: true });
      }
      const err = new Error(`HTTP ${res.status}: ${errText.slice(0, 300)}`) as Error & {
        status?: number;
      };
      err.status = res.status;
      throw err;
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('Empty completion content returned from OpenAI-compatible provider.');
    }
    return content;
  } finally {
    clearTimeout(timer);
  }
}

function getEffectiveGroqModels(): string[] {
  const rawEnv = process.env['GROQ_MODEL']?.trim();
  const migratedEnv = rawEnv ? migrateDeprecatedModelName(rawEnv) : '';
  return Array.from(
    new Set([
      ...(migratedEnv && !(GROQ_MODEL_CHAIN as readonly string[]).includes(migratedEnv)
        ? [migratedEnv]
        : []),
      ...GROQ_MODEL_CHAIN,
    ]),
  );
}

async function callGroqWithFallback(params: {
  systemPrompt: string;
  userPrompt: string;
  timeoutMs?: number;
}): Promise<{ text: string; model: string }> {
  const apiKey = process.env['GROQ_API_KEY'];
  if (!apiKey) {
    throw new Error('GROQ_API_KEY is not configured in environment secrets.');
  }

  const models = getEffectiveGroqModels();
  const modelErrors: string[] = [];

  for (const model of models) {
    try {
      const text = await callOpenAICompatible({
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKey,
        model,
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        timeoutMs: params.timeoutMs ?? 30_000,
      });
      return { text, model };
    } catch (err) {
      if (isVerificationChallengeError(err)) throw err;
      const status = (err as { status?: number })?.status;
      const msg = err instanceof Error ? err.message : String(err);
      modelErrors.push(`${model}: ${msg}`);
      // Do not retry other Groq models on invalid API key auth error
      if (status === 401 || /invalid_api_key|HTTP 401/i.test(msg)) {
        throw err;
      }
    }
  }

  throw new Error(`Groq fallback chain failed (${modelErrors.join(' | ')})`);
}

async function callGeminiInteractions(params: {
  systemPrompt: string;
  userPrompt: string;
  imagesBase64?: Array<{ mimeType: string; data: string }>;
  timeoutMs?: number;
}): Promise<{ text: string; model: string }> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }

  // Exact direct Gemini fallback chain:
  // 1. gemini-4-neon -> 2. gemini-3.5-flash-lite -> 3. gemini-2.5-flash
  const rawEnv = process.env['GEMINI_MODEL']?.trim();
  const migratedEnv = rawEnv ? migrateDeprecatedModelName(rawEnv) : '';
  const candidateModels: string[] = Array.from(
    new Set([
      ...GEMINI_MODEL_CHAIN,
      ...(migratedEnv && !(GEMINI_MODEL_CHAIN as readonly string[]).includes(migratedEnv)
        ? [migratedEnv]
        : []),
    ]),
  );

  const timeoutMs = params.timeoutMs ?? 90_000;
  const modelErrors: string[] = [];
  const transient503Models: string[] = [];

  const attemptModel = async (model: string): Promise<{ text: string; model: string } | null> => {
    const runModel = async (includeResponseFormat: boolean) => {
      const input =
        params.imagesBase64 && params.imagesBase64.length > 0
          ? [
              ...params.imagesBase64.map((img) => ({
                type: 'image' as const,
                mime_type: img.mimeType,
                data: img.data,
              })),
              { type: 'text' as const, text: params.userPrompt },
            ]
          : params.userPrompt;

      let timer: ReturnType<typeof setTimeout> | undefined;
      const interaction = await Promise.race([
        ai.interactions.create(
          {
            model,
            input,
            system_instruction: `${params.systemPrompt}\n\nRespond ONLY with valid JSON. No markdown fences.`,
            ...(includeResponseFormat
              ? {
                  response_format: {
                    type: 'text',
                    mime_type: 'application/json',
                  },
                }
              : {}),
            store: false,
          },
          {
            // Never stall 30s+ inside SDK retries on 404/429/503 — fail over immediately to the next Gemini model
            maxRetries: 0,
            timeout: timeoutMs,
          },
        ),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`Gemini (${model}) timed out after ${timeoutMs}ms`)),
            timeoutMs,
          );
        }),
      ]).finally(() => {
        if (timer) clearTimeout(timer);
      });

      const text = interaction.output_text?.trim();
      if (!text) {
        throw new Error(`Gemini (${model}) returned empty output_text.`);
      }
      return text;
    };

    try {
      const text = await runModel(true);
      return { text, model };
    } catch (err) {
      if (isVerificationChallengeError(err)) throw err;
      const status =
        (err as { status?: number; statusCode?: number; code?: number })?.status ??
        (err as { statusCode?: number })?.statusCode ??
        (err as { code?: number })?.code;
      const msg = err instanceof Error ? err.message : String(err);

      // If a specific Gemini model rejects response_format with 400, retry the same model once without it
      if (
        (status === 400 || /\b400\b/.test(msg)) &&
        /response_format|mime_type|invalid_argument/i.test(msg)
      ) {
        try {
          const text = await runModel(false);
          return { text, model };
        } catch (retryErr) {
          const retryMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
          modelErrors.push(`${model}: ${retryMsg}`);
          return null;
        }
      }

      modelErrors.push(`${model}: ${msg}`);

      if (status === 503 || /\b503\b|UNAVAILABLE|high demand/i.test(msg)) {
        transient503Models.push(model);
      }

      // Only stop early on explicit invalid API key authentication error;
      // on 404, 503, 429, 500, 502, 504, timeout, or unavailable errors immediately try the next Gemini model
      if (status === 401 || /API_KEY_INVALID|invalid api key|PERMISSION_DENIED/i.test(msg)) {
        throw err;
      }
      return null;
    }
  };

  for (const model of candidateModels) {
    const out = await attemptModel(model);
    if (out) return out;
  }

  // If the full Gemini chain was exhausted and a model hit a transient 503 spike, do one quick retry before OpenRouter/Groq
  for (const model of Array.from(new Set(transient503Models))) {
    await new Promise((r) => setTimeout(r, 1200));
    const out = await attemptModel(model);
    if (out) return out;
  }

  throw new Error(`All Gemini models failed (${modelErrors.join(' | ')})`);
}

export async function pingOmniroute(): Promise<{
  connected: boolean;
  baseUrl: string;
  latencyMs?: number;
  models?: string[];
  error?: string;
}> {
  const settings = loadAppState().settings;
  let baseUrl: string;
  try {
    baseUrl = sanitizeOmnirouteUrl(settings.omnirouteBaseUrl);
  } catch (err) {
    return {
      connected: false,
      baseUrl: settings.omnirouteBaseUrl,
      error: err instanceof Error ? err.message : 'Invalid OmniRoute URL',
    };
  }

  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const headers: Record<string, string> = {};
    if (process.env['OMNIROUTE_API_KEY']) {
      headers['Authorization'] = `Bearer ${process.env['OMNIROUTE_API_KEY']}`;
    }
    const res = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      return {
        connected: false,
        baseUrl,
        latencyMs,
        error: `HTTP ${res.status} from ${baseUrl}/models`,
      };
    }
    const json = (await res.json().catch(() => ({}))) as { data?: Array<{ id?: string }> };
    const models = (json.data || []).map((m) => m.id || '').filter(Boolean);
    return { connected: true, baseUrl, latencyMs, models };
  } catch (err) {
    return {
      connected: false,
      baseUrl,
      error: err instanceof Error ? err.message : 'Connection refused',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function getLlmBridgeStatus(): Promise<{
  routingMode: string;
  providers: LlmProviderStatus[];
}> {
  const settings = loadAppState().settings;
  const omniPing = await pingOmniroute();

  const geminiConfigured = Boolean(
    process.env['GEMINI_API_KEY'] && process.env['GEMINI_API_KEY'] !== 'MY_GEMINI_API_KEY',
  );
  const openRouterConfigured = Boolean(process.env['OPENROUTER_API_KEY']);
  const groqConfigured = Boolean(process.env['GROQ_API_KEY']);

  const providers: LlmProviderStatus[] = [
    {
      id: 'gemini',
      name: 'Google Gemini API (Direct Primary)',
      tier: 1,
      configured: geminiConfigured,
      status: geminiConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
      model: GEMINI_MODEL_CHAIN.join(' → '),
    },
    {
      id: 'openrouter',
      name: 'OpenRouter Free',
      tier: 2,
      configured: openRouterConfigured,
      status: openRouterConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
      model: process.env['OPENROUTER_MODEL'] || 'openrouter/free',
      endpoint: 'https://openrouter.ai/api/v1',
    },
    {
      id: 'groq',
      name: 'Groq Free (GPT-OSS)',
      tier: 2,
      configured: groqConfigured,
      status: groqConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
      model: getEffectiveGroqModels().join(' → '),
      endpoint: 'https://api.groq.com/openai/v1',
    },
    {
      id: 'omniroute',
      name: 'OmniRoute Local Proxy',
      tier: 2,
      configured: true,
      status: omniPing.connected ? 'CONNECTED' : 'OFFLINE',
      model: migrateDeprecatedModelName(settings.omnirouteModel || 'auto'),
      endpoint: omniPing.baseUrl,
      latencyMs: omniPing.latencyMs,
      lastError: omniPing.error,
    },
  ];

  return {
    routingMode: settings.routingMode,
    providers,
  };
}

type RouteId = 'omniroute' | 'openrouter' | 'gemini' | 'groq';

function buildRouteOrder(
  routingMode: string,
  requireVision?: boolean,
  taskName?: string,
): RouteId[] {
  const hasGemini = Boolean(
    process.env['GEMINI_API_KEY'] && process.env['GEMINI_API_KEY'] !== 'MY_GEMINI_API_KEY',
  );
  const hasOpenRouter = Boolean(process.env['OPENROUTER_API_KEY']);
  const hasGroq = Boolean(process.env['GROQ_API_KEY']);

  if (routingMode === 'omniroute_only' && taskName !== 'dynamic_storyline_director') {
    return ['omniroute'];
  }

  // Prioritize Google Gemini API directly for all LLM tasks (especially dynamic_storyline_director in Stage 4),
  // trying gemini-4-neon -> gemini-3.5-flash-lite -> gemini-2.5-flash before OpenRouter or Groq.
  const ordered: RouteId[] = [];
  if (hasGemini) {
    ordered.push('gemini');
  }

  if (requireVision) {
    if (hasOpenRouter) ordered.push('openrouter');
    if (routingMode !== 'free_round_robin') ordered.push('omniroute');
    return ordered;
  }

  const secondaryFree: RouteId[] = [];
  if (hasOpenRouter) secondaryFree.push('openrouter');
  if (hasGroq) secondaryFree.push('groq');

  if (routingMode === 'free_round_robin' && secondaryFree.length > 0) {
    const offset = roundRobinCursor++ % secondaryFree.length;
    for (let i = 0; i < secondaryFree.length; i++) {
      ordered.push(secondaryFree[(offset + i) % secondaryFree.length]);
    }
  } else {
    ordered.push(...secondaryFree);
  }

  ordered.push('omniroute');
  return ordered;
}

export async function callLlmJson<T>(options: LlmCallOptions<T>): Promise<LlmCallResult<T>> {
  const settings = loadAppState().settings;
  const routes = buildRouteOrder(settings.routingMode, options.requireVision, options.taskName);

  if (routes.length === 0) {
    throw new Error(
      'No LLM provider is configured. Configure GEMINI_API_KEY / OPENROUTER_API_KEY / GROQ_API_KEY or start local OmniRoute (http://127.0.0.1:3002/v1).',
    );
  }

  const errors: string[] = [];
  let totalAttempts = 0;
  let lastZodFeedback = '';

  for (const route of routes) {
    const maxAttemptsOnRoute = route === 'omniroute' ? 2 : 2;
    for (let attempt = 1; attempt <= maxAttemptsOnRoute; attempt++) {
      totalAttempts++;
      const promptWithRepair = lastZodFeedback
        ? `${options.userPrompt}\n\nPREVIOUS JSON FAILED SCHEMA VALIDATION. FIX THESE EXACT ERRORS AND RETURN VALID JSON ONLY:\n${lastZodFeedback}`
        : options.userPrompt;

      try {
        let rawText = '';
        let modelUsed = '';

        if (route === 'omniroute') {
          const baseUrl = sanitizeOmnirouteUrl(settings.omnirouteBaseUrl);
          modelUsed = migrateDeprecatedModelName(settings.omnirouteModel || 'auto');
          rawText = await callOpenAICompatible({
            baseUrl,
            apiKey: process.env['OMNIROUTE_API_KEY'] || undefined,
            model: modelUsed,
            systemPrompt: options.systemPrompt,
            userPrompt: promptWithRepair,
            imagesBase64: options.imagesBase64,
            timeoutMs: 35_000,
          });
        } else if (route === 'openrouter') {
          modelUsed = process.env['OPENROUTER_MODEL'] || 'openrouter/free';
          rawText = await callOpenAICompatible({
            baseUrl: 'https://openrouter.ai/api/v1',
            apiKey: process.env['OPENROUTER_API_KEY'],
            model: modelUsed,
            systemPrompt: options.systemPrompt,
            userPrompt: promptWithRepair,
            imagesBase64: options.imagesBase64,
            timeoutMs: 30_000,
            extraHeaders: {
              'HTTP-Referer': process.env['APP_URL'] || 'http://localhost:3000',
              'X-Title': 'ShortsForge 2K Studio',
            },
          });
        } else if (route === 'groq') {
          const out = await callGroqWithFallback({
            systemPrompt: options.systemPrompt,
            userPrompt: promptWithRepair,
            timeoutMs: 30_000,
          });
          rawText = out.text;
          modelUsed = out.model;
        } else if (route === 'gemini') {
          const out = await callGeminiInteractions({
            systemPrompt: options.systemPrompt,
            userPrompt: promptWithRepair,
            imagesBase64: options.imagesBase64,
          });
          rawText = out.text;
          modelUsed = out.model;
        }

        const rawParsed = extractAndRepairJson(rawText);
        const parsed = options.preprocess ? options.preprocess(rawParsed) : rawParsed;
        const validation = options.schema.safeParse(parsed);
        if (validation.success) {
          return {
            data: validation.data,
            providerUsed: route,
            modelUsed,
            attempts: totalAttempts,
          };
        }

        // Keep exact Zod error for retry / next healthy route
        lastZodFeedback = validation.error.issues
          .slice(0, 12)
          .map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`)
          .join('\n');
        errors.push(`${route} attempt ${attempt} schema error: ${lastZodFeedback}`);
      } catch (err) {
        if (isVerificationChallengeError(err)) {
          triggerVerificationFreeze({
            provider: route,
            reason: err instanceof Error ? err.message : 'External LLM verification challenge',
            interruptedStage: options.taskName,
          });
          throw err;
        }
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${route} attempt ${attempt}: ${msg}`);
        // Immediately failover to next healthy provider on connection, auth, quota, timeout, or server errors
        if (
          /ECONNREFUSED|fetch failed|429|401|402|403|404|500|502|503|504|ENOTFOUND|aborted|AbortError|timed out|RESOURCE_EXHAUSTED|quota/i.test(
            msg,
          )
        ) {
          break;
        }
      }
    }
  }

  throw new Error(
    `All LLM routes failed for "${options.taskName}". Errors:\n${errors.slice(0, 6).join('\n')}`,
  );
}

/**
 * Deterministic Timeline Normalizer:
 * Locks shot startFrame/endFrame strictly to phrases.json totalFrames,
 * snaps transition names to TRANSITION_TYPES, snaps BGM moods to BGM_MOODS,
 * verifies SFX names against local assets/sfx/ index + procedural fallbacks,
 * and guarantees every shot has at least 1 valid object.
 */
export function normalizeShotPlanTimeline(plan: ShotPlan, phrases: PhrasesFile): ShotPlan {
  const totalFrames = Math.max(300, phrases.totalFrames);
  const sfxEntries = loadSfxIndex();
  const validSfxNames = new Set<string>([
    ...PROCEDURAL_SFX_NAMES,
    ...sfxEntries.map((e) => e.tag.toLowerCase()),
    ...sfxEntries.map((e) => e.name.toLowerCase()),
  ]);

  const snapTransition = (val: string): TransitionType => {
    const lower = (val || '').toLowerCase().trim() as TransitionType;
    if ((TRANSITION_TYPES as readonly string[]).includes(lower)) return lower;
    if (lower.includes('whip') && lower.includes('right')) return 'whip_pan_right';
    if (lower.includes('whip')) return 'whip_pan_left';
    if (lower.includes('zoom') && lower.includes('out')) return 'zoom_punch_out';
    if (lower.includes('zoom') || lower.includes('punch')) return 'zoom_punch_in';
    if (lower.includes('wipe') || lower.includes('ink')) return 'ink_wipe';
    if (lower.includes('flash') || lower.includes('impact')) return 'flash_impact';
    if (lower.includes('pop') || lower.includes('scale')) return 'scale_pop';
    if (lower.includes('glide') || lower.includes('pan')) return 'camera_glide';
    if (lower.includes('match')) return 'match_cut';
    if (lower.includes('dissolve') || lower.includes('fade')) return 'cross_dissolve';
    return 'hard_cut';
  };

  const snapBgmMood = (val: string): BgmMood => {
    const lower = (val || '').toLowerCase().trim() as BgmMood;
    if ((BGM_MOODS as readonly string[]).includes(lower)) return lower;
    if (lower.includes('silence') || lower.includes('cut') || lower.includes('punch')) {
      return 'silence_punchline';
    }
    if (lower.includes('meme') || lower.includes('comic') || lower.includes('funny')) {
      return 'comic_meme';
    }
    if (lower.includes('riser') || lower.includes('build')) return 'dramatic_riser';
    if (lower.includes('suspense') || lower.includes('tense') || lower.includes('danger')) {
      return 'suspense_tension';
    }
    if (lower.includes('warm') || lower.includes('emotion')) return 'emotional_warm';
    if (lower.includes('epic') || lower.includes('payoff') || lower.includes('climax')) {
      return 'epic_payoff';
    }
    return 'curiosity_plucky';
  };

  const snapSfx = (name: string): string => {
    const lower = (name || '').toLowerCase().trim().replace(/\s+/g, '_');
    if (validSfxNames.has(lower)) return lower;
    if (lower.includes('boom') || lower.includes('vine')) return 'vine_boom';
    if (lower.includes('scratch')) return 'record_scratch';
    if (lower.includes('cricket')) return 'crickets';
    if (lower.includes('boing') || lower.includes('spring')) return 'cartoon_boing';
    if (lower.includes('rimshot') || lower.includes('drum')) return 'rimshot';
    if (lower.includes('whip')) return 'whip_snap';
    if (lower.includes('whoosh') || lower.includes('swoosh')) return 'whoosh';
    if (lower.includes('ding') || lower.includes('bell')) return 'ding';
    if (lower.includes('hit') || lower.includes('impact')) return 'impact_boom';
    return 'pop';
  };

  const rawShots = plan.shots.length > 0 ? plan.shots : [];
  const count = rawShots.length;

  // Map phrase boundaries onto shots deterministically so there are zero gaps or overlaps
  const phraseCount = phrases.phrases.length;
  const normalizedShots = rawShots.map((shot, idx) => {
    let startFrame: number;
    let endFrame: number;

    let mappedSpokenText = (shot.spokenText || '').trim();
    if (phraseCount >= count) {
      const pStartIdx = Math.floor((idx * phraseCount) / count);
      const pEndIdx = Math.max(pStartIdx, Math.floor(((idx + 1) * phraseCount) / count) - 1);
      startFrame = idx === 0 ? 0 : phrases.phrases[pStartIdx].startFrame;
      endFrame = idx === count - 1 ? totalFrames : phrases.phrases[pEndIdx].endFrame;
      if (!mappedSpokenText) {
        mappedSpokenText = phrases.phrases
          .slice(pStartIdx, pEndIdx + 1)
          .map((p) => p.text)
          .join(' ')
          .trim();
      }
    } else {
      startFrame = Math.floor((idx * totalFrames) / count);
      endFrame = idx === count - 1 ? totalFrames : Math.floor(((idx + 1) * totalFrames) / count);
      if (!mappedSpokenText && phrases.phrases.length > 0) {
        const midFrame = (startFrame + endFrame) * 0.5;
        const nearest = phrases.phrases.find((p) => midFrame >= p.startFrame && midFrame <= p.endFrame);
        mappedSpokenText = nearest?.text || '';
      }
    }

    if (endFrame <= startFrame) {
      endFrame = Math.min(totalFrames, startFrame + 30);
    }

    const durationFrames = Math.max(15, endFrame - startFrame);
    const transitionIn = idx === 0 ? 'hard_cut' : snapTransition(shot.transitionIn);
    const transitionOut = idx === count - 1 ? 'hard_cut' : snapTransition(shot.transitionOut);
    const bgmMood = snapBgmMood(shot.bgmMood);

    const safeObjects =
      shot.objectsAndProps && shot.objectsAndProps.length > 0
        ? shot.objectsAndProps
        : [
            {
              id: `fallback_prop_${idx}`,
              kind: 'chalkboard_easel',
              label: (shot.hudCallout || shot.beatSummary || `BEAT ${idx + 1}`).slice(0, 24),
              position: [0, 0, -2.5] as [number, number, number],
              rotationY: 0,
              scale: 1,
              colorHex: '#E5B25D',
              animation: 'spring_pop' as const,
            },
          ];

    const safeSfx = (shot.sfxCues || []).map((cue) => ({
      frameOffset: Math.max(0, Math.min(durationFrames - 1, Math.round(cue.frameOffset))),
      sfxName: snapSfx(cue.sfxName),
      volume: Math.max(0.1, Math.min(0.8, cue.volume ?? 0.45)),
    }));

    return resolveNonOverlappingShotLayout({
      ...shot,
      shotIndex: idx,
      startFrame,
      endFrame,
      spokenText: mappedSpokenText,
      transitionIn,
      transitionOut,
      transitionFrames: Math.min(18, Math.max(4, shot.transitionFrames || 10)),
      bgmMood,
      bgmEnergy: Math.max(0, Math.min(1, shot.bgmEnergy ?? 0.65)),
      objectsAndProps: safeObjects,
      sfxCues: safeSfx,
    });
  });

  // Enforce strict contiguity (each shot starts exactly where previous ended)
  for (let i = 1; i < normalizedShots.length; i++) {
    normalizedShots[i].startFrame = normalizedShots[i - 1].endFrame;
    if (normalizedShots[i].endFrame <= normalizedShots[i].startFrame) {
      normalizedShots[i].endFrame = Math.min(totalFrames, normalizedShots[i].startFrame + 30);
    }
  }
  if (normalizedShots.length > 0) {
    normalizedShots[0].startFrame = 0;
    normalizedShots[normalizedShots.length - 1].endFrame = totalFrames;
  }

  return {
    ...plan,
    fps: phrases.fps || 30,
    totalFrames,
    shots: normalizedShots,
  };
}
