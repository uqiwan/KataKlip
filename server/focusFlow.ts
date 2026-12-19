/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { validateSafeUrl } from './ssrf.ts';
import { hasDomainSuffix } from './securityUtils.ts';
import type {
  FocusAnalyticsIntegration,
  FocusConnectorId,
  FocusPlatformId,
} from '../src/types/focusFlow.ts';

export interface SyncFocusAnalyticsParams {
  platform: FocusConnectorId;
  accessToken?: string;
  targetId?: string;
  accountHandle?: string;
  webhookUrl?: string;
  scheduleId?: string;
  contentId?: string;
  productTitle?: string;
  targetPlatform?: FocusPlatformId;
}

export interface SyncFocusAnalyticsResult {
  success: boolean;
  analytics: FocusAnalyticsIntegration;
  source: 'youtube_api' | 'instagram_graph' | 'tiktok_api' | 'automation_webhook';
  message: string;
}

export interface InboundWebhookEvent {
  eventId: string;
  receivedAt: string;
  schedule_id: string;
  content_id: string;
  product_title: string;
  analytics_integration: FocusAnalyticsIntegration;
}

const WEBHOOK_CHANNEL_MAX_CHANNELS = 200;
const WEBHOOK_CHANNEL_MAX_EVENTS = 50;
const WEBHOOK_EVENT_TTL_MS = 24 * 60 * 60 * 1000;

const inboundWebhookChannels = new Map<string, InboundWebhookEvent[]>();

export function normalizeWebhookChannelToken(raw?: string): string {
  const cleaned = String(raw || '').trim();
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(cleaned)) {
    return '';
  }
  return cleaned;
}

export function clearInboundWebhookEventsForTesting(): void {
  inboundWebhookChannels.clear();
}

function pruneExpiredWebhookEvents(events: InboundWebhookEvent[], nowMs: number): InboundWebhookEvent[] {
  return events.filter((ev) => {
    const ts = Date.parse(ev.receivedAt);
    return Number.isFinite(ts) && nowMs - ts <= WEBHOOK_EVENT_TTL_MS;
  });
}

function extractYouTubeVideoId(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const u = new URL(trimmed);
      if (hasDomainSuffix(u.hostname, 'youtu.be')) {
        return u.pathname.replace(/^\//, '').split('/')[0] || '';
      }
      const vParam = u.searchParams.get('v');
      if (vParam) return vParam;
      const parts = u.pathname.split('/').filter(Boolean);
      const shortsIdx = parts.indexOf('shorts');
      if (shortsIdx !== -1 && parts[shortsIdx + 1]) {
        return parts[shortsIdx + 1];
      }
    }
  } catch {
    // treat as raw ID
  }
  return trimmed.replace(/[^a-zA-Z0-9_-]/g, '');
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 15000
): Promise<{ ok: boolean; status: number; data: any; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data, text };
  } finally {
    clearTimeout(timer);
  }
}

export async function syncExternalFocusAnalytics(
  params: SyncFocusAnalyticsParams
): Promise<SyncFocusAnalyticsResult> {
  const nowIso = new Date().toISOString();
  const token = (params.accessToken || '').trim();
  const targetId = (params.targetId || '').trim();

  if (params.platform === 'youtube') {
    if (!token) {
      const err: any = new Error('API Key atau OAuth Token YouTube Data API v3 wajib diisi.');
      err.status = 400;
      throw err;
    }
    const videoId = extractYouTubeVideoId(targetId);
    if (!videoId) {
      const err: any = new Error('Masukkan Video ID atau URL YouTube Shorts/Video untuk disinkronkan.');
      err.status = 400;
      throw err;
    }

    const isBearer = token.startsWith('ya29.');
    const endpoint = isBearer
      ? `https://www.googleapis.com/youtube/v3/videos?part=statistics,snippet&id=${encodeURIComponent(videoId)}`
      : `https://www.googleapis.com/youtube/v3/videos?part=statistics,snippet&id=${encodeURIComponent(videoId)}&key=${encodeURIComponent(token)}`;

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (isBearer) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const res = await fetchJsonWithTimeout(endpoint, { method: 'GET', headers });
    if (!res.ok) {
      const apiMsg = res.data?.error?.message || `YouTube API merespons status ${res.status}`;
      const err: any = new Error(apiMsg);
      err.status = res.status === 401 || res.status === 403 ? res.status : 502;
      throw err;
    }

    const item = Array.isArray(res.data?.items) ? res.data.items[0] : null;
    if (!item?.statistics) {
      const err: any = new Error(`Video YouTube dengan ID "${videoId}" tidak ditemukan atau bersifat privat.`);
      err.status = 404;
      throw err;
    }

    const views = Math.max(0, parseInt(String(item.statistics.viewCount || '0'), 10) || 0);
    const likes = Math.max(0, parseInt(String(item.statistics.likeCount || '0'), 10) || 0);
    const comments = Math.max(0, parseInt(String(item.statistics.commentCount || '0'), 10) || 0);
    const engagementRate = views > 0 ? Number((((likes + comments) / views) * 100).toFixed(2)) : 0;

    return {
      success: true,
      source: 'youtube_api',
      message: `Sinkronisasi YouTube berhasil untuk "${item.snippet?.title || videoId}".`,
      analytics: {
        platform: 'youtube',
        last_synced: nowIso,
        external_id: videoId,
        post_url: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
        metrics: {
          views,
          engagement_rate: Math.min(100, engagementRate),
          conversion_clicks: 0,
        },
      },
    };
  }

  if (params.platform === 'instagram') {
    if (!token) {
      const err: any = new Error('Access Token Instagram Graph API wajib diisi.');
      err.status = 400;
      throw err;
    }
    if (!targetId) {
      const err: any = new Error('Media ID Instagram Reels/Post wajib diisi untuk sinkronisasi.');
      err.status = 400;
      throw err;
    }

    const safeMediaId = encodeURIComponent(targetId);
    const mediaUrl = `https://graph.facebook.com/v20.0/${safeMediaId}?fields=like_count,comments_count,permalink&access_token=${encodeURIComponent(token)}`;
    const mediaRes = await fetchJsonWithTimeout(mediaUrl, { method: 'GET' });
    if (!mediaRes.ok) {
      const apiMsg = mediaRes.data?.error?.message || `Instagram Graph API status ${mediaRes.status}`;
      const err: any = new Error(apiMsg);
      err.status = mediaRes.status === 401 || mediaRes.status === 403 ? mediaRes.status : 502;
      throw err;
    }

    let views = 0;
    try {
      const insightsUrl = `https://graph.facebook.com/v20.0/${safeMediaId}/insights?metric=plays,reach&access_token=${encodeURIComponent(token)}`;
      const insightsRes = await fetchJsonWithTimeout(insightsUrl, { method: 'GET' });
      if (insightsRes.ok && Array.isArray(insightsRes.data?.data)) {
        for (const metric of insightsRes.data.data) {
          const val = Number(metric?.values?.[0]?.value || 0);
          if (val > views) views = val;
        }
      }
    } catch {
      // Optional insights metric fallback
    }

    const likes = Math.max(0, Number(mediaRes.data?.like_count) || 0);
    const comments = Math.max(0, Number(mediaRes.data?.comments_count) || 0);
    const effectiveViews = views > 0 ? views : likes + comments;
    const engagementRate =
      effectiveViews > 0 ? Number((((likes + comments) / effectiveViews) * 100).toFixed(2)) : 0;

    return {
      success: true,
      source: 'instagram_graph',
      message: 'Sinkronisasi Instagram Graph API berhasil.',
      analytics: {
        platform: 'instagram',
        last_synced: nowIso,
        external_id: targetId,
        ...(typeof mediaRes.data?.permalink === 'string'
          ? { post_url: mediaRes.data.permalink }
          : {}),
        metrics: {
          views: Math.round(views),
          engagement_rate: Math.min(100, engagementRate),
          conversion_clicks: 0,
        },
      },
    };
  }

  if (params.platform === 'tiktok') {
    if (!token) {
      const err: any = new Error('Access Token TikTok Display API wajib diisi.');
      err.status = 400;
      throw err;
    }
    if (!targetId) {
      const err: any = new Error('Video ID TikTok wajib diisi untuk sinkronisasi.');
      err.status = 400;
      throw err;
    }

    const tiktokEndpoint =
      'https://open.tiktokapis.com/v2/video/query/?fields=id,title,like_count,comment_count,share_count,view_count,share_url';
    const ttRes = await fetchJsonWithTimeout(tiktokEndpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        filters: {
          video_ids: [targetId],
        },
      }),
    });

    if (!ttRes.ok) {
      const apiMsg =
        ttRes.data?.error?.message ||
        ttRes.data?.message ||
        `TikTok API merespons status ${ttRes.status}`;
      const err: any = new Error(apiMsg);
      err.status = ttRes.status === 401 || ttRes.status === 403 ? ttRes.status : 502;
      throw err;
    }

    const video = Array.isArray(ttRes.data?.data?.videos) ? ttRes.data.data.videos[0] : null;
    if (!video) {
      const err: any = new Error(`Video TikTok dengan ID "${targetId}" tidak ditemukan di akun token Anda.`);
      err.status = 404;
      throw err;
    }

    const views = Math.max(0, Number(video.view_count) || 0);
    const likes = Math.max(0, Number(video.like_count) || 0);
    const comments = Math.max(0, Number(video.comment_count) || 0);
    const shares = Math.max(0, Number(video.share_count) || 0);
    const engagementRate =
      views > 0 ? Number((((likes + comments + shares) / views) * 100).toFixed(2)) : 0;

    return {
      success: true,
      source: 'tiktok_api',
      message: `Sinkronisasi TikTok berhasil untuk "${video.title || targetId}".`,
      analytics: {
        platform: 'tiktok',
        last_synced: nowIso,
        external_id: targetId,
        ...(typeof video.share_url === 'string' ? { post_url: video.share_url } : {}),
        metrics: {
          views,
          engagement_rate: Math.min(100, engagementRate),
          conversion_clicks: 0,
        },
      },
    };
  }

  // Automation Webhook (Make.com / Zapier)
  if (!params.webhookUrl) {
    const err: any = new Error('URL Webhook Make.com / Zapier wajib diisi.');
    err.status = 400;
    throw err;
  }

  const parsedUrl = await validateSafeUrl(params.webhookUrl);
  const outboundHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (token) {
    outboundHeaders['Authorization'] = `Bearer ${token}`;
  }

  const whRes = await fetchJsonWithTimeout(parsedUrl.toString(), {
    method: 'POST',
    headers: outboundHeaders,
    body: JSON.stringify({
      source: 'gagaswara_focusflow',
      schedule_id: params.scheduleId || '',
      content_id: params.contentId || '',
      product_title: params.productTitle || '',
      platform: params.targetPlatform || 'tiktok',
      target_id: targetId,
      account_handle: params.accountHandle || '',
      requested_at: nowIso,
    }),
  });

  if (!whRes.ok) {
    const err: any = new Error(`Webhook otomasi merespons HTTP ${whRes.status}.`);
    err.status = 502;
    throw err;
  }

  const metricsObj = whRes.data?.analytics_integration?.metrics || whRes.data?.metrics || whRes.data || {};
  const views = Math.max(0, Math.round(Number(metricsObj.views) || 0));
  const engagementRate = Math.max(
    0,
    Math.min(100, Number(metricsObj.engagement_rate) || 0)
  );
  const conversionClicks = Math.max(0, Math.round(Number(metricsObj.conversion_clicks) || 0));

  const resolvedPlatform: FocusPlatformId =
    whRes.data?.analytics_integration?.platform === 'instagram' ||
    whRes.data?.analytics_integration?.platform === 'youtube' ||
    whRes.data?.analytics_integration?.platform === 'tiktok'
      ? whRes.data.analytics_integration.platform
      : params.targetPlatform || 'tiktok';

  return {
    success: true,
    source: 'automation_webhook',
    message: 'Webhook Make.com / Zapier berhasil dipicu dan disinkronkan.',
    analytics: {
      platform: resolvedPlatform,
      last_synced: nowIso,
      ...(targetId ? { external_id: targetId } : {}),
      metrics: {
        views,
        engagement_rate: engagementRate,
        conversion_clicks: conversionClicks,
      },
    },
  };
}

export function recordInboundWebhookEvent(
  body: any,
  channelToken?: string
): InboundWebhookEvent {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    const err: any = new Error('Payload webhook harus berupa objek JSON valid.');
    err.status = 400;
    throw err;
  }

  const normalizedChannel = normalizeWebhookChannelToken(channelToken) || 'default';
  const scheduleId = String(body.schedule_id || '').trim().slice(0, 128);
  const contentId = String(body.content_id || '').trim().slice(0, 128);
  const productTitle = String(body.product_title || 'Konten Tersinkron').trim().slice(0, 256);

  if (!scheduleId && !contentId) {
    const err: any = new Error('Minimal salah satu dari schedule_id atau content_id wajib diisi.');
    err.status = 400;
    throw err;
  }

  const rawAna = body.analytics_integration || {};
  const platform: FocusPlatformId =
    rawAna.platform === 'instagram' || rawAna.platform === 'youtube' || rawAna.platform === 'tiktok'
      ? rawAna.platform
      : 'tiktok';

  const rawMetrics = rawAna.metrics || body.metrics || {};
  const views = Math.max(0, Math.round(Number(rawMetrics.views) || 0));
  const engagementRate = Math.max(
    0,
    Math.min(100, Number(rawMetrics.engagement_rate) || 0)
  );
  const conversionClicks = Math.max(0, Math.round(Number(rawMetrics.conversion_clicks) || 0));

  const nowMs = Date.now();
  const event: InboundWebhookEvent = {
    eventId: `wh_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
    receivedAt: new Date(nowMs).toISOString(),
    schedule_id: scheduleId,
    content_id: contentId,
    product_title: productTitle,
    analytics_integration: {
      platform,
      last_synced: String(rawAna.last_synced || new Date(nowMs).toISOString()).slice(0, 64),
      metrics: {
        views,
        engagement_rate: engagementRate,
        conversion_clicks: conversionClicks,
      },
    },
  };

  if (!inboundWebhookChannels.has(normalizedChannel) && inboundWebhookChannels.size >= WEBHOOK_CHANNEL_MAX_CHANNELS) {
    const oldestKey = inboundWebhookChannels.keys().next().value;
    if (oldestKey) inboundWebhookChannels.delete(oldestKey);
  }

  const existing = pruneExpiredWebhookEvents(
    inboundWebhookChannels.get(normalizedChannel) || [],
    nowMs
  );
  const updated = [event, ...existing].slice(0, WEBHOOK_CHANNEL_MAX_EVENTS);
  inboundWebhookChannels.set(normalizedChannel, updated);

  return event;
}

export function getInboundWebhookEvents(channelToken?: string): InboundWebhookEvent[] {
  const normalizedChannel = normalizeWebhookChannelToken(channelToken);
  if (!normalizedChannel) {
    return [];
  }
  const nowMs = Date.now();
  const events = pruneExpiredWebhookEvents(
    inboundWebhookChannels.get(normalizedChannel) || [],
    nowMs
  );
  if (events.length === 0) {
    inboundWebhookChannels.delete(normalizedChannel);
    return [];
  }
  inboundWebhookChannels.set(normalizedChannel, events);
  return [...events];
}
