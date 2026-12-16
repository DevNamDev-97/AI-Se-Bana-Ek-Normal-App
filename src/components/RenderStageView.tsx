import { useEffect, useRef, useState } from 'react';
import type { PhrasesFile, ShotPlan } from '../../shared/schemas.ts';
import { ShortsStageEngine } from '../engine/StageEngine.ts';

declare global {
  interface Window {
    __setFrame?: (frameIndex: number) => void;
    __ready?: boolean;
  }
}

/**
 * Headless Playwright Native 2K Render Target (`/?renderStage=1`).
 * Mounts the deterministic Three.js + Canvas2D engine at exact shotPlan width x height,
 * loads word-level phrases.json for viral word-highlighted Shorts captions,
 * exposes `window.__setFrame(f)` and sets `window.__ready = true` once loaded.
 */
export function RenderStageView() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dims, setDims] = useState({ width: 1440, height: 2560 });

  useEffect(() => {
    let engine: ShortsStageEngine | null = null;
    let cancelled = false;

    async function boot() {
      try {
        const res = await fetch('/api/work/shots.json');
        if (!res.ok) throw new Error('Could not load work/shots.json for 2K rendering.');
        const plan = (await res.json()) as ShotPlan;

        let phrases: PhrasesFile | null = null;
        try {
          const pRes = await fetch('/api/work/phrases.json');
          if (pRes.ok) {
            phrases = (await pRes.json()) as PhrasesFile;
          }
        } catch {
          // phrases.json optional
        }

        if (cancelled || !mountRef.current) return;

        const w = plan.width || 1440;
        const h = plan.height || 2560;
        setDims({ width: w, height: h });

        engine = new ShortsStageEngine({
          container: mountRef.current,
          width: w,
          height: h,
          captureMode: true,
          showPreviewCaptions: true,
        });
        if (phrases) {
          engine.setPhrases(phrases);
        }
        engine.setShotPlan(plan);
        await engine.preloadSceneBackdrops();
        if (cancelled) return;
        engine.setFrame(0);

        window.__setFrame = (frameIndex: number) => {
          engine?.setFrame(frameIndex);
        };
        window.__ready = true;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Render stage init error');
      }
    }

    void boot();

    return () => {
      cancelled = true;
      window.__ready = false;
      window.__setFrame = undefined;
      engine?.dispose();
    };
  }, []);

  if (error) {
    return (
      <div className="min-h-screen bg-black text-red-400 p-6 font-mono text-sm">
        RenderStage error: {error}
      </div>
    );
  }

  return (
    <div
      style={{ width: `${dims.width}px`, height: `${dims.height}px`, overflow: 'hidden', background: '#000' }}
      ref={mountRef}
    />
  );
}
