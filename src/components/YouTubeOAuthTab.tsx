import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Link2, RefreshCw, ShieldCheck, Unlink } from 'lucide-react';
import { apiJson, type StudioBootstrap } from '../lib/studioApi.ts';

interface LiveChannelVideo {
  videoId: string;
  title: string;
  publishedAt: string;
  privacyStatus: string;
  publishAt?: string;
  views: number;
  likes: number;
  commentsCount: number;
}

export function YouTubeOAuthTab({
  data,
  onRefresh,
}: {
  data: StudioBootstrap;
  onRefresh: () => Promise<void>;
}) {
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveVideos, setLiveVideos] = useState<LiveChannelVideo[]>([]);
  const [loadingVideos, setLoadingVideos] = useState(false);

  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<number | null>(null);

  const stopPoll = () => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPoll();
        popupRef.current = null;
        setConnecting(false);
        setError(null);
        void onRefresh();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPoll();
        popupRef.current = null;
        setConnecting(false);
        setError(event.data.error || 'Google OAuth authorization failed');
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      stopPoll();
    };
  }, [onRefresh]);

  const handleConnect = async () => {
    setError(null);
    setConnecting(true);
    try {
      const { url } = await apiJson<{ url: string }>('/api/auth/url');
      // Open Google's authorization URL directly in a popup (never a container route)
      const popup = window.open(url, 'yt_oauth_popup', 'width=600,height=720');
      if (!popup) {
        setConnecting(false);
        setError('Popups are blocked by your browser. Please allow popups for this site and click Connect again.');
        return;
      }
      popupRef.current = popup;
      stopPoll();
      pollRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPoll();
        popupRef.current = null;
        setConnecting(false);
        await onRefresh();
      }, 500);
    } catch (err) {
      setConnecting(false);
      setError(err instanceof Error ? err.message : 'Failed to initiate YouTube OAuth2');
    }
  };

  const handleDisconnect = async () => {
    setError(null);
    try {
      await apiJson('/api/auth/disconnect', { method: 'POST' });
      setLiveVideos([]);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Disconnect failed');
    }
  };

  const handleLoadLiveVideos = async () => {
    setLoadingVideos(true);
    setError(null);
    try {
      const res = await apiJson<{ videos: LiveChannelVideo[] }>('/api/youtube/videos');
      setLiveVideos(res.videos);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load channel videos');
    } finally {
      setLoadingVideos(false);
    }
  };

  const yt = data.ytStatus;
  const callbackDisplay = `${window.location.origin}/auth/callback`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-white">Real YouTube OAuth2 &amp; 7-Day Schedule Log</h1>
          <p className="mt-0.5 text-sm text-slate-400">
            Official Google OAuth2 (<span className="font-mono text-slate-300">googleapis</span>) requesting strictly safe scopes — zero comment-reply write permissions, zero bot scripts.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {yt.connected ? (
            <>
              <button
                type="button"
                disabled={loadingVideos}
                onClick={handleLoadLiveVideos}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-sm text-slate-100 hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-4 w-4 ${loadingVideos ? 'animate-spin' : ''}`} />
                Refresh Channel Videos
              </button>
              <button
                type="button"
                onClick={handleDisconnect}
                className="inline-flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-sm text-red-200 hover:bg-red-500/20 whitespace-nowrap shrink-0"
              >
                <Unlink className="h-4 w-4" />
                Disconnect
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={connecting}
              onClick={handleConnect}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Link2 className="h-4 w-4" />
              {connecting ? 'Waiting for Google OAuth...' : 'Connect Real YouTube Channel'}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200" role="alert">
          {error}
        </div>
      )}

      {/* OAuth Status + Safety Scope Card */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-6 rounded-xl border border-slate-800 bg-[#121826] p-5 space-y-4">
          <h2 className="text-base font-semibold text-white">Channel Connection Status</h2>

          {yt.connected && yt.channel ? (
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-400">Channel</span>
                <span className="font-semibold text-emerald-400">{yt.channel.title}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Channel ID</span>
                <span className="font-mono text-xs text-slate-200">{yt.channel.id}</span>
              </div>
              <div className="flex justify-between tabular-nums">
                <span className="text-slate-400">Subscribers / Videos</span>
                <span className="font-mono text-slate-200">
                  {yt.channel.subscriberCount.toLocaleString()} subs · {yt.channel.videoCount.toLocaleString()} videos
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Tokens Stored</span>
                <span className="font-mono text-xs text-slate-300">data/oauth_tokens.json</span>
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-xs text-slate-300">
              <p>
                {yt.credentialsConfigured
                  ? 'Google OAuth2 Client ID & Secret are detected on the server. Click "Connect Real YouTube Channel" above to authorize.'
                  : 'YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET are not set in Settings > Secrets / .env yet. Configure them in Google Cloud Console first.'}
              </p>
              <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3 space-y-1.5">
                <div className="text-slate-400 font-medium">Authorized Redirect URI (add to Google Cloud Console):</div>
                <div className="font-mono text-amber-300 break-all">{callbackDisplay}</div>
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-6 rounded-xl border border-slate-800 bg-[#121826] p-5 space-y-3">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Zero-Bot-Flag Official Scope Policy
          </h2>
          <ul className="space-y-2 text-xs text-slate-300 font-mono">
            {yt.scopes.map((sc) => (
              <li key={sc} className="rounded border border-slate-800 bg-[#0B0F17] px-3 py-2">
                {sc}
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-400">
            Strictly enforces read-only comment intelligence (<span className="font-mono">commentThreads.list</span> only). Auto-comment replies (<span className="font-mono">comments.insert</span>) and YouTube Studio browser bots do not exist in this codebase.
          </p>
        </div>
      </div>

      {/* Real Uploaded & Scheduled Shorts Log */}
      <div className="rounded-xl border border-slate-800 bg-[#121826] p-5 space-y-4">
        <h2 className="text-base font-semibold text-white">
          Real Uploaded &amp; Scheduled Shorts Ledger ({liveVideos.length > 0 ? liveVideos.length : data.memory.ledger.length})
        </h2>

        {liveVideos.length > 0 || data.memory.ledger.length > 0 ? (
          <div className="overflow-x-auto rounded-lg border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B0F17] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-3 py-2.5">Title</th>
                  <th className="px-3 py-2.5">Status / Scheduled</th>
                  <th className="px-3 py-2.5 text-right">Views</th>
                  <th className="px-3 py-2.5 text-right">Avg View %</th>
                  <th className="px-3 py-2.5 text-right">Links</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {(liveVideos.length > 0
                  ? liveVideos.map((v) => ({
                      id: v.videoId,
                      title: v.title,
                      privacy: v.privacyStatus,
                      publishAt: v.publishAt || v.publishedAt,
                      views: v.views,
                      avgPct: data.memory.ledger.find((l) => l.youtubeVideoId === v.videoId)?.metrics?.averageViewPercentage,
                    }))
                  : data.memory.ledger.map((l) => ({
                      id: l.youtubeVideoId,
                      title: l.title,
                      privacy: l.privacyStatus || 'private',
                      publishAt: l.scheduledPublishAt || l.publishedAt,
                      views: l.metrics?.views ?? 0,
                      avgPct: l.metrics?.averageViewPercentage,
                    }))
                ).map((row) => (
                  <tr key={row.id} className="hover:bg-slate-800/25">
                    <td className="px-3 py-2.5 font-medium text-slate-100">{row.title}</td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                      {row.privacy.toUpperCase()} · {row.publishAt?.slice(0, 16).replace('T', ' ')}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-200 tabular-nums">
                      {row.views.toLocaleString()}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-amber-300 tabular-nums">
                      {row.avgPct !== undefined ? `${row.avgPct.toFixed(1)}%` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <a
                        href={`https://studio.youtube.com/video/${row.id}/edit`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-amber-400 hover:text-amber-300 mr-3"
                      >
                        Studio <ExternalLink className="h-3 w-3" />
                      </a>
                      <a
                        href={`https://www.youtube.com/shorts/${row.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
                      >
                        Short <ExternalLink className="h-3 w-3" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-slate-800 py-10 text-center text-sm text-slate-400">
            No real uploaded Shorts logged yet. Connect your YouTube channel and upload a verified 2K Short from Tab 1 or Tab 2.
          </div>
        )}
      </div>
    </div>
  );
}
