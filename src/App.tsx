import { useCallback, useEffect, useState } from 'react';
import {
  Brain,
  Clapperboard,
  Film,
  Layers,
  Link2,
  Music,
  Pause,
  Settings,
  Wrench,
  Zap,
} from 'lucide-react';
import { BatchLearningTab } from './components/BatchLearningTab.tsx';
import { BridgeVoiceRenderTab } from './components/BridgeVoiceRenderTab.tsx';
import { LiveStageTab } from './components/LiveStageTab.tsx';
import { ManualWorkbenchTab } from './components/ManualWorkbenchTab.tsx';
import { RenderStageView } from './components/RenderStageView.tsx';
import { SampleClonerTab } from './components/SampleClonerTab.tsx';
import { SfxBgmYouTubeTab } from './components/SfxBgmYouTubeTab.tsx';
import { VerificationModal } from './components/VerificationModal.tsx';
import { YouTubeOAuthTab } from './components/YouTubeOAuthTab.tsx';
import { getRenderResolutionSpec } from '../shared/schemas.ts';
import { apiJson, type StudioBootstrap } from './lib/studioApi.ts';

type StudioTabId =
  | 'workbench'
  | 'batch'
  | 'sample'
  | 'stage'
  | 'audio'
  | 'settings'
  | 'oauth';

const NAV_ITEMS: Array<{ id: StudioTabId; label: string; icon: typeof Wrench }> = [
  { id: 'workbench', label: 'Manual Workbench', icon: Wrench },
  { id: 'batch', label: '7-Day Batch & Brain', icon: Brain },
  { id: 'sample', label: 'Sample Style Cloner', icon: Film },
  { id: 'stage', label: 'Live 3D Stage', icon: Clapperboard },
  { id: 'audio', label: 'SFX, BGM & Defaults', icon: Music },
  { id: 'settings', label: 'LLM Bridge & Render', icon: Settings },
  { id: 'oauth', label: 'YouTube OAuth & Log', icon: Link2 },
];

export default function App() {
  // Dedicated headless Playwright 2K frame render target: /?renderStage=1
  const isRenderStage =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('renderStage') === '1';

  if (isRenderStage) {
    return <RenderStageView />;
  }

  return <StudioDashboard />;
}

function StudioDashboard() {
  const [activeTab, setActiveTab] = useState<StudioTabId>('workbench');
  const [data, setData] = useState<StudioBootstrap | null>(null);
  const [loading, setLoading] = useState(true);
  const [topError, setTopError] = useState<string | null>(null);
  const [modeBusy, setModeBusy] = useState(false);

  const fetchState = useCallback(async () => {
    try {
      const boot = await apiJson<StudioBootstrap>('/api/state');
      setData(boot);
      setTopError(null);
    } catch (err) {
      setTopError(err instanceof Error ? err.message : 'Failed to connect to local studio backend');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchState();
  }, [fetchState]);

  // Poll cleanly while weekly automation or rendering is active
  useEffect(() => {
    if (!data) return;
    if (data.batchRunning || data.renderProgress.active || data.state.pipelineState === 'RUNNING') {
      const id = window.setInterval(() => {
        void fetchState();
      }, 3000);
      return () => window.clearInterval(id);
    }
    return undefined;
  }, [data, fetchState]);

  const handleToggleMasterMode = async () => {
    if (!data) return;
    setModeBusy(true);
    setTopError(null);
    try {
      if (data.state.operationMode === 'auto' || data.batchRunning) {
        await apiJson('/api/mode/manual', { method: 'POST' });
      } else {
        await apiJson('/api/mode/auto/start', {
          method: 'POST',
          body: JSON.stringify({ batchSize: data.state.settings.batchSize }),
        });
        setActiveTab('batch');
      }
      await fetchState();
    } catch (err) {
      setTopError(err instanceof Error ? err.message : 'Could not switch operating mode');
    } finally {
      setModeBusy(false);
    }
  };

  const omniProvider = data?.llmStatus.providers.find((p) => p.id === 'omniroute');
  const isAuto = data?.state.operationMode === 'auto' || Boolean(data?.batchRunning);

  return (
    <div className="min-h-screen bg-[#0B0F17] text-[#E8EDF5] flex flex-col">
      {/* Root-Mounted Interactive OAuth / CAPTCHA Verification Popup Guard */}
      {data && (
        <VerificationModal
          verification={data.state.verification}
          onResumed={() => void fetchState()}
        />
      )}

      {/* Persistent Top Control Header */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-6 border-b border-slate-800 bg-[#0D121D] px-6 py-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <Layers className="h-5 w-5 text-amber-400 shrink-0" />
          <span className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            ShortsForge 2K Studio
          </span>
        </div>

        {/* Unboxed Status Readouts with Typographic Separators */}
        <div className="hidden xl:flex items-center gap-3 text-xs text-slate-400 tabular-nums whitespace-nowrap">
          <span className="font-mono text-slate-200">
            {getRenderResolutionSpec(data?.state.settings.resolution).shortLabel} @ {data?.state.settings.renderFps || 30}fps
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Mode:{' '}
            <strong className={isAuto ? 'text-amber-400' : 'text-slate-200'}>
              {isAuto ? `AUTO (${data?.state.batchSize || 7}-Day Batch)` : 'MANUAL (1 Video)'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            OmniRoute:{' '}
            <strong className={omniProvider?.status === 'CONNECTED' ? 'text-emerald-400' : 'text-amber-300'}>
              {omniProvider?.status || 'CHECKING'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            YouTube:{' '}
            <strong className={data?.ytStatus.connected ? 'text-emerald-400' : 'text-slate-300'}>
              {data?.ytStatus.connected ? data.ytStatus.channel?.title || 'CONNECTED' : 'DISCONNECTED'}
            </strong>
          </span>
        </div>

        {/* Master Operating Mode Action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            disabled={modeBusy || !data}
            onClick={handleToggleMasterMode}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              isAuto
                ? 'border border-amber-500/60 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
            }`}
          >
            {isAuto ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                Pause &amp; Switch to Manual
              </>
            ) : (
              <>
                <Zap className="h-3.5 w-3.5" />
                Start Full Automation ({data?.state.settings.batchSize || 7}-Day Batch)
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Workspace Canvas: Left Sidebar (7 Studio Tabs) + Content Viewport */}
      <div className="flex flex-1 min-h-0">
        <aside className="w-60 shrink-0 border-r border-slate-800 bg-[#0D121D] p-4 flex flex-col justify-between">
          <nav className="space-y-1" aria-label="Studio Sections">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-slate-800/90 text-white'
                      : 'text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-amber-400' : 'text-slate-500'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {data && (
            <div className="mt-6 border-t border-slate-800 pt-4 text-xs text-slate-500 space-y-1.5 tabular-nums">
              <div className="flex justify-between">
                <span>Topic History</span>
                <span className="font-mono text-slate-300">{data.topicHistoryCount}</span>
              </div>
              <div className="flex justify-between">
                <span>SFX Indexed</span>
                <span className="font-mono text-slate-300">{data.sfxLibrary.length}</span>
              </div>
              <div className="flex justify-between">
                <span>Blueprints</span>
                <span className="font-mono text-slate-300">{data.styleBlueprints.length}</span>
              </div>
              <div className="flex justify-between">
                <span>Dynamic BGM</span>
                <span className="font-mono text-slate-300">
                  {data.state.settings.dynamicBgmEnabled ? 'ON' : 'OFF'}
                </span>
              </div>
            </div>
          )}
        </aside>

        <main className="flex-1 overflow-y-auto p-6 lg:p-8">
          <div className="mx-auto max-w-[1220px] space-y-6">
            {topError && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200" role="alert">
                {topError}
              </div>
            )}

            {loading || !data ? (
              <div className="space-y-4">
                <div className="h-10 w-72 rounded-lg bg-slate-800/60" />
                <div className="h-64 w-full rounded-xl bg-slate-800/40" />
              </div>
            ) : (
              <>
                {activeTab === 'workbench' && (
                  <ManualWorkbenchTab
                    data={data}
                    onRefresh={fetchState}
                    onOpenStageEditor={() => setActiveTab('stage')}
                  />
                )}
                {activeTab === 'batch' && (
                  <BatchLearningTab data={data} onRefresh={fetchState} />
                )}
                {activeTab === 'sample' && (
                  <SampleClonerTab data={data} onRefresh={fetchState} />
                )}
                {activeTab === 'stage' && (
                  <LiveStageTab data={data} onRefresh={fetchState} />
                )}
                {activeTab === 'audio' && (
                  <SfxBgmYouTubeTab data={data} onRefresh={fetchState} />
                )}
                {activeTab === 'settings' && (
                  <BridgeVoiceRenderTab data={data} onRefresh={fetchState} />
                )}
                {activeTab === 'oauth' && (
                  <YouTubeOAuthTab data={data} onRefresh={fetchState} />
                )}
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
