import { useRef, useState } from 'react';
import { Music, Play, Save, Trash2, Upload, Volume2 } from 'lucide-react';
import { BGM_MOODS, type BgmMood } from '../../shared/schemas.ts';
import { apiJson, type StudioBootstrap } from '../lib/studioApi.ts';

const MOOD_DESCRIPTIONS: Record<BgmMood, string> = {
  curiosity_plucky: 'Crisp pizzicato/marimba arpeggios + light pulse for hooks & explanations',
  suspense_tension: 'Deep low-pass sub-bass drone + clockwork ticks for high-stakes moments',
  dramatic_riser: 'Accelerating pitch-sweep riser + sub-impact hit into major reveals',
  comic_meme: 'Bouncy staccato bass + quirky playful synth plucks for jokes & reactions',
  silence_punchline: 'Sharp 20ms music cutoff / dead-air drop right before a killer dad joke',
  emotional_warm: 'Warm major-7th electric piano / pad voicings for heartfelt payoffs',
  epic_payoff: 'Full harmonic resolution chord progression + driving pulse for climax',
};

export function SfxBgmYouTubeTab({
  data,
  onRefresh,
}: {
  data: StudioBootstrap;
  onRefresh: () => Promise<void>;
}) {
  const s = data.state.settings;
  const [dynamicBgmEnabled, setDynamicBgmEnabled] = useState(s.dynamicBgmEnabled);
  const [sfxEnabled, setSfxEnabled] = useState(s.sfxEnabled);
  const [bgmVolumeDb, setBgmVolumeDb] = useState(s.bgmVolumeDb);
  const [sfxVolumeDb, setSfxVolumeDb] = useState(s.sfxVolumeDb);
  const [duckingRatio, setDuckingRatio] = useState(s.duckingRatio);
  const [defaultCategoryId, setDefaultCategoryId] = useState<'27' | '24'>(s.defaultCategoryId);
  const [defaultLanguage, setDefaultLanguage] = useState(s.defaultLanguage);
  const [defaultHashtags, setDefaultHashtags] = useState(s.defaultHashtags.join(' '));
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const playUrl = (url: string) => {
    if (!audioRef.current) return;
    audioRef.current.src = url;
    void audioRef.current.play();
  };

  const handleUploadSfx = async (files: FileList) => {
    setBusy('sfx_upload');
    setNotice(null);
    try {
      const fd = new FormData();
      Array.from(files).forEach((f) => fd.append('files', f));
      await apiJson('/api/sfx/upload', { method: 'POST', body: fd });
      await onRefresh();
      setNotice(`Uploaded ${files.length} SFX file(s) to assets/sfx/ and re-indexed tags for the AI Director.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteSfx = async (filename: string) => {
    setBusy('sfx_del');
    try {
      await apiJson(`/api/sfx/${encodeURIComponent(filename)}`, { method: 'DELETE' });
      await onRefresh();
    } finally {
      setBusy(null);
    }
  };

  const handleSaveAudioAndYtDefaults = async () => {
    setBusy('save');
    setNotice(null);
    try {
      const hashtags = defaultHashtags
        .split(/\s+/)
        .map((h) => h.trim())
        .filter(Boolean)
        .map((h) => (h.startsWith('#') ? h : `#${h}`));

      await apiJson('/api/settings', {
        method: 'POST',
        body: JSON.stringify({
          dynamicBgmEnabled,
          sfxEnabled,
          bgmVolumeDb,
          sfxVolumeDb,
          duckingRatio,
          defaultCategoryId,
          defaultLanguage,
          defaultHashtags: hashtags.length > 0 ? hashtags : ['#Shorts', '#Animation', '#Facts'],
        }),
      });
      await onRefresh();
      setNotice('Saved Dynamic BGM ducking parameters, SFX gain-staging, and default YouTube upload settings.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <audio ref={audioRef} className="hidden" />

      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-white">
            SFX Library (assets/sfx/), Dynamic BGM &amp; YouTube Defaults
          </h1>
          <p className="mt-0.5 text-sm text-slate-400">
            100% copyright-free hybrid audio architecture: drop local SFX files into <span className="font-mono text-slate-300">assets/sfx/</span> or rely on built-in 48kHz procedural DSP synthesis.
          </p>
        </div>
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={handleSaveAudioAndYtDefaults}
          className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Save className="h-4 w-4" />
          Save Audio &amp; YouTube Defaults
        </button>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-200">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Hybrid SFX Library */}
        <div className="lg:col-span-6 rounded-xl border border-slate-800 bg-[#121826] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <Volume2 className="h-4 w-4 text-amber-400" />
                Hybrid SFX Library ({data.sfxLibrary.length} Tags Indexed)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Every tag below is passed directly to <span className="font-mono">directorAgent.ts</span>.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 whitespace-nowrap shrink-0">
              <Upload className="h-3.5 w-3.5" />
              Add .wav / .mp3
              <input
                type="file"
                multiple
                accept=".wav,.mp3,.ogg"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) void handleUploadSfx(e.target.files);
                }}
              />
            </label>
          </div>

          <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-[#0B0F17]">
            {data.sfxLibrary.map((entry) => (
              <div
                key={`${entry.source}_${entry.tag}`}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-mono font-medium text-slate-100 truncate">{entry.tag}</div>
                  <div className="text-[11px] text-slate-500">
                    {entry.source === 'local_folder' ? `Local: ${entry.filename}` : 'Built-in 48kHz DSP Fallback'}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => playUrl(`/api/sfx/preview/${encodeURIComponent(entry.tag)}`)}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                  >
                    <Play className="h-3 w-3" />
                    Preview
                  </button>
                  {entry.source === 'local_folder' && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteSfx(entry.filename)}
                      className="rounded border border-slate-800 p-1 text-slate-400 hover:text-red-400"
                      aria-label={`Delete ${entry.filename}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Dynamic Scene-Adaptive BGM Mood Audition + Mixer Controls */}
        <div className="lg:col-span-6 space-y-6">
          <div className="rounded-xl border border-slate-800 bg-[#121826] p-5 space-y-4">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Music className="h-4 w-4 text-amber-400" />
              Dynamic 7-Mood BGM Composer &amp; Auto Voice-Ducking
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
              <label className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2.5">
                <span className="text-slate-200 font-medium">Dynamic BGM Enabled</span>
                <input
                  type="checkbox"
                  checked={dynamicBgmEnabled}
                  onChange={(e) => setDynamicBgmEnabled(e.target.checked)}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
              <label className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2.5">
                <span className="text-slate-200 font-medium">Hybrid SFX Enabled</span>
                <input
                  type="checkbox"
                  checked={sfxEnabled}
                  onChange={(e) => setSfxEnabled(e.target.checked)}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-xs tabular-nums">
              <div>
                <div className="flex justify-between text-slate-400 mb-1">
                  <span>BGM Base Level</span>
                  <span className="font-mono text-slate-200">{bgmVolumeDb} dB</span>
                </div>
                <input
                  type="range"
                  min={-28}
                  max={-10}
                  value={bgmVolumeDb}
                  onChange={(e) => setBgmVolumeDb(Number(e.target.value))}
                  className="w-full accent-amber-500"
                />
              </div>
              <div>
                <div className="flex justify-between text-slate-400 mb-1">
                  <span>SFX Ceiling</span>
                  <span className="font-mono text-slate-200">{sfxVolumeDb} dB</span>
                </div>
                <input
                  type="range"
                  min={-20}
                  max={-6}
                  value={sfxVolumeDb}
                  onChange={(e) => setSfxVolumeDb(Number(e.target.value))}
                  className="w-full accent-amber-500"
                />
              </div>
              <div>
                <div className="flex justify-between text-slate-400 mb-1">
                  <span>Voice Duck Ratio</span>
                  <span className="font-mono text-slate-200">{duckingRatio}:1</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={10}
                  value={duckingRatio}
                  onChange={(e) => setDuckingRatio(Number(e.target.value))}
                  className="w-full accent-amber-500"
                />
              </div>
            </div>

            <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-[#0B0F17]">
              {BGM_MOODS.map((mood) => (
                <div key={mood} className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-mono text-slate-100">{mood}</div>
                    <div className="text-[11px] text-slate-500 truncate">{MOOD_DESCRIPTIONS[mood]}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => playUrl(`/api/bgm/preview/${encodeURIComponent(mood)}`)}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700 shrink-0"
                  >
                    <Play className="h-3 w-3" />
                    Audition
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Default YouTube Upload Settings */}
          <div className="rounded-xl border border-slate-800 bg-[#121826] p-5 space-y-3">
            <h2 className="text-base font-semibold text-white">Default YouTube Shorts Metadata</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Default Category</label>
                <select
                  value={defaultCategoryId}
                  onChange={(e) => setDefaultCategoryId(e.target.value as '27' | '24')}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                >
                  <option value="27">27 — Education</option>
                  <option value="24">24 — Entertainment</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Default Language</label>
                <input
                  type="text"
                  value={defaultLanguage}
                  onChange={(e) => setDefaultLanguage(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Default Smart Hashtags</label>
              <input
                type="text"
                value={defaultHashtags}
                onChange={(e) => setDefaultHashtags(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-white"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
