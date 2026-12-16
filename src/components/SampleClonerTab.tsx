import { useState } from 'react';
import { Check, Film, Sparkles, Upload } from 'lucide-react';
import type { SampleStyleBlueprint } from '../../shared/schemas.ts';
import { apiJson, type StudioBootstrap } from '../lib/studioApi.ts';

export function SampleClonerTab({
  data,
  onRefresh,
}: {
  data: StudioBootstrap;
  onRefresh: () => Promise<void>;
}) {
  const [selectedSampleId, setSelectedSampleId] = useState(
    data.availableSamples[0]?.id || '',
  );
  const [blueprintName, setBlueprintName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  const activeSample =
    data.availableSamples.find((s) => s.id === selectedSampleId) || data.availableSamples[0];
  const activeBlueprintId = data.state.settings.activeStyleBlueprintId;

  const handleUploadSample = async (file: File) => {
    setBusy('upload');
    setMsg(null);
    try {
      const fd = new FormData();
      fd.append('video', file);
      const res = await apiJson<{ availableSamples: StudioBootstrap['availableSamples'] }>(
        '/api/samples/upload',
        { method: 'POST', body: fd },
      );
      await onRefresh();
      const newest = res.availableSamples[res.availableSamples.length - 1];
      if (newest) setSelectedSampleId(newest.id);
      setMsg({ type: 'info', text: `Uploaded reference Short "${file.name}". Ready to analyze.` });
    } catch (err) {
      setMsg({ type: 'error', text: err instanceof Error ? err.message : 'Upload failed' });
    } finally {
      setBusy(null);
    }
  };

  const handleAnalyze = async () => {
    if (!activeSample) return;
    setBusy('analyze');
    setMsg(null);
    try {
      const res = await apiJson<{ blueprint: SampleStyleBlueprint; providerUsed: string }>(
        '/api/samples/analyze',
        {
          method: 'POST',
          body: JSON.stringify({
            sampleId: activeSample.id,
            blueprintName: blueprintName || activeSample.filename,
          }),
        },
      );
      await onRefresh();
      setMsg({
        type: 'info',
        text: `Extracted Style & Transition DNA "${res.blueprint.name}" via ffprobe + ffmpeg scene-cut + ${res.providerUsed}. Activated for next video.`,
      });
    } catch (err) {
      setMsg({ type: 'error', text: err instanceof Error ? err.message : 'Analysis failed' });
    } finally {
      setBusy(null);
    }
  };

  const handleSelectBlueprint = async (id: string | null) => {
    setBusy('select');
    try {
      await apiJson('/api/samples/select-blueprint', {
        method: 'POST',
        body: JSON.stringify({ blueprintId: id }),
      });
      await onRefresh();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-white">Sample Video Style &amp; Transition Cloner</h1>
          <p className="mt-0.5 text-sm text-slate-400">
            Runs real <span className="font-mono text-slate-300">ffprobe</span>, <span className="font-mono text-slate-300">ffmpeg</span> scene-cut detection, pre/post-cut keyframe extraction, and multimodal Vision LLM analysis to clone visual &amp; transition DNA.
          </p>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 hover:bg-slate-700 whitespace-nowrap shrink-0">
          <Upload className="h-4 w-4" />
          {busy === 'upload' ? 'Uploading...' : 'Upload sample.mp4'}
          <input
            type="file"
            accept=".mp4,.mov,.webm,.mkv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUploadSample(f);
            }}
          />
        </label>
      </div>

      {msg && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            msg.type === 'error'
              ? 'border-red-500/40 bg-red-500/10 text-red-200'
              : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Reference Video Preview & Analyzer Trigger */}
        <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#121826] p-5 space-y-4">
          <div className="space-y-2">
            <label className="block text-xs text-slate-400">Select Reference Short</label>
            <select
              value={activeSample?.id || ''}
              onChange={(e) => setSelectedSampleId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-white"
            >
              {data.availableSamples.length === 0 && <option value="">No sample videos uploaded</option>}
              {data.availableSamples.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.filename} ({(s.sizeBytes / (1024 * 1024)).toFixed(1)} MB)
                </option>
              ))}
            </select>
          </div>

          {activeSample ? (
            <video
              controls
              src={activeSample.relativeUrl}
              className="mx-auto max-h-[420px] w-auto rounded-lg border border-slate-800 bg-black"
            />
          ) : (
            <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-slate-800 text-sm text-slate-400">
              Upload a reference Short (.mp4) to preview and clone its style.
            </div>
          )}

          <div className="space-y-3 pt-1">
            <input
              type="text"
              value={blueprintName}
              onChange={(e) => setBlueprintName(e.target.value)}
              placeholder="Blueprint Preset Name (optional)"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-white placeholder-slate-500"
            />
            <button
              type="button"
              disabled={Boolean(busy) || !activeSample}
              onClick={handleAnalyze}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              {busy === 'analyze'
                ? 'Extracting Cuts, Keyframes & Vision DNA...'
                : 'Analyze Style & Transitions (ffprobe + Vision LLM)'}
            </button>
          </div>
        </div>

        {/* Saved Blueprints & Extracted DNA Inspector */}
        <div className="lg:col-span-7 space-y-5">
          <div className="rounded-xl border border-slate-800 bg-[#121826] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">
                Saved Style Blueprints ({data.styleBlueprints.length})
              </h2>
              {activeBlueprintId && (
                <button
                  type="button"
                  onClick={() => void handleSelectBlueprint(null)}
                  className="text-xs text-slate-400 hover:text-slate-200 underline"
                >
                  Clear Active Preset
                </button>
              )}
            </div>

            {data.styleBlueprints.length > 0 ? (
              <div className="space-y-4">
                {data.styleBlueprints.map((bp) => {
                  const isActive = bp.id === activeBlueprintId;
                  return (
                    <div
                      key={bp.id}
                      className={`rounded-lg border p-4 space-y-3 ${
                        isActive
                          ? 'border-amber-500/70 bg-amber-500/5'
                          : 'border-slate-800 bg-[#0B0F17]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold text-white">{bp.name}</div>
                          <div className="text-xs text-slate-400 tabular-nums mt-0.5">
                            {bp.metadata.width}x{bp.metadata.height} · {bp.metadata.durationSec.toFixed(1)}s · {bp.metadata.detectedSceneCuts.length} scene cuts · {bp.editingRhythm.avgShotDurationSec}s avg shot · Voice: {bp.detectedVoiceGender}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleSelectBlueprint(bp.id)}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                            isActive
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                          }`}
                        >
                          {isActive ? <Check className="h-3.5 w-3.5" /> : <Film className="h-3.5 w-3.5" />}
                          {isActive ? 'Active Preset' : 'Use Preset'}
                        </button>
                      </div>

                      {/* Extracted Palette Swatches */}
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <span className="text-slate-400">Palette:</span>
                        {bp.visualDNA.paletteHex.map((hex, i) => (
                          <span key={i} className="inline-flex items-center gap-1.5 font-mono text-slate-300">
                            <span
                              className="inline-block h-3.5 w-3.5 rounded border border-white/20"
                              style={{ backgroundColor: hex }}
                            />
                            {hex}
                          </span>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs text-slate-300">
                        <div>
                          <span className="text-slate-500">Atmosphere:</span> {bp.visualDNA.atmosphere} · Ink: {bp.visualDNA.inkOutlineHex} ({bp.visualDNA.inkThicknessPx}px)
                        </div>
                        <div>
                          <span className="text-slate-500">Transitions ({bp.transitionDNA.typicalFrameDuration}f):</span>{' '}
                          {bp.transitionDNA.primaryTransitions.join(', ')}
                        </div>
                        <div className="sm:col-span-2">
                          <span className="text-slate-500">Hook Pattern:</span> {bp.hookAndNarrativeDNA.openingHookPattern}
                        </div>
                        <div className="sm:col-span-2">
                          <span className="text-slate-500">Pacing Notes:</span> {bp.editingRhythm.pacingNotes}
                        </div>
                      </div>

                      {/* Extracted Pre/Post-Cut Keyframes */}
                      {bp.metadata.keyframes.length > 0 && (
                        <div className="grid grid-cols-4 gap-2 pt-1 sm:grid-cols-6">
                          {bp.metadata.keyframes.slice(0, 12).map((kfUrl, idx) => (
                            <img
                              key={idx}
                              src={kfUrl}
                              alt={`Extracted keyframe ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="aspect-[9/16] w-full rounded border border-slate-800 object-cover bg-black"
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-slate-800 py-12 text-center text-sm text-slate-400">
                No Style Blueprint extracted yet. Select <span className="text-slate-200 font-medium">Sample_Video_2_e7f32251.mp4</span> on the left and click <span className="text-slate-200 font-medium">Analyze Style &amp; Transitions</span>.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
