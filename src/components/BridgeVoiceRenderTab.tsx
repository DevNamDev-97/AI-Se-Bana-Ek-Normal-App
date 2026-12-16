import { useState } from 'react';
import { RefreshCw, Save, Server, Sliders } from 'lucide-react';
import {
  RENDER_FPS_OPTIONS,
  RENDER_RESOLUTIONS,
  normalizeRenderFps,
  type RenderFps,
  type RenderResolutionId,
} from '../../shared/schemas.ts';
import { apiJson, type StudioBootstrap } from '../lib/studioApi.ts';

interface AccountVoice {
  voiceId: string;
  name: string;
  gender: 'male' | 'female' | 'unknown';
  provider: 'elevenlabs' | 'edge-tts';
}

export function BridgeVoiceRenderTab({
  data,
  onRefresh,
}: {
  data: StudioBootstrap;
  onRefresh: () => Promise<void>;
}) {
  const s = data.state.settings;
  const [omnirouteBaseUrl, setOmnirouteBaseUrl] = useState(s.omnirouteBaseUrl);
  const [omnirouteModel, setOmnirouteModel] = useState(s.omnirouteModel);
  const [hfTokenInput, setHfTokenInput] = useState('');
  const [routingMode, setRoutingMode] = useState(s.routingMode);
  const [voiceGender, setVoiceGender] = useState(s.voiceGender);
  const [elevenLabsMaleVoiceId, setElevenLabsMaleVoiceId] = useState(s.elevenLabsMaleVoiceId);
  const [elevenLabsFemaleVoiceId, setElevenLabsFemaleVoiceId] = useState(s.elevenLabsFemaleVoiceId);
  const [elevenLabsModelId, setElevenLabsModelId] = useState(s.elevenLabsModelId);
  const [edgeTtsMaleVoice, setEdgeTtsMaleVoice] = useState(s.edgeTtsMaleVoice);
  const [edgeTtsFemaleVoice, setEdgeTtsFemaleVoice] = useState(s.edgeTtsFemaleVoice);
  const [batchSize, setBatchSize] = useState(s.batchSize);
  const [resolution, setResolution] = useState<RenderResolutionId>(s.resolution);
  const [renderFps, setRenderFps] = useState<RenderFps>(normalizeRenderFps(s.renderFps));
  const [keepRawFrames, setKeepRawFrames] = useState(s.keepRawFrames);
  const [timezone, setTimezone] = useState(s.timezone);

  const [pingResult, setPingResult] = useState<string | null>(null);
  const [accountVoices, setAccountVoices] = useState<AccountVoice[]>([]);
  const [voicesMsg, setVoicesMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  const handlePing = async () => {
    setBusy('ping');
    try {
      const res = await apiJson<{
        ping: { connected: boolean; latencyMs?: number; error?: string; baseUrl: string };
      }>('/api/llm/ping-omniroute');
      await onRefresh();
      setPingResult(
        res.ping.connected
          ? `CONNECTED to ${res.ping.baseUrl} (${res.ping.latencyMs} ms)`
          : `OFFLINE (${res.ping.error || 'Connection refused'})`,
      );
    } catch (err) {
      setPingResult(err instanceof Error ? err.message : 'Ping failed');
    } finally {
      setBusy(null);
    }
  };

  const handleFetchVoices = async (gender?: 'male' | 'female') => {
    setBusy('voices');
    setVoicesMsg(null);
    try {
      const query = gender ? `?gender=${gender}` : '';
      const res = await apiJson<{ configured: boolean; voices: AccountVoice[]; error?: string }>(
        `/api/voices${query}`,
      );
      setAccountVoices(res.voices);
      if (res.error) setVoicesMsg(res.error);
      else setVoicesMsg(`Loaded ${res.voices.length} voices.`);
    } catch (err) {
      setVoicesMsg(err instanceof Error ? err.message : 'Failed to load voices');
    } finally {
      setBusy(null);
    }
  };

  const handleSave = async () => {
    setBusy('save');
    setNotice(null);
    try {
      await apiJson('/api/settings', {
        method: 'POST',
        body: JSON.stringify({
          omnirouteBaseUrl,
          omnirouteModel,
          ...(hfTokenInput.trim() ? { hfToken: hfTokenInput.trim() } : {}),
          routingMode,
          voiceGender,
          elevenLabsMaleVoiceId,
          elevenLabsFemaleVoiceId,
          elevenLabsModelId,
          edgeTtsMaleVoice,
          edgeTtsFemaleVoice,
          batchSize,
          resolution,
          renderFps,
          keepRawFrames,
          timezone,
        }),
      });
      setHfTokenInput('');
      await onRefresh();
      setNotice({ type: 'info', text: 'Saved OmniRoute Bridge, Scene Image Engine, Voiceover, and 2K Render configuration.' });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setBusy(null);
    }
  };

  const handleClearHfToken = async () => {
    setBusy('clear_hf');
    setNotice(null);
    try {
      await apiJson('/api/settings', {
        method: 'POST',
        body: JSON.stringify({ clearHfToken: true }),
      });
      setHfTokenInput('');
      await onRefresh();
      setNotice({ type: 'info', text: 'Cleared saved HF_TOKEN override.' });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to clear token' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-white">
            OmniRoute Bridge, Free LLMs, Voice &amp; 2K Render Settings
          </h1>
          <p className="mt-0.5 text-sm text-slate-400">
            Configure multi-tier LLM routing, Male/Female TTS voice profiles, weekly batch size, and Native 2K QHD mastering. Secret API keys stay strictly on the server via environment secrets / <span className="font-mono">.env</span>.
          </p>
        </div>
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={handleSave}
          className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Save className="h-4 w-4" />
          Save Settings
        </button>
      </div>

      {notice && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            notice.type === 'error'
              ? 'border-red-500/40 bg-red-500/10 text-red-200'
              : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* OmniRoute + Free LLM Pool */}
        <div className="lg:col-span-6 rounded-xl border border-slate-800 bg-[#121826] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Server className="h-4 w-4 text-amber-400" />
              OmniRoute + Tier-2 Free LLM Bridge
            </h2>
            <button
              type="button"
              disabled={busy === 'ping'}
              onClick={handlePing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy === 'ping' ? 'animate-spin' : ''}`} />
              Live Ping OmniRoute
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Local OmniRoute Base URL</label>
              <input
                type="text"
                value={omnirouteBaseUrl}
                onChange={(e) => setOmnirouteBaseUrl(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">OmniRoute Model</label>
              <input
                type="text"
                value={omnirouteModel}
                onChange={(e) => setOmnirouteModel(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Routing Mode</label>
            <select
              value={routingMode}
              onChange={(e) => setRoutingMode(e.target.value as typeof routingMode)}
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-white"
            >
              <option value="gemini_first">Google Gemini Direct First -&gt; OpenRouter / Groq / OmniRoute (Default)</option>
              <option value="omniroute_first">Gemini Direct -&gt; OpenRouter / Groq / OmniRoute Fallback</option>
              <option value="free_round_robin">Gemini Direct -&gt; Free APIs Round-Robin</option>
              <option value="omniroute_only">OmniRoute Local Only</option>
            </select>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="settings-hf-token" className="text-xs font-medium text-slate-200">
                Hugging Face Token (<span className="font-mono text-sky-300">HF_TOKEN</span>) — 9:16 FLUX.1-schnell Scene Engine
              </label>
              <span
                className={`font-mono text-[11px] ${
                  data.imageGenStatus?.hfReady ? 'text-emerald-400' : 'text-amber-300'
                }`}
              >
                {data.imageGenStatus?.hfEnvConfigured
                  ? 'READY (SERVER ENV)'
                  : data.imageGenStatus?.hfSavedConfigured
                    ? 'READY (SAVED IN SETTINGS)'
                    : 'OPTIONAL (POLLINATIONS FREE ACTIVE)'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                id="settings-hf-token"
                type="password"
                autoComplete="off"
                value={hfTokenInput}
                onChange={(e) => setHfTokenInput(e.target.value)}
                placeholder={
                  data.imageGenStatus?.hfSavedConfigured
                    ? 'Saved securely on server — enter new hf_... to replace'
                    : 'hf_... (Tier 1 FLUX.1-schnell -> Pollinations Free -> Gemini)'
                }
                className="flex-1 rounded-lg border border-slate-700 bg-[#121826] px-3 py-2 font-mono text-xs text-white placeholder-slate-500"
              />
              {data.imageGenStatus?.hfSavedConfigured && (
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void handleClearHfToken()}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-300 hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap"
                >
                  Clear
                </button>
              )}
            </div>
            <div className="text-[11px] text-slate-400">
              Tier 1: FLUX.1-schnell / SDXL (HF Router) → Tier 2: Pollinations.ai Free Flux → Tier 3: Gemini Image. Saved server-side and never echoed back.
            </div>
          </div>

          {pingResult && (
            <div className="rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-300">
              {pingResult}
            </div>
          )}

          {/* Live Server Provider & Environment Status Table */}
          <div className="overflow-hidden rounded-lg border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B0F17] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-3 py-2">Provider</th>
                  <th className="px-3 py-2">Model</th>
                  <th className="px-3 py-2">Server Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {data.llmStatus.providers.map((p) => (
                  <tr key={p.id}>
                    <td className="px-3 py-2 font-medium text-slate-200">
                      Tier {p.tier} · {p.name}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-400">{p.model}</td>
                    <td className="px-3 py-2 font-mono text-[11px]">
                      <span
                        className={
                          p.status === 'CONNECTED' || p.status === 'CONFIGURED'
                            ? 'text-emerald-400'
                            : 'text-amber-300'
                        }
                      >
                        {p.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3 text-xs text-slate-400 space-y-1">
            <div className="font-medium text-slate-300">Local Runtime Binaries</div>
            <div className="font-mono text-[11px]">
              ffmpeg: {data.envDiag.ffmpegAvailable ? 'READY' : 'MISSING'} · ffprobe:{' '}
              {data.envDiag.ffprobeAvailable ? 'READY' : 'MISSING'} · edge-tts:{' '}
              {data.envDiag.edgeTtsAvailable ? 'READY' : 'NOT INSTALLED'} · Chromium:{' '}
              {data.envDiag.chromiumPath ? 'FOUND' : 'USE BROWSER GPU OR SET CHROMIUM_EXECUTABLE_PATH'}
            </div>
          </div>
        </div>

        {/* Voiceover & Render Settings */}
        <div className="lg:col-span-6 space-y-6">
          <div className="rounded-xl border border-slate-800 bg-[#121826] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-white">Male / Female Voiceover Engine</h2>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleFetchVoices('male')}
                  className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                >
                  Fetch Male Voices
                </button>
                <button
                  type="button"
                  onClick={() => void handleFetchVoices('female')}
                  className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                >
                  Fetch Female Voices
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Active Voice Gender</label>
                <select
                  value={voiceGender}
                  onChange={(e) => setVoiceGender(e.target.value as typeof voiceGender)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                >
                  <option value="male">Male (Default: Bunty)</option>
                  <option value="female">Female</option>
                  <option value="auto_from_sample">Auto from Sample Blueprint</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">ElevenLabs Model</label>
                <select
                  value={elevenLabsModelId}
                  onChange={(e) => setElevenLabsModelId(e.target.value as typeof elevenLabsModelId)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-white"
                >
                  <option value="eleven_v3">eleven_v3 (with emotion tags)</option>
                  <option value="eleven_multilingual_v2">eleven_multilingual_v2 (auto-strips tags)</option>
                  <option value="eleven_flash_v2_5">eleven_flash_v2_5 (auto-strips tags)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">ElevenLabs Male Voice ID</label>
                <input
                  type="text"
                  value={elevenLabsMaleVoiceId}
                  onChange={(e) => setElevenLabsMaleVoiceId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">ElevenLabs Female Voice ID</label>
                <input
                  type="text"
                  value={elevenLabsFemaleVoiceId}
                  onChange={(e) => setElevenLabsFemaleVoiceId(e.target.value)}
                  placeholder="Optional ElevenLabs Female ID"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Free Edge-TTS Voice (Default / Male Slot)</label>
                <select
                  value={edgeTtsMaleVoice}
                  onChange={(e) => setEdgeTtsMaleVoice(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                >
                  <option value="en-US-EmmaMultilingualNeural">English - United States - Emma Multilingual (Default)</option>
                  <option value="en-US-AndrewMultilingualNeural">English - United States - Andrew Multilingual</option>
                  <option value="en-US-BrianMultilingualNeural">English - United States - Brian Multilingual</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Free Edge-TTS Voice (Female Slot)</label>
                <select
                  value={edgeTtsFemaleVoice}
                  onChange={(e) => setEdgeTtsFemaleVoice(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                >
                  <option value="en-US-EmmaMultilingualNeural">English - United States - Emma Multilingual (Default)</option>
                  <option value="en-US-AvaMultilingualNeural">English - United States - Ava Multilingual</option>
                  <option value="en-US-AriaNeural">English - United States - Aria</option>
                </select>
              </div>
            </div>

            {voicesMsg && <div className="text-xs text-amber-300">{voicesMsg}</div>}
            {accountVoices.length > 0 && (
              <div className="max-h-32 overflow-y-auto rounded-lg border border-slate-800 bg-[#0B0F17] divide-y divide-slate-800/70 text-xs">
                {accountVoices.map((v) => (
                  <button
                    key={`${v.provider}_${v.voiceId}`}
                    type="button"
                    onClick={() => {
                      if (v.provider === 'elevenlabs') {
                        if (v.gender === 'female') setElevenLabsFemaleVoiceId(v.voiceId);
                        else setElevenLabsMaleVoiceId(v.voiceId);
                      } else {
                        if (v.gender === 'female') setEdgeTtsFemaleVoice(v.voiceId);
                        else setEdgeTtsMaleVoice(v.voiceId);
                      }
                    }}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-slate-800/50"
                  >
                    <span className="text-slate-200">{v.name}</span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {v.provider} · {v.voiceId}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 2K Render & Weekly Batch Config */}
          <div className="rounded-xl border border-slate-800 bg-[#121826] p-5 space-y-4">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Sliders className="h-4 w-4 text-amber-400" />
              2K Render, Batch Count &amp; SSD Hygiene
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Quality / Resolution</label>
                <select
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value as RenderResolutionId)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                >
                  {RENDER_RESOLUTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Frame Rate (FPS)</label>
                <select
                  value={renderFps}
                  onChange={(e) => setRenderFps(normalizeRenderFps(Number(e.target.value)))}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-white"
                >
                  {RENDER_FPS_OPTIONS.map((fpsOpt) => (
                    <option key={fpsOpt} value={fpsOpt}>
                      {fpsOpt} fps{fpsOpt === 30 ? ' (Default)' : fpsOpt === 60 ? ' (Smooth)' : fpsOpt === 24 ? ' (Cinematic)' : ' (Fast Preview)'}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Weekly Batch Size (7–14)</label>
                <input
                  type="number"
                  min={7}
                  max={14}
                  value={batchSize}
                  onChange={(e) => setBatchSize(Math.max(7, Math.min(14, Number(e.target.value) || 7)))}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Local Timezone</label>
                <input
                  type="text"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-white"
                />
              </div>
            </div>

            <label className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0B0F17] px-3.5 py-2.5 text-xs">
              <div>
                <div className="font-medium text-slate-200">Keep Raw PNG Frames After 2K Verification</div>
                <div className="text-slate-500">Default OFF: auto-cleans temp PNG frames to preserve SSD space.</div>
              </div>
              <input
                type="checkbox"
                checked={keepRawFrames}
                onChange={(e) => setKeepRawFrames(e.target.checked)}
                className="h-4 w-4 accent-amber-500"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
