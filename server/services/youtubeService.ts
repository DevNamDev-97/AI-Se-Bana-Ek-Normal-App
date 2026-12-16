import crypto from 'node:crypto';
import fs from 'node:fs';
import { google } from 'googleapis';
import { isVerificationChallengeError, triggerVerificationFreeze } from './captchaGuard.ts';
import { OAUTH_TOKENS_PATH, readJsonFile, writeJsonAtomic } from './stateStore.ts';

/**
 * STRICT ACCOUNT SAFETY & ZERO-BOT-FLAG SCOPES:
 * - youtube.upload: Official video upload & scheduling
 * - youtube.readonly: Read channel videos, stats, and read-only comments
 * - yt-analytics.readonly: Read official audience retention curves & metrics
 *
 * PROHIBITED & ABSENT: youtube.force-ssl, comments.insert, or any write-comment/like scope.
 */
export const SAFE_YOUTUBE_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
] as const;

export const STATE_COOKIE_NAME = 'oauth_state_nonce';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 500;

interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __ytOauthPendingStates?: Map<string, PendingStateEntry>;
};
const pendingStates = (globalStore.__ytOauthPendingStates ??= new Map());

export interface StoredOAuthTokens {
  access_token?: string | null;
  refresh_token?: string | null;
  scope?: string;
  token_type?: string | null;
  expiry_date?: number | null;
  channelId?: string;
  channelTitle?: string;
  channelCustomUrl?: string;
  subscriberCount?: number;
  videoCount?: number;
  connectedAt?: string;
}

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getRedirectUri(): string {
  return `${getAppUrl()}/auth/callback`;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return true; // allow local desktop requests without Origin header
  try {
    const expected = new URL(getAppUrl()).origin;
    if (originHeader === expected) return true;
    const parsed = new URL(originHeader);
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(): { state: string; nonce: string } {
  const now = Date.now();
  for (const [k, v] of pendingStates.entries()) {
    if (v.expiresAt <= now) pendingStates.delete(k);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldest = pendingStates.keys().next().value;
    if (!oldest) break;
    pendingStates.delete(oldest);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, { nonceHash: sha256Hex(nonce), expiresAt: now + STATE_TTL_MS });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): boolean {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return false;
  const expected = Buffer.from(entry.nonceHash, 'utf8');
  const actual = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'YouTube channel connected. This window will close automatically.'
    : 'YouTube authorization failed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>YouTube OAuth Callback</title></head>
  <body style="background:#0B0F17;color:#E8EDF5;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}

export function isYouTubeCredentialsConfigured(): boolean {
  return Boolean(process.env['YOUTUBE_CLIENT_ID'] && process.env['YOUTUBE_CLIENT_SECRET']);
}

export function createOAuth2Client() {
  const clientId = process.env['YOUTUBE_CLIENT_ID'];
  const clientSecret = process.env['YOUTUBE_CLIENT_SECRET'];
  if (!clientId || !clientSecret) {
    throw new Error(
      'YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET are not configured in Settings > Secrets / .env.',
    );
  }
  return new google.auth.OAuth2(clientId, clientSecret, getRedirectUri());
}

export function loadStoredOAuthTokens(): StoredOAuthTokens | null {
  const data = readJsonFile<StoredOAuthTokens | null>(OAUTH_TOKENS_PATH, null);
  if (!data || (!data.access_token && !data.refresh_token)) return null;
  return data;
}

export function saveStoredOAuthTokens(tokens: StoredOAuthTokens): void {
  const existing = loadStoredOAuthTokens() || {};
  writeJsonAtomic(OAUTH_TOKENS_PATH, {
    ...existing,
    ...tokens,
  });
}

export function disconnectYouTube(): void {
  if (fs.existsSync(OAUTH_TOKENS_PATH)) {
    fs.unlinkSync(OAUTH_TOKENS_PATH);
  }
}

export function generateYouTubeAuthUrl(state: string): string {
  const client = createOAuth2Client();
  return client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: [...SAFE_YOUTUBE_SCOPES],
    state,
    include_granted_scopes: true,
  });
}

export async function exchangeCodeAndPersistTokens(code: string): Promise<StoredOAuthTokens> {
  const client = createOAuth2Client();
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);

  const youtube = google.youtube({ version: 'v3', auth: client });
  let channelMeta: Partial<StoredOAuthTokens> = {};
  try {
    const chRes = await youtube.channels.list({
      part: ['snippet', 'statistics'],
      mine: true,
    });
    const ch = chRes.data.items?.[0];
    if (ch) {
      channelMeta = {
        channelId: ch.id || undefined,
        channelTitle: ch.snippet?.title || undefined,
        channelCustomUrl: ch.snippet?.customUrl || undefined,
        subscriberCount: Number(ch.statistics?.subscriberCount || 0),
        videoCount: Number(ch.statistics?.videoCount || 0),
      };
    }
  } catch (err) {
    console.warn('Could not fetch channel metadata immediately after OAuth:', err);
  }

  const stored: StoredOAuthTokens = {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    scope: tokens.scope,
    token_type: tokens.token_type,
    expiry_date: tokens.expiry_date,
    connectedAt: new Date().toISOString(),
    ...channelMeta,
  };
  saveStoredOAuthTokens(stored);
  return stored;
}

export async function getAuthenticatedYouTubeClient() {
  const tokens = loadStoredOAuthTokens();
  if (!tokens) {
    throw new Error('YouTube OAuth2 is not connected. Connect your channel in Tab 7 first.');
  }
  const client = createOAuth2Client();
  client.setCredentials({
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expiry_date: tokens.expiry_date,
    token_type: tokens.token_type,
    scope: tokens.scope,
  });

  client.on('tokens', (refreshed) => {
    saveStoredOAuthTokens({
      access_token: refreshed.access_token || tokens.access_token,
      refresh_token: refreshed.refresh_token || tokens.refresh_token,
      expiry_date: refreshed.expiry_date || tokens.expiry_date,
    });
  });

  return client;
}

export function getYouTubeStatus() {
  const configured = isYouTubeCredentialsConfigured();
  const tokens = loadStoredOAuthTokens();
  return {
    credentialsConfigured: configured,
    connected: Boolean(tokens && (tokens.access_token || tokens.refresh_token)),
    redirectUri: getRedirectUri(),
    scopes: SAFE_YOUTUBE_SCOPES,
    channel: tokens
      ? {
          id: tokens.channelId || '',
          title: tokens.channelTitle || 'Connected Channel',
          customUrl: tokens.channelCustomUrl || '',
          subscriberCount: tokens.subscriberCount ?? 0,
          videoCount: tokens.videoCount ?? 0,
          connectedAt: tokens.connectedAt || '',
        }
      : null,
  };
}

export interface ChannelVideoSummary {
  videoId: string;
  title: string;
  publishedAt: string;
  privacyStatus: string;
  publishAt?: string;
  views: number;
  likes: number;
  commentsCount: number;
  durationIso: string;
}

export async function fetchChannelVideos(maxResults = 25): Promise<ChannelVideoSummary[]> {
  try {
    const auth = await getAuthenticatedYouTubeClient();
    const youtube = google.youtube({ version: 'v3', auth });

    const channelRes = await youtube.channels.list({
      part: ['contentDetails', 'snippet', 'statistics'],
      mine: true,
    });
    const channel = channelRes.data.items?.[0];
    if (!channel) return [];

    saveStoredOAuthTokens({
      channelId: channel.id || undefined,
      channelTitle: channel.snippet?.title || undefined,
      channelCustomUrl: channel.snippet?.customUrl || undefined,
      subscriberCount: Number(channel.statistics?.subscriberCount || 0),
      videoCount: Number(channel.statistics?.videoCount || 0),
    });

    const uploadsPlaylistId = channel.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadsPlaylistId) return [];

    const playlistRes = await youtube.playlistItems.list({
      part: ['contentDetails'],
      playlistId: uploadsPlaylistId,
      maxResults,
    });
    const ids = (playlistRes.data.items || [])
      .map((item) => item.contentDetails?.videoId)
      .filter((id): id is string => Boolean(id));

    if (ids.length === 0) return [];

    const videosRes = await youtube.videos.list({
      part: ['snippet', 'statistics', 'status', 'contentDetails'],
      id: ids,
    });

    return (videosRes.data.items || []).map((v) => ({
      videoId: v.id || '',
      title: v.snippet?.title || 'Untitled',
      publishedAt: v.snippet?.publishedAt || '',
      privacyStatus: v.status?.privacyStatus || 'private',
      publishAt: v.status?.publishAt || undefined,
      views: Number(v.statistics?.viewCount || 0),
      likes: Number(v.statistics?.likeCount || 0),
      commentsCount: Number(v.statistics?.commentCount || 0),
      durationIso: v.contentDetails?.duration || 'PT0S',
    }));
  } catch (err) {
    if (isVerificationChallengeError(err)) {
      triggerVerificationFreeze({
        provider: 'Google YouTube OAuth2',
        reason: err instanceof Error ? err.message : 'OAuth token revoked or verification needed',
        interruptedStage: 'fetchChannelVideos',
      });
    }
    throw err;
  }
}

export interface VideoAnalyticsResult {
  videoId: string;
  views: number;
  averageViewDuration: number;
  averageViewPercentage: number;
  subscribersGained: number;
  retentionCurve: Array<{ elapsedRatio: number; audienceWatchRatio: number }>;
}

export async function fetchVideoAnalytics(
  videoId: string,
  publishedAtIso?: string,
): Promise<VideoAnalyticsResult> {
  try {
    const auth = await getAuthenticatedYouTubeClient();
    const ytAnalytics = google.youtubeAnalytics({ version: 'v2', auth });

    const startDate = publishedAtIso
      ? publishedAtIso.slice(0, 10)
      : new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const endDate = new Date().toISOString().slice(0, 10);

    const summaryRes = await ytAnalytics.reports.query({
      ids: 'channel==MINE',
      startDate,
      endDate,
      metrics: 'views,averageViewDuration,averageViewPercentage,subscribersGained',
      filters: `video==${videoId}`,
    });

    const row = summaryRes.data.rows?.[0] || [0, 0, 0, 0];

    let retentionCurve: Array<{ elapsedRatio: number; audienceWatchRatio: number }> = [];
    try {
      const retentionRes = await ytAnalytics.reports.query({
        ids: 'channel==MINE',
        startDate,
        endDate,
        dimensions: 'elapsedVideoTimeRatio',
        metrics: 'audienceWatchRatio',
        filters: `video==${videoId}`,
        sort: 'elapsedVideoTimeRatio',
      });
      retentionCurve = (retentionRes.data.rows || []).map((r) => ({
        elapsedRatio: Number(r[0] || 0),
        audienceWatchRatio: Number(r[1] || 0),
      }));
    } catch {
      // Retention curve may be empty for brand-new or unpublished videos
    }

    return {
      videoId,
      views: Number(row[0] || 0),
      averageViewDuration: Number(row[1] || 0),
      averageViewPercentage: Number(row[2] || 0),
      subscribersGained: Number(row[3] || 0),
      retentionCurve,
    };
  } catch (err) {
    if (isVerificationChallengeError(err)) {
      triggerVerificationFreeze({
        provider: 'YouTube Analytics API v2',
        reason: err instanceof Error ? err.message : 'Analytics OAuth challenge',
        interruptedStage: 'fetchVideoAnalytics',
      });
    }
    throw err;
  }
}

export interface UploadShortParams {
  videoFilePath: string;
  title: string;
  description: string;
  tags: string[];
  categoryId: '27' | '24';
  defaultLanguage: string;
  publishAtIsoUtc?: string;
  privacyStatus?: 'private' | 'unlisted' | 'public';
}

export async function uploadShortToYouTube(params: UploadShortParams): Promise<{
  youtubeVideoId: string;
  studioUrl: string;
  watchUrl: string;
  publishAt: string;
  privacyStatus: string;
}> {
  if (!fs.existsSync(params.videoFilePath)) {
    throw new Error(`Rendered video file not found at ${params.videoFilePath}`);
  }

  let effectivePrivacy = params.privacyStatus || 'private';
  let effectivePublishAt = params.publishAtIsoUtc;

  // Enforce YouTube scheduling requirement: privacyStatus MUST be 'private' and publishAt >= 15 min in future
  if (effectivePublishAt) {
    const targetMs = new Date(effectivePublishAt).getTime();
    const minFutureMs = Date.now() + 16 * 60 * 1000;
    if (Number.isNaN(targetMs) || targetMs < minFutureMs) {
      effectivePublishAt = new Date(minFutureMs).toISOString();
    }
    effectivePrivacy = 'private';
  }

  try {
    const auth = await getAuthenticatedYouTubeClient();
    const youtube = google.youtube({ version: 'v3', auth });

    const requestBody = {
      snippet: {
        title: params.title.slice(0, 100),
        description: params.description.slice(0, 4900),
        tags: params.tags.slice(0, 15),
        categoryId: params.categoryId || '27',
        defaultLanguage: params.defaultLanguage || 'en',
        defaultAudioLanguage: params.defaultLanguage || 'en',
      },
      status: {
        privacyStatus: effectivePrivacy,
        ...(effectivePublishAt ? { publishAt: effectivePublishAt } : {}),
        selfDeclaredMadeForKids: false,
        embeddable: true,
        publicStatsViewable: true,
        containsSyntheticMedia: true,
      },
    };

    const res = await youtube.videos.insert({
      part: ['snippet', 'status'],
      notifySubscribers: true,
      requestBody: requestBody as Record<string, unknown>,
      media: {
        body: fs.createReadStream(params.videoFilePath),
      },
    });

    const youtubeVideoId = res.data.id;
    if (!youtubeVideoId) {
      throw new Error('YouTube Data API v3 did not return a video ID.');
    }

    return {
      youtubeVideoId,
      studioUrl: `https://studio.youtube.com/video/${youtubeVideoId}/edit`,
      watchUrl: `https://www.youtube.com/shorts/${youtubeVideoId}`,
      publishAt: effectivePublishAt || new Date().toISOString(),
      privacyStatus: effectivePrivacy,
    };
  } catch (err) {
    if (isVerificationChallengeError(err)) {
      triggerVerificationFreeze({
        provider: 'YouTube Data API v3 Upload',
        reason: err instanceof Error ? err.message : 'Upload requires interactive verification',
        interruptedStage: 'uploadShortToYouTube',
      });
    }
    throw err;
  }
}
