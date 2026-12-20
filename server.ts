/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import dotenv from 'dotenv';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'url';
import { safeFetchProductPage } from './server/ssrf.ts';
import type { ScrapedPageResult } from './server/ssrf.ts';
import {
  extractProductBrief,
  generateScripts,
  generateScriptsStream,
  generateScriptExtras,
  generateTeleprompterFormat,
  refineSingleScript,
  testGeminiApiKey,
} from './server/gemini.ts';
import {
  analyzePersonalVoiceRecording,
  convertAudioBufferToMp3,
  convertAudioFileToMp3,
  detectAudioExtension,
  generateVoiceOverAudio,
  previewPresetVoice,
  renderConceptVideoMp4,
  renderConceptVideoMp4FromFiles,
} from './server/voiceOver.ts';
import {
  extractCreatorFileSource,
  extractCreatorUrlSource,
} from './server/creatorExtractor.ts';
import {
  analyzeCreatorImage,
  analyzeCreatorVideo,
  generateCreatorBrief,
  generateCreatorScript,
  refineCreatorScript,
  transcribeCreatorAudio,
} from './server/creatorGemini.ts';
import {
  getInboundWebhookEvents,
  normalizeWebhookChannelToken,
  recordInboundWebhookEvent,
  syncExternalFocusAnalytics,
} from './server/focusFlow.ts';
import { appState as clipcutAppState } from './server/clipcut/app_state.ts';
import {
  computeOptimalFfmpegConcurrency as computeClipcutFfmpegConcurrency,
  getMediaBinariesStatus,
  setFfmpegMaxConcurrency as setClipcutFfmpegMaxConcurrency,
} from './server/clipcut/ffmpeg.ts';
import { initQueueWorker as initClipcutQueueWorker } from './server/clipcut/queue_worker.ts';
import { createCampaignsRouter as createClipcutCampaignsRouter, createRawBankUploadRouter as createClipcutRawBankUploadRouter } from './server/clipcut/routes/campaigns.ts';
import { createEditorMediaRouter as createClipcutMediaRouter, createRawMediaUploadRouter as createClipcutRawMediaUploadRouter } from './server/clipcut/routes/media.ts';
import { createQueueRouter as createClipcutQueueRouter } from './server/clipcut/routes/queue.ts';
import { createSettingsRouter as createClipcutSettingsRouter } from './server/clipcut/routes/settings.ts';
import { runWithClipcutGeminiKey } from './server/clipcut/services/gemini_client.ts';
import { cleanupStaleStagingBatches as cleanupClipcutStagingBatches } from './server/clipcut/services/smart_classifier.ts';
import { getStudioSettings as getClipcutStudioSettings } from './server/clipcut/studio_manager.ts';
import { cleanupStaleTempFiles as cleanupClipcutTempFiles } from './server/clipcut/utils/fs_safe.ts';
import { apiErrorHandler as clipcutApiErrorHandler } from './server/clipcut/utils/http.ts';
import { evaluateCorsRequest, sanitizeServerErrorText } from './server/securityUtils.ts';
import {
  isValidPresetVoiceId,
  isValidVoiceAccentId,
  isValidVoicePaceId,
  isValidVoiceStyleId,
} from './src/utils/voiceOverConfig.ts';
import { normalizeVoiceOverPronunciationRules } from './src/utils/voiceOverPrompts.ts';
import { isGeminiProxyDisabledError } from './src/utils/apiKeys.ts';
import type {
  ExtractProductRequest,
  ExtractProductResponse,
  GenerateScriptsRequest,
  GenerateScriptsResponse,
  RefineScriptRequest,
  RefineScriptResponse,
  ProductBrief,
} from './src/types/index.ts';
import type {
  AnalyzeVoiceRequest,
  GenerateVoiceOverRequest,
  PreviewVoiceRequest,
} from './src/types/voiceOver.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function readServerAppVersion(): string {
  try {
    const pkgPath = (process.env.KATAKLIP_PACKAGE_JSON || '').trim() || path.join(__dirname, 'package.json');
    const raw = JSON.parse(fsSync.readFileSync(pkgPath, 'utf8'));
    return typeof raw?.version === 'string' && raw.version.trim() ? raw.version.trim() : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function resolveDistDir(): string {
  const override = (process.env.KATAKLIP_DIST_DIR || '').trim();
  return override ? path.resolve(override) : path.resolve(__dirname, 'dist');
}

function readServerDistBuildTimestamp(): string | null {
  try {
    const indexPath = path.join(resolveDistDir(), 'index.html');
    if (!fsSync.existsSync(indexPath)) return null;
    const html = fsSync.readFileSync(indexPath, 'utf8');
    const match = html.match(/<meta\s+name=["']kataklip-build-id["']\s+content=["']([^"']+)["']/i);
    if (match && match[1]) return match[1].trim();
    return fsSync.statSync(indexPath).mtime.toISOString();
  } catch {
    return null;
  }
}

const SERVER_APP_VERSION = readServerAppVersion();
const SERVER_BUILD_TIMESTAMP = readServerDistBuildTimestamp();

const app = express();
app.set('trust proxy', 1);
const isProduction = process.env.NODE_ENV === 'production';
const rawPort =
  !isProduction &&
  process.env.DEFAULT_APP_PORT &&
  process.env.PORT === process.env.NGINX_PORT
    ? process.env.DEFAULT_APP_PORT
    : process.env.PORT || process.env.DEFAULT_APP_PORT || '3000';
const PORT = parseInt(rawPort, 10) || 3000;

// CORS & Security Headers (Support Android APK WebView & Web with Credentials + Range)
app.use((req: Request, res: Response, next: NextFunction) => {
  const cors = evaluateCorsRequest(req.headers.origin);
  res.setHeader('Vary', 'Origin');
  if (cors.allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', cors.allowedOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS, HEAD');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, Range, X-Requested-With, x-gemini-api-key, x-focusflow-secret, x-focusflow-channel'
  );
  res.setHeader(
    'Access-Control-Expose-Headers',
    'Content-Range, Content-Length, Accept-Ranges, Content-Disposition, ETag'
  );
  if (req.method === 'OPTIONS') {
    if (cors.rejectedOrigin) {
      return res.sendStatus(403);
    }
    return res.sendStatus(204);
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (
    req.path.startsWith('/api/') &&
    req.path !== '/api/clipcut/thumb' &&
    req.path !== '/api/clipcut/video'
  ) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

// Non-blocking async Gzip compression for >=1KB JSON/text API responses (skips SSE & binary media)
app.use((req: Request, res: Response, next: NextFunction) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (
    !acceptEncoding.includes('gzip') ||
    req.path === '/api/generate-scripts-stream' ||
    req.path.startsWith('/api/voice-over/render-video') ||
    req.path.startsWith('/api/voice-over/convert-mp3') ||
    req.path === '/api/clipcut/queue/stream' ||
    req.path === '/api/clipcut/analisis/progress' ||
    req.path === '/api/clipcut/video' ||
    req.path === '/api/clipcut/thumb' ||
    req.path.includes('/download')
  ) {
    return next();
  }

  const originalSend = res.send.bind(res);
  res.send = ((body?: any): Response => {
    try {
      if (
        res.headersSent ||
        res.writableEnded ||
        res.statusCode === 204 ||
        res.statusCode === 304 ||
        res.getHeader('Content-Encoding')
      ) {
        return originalSend(body);
      }

      const contentType = String(res.getHeader('Content-Type') || '').toLowerCase();
      const isTextual =
        !contentType ||
        contentType.includes('application/json') ||
        contentType.startsWith('text/') ||
        contentType.includes('application/javascript') ||
        contentType.includes('image/svg+xml') ||
        contentType.includes('application/manifest+json');

      if (!isTextual || contentType.includes('text/event-stream')) {
        return originalSend(body);
      }

      let rawBuf: Buffer | null = null;
      if (Buffer.isBuffer(body)) {
        rawBuf = body;
      } else if (typeof body === 'string') {
        rawBuf = Buffer.from(body, 'utf8');
      }

      if (!rawBuf || rawBuf.length < 1024) {
        return originalSend(body);
      }

      const rawRef = rawBuf;
      zlib.gzip(rawRef, { level: zlib.constants.Z_BEST_SPEED }, (gzErr, compressed) => {
        if (res.headersSent || res.writableEnded) return;
        if (gzErr || !compressed || compressed.length >= rawRef.length) {
          originalSend(rawRef);
          return;
        }
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', String(compressed.length));
        originalSend(compressed);
      });
      return res;
    } catch {
      return originalSend(body);
    }
  }) as any;

  next();
});

// Helper for timeout handling (clears timer once settled to avoid dangling timers)
function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs = 60000,
  errorMsg = 'Permintaan ke layanan AI melebihi batas waktu (timeout). Silakan coba kembali.'
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<T>((_, reject) => {
    timer = setTimeout(() => {
      const err: any = new Error(errorMsg);
      err.status = 504;
      reject(err);
    }, timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function attachRequestAbortSignal(res: Response): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableFinished) {
      controller.abort();
    }
  };
  res.on('close', onClose);
  return {
    signal: controller.signal,
    cleanup: () => {
      res.off('close', onClose);
    },
  };
}

function isPlainObject(val: unknown): boolean {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

// Propagate user-supplied Gemini API key header to ClipCut async execution context
app.use('/api/clipcut', (req: Request, _res: Response, next: NextFunction) => {
  const hdrKey =
    typeof req.headers['x-gemini-api-key'] === 'string'
      ? req.headers['x-gemini-api-key']
      : undefined;
  runWithClipcutGeminiKey(hdrKey, () => next());
});

// ClipCut raw binary upload streams must be registered before express.json()
app.use(createClipcutRawMediaUploadRouter());
app.use(createClipcutRawBankUploadRouter());

// Increase body limit for base64 images (up to 35MB total payload for up to 10 photos)
app.use(express.json({ limit: '35mb' }));
app.use(express.urlencoded({ extended: true, limit: '35mb' }));

// Lightweight sliding-window rate guard for heavy AI endpoints (protects published server without blocking normal batch use)
const HEAVY_AI_ROUTES = new Set([
  '/api/extract-product',
  '/api/generate-scripts',
  '/api/generate-scripts-stream',
  '/api/voice-over/generate',
  '/api/creator/generate-script',
  '/api/creator/analyze-video',
  '/api/creator/transcribe-audio',
]);
const aiRateBuckets = new Map<string, number[]>();
const AI_RATE_WINDOW_MS = 60_000;
const AI_RATE_MAX_REQ = 45;

app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.method !== 'POST' || !HEAVY_AI_ROUTES.has(req.path)) {
    return next();
  }
  const clientIp = (req.ip || req.socket.remoteAddress || 'unknown').replace(/^::ffff:/, '');
  if (clientIp === '127.0.0.1' || clientIp === '::1') {
    return next();
  }
  const now = Date.now();
  const prev = aiRateBuckets.get(clientIp) || [];
  const recent = prev.filter((ts) => now - ts < AI_RATE_WINDOW_MS);
  if (recent.length >= AI_RATE_MAX_REQ) {
    const oldest = recent[0] || now;
    const retrySec = Math.max(1, Math.ceil((AI_RATE_WINDOW_MS - (now - oldest)) / 1000));
    res.setHeader('Retry-After', String(retrySec));
    return res.status(429).json({
      error: `Terlalu banyak permintaan AI dalam 1 menit. Tunggu ${retrySec} detik lalu coba kembali.`,
    });
  }
  recent.push(now);
  aiRateBuckets.set(clientIp, recent);
  if (aiRateBuckets.size > 500) {
    for (const [k, stamps] of aiRateBuckets.entries()) {
      if (!stamps.some((ts) => now - ts < AI_RATE_WINDOW_MS)) {
        aiRateBuckets.delete(k);
      }
    }
  }
  next();
});

// Health Check
app.get('/api/health', async (_req: Request, res: Response) => {
  const media = await getMediaBinariesStatus();
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptimeSec: Math.round(process.uptime()),
    runtime: 'node-server',
    appVersion: SERVER_APP_VERSION,
    buildTimestamp: SERVER_BUILD_TIMESTAMP,
    hasApiKey: !!process.env.GEMINI_API_KEY,
    supportsVoiceOver: true,
    hasFfmpeg: media.hasFfmpeg,
    hasFfprobe: media.hasFfprobe,
    supportsClipcut: media.supportsClipcut,
  });
});

// Test Gemini API Key (protected by active license)
app.post('/api/test-key', async (req: Request, res: Response) => {
  try {
    const { apiKey, model } = req.body;
    if (!apiKey || typeof apiKey !== 'string' || apiKey.trim().length === 0) {
      return res.status(400).json({ success: false, error: 'API Key wajib diisi.' });
    }
    const cleanKey = apiKey.trim().replace(/^["'`]|["'`]$/g, '').trim();
    const result = await testGeminiApiKey(cleanKey, typeof model === 'string' ? model.trim() : undefined);
    if (!result.valid) {
      return res.status(400).json({
        success: false,
        count: result.count || 0,
        isVerified: false,
        error: result.error || 'API Key tidak valid atau gagal diverifikasi.',
      });
    }
    return res.json({
      success: true,
      count: result.count || 1,
      isVerified: true,
      message: `Koneksi ke Google AI Studio berhasil! (${result.count || 1} kunci aktif)`,
    });
  } catch (_err: any) {
    return res.status(400).json({
      success: false,
      isVerified: false,
      error: 'Gagal memverifikasi API Key. Periksa format kunci atau koneksi Anda.',
    });
  }
});

// 1. EXTRACT PRODUCT INFO
app.post('/api/extract-product', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { inputMode = 'mixed', textDescription, productUrl, images } = req.body as ExtractProductRequest;

    // Filter active inputs strictly according to the active tab chosen by the user
    const isImageMode = inputMode === 'images';
    const isUrlMode = inputMode === 'url';
    const isTextMode = inputMode === 'text';
    const isMixedMode = inputMode === 'mixed';

    const rawText = isTextMode || isMixedMode ? textDescription?.trim() : undefined;
    const targetUrl = isUrlMode || isMixedMode ? productUrl?.trim() : undefined;
    const candidateImages = isImageMode || isMixedMode ? images : undefined;

    if (!rawText && !targetUrl && (!candidateImages || candidateImages.length === 0)) {
      const modeLabels: Record<string, string> = {
        images: 'minimal satu foto produk pada tab Foto.',
        url: 'tautan produk pada tab Link.',
        text: 'deskripsi teks pada tab Teks.',
        mixed: 'minimal satu sumber informasi produk (foto, link, atau teks).',
      };
      return res.status(400).json({
        error: `Harap sertakan ${modeLabels[inputMode] || 'sumber informasi produk.'}`,
      });
    }

    // Validate text length if text is active
    if (rawText && rawText.length > 10000) {
      return res.status(400).json({
        error: 'Deskripsi teks melebihi batas maksimum 10.000 karakter.',
      });
    }

    // Validate images if images are active
    const validatedImages: Array<{ mimeType: string; base64Data: string; name: string }> = [];
    if (candidateImages && Array.isArray(candidateImages)) {
      if (candidateImages.length > 10) {
        return res.status(400).json({
          error: 'Maksimum 10 gambar produk yang dapat diunggah sekaligus.',
        });
      }

      let totalSize = 0;
      const allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

      for (const img of candidateImages) {
        if (!img || typeof img.base64Data !== 'string' || !img.base64Data) {
          return res.status(400).json({
            error: `Data gambar "${img?.name || 'file'}" tidak valid atau kosong.`,
          });
        }
        if (!allowedMimes.includes(img.mimeType?.toLowerCase())) {
          return res.status(400).json({
            error: `Format gambar "${img.name || 'file'}" tidak didukung. Gunakan JPG, PNG, atau WEBP.`,
          });
        }
        // Approximate base64 size check
        const approxBytes = Math.ceil((img.base64Data.length * 3) / 4);
        if (approxBytes > 10 * 1024 * 1024) {
          return res.status(400).json({
            error: `Gambar "${img.name || 'file'}" melebihi batas 10 MB.`,
          });
        }
        totalSize += approxBytes;
        validatedImages.push({
          mimeType: img.mimeType,
          base64Data: img.base64Data,
          name: img.name || 'product-image',
        });
      }

      if (totalSize > 30 * 1024 * 1024) {
        return res.status(400).json({
          error: 'Total ukuran seluruh gambar melebihi batas 30 MB.',
        });
      }
    }

    // Process URL if URL is active
    let urlData: ScrapedPageResult | undefined = undefined;
    let urlWarning: string | undefined = undefined;

    if (targetUrl) {
      urlData = await safeFetchProductPage(targetUrl);
      if (!urlData.success && !urlData.extractedProductTitle) {
        urlWarning =
          urlData.error ||
          'Sebagian informasi tidak bisa diambil otomatis dari URL produk. Silakan lengkapi brief di bawah.';
      }
    }

    const customApiKey =
      (req.body as any)?.apiKey || (req.headers['x-gemini-api-key'] as string) || undefined;

    const preferredModel = (req.body as any)?.preferredModel || (req.body as any)?.model || undefined;

    // Call Gemini for multimodal & text extraction with explicit inputMode
    const { signal, cleanup } = attachRequestAbortSignal(res);
    let extractResult: { brief: ProductBrief; notes: string; conflicts: string[] };
    try {
      extractResult = await withTimeout(
        extractProductBrief({
          inputMode,
          textDescription: rawText,
          urlData,
          images: validatedImages,
          customApiKey,
          preferredModel,
          signal,
        }),
        60000,
        'Ekstraksi brief produk melebihi batas waktu (timeout). Silakan periksa koneksi internet atau coba kembali.'
      );
    } finally {
      cleanup();
    }
    if (signal.aborted && (res.writableEnded || res.destroyed)) return;
    const { brief, notes, conflicts } = extractResult;

    // Zero out conflicts if user explicitly ran extraction from a single-source tab (images, url, text)
    const isSingleSource = inputMode === 'images' || inputMode === 'url' || inputMode === 'text';
    const finalConflicts: string[] = isSingleSource
      ? []
      : (conflicts || []).map((c: any) => {
          if (typeof c === 'string') return c;
          if (typeof c === 'object' && c !== null) {
            if (c.field && c.detail) return `${c.field}: ${c.detail}`;
            return c.detail || c.conflict || c.description || c.message || JSON.stringify(c);
          }
          return String(c);
        });
    brief.conflicts = finalConflicts;
    brief.activeSourceMode = inputMode;

    // Isolate platform indicator only to url or mixed mode where url is actually provided
    const resolvedPlatform = (isUrlMode || (isMixedMode && targetUrl)) ? (urlData?.platform || brief.platform) : undefined;
    brief.platform = resolvedPlatform;

    const responseData: ExtractProductResponse = {
      productBrief: brief,
      platform: resolvedPlatform,
      inputMode,
      extractedFromUrl: !!(targetUrl && urlData && (urlData.success || urlData.extractedProductTitle)),
      extractedFromImages: candidateImages ? validatedImages.length : 0,
      sourceNotes: notes,
      conflictsFound: finalConflicts,
      warning: urlWarning,
    };

    res.json(responseData);
  } catch (error: any) {
    next(error);
  }
});

// 2. GENERATE SCRIPTS
app.post('/api/generate-scripts', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { productBrief, config, previousWaveContext } = req.body as GenerateScriptsRequest;
    const customApiKey =
      (req.body as any)?.apiKey || (req.headers['x-gemini-api-key'] as string) || undefined;

    if (!productBrief || !productBrief.name) {
      return res.status(400).json({
        error: 'Data brief produk tidak lengkap. Harap isi minimal nama dan deskripsi produk.',
      });
    }

    if (!config || !config.scriptCount || !config.durationSeconds) {
      return res.status(400).json({
        error: 'Konfigurasi generator (jumlah skrip dan durasi) wajib disertakan.',
      });
    }

    // Clamp scriptCount between 1 and 30
    config.scriptCount = Math.max(1, Math.min(30, Math.floor(config.scriptCount)));
    const preferredModel = (req.body as any)?.preferredModel || (req.body as any)?.model || undefined;

    // Generate scripts using Gemini with timeout & client disconnect abort propagation
    const { signal, cleanup } = attachRequestAbortSignal(res);
    let scripts;
    try {
      scripts = await withTimeout(
        generateScripts({
          productBrief,
          config,
          customApiKey,
          preferredModel,
          previousWaveContext,
          signal,
        }),
        160000,
        'Pembuatan skrip melebihi batas waktu (timeout). Silakan kurangi jumlah skrip atau coba kembali.'
      );
    } finally {
      cleanup();
    }
    if (signal.aborted && (res.writableEnded || res.destroyed)) return;

    const responseData: GenerateScriptsResponse = {
      productBrief,
      scripts,
    };

    res.json(responseData);
  } catch (error: any) {
    if (res.writableEnded || res.destroyed) return;
    next(error);
  }
});

// 2b. GENERATE SCRIPTS (REAL-TIME SSE STREAMING)
app.post('/api/generate-scripts-stream', async (req: Request, res: Response) => {
  let keepaliveTimer: NodeJS.Timeout | undefined;
  let isClientClosed = false;
  const abortController = new AbortController();

  try {
    const { productBrief, config, previousWaveContext } = req.body as GenerateScriptsRequest;
    const customApiKey =
      (req.body as any)?.apiKey || (req.headers['x-gemini-api-key'] as string) || undefined;
    const preferredModel = (req.body as any)?.preferredModel || (req.body as any)?.model || undefined;

    if (!productBrief || !productBrief.name) {
      return res.status(400).json({
        error: 'Data brief produk tidak lengkap. Harap isi minimal nama dan deskripsi produk.',
      });
    }

    if (!config || !config.scriptCount || !config.durationSeconds) {
      return res.status(400).json({
        error: 'Konfigurasi generator (jumlah skrip dan durasi) wajib disertakan.',
      });
    }

    // Set Server-Sent Events headers
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const flushSse = () => {
      try {
        if (typeof (res as any).flush === 'function') {
          (res as any).flush();
        }
      } catch {
        // ignore flush errors
      }
    };

    // Signal immediately that SSE stream is open to prevent proxy buffering
    res.write(': stream-open\n\n');
    flushSse();

    // Send SSE keepalive comments every 5s so reverse proxies never drop idle connections
    keepaliveTimer = setInterval(() => {
      if (isClientClosed || res.writableEnded) {
        if (keepaliveTimer) clearInterval(keepaliveTimer);
        return;
      }
      try {
        res.write(': keepalive\n\n');
        flushSse();
      } catch {
        if (keepaliveTimer) clearInterval(keepaliveTimer);
      }
    }, 5000);

    // Detect real client disconnect on response stream (avoid premature req.on('close') on consumed body)
    res.on('close', () => {
      if (!res.writableEnded) {
        isClientClosed = true;
        abortController.abort();
        if (keepaliveTimer) clearInterval(keepaliveTimer);
      }
    });

    config.scriptCount = Math.max(1, Math.min(30, Math.floor(config.scriptCount)));

    const scripts = await generateScriptsStream({
      productBrief,
      config,
      customApiKey,
      preferredModel,
      previousWaveContext,
      signal: abortController.signal,
      onChunk: (text) => {
        if (isClientClosed || res.writableEnded) return;
        try {
          res.write(`event: chunk\ndata: ${JSON.stringify({ text })}\n\n`);
          flushSse();
        } catch {
          // ignore write error on closed socket
        }
      },
      onScriptReady: (script) => {
        if (isClientClosed || res.writableEnded) return;
        try {
          res.write(`event: script\ndata: ${JSON.stringify({ script })}\n\n`);
          flushSse();
        } catch {
          // ignore write error on closed socket
        }
      },
    });

    if (!isClientClosed && !res.writableEnded) {
      res.write(`event: done\ndata: ${JSON.stringify({ productBrief, scripts })}\n\n`);
      flushSse();
      res.end();
    }
  } catch (error: any) {
    if (isClientClosed && abortController.signal.aborted) {
      return;
    }

    const rawMsg = error?.message || 'Terjadi kesalahan saat memproduksi skrip.';
    const sanitizedMsg = sanitizeServerErrorText(rawMsg);
    const isMissingKey =
      Boolean(error?.isMissingKey) ||
      error?.status === 401 ||
      sanitizedMsg.includes('API Key Google AI Studio belum diatur');
    const isQuota =
      Boolean(error?.isQuotaExhausted) ||
      error?.status === 429 ||
      sanitizedMsg.includes('TOKEN_QUOTA_EXHAUSTED') ||
      sanitizedMsg.includes('429') ||
      sanitizedMsg.includes('RESOURCE_EXHAUSTED');
    const isProxyDisabled = isGeminiProxyDisabledError({ message: rawMsg });
    const msg = isProxyDisabled
      ? 'API Key atau jalur akses Gemini menolak metode generateContent (PROXY_GENERATION_DISABLED). Pastikan Anda menggunakan API Key Google AI Studio yang aktif (format AIzaSy...) atau perbarui API Key di menu Profil.'
      : sanitizedMsg;
    const status = isMissingKey ? 401 : isQuota ? 429 : isProxyDisabled ? 400 : (error?.status || 500);

    if (isMissingKey) {
      console.info('[API Stream Auth Notice]', msg);
    } else {
      console.error('[API Stream Error]', msg);
    }
    try {
      if (!res.writableEnded) {
        res.write(
          `event: error\ndata: ${JSON.stringify({
            error: msg,
            status,
            isQuota,
            isMissingKey,
          })}\n\n`
        );
        res.end();
      }
    } catch {
      if (!res.headersSent) {
        res.status(status).json({ error: msg, isMissingKey, isQuotaExhausted: isQuota });
      }
    }
  } finally {
    if (keepaliveTimer) {
      clearInterval(keepaliveTimer);
    }
  }
});

// 3. REFINE SINGLE SCRIPT
app.post('/api/refine-script', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { script, productBrief, config, refinementType, customInstruction } =
      req.body as RefineScriptRequest;
    const customApiKey =
      (req.body as any)?.apiKey || (req.headers['x-gemini-api-key'] as string) || undefined;
    const preferredModel = (req.body as any)?.preferredModel || (req.body as any)?.model || undefined;

    if (!script || !productBrief || !config || !refinementType) {
      return res.status(400).json({
        error: 'Parameter perbaikan skrip tidak lengkap.',
      });
    }

    const { signal, cleanup } = attachRequestAbortSignal(res);
    let refinedScript;
    try {
      refinedScript = await withTimeout(
        refineSingleScript({
          script,
          productBrief,
          config,
          refinementType,
          customInstruction,
          customApiKey,
          preferredModel,
          signal,
        }),
        45000,
        'Penyempurnaan skrip melebihi batas waktu (timeout). Silakan coba kembali.'
      );
    } finally {
      cleanup();
    }
    if (signal.aborted && (res.writableEnded || res.destroyed)) return;

    const responseData: RefineScriptResponse = {
      script: refinedScript,
    };

    res.json(responseData);
  } catch (error: any) {
    if (res.writableEnded || res.destroyed) return;
    next(error);
  }
});

// 3B. GENERATE SCRIPT EXTRA (TEKS OVERLAY HOOK / CAPTION + TAGAR)
app.post('/api/generate-script-extras', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { script, productBrief, extraType } = req.body as {
      script?: any;
      productBrief?: ProductBrief;
      extraType?: 'overlay' | 'caption';
    };
    const customApiKey =
      (req.body as any)?.apiKey || (req.headers['x-gemini-api-key'] as string) || undefined;
    const preferredModel = (req.body as any)?.preferredModel || (req.body as any)?.model || undefined;

    if (!isPlainObject(script) || (extraType !== 'overlay' && extraType !== 'caption')) {
      return res.status(400).json({
        error: 'Parameter pembuatan teks overlay / caption tidak valid.',
      });
    }

    const { signal, cleanup } = attachRequestAbortSignal(res);
    let result;
    try {
      result = await withTimeout(
        generateScriptExtras({
          script,
          productBrief,
          extraType,
          customApiKey,
          preferredModel,
          signal,
        }),
        30000,
        'Pembuatan teks melebihi batas waktu (timeout). Silakan coba kembali.'
      );
    } finally {
      cleanup();
    }
    if (signal.aborted && (res.writableEnded || res.destroyed)) return;

    res.json(result);
  } catch (error: any) {
    if (res.writableEnded || res.destroyed) return;
    next(error);
  }
});

// 3C. GENERATE TELEPROMPTER FORMAT (KODE INTONASI FRASA SEMANTIK + KATA KUNCI)
app.post('/api/scripts/teleprompter-format', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { script, productBrief } = req.body as {
      script?: any;
      productBrief?: ProductBrief;
    };
    const customApiKey =
      (req.body as any)?.apiKey || (req.headers['x-gemini-api-key'] as string) || undefined;
    const preferredModel = (req.body as any)?.preferredModel || (req.body as any)?.model || undefined;

    if (!isPlainObject(script) || (!script.voiceoverOnly && (!Array.isArray(script.segments) || script.segments.length === 0))) {
      return res.status(400).json({
        error: 'Data skrip tidak lengkap untuk memformat teleprompter.',
      });
    }

    const { signal, cleanup } = attachRequestAbortSignal(res);
    let result;
    try {
      result = await withTimeout(
        generateTeleprompterFormat({
          script,
          productBrief,
          customApiKey,
          preferredModel,
          signal,
        }),
        30000,
        'Pembuatan format teleprompter melebihi batas waktu (timeout). Silakan coba kembali.'
      );
    } finally {
      cleanup();
    }
    if (signal.aborted && (res.writableEnded || res.destroyed)) return;

    res.json(result);
  } catch (error: any) {
    if (res.writableEnded || res.destroyed) return;
    next(error);
  }
});

// 4. VOICE OVER: ANALYZE PERSONAL MICROPHONE RECORDING
app.post('/api/voice-over/analyze-voice', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { audioBase64, mimeType, profileName, durationSeconds } = req.body as AnalyzeVoiceRequest;
    const customApiKey =
      (req.body as any)?.apiKey || (req.headers['x-gemini-api-key'] as string) || undefined;

    if (!audioBase64 || typeof audioBase64 !== 'string') {
      return res.status(400).json({ error: 'Rekaman audio tidak ditemukan. Harap rekam suara terlebih dahulu.' });
    }
    const approxBytes = Math.ceil((audioBase64.length * 3) / 4);
    if (approxBytes > 12 * 1024 * 1024) {
      return res.status(400).json({ error: 'Ukuran rekaman audio melebihi batas maksimum 12 MB.' });
    }

    const { signal, cleanup } = attachRequestAbortSignal(res);
    let result;
    try {
      result = await withTimeout(
        analyzePersonalVoiceRecording({
          audioBase64,
          mimeType: mimeType || 'audio/webm',
          profileName: profileName || 'Suara Saya',
          durationSeconds: Number(durationSeconds) || 5,
          customApiKey,
          signal,
        }),
        45000,
        'Analisis karakter suara melebihi batas waktu (timeout). Silakan coba kembali.'
      );
    } finally {
      cleanup();
    }
    if (signal.aborted && (res.writableEnded || res.destroyed)) return;

    res.json(result);
  } catch (error: any) {
    if (res.writableEnded || res.destroyed) return;
    next(error);
  }
});

// 5. VOICE OVER: PREVIEW PRESET VOICE
app.post('/api/voice-over/preview', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { voiceId } = req.body as PreviewVoiceRequest;
    const customApiKey =
      (req.body as any)?.apiKey || (req.headers['x-gemini-api-key'] as string) || undefined;

    if (!voiceId || !isValidPresetVoiceId(voiceId)) {
      return res.status(400).json({ error: 'Pilihan suara bawaan tidak valid.' });
    }

    const { signal, cleanup } = attachRequestAbortSignal(res);
    let result;
    try {
      result = await withTimeout(
        previewPresetVoice({ voiceId, customApiKey, signal }),
        35000,
        'Memuat preview suara melebihi batas waktu (timeout). Silakan coba kembali.'
      );
    } finally {
      cleanup();
    }
    if (signal.aborted && (res.writableEnded || res.destroyed)) return;

    res.json(result);
  } catch (error: any) {
    if (res.writableEnded || res.destroyed) return;
    next(error);
  }
});

// 6. VOICE OVER: GENERATE VOICE OVER AUDIO
app.post('/api/voice-over/generate', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = req.body as GenerateVoiceOverRequest;
    const customApiKey =
      (req.body as any)?.apiKey || (req.headers['x-gemini-api-key'] as string) || undefined;

    const cleanText = (body?.text || '').trim();
    if (!cleanText) {
      return res.status(400).json({ error: 'Teks Voice Over wajib diisi sebelum membuat audio.' });
    }
    if (cleanText.length > 60000) {
      return res.status(400).json({ error: 'Teks Voice Over melebihi batas maksimum 60.000 karakter.' });
    }

    const presetVoice = isValidPresetVoiceId(body.presetVoice) ? body.presetVoice : 'Kore';
    const style = isValidVoiceStyleId(body.style) ? body.style : 'review_jujur_ekspresif';
    const pace = isValidVoicePaceId(body.pace) ? body.pace : 'normal_natural';
    const accent = isValidVoiceAccentId(body.accent) ? body.accent : 'netral_indonesia';
    const voiceMode = body.voiceMode === 'personal' ? 'personal' : 'preset';
    const pronunciationRules = normalizeVoiceOverPronunciationRules(body.pronunciationRules);
    const estimatedChunks = Math.max(1, Math.ceil(cleanText.length / 2200));
    const voTimeoutMs = Math.min(360000, Math.max(60000, estimatedChunks * 45000));

    const { signal, cleanup } = attachRequestAbortSignal(res);
    let result;
    try {
      result = await withTimeout(
        generateVoiceOverAudio({
          text: cleanText,
          voiceMode,
          presetVoice,
          personalProfile: body.personalProfile || null,
          style,
          pace,
          accent,
          pronunciationRules,
          customApiKey,
          signal,
        }),
        voTimeoutMs,
        'Pembuatan audio Voice Over melebihi batas waktu (timeout). Silakan coba kembali.'
      );
    } finally {
      cleanup();
    }
    if (signal.aborted && (res.writableEnded || res.destroyed)) return;

    res.json(result);
  } catch (error: any) {
    if (res.writableEnded || res.destroyed) return;
    next(error);
  }
});

// 7. VOICE OVER: RENDER MP4 VIDEO FOR TIKTOK (CONCEPT TITLE FRAME + AUDIO)
interface VideoRenderUploadSession {
  tmpDir: string;
  imagePath: string;
  audioRawPath: string;
  totalBytes: number;
  createdAt: number;
}

const videoRenderUploadSessions = new Map<string, VideoRenderUploadSession>();
const MAX_VIDEO_UPLOAD_BYTES = 120 * 1024 * 1024;
const VIDEO_UPLOAD_TTL_MS = 10 * 60 * 1000;

async function cleanupStaleVideoUploadSessions() {
  const now = Date.now();
  for (const [id, session] of videoRenderUploadSessions.entries()) {
    if (now - session.createdAt > VIDEO_UPLOAD_TTL_MS) {
      videoRenderUploadSessions.delete(id);
      await fs.rm(session.tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

app.post('/api/voice-over/render-video', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { imageBase64, audioBase64 } = req.body as {
      imageBase64?: string;
      audioBase64?: string;
    };

    if (!imageBase64 || !audioBase64) {
      return res.status(400).json({ error: 'Frame gambar dan audio Voice Over wajib tersedia.' });
    }

    const totalBytes = Math.ceil(((imageBase64.length + audioBase64.length) * 3) / 4);
    if (totalBytes > 24 * 1024 * 1024) {
      return res.status(413).json({ error: 'Ukuran data video melebihi batas payload tunggal.' });
    }

    const mp4Buffer = await withTimeout(
      renderConceptVideoMp4({ imageBase64, audioBase64 }),
      240000,
      'Pembuatan file video MP4 melebihi batas waktu (timeout). Silakan coba kembali.'
    );

    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Length', String(mp4Buffer.length));
    res.send(mp4Buffer);
  } catch (error: any) {
    next(error);
  }
});

app.post('/api/voice-over/render-video/init', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await cleanupStaleVideoUploadSessions();
    const { imageBase64 } = req.body as { imageBase64?: string };
    const cleanImage = (imageBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
    if (!cleanImage) {
      return res.status(400).json({ error: 'Frame gambar video wajib tersedia.' });
    }

    const imageBuffer = Buffer.from(cleanImage, 'base64');
    if (imageBuffer.length < 32 || imageBuffer.length > 8 * 1024 * 1024) {
      return res.status(400).json({ error: 'Ukuran frame gambar video tidak valid.' });
    }

    const uploadId = crypto.randomUUID();
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vo-video-chunk-'));
    const imagePath = path.join(tmpDir, 'frame.png');
    const audioRawPath = path.join(tmpDir, 'audio.bin');
    await fs.writeFile(imagePath, imageBuffer);

    videoRenderUploadSessions.set(uploadId, {
      tmpDir,
      imagePath,
      audioRawPath,
      totalBytes: 0,
      createdAt: Date.now(),
    });

    res.json({ uploadId });
  } catch (error: any) {
    next(error);
  }
});

app.post('/api/voice-over/render-video/chunk', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { uploadId, chunkBase64 } = req.body as {
      uploadId?: string;
      chunkBase64?: string;
    };
    if (!uploadId || !chunkBase64) {
      return res.status(400).json({ error: 'Parameter chunk upload video tidak lengkap.' });
    }

    const session = videoRenderUploadSessions.get(uploadId);
    if (!session) {
      return res.status(404).json({ error: 'Sesi upload render video tidak ditemukan atau sudah kedaluwarsa.' });
    }

    const cleanChunk = chunkBase64.replace(/^data:[^;]+;base64,/, '').trim();
    const chunkBuf = Buffer.from(cleanChunk, 'base64');
    if (session.totalBytes + chunkBuf.length > MAX_VIDEO_UPLOAD_BYTES) {
      videoRenderUploadSessions.delete(uploadId);
      await fs.rm(session.tmpDir, { recursive: true, force: true }).catch(() => {});
      return res.status(413).json({ error: 'Ukuran total audio Voice Over melebihi batas maksimum 120 MB.' });
    }

    await fs.appendFile(session.audioRawPath, chunkBuf);
    session.totalBytes += chunkBuf.length;
    res.json({ ok: true, receivedBytes: session.totalBytes });
  } catch (error: any) {
    next(error);
  }
});

app.post('/api/voice-over/render-video/finish', async (req: Request, res: Response, next: NextFunction) => {
  const { uploadId } = (req.body || {}) as { uploadId?: string };
  if (!uploadId) {
    return res.status(400).json({ error: 'uploadId render video wajib diisi.' });
  }
  const session = videoRenderUploadSessions.get(uploadId);
  if (!session) {
    return res.status(404).json({ error: 'Sesi upload render video tidak ditemukan atau sudah selesai.' });
  }
  videoRenderUploadSessions.delete(uploadId);

  try {
    if (session.totalBytes < 32) {
      return res.status(400).json({ error: 'Data audio Voice Over kosong.' });
    }

    const fh = await fs.open(session.audioRawPath, 'r');
    const headBuf = Buffer.alloc(16);
    try {
      await fh.read(headBuf, 0, 16, 0);
    } finally {
      await fh.close();
    }

    const ext = detectAudioExtension(headBuf);
    const typedAudioPath = path.join(session.tmpDir, `audio.${ext}`);
    await fs.rename(session.audioRawPath, typedAudioPath);
    const outputPath = path.join(session.tmpDir, 'output.mp4');

    const mp4Buffer = await withTimeout(
      renderConceptVideoMp4FromFiles({
        imagePath: session.imagePath,
        audioPath: typedAudioPath,
        outputPath,
      }),
      360000,
      'Pembuatan file video MP4 melebihi batas waktu (timeout). Silakan coba kembali.'
    );

    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Length', String(mp4Buffer.length));
    res.send(mp4Buffer);
  } catch (error: any) {
    next(error);
  } finally {
    await fs.rm(session.tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});

app.post('/api/voice-over/render-video/abort', async (req: Request, res: Response) => {
  const { uploadId } = (req.body || {}) as { uploadId?: string };
  if (uploadId) {
    const session = videoRenderUploadSessions.get(uploadId);
    if (session) {
      videoRenderUploadSessions.delete(uploadId);
      await fs.rm(session.tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }
  res.json({ ok: true });
});

// 7B. VOICE OVER: CONVERT AUDIO TO HIGH-QUALITY MP3 (KHUSUS KONTEN KREATOR)
interface Mp3ConvertUploadSession {
  tmpDir: string;
  audioRawPath: string;
  totalBytes: number;
  createdAt: number;
}

const mp3ConvertUploadSessions = new Map<string, Mp3ConvertUploadSession>();
const MAX_MP3_UPLOAD_BYTES = 120 * 1024 * 1024;
const MP3_UPLOAD_TTL_MS = 10 * 60 * 1000;

async function cleanupStaleMp3UploadSessions() {
  const now = Date.now();
  for (const [id, session] of mp3ConvertUploadSessions.entries()) {
    if (now - session.createdAt > MP3_UPLOAD_TTL_MS) {
      mp3ConvertUploadSessions.delete(id);
      await fs.rm(session.tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

const rawAudioBodyParser = express.raw({
  type: ['application/octet-stream', 'audio/*'],
  limit: '2mb',
});

app.post(
  '/api/voice-over/convert-mp3',
  rawAudioBodyParser,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      let audioBuffer: Buffer | null = null;
      if (Buffer.isBuffer(req.body)) {
        audioBuffer = req.body;
      } else if (typeof (req.body as any)?.audioBase64 === 'string') {
        const cleanAudio = (req.body as any).audioBase64
          .replace(/^data:[^;]+;base64,/, '')
          .trim();
        if (cleanAudio) {
          audioBuffer = Buffer.from(cleanAudio, 'base64');
        }
      }

      if (!audioBuffer || audioBuffer.length < 32) {
        return res.status(400).json({ error: 'Data audio Voice Over wajib tersedia.' });
      }
      if (audioBuffer.length > 24 * 1024 * 1024) {
        return res.status(413).json({ error: 'Ukuran audio melebihi batas payload tunggal.' });
      }

      const mp3Buffer = await withTimeout(
        convertAudioBufferToMp3(audioBuffer),
        120000,
        'Konversi audio MP3 melebihi batas waktu (timeout). Silakan coba kembali.'
      );

      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Content-Length', String(mp3Buffer.length));
      res.send(mp3Buffer);
    } catch (error: any) {
      next(error);
    }
  }
);

app.post('/api/voice-over/convert-mp3/init', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    await cleanupStaleMp3UploadSessions();
    const uploadId = crypto.randomUUID();
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vo-mp3-chunk-'));
    const audioRawPath = path.join(tmpDir, 'audio.bin');

    mp3ConvertUploadSessions.set(uploadId, {
      tmpDir,
      audioRawPath,
      totalBytes: 0,
      createdAt: Date.now(),
    });

    res.json({ uploadId });
  } catch (error: any) {
    next(error);
  }
});

app.post(
  '/api/voice-over/convert-mp3/chunk',
  rawAudioBodyParser,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      let uploadId = typeof req.query.uploadId === 'string' ? req.query.uploadId.trim() : '';
      let chunkBuf: Buffer | null = null;

      if (Buffer.isBuffer(req.body)) {
        chunkBuf = req.body;
      } else if (req.body && typeof req.body === 'object') {
        uploadId = uploadId || String((req.body as any).uploadId || '').trim();
        const chunkBase64 = (req.body as any).chunkBase64;
        if (typeof chunkBase64 === 'string' && chunkBase64.trim()) {
          const cleanChunk = chunkBase64.replace(/^data:[^;]+;base64,/, '').trim();
          chunkBuf = Buffer.from(cleanChunk, 'base64');
        }
      }

      if (!uploadId || !chunkBuf || chunkBuf.length === 0) {
        return res.status(400).json({ error: 'Parameter chunk upload audio MP3 tidak lengkap.' });
      }

      const session = mp3ConvertUploadSessions.get(uploadId);
      if (!session) {
        return res.status(404).json({
          error: 'Sesi upload konversi MP3 tidak ditemukan atau sudah kedaluwarsa.',
        });
      }

      if (session.totalBytes + chunkBuf.length > MAX_MP3_UPLOAD_BYTES) {
        mp3ConvertUploadSessions.delete(uploadId);
        await fs.rm(session.tmpDir, { recursive: true, force: true }).catch(() => {});
        return res.status(413).json({
          error: 'Ukuran total audio Voice Over melebihi batas maksimum 120 MB.',
        });
      }

      await fs.appendFile(session.audioRawPath, chunkBuf);
      session.totalBytes += chunkBuf.length;
      res.json({ ok: true, receivedBytes: session.totalBytes });
    } catch (error: any) {
      next(error);
    }
  }
);

app.post('/api/voice-over/convert-mp3/finish', async (req: Request, res: Response, next: NextFunction) => {
  const { uploadId } = (req.body || {}) as { uploadId?: string };
  if (!uploadId) {
    return res.status(400).json({ error: 'uploadId konversi MP3 wajib diisi.' });
  }
  const session = mp3ConvertUploadSessions.get(uploadId);
  if (!session) {
    return res.status(404).json({
      error: 'Sesi upload konversi MP3 tidak ditemukan atau sudah selesai.',
    });
  }
  mp3ConvertUploadSessions.delete(uploadId);

  try {
    if (session.totalBytes < 32) {
      return res.status(400).json({ error: 'Data audio Voice Over kosong.' });
    }

    const fh = await fs.open(session.audioRawPath, 'r');
    const headBuf = Buffer.alloc(16);
    try {
      await fh.read(headBuf, 0, 16, 0);
    } finally {
      await fh.close();
    }

    const ext = detectAudioExtension(headBuf);
    const typedAudioPath = path.join(session.tmpDir, `audio.${ext}`);
    await fs.rename(session.audioRawPath, typedAudioPath);
    const outputPath = path.join(session.tmpDir, 'output.mp3');

    const mp3Buffer = await withTimeout(
      convertAudioFileToMp3({
        audioPath: typedAudioPath,
        outputPath,
      }),
      180000,
      'Konversi file audio MP3 melebihi batas waktu (timeout). Silakan coba kembali.'
    );

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', String(mp3Buffer.length));
    res.send(mp3Buffer);
  } catch (error: any) {
    next(error);
  } finally {
    await fs.rm(session.tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});

app.post('/api/voice-over/convert-mp3/abort', async (req: Request, res: Response) => {
  const { uploadId } = (req.body || {}) as { uploadId?: string };
  if (uploadId) {
    const session = mp3ConvertUploadSessions.get(uploadId);
    if (session) {
      mp3ConvertUploadSessions.delete(uploadId);
      await fs.rm(session.tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }
  res.json({ ok: true });
});

// =========================================================================
// 8. KONTEN KREATOR FLOW ENDPOINTS (Isolated from Affiliator routes)
// =========================================================================

app.post('/api/creator/extract-url', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { url, urlRefType } = req.body as { url?: string; urlRefType?: any };
    if (!url || typeof url !== 'string' || !url.trim()) {
      return res.status(400).json({ error: 'Tautan URL wajib diisi.' });
    }
    if (url.trim().length > 2048) {
      return res.status(400).json({ error: 'Panjang tautan URL melebihi batas maksimum 2.048 karakter.' });
    }
    const { signal, cleanup } = attachRequestAbortSignal(res);
    let result;
    try {
      result = await withTimeout(
        extractCreatorUrlSource({ rawUrl: url, urlRefType, signal }),
        25000,
        'Pembacaan URL melebihi batas waktu.'
      );
    } finally {
      cleanup();
    }
    if (signal.aborted && (res.writableEnded || res.destroyed)) return;
    res.json(result);
  } catch (error: any) {
    if (res.writableEnded || res.destroyed) return;
    next(error);
  }
});

app.post('/api/creator/extract-file', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { fileName, mimeType, base64Data, preferredModel } = req.body as {
      fileName?: string;
      mimeType?: string;
      base64Data?: string;
      preferredModel?: string;
    };
    const customApiKey =
      (req.body as any)?.apiKey || (req.headers['x-gemini-api-key'] as string) || undefined;

    if (!fileName || !base64Data) {
      return res.status(400).json({ error: 'Nama file dan data dokumen wajib disertakan.' });
    }
    const approxBytes = Math.ceil((base64Data.length * 3) / 4);
    if (approxBytes > 16 * 1024 * 1024) {
      return res.status(400).json({ error: 'Ukuran file dokumen melebihi batas maksimum 15 MB.' });
    }

    const { signal, cleanup } = attachRequestAbortSignal(res);
    let result;
    try {
      result = await withTimeout(
        extractCreatorFileSource({
          fileName,
          mimeType,
          base64Data,
          customApiKey,
          preferredModel,
          signal,
        }),
        55000,
        'Ekstraksi dokumen melebihi batas waktu.'
      );
    } finally {
      cleanup();
    }
    if (signal.aborted && (res.writableEnded || res.destroyed)) return;
    res.json(result);
  } catch (error: any) {
    if (res.writableEnded || res.destroyed) return;
    next(error);
  }
});

app.post('/api/creator/transcribe-audio', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { audioBase64, mimeType, fileName, preferredModel } = req.body as {
      audioBase64?: string;
      mimeType?: string;
      fileName?: string;
      preferredModel?: string;
    };
    const customApiKey =
      (req.body as any)?.apiKey || (req.headers['x-gemini-api-key'] as string) || undefined;

    if (!audioBase64) {
      return res.status(400).json({ error: 'File audio wajib disertakan untuk ditranskripsikan.' });
    }
    const approxBytes = Math.ceil((audioBase64.length * 3) / 4);
    if (approxBytes > 16 * 1024 * 1024) {
      return res.status(400).json({ error: 'Ukuran file audio melebihi batas maksimum 15 MB.' });
    }

    const { signal, cleanup } = attachRequestAbortSignal(res);
    let result;
    try {
      result = await withTimeout(
        transcribeCreatorAudio({
          audioBase64,
          mimeType: mimeType || 'audio/mp3',
          fileName: fileName || 'audio',
          customApiKey,
          preferredModel,
          signal,
        }),
        75000,
        'Transkripsi audio melebihi batas waktu.'
      );
    } finally {
      cleanup();
    }
    if (signal.aborted && (res.writableEnded || res.destroyed)) return;
    res.json(result);
  } catch (error: any) {
    if (res.writableEnded || res.destroyed) return;
    next(error);
  }
});

app.post('/api/creator/analyze-image', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { base64Data, mimeType, fileName, preferredModel } = req.body as {
      base64Data?: string;
      mimeType?: string;
      fileName?: string;
      preferredModel?: string;
    };
    const customApiKey =
      (req.body as any)?.apiKey || (req.headers['x-gemini-api-key'] as string) || undefined;

    if (!base64Data || typeof base64Data !== 'string') {
      return res.status(400).json({ error: 'Data gambar tidak ditemukan.' });
    }
    const normalizedImageMime = (mimeType || 'image/jpeg').toLowerCase();
    if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(normalizedImageMime)) {
      return res.status(400).json({ error: 'Format gambar tidak didukung. Gunakan JPG, PNG, atau WEBP.' });
    }
    const approxImageBytes = Math.ceil((base64Data.length * 3) / 4);
    if (approxImageBytes > 10 * 1024 * 1024) {
      return res.status(400).json({ error: 'Ukuran file gambar melebihi batas maksimum 10 MB.' });
    }

    const { signal, cleanup } = attachRequestAbortSignal(res);
    let result;
    try {
      result = await withTimeout(
        analyzeCreatorImage({
          base64Data,
          mimeType: normalizedImageMime,
          fileName: fileName || 'gambar',
          customApiKey,
          preferredModel,
          signal,
        }),
        60000,
        'Analisis gambar melebihi batas waktu.'
      );
    } finally {
      cleanup();
    }
    if (signal.aborted && (res.writableEnded || res.destroyed)) return;
    res.json(result);
  } catch (error: any) {
    if (res.writableEnded || res.destroyed) return;
    next(error);
  }
});

app.post('/api/creator/analyze-video', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const {
      fileName,
      durationSeconds,
      dimensions,
      videoGoal,
      frames,
      videoBase64,
      videoMimeType,
      preferredModel,
    } = req.body as any;
    const customApiKey =
      (req.body as any)?.apiKey || (req.headers['x-gemini-api-key'] as string) || undefined;

    if ((!Array.isArray(frames) || frames.length === 0) && !videoBase64) {
      return res.status(400).json({ error: 'Tidak ada data video atau frame visual yang dikirim.' });
    }

    const allowedFrameMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (Array.isArray(frames) && frames.length > 0) {
      if (frames.length > 12) {
        return res.status(400).json({ error: 'Maksimum 12 frame video yang dapat dianalisis sekaligus.' });
      }
      for (const frame of frames) {
        if (!frame || typeof frame.base64Data !== 'string' || !frame.base64Data) {
          return res.status(400).json({ error: 'Salah satu frame video tidak valid atau kosong.' });
        }
        const fMime = String(frame.mimeType || 'image/jpeg').toLowerCase();
        if (!allowedFrameMimes.includes(fMime)) {
          return res.status(400).json({ error: 'Format gambar frame video tidak didukung.' });
        }
        if (Math.ceil((frame.base64Data.length * 3) / 4) > 4 * 1024 * 1024) {
          return res.status(400).json({ error: 'Ukuran satu frame video melebihi batas maksimum 4 MB.' });
        }
      }
    }

    if (videoBase64) {
      if (typeof videoBase64 !== 'string') {
        return res.status(400).json({ error: 'Data video tidak valid.' });
      }
      if (videoMimeType && !String(videoMimeType).toLowerCase().startsWith('video/')) {
        return res.status(400).json({ error: 'Format MIME file video tidak valid.' });
      }
      if (Math.ceil((videoBase64.length * 3) / 4) > 25 * 1024 * 1024) {
        return res.status(400).json({ error: 'Ukuran file video melebihi batas maksimum 25 MB.' });
      }
    }

    const { signal, cleanup } = attachRequestAbortSignal(res);
    let result;
    try {
      result = await withTimeout(
        analyzeCreatorVideo({
          fileName: fileName || 'video.mp4',
          durationSeconds,
          dimensions,
          videoGoal: videoGoal || 'Analisis isi video',
          frames,
          videoBase64,
          videoMimeType,
          customApiKey,
          preferredModel,
          signal,
        }),
        85000,
        'Analisis video melebihi batas waktu.'
      );
    } finally {
      cleanup();
    }
    if (signal.aborted && (res.writableEnded || res.destroyed)) return;
    res.json(result);
  } catch (error: any) {
    if (res.writableEnded || res.destroyed) return;
    next(error);
  }
});

app.post('/api/creator/generate-brief', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { sources, combinedContext, preferredModel } = req.body as any;
    const customApiKey =
      (req.body as any)?.apiKey || (req.headers['x-gemini-api-key'] as string) || undefined;

    if (!combinedContext || typeof combinedContext !== 'string' || !combinedContext.trim()) {
      return res.status(400).json({ error: 'Belum ada bahan valid untuk dianalisis menjadi brief.' });
    }
    if (combinedContext.length > 150000) {
      return res.status(400).json({ error: 'Total bahan teks melebihi batas maksimum 150.000 karakter.' });
    }

    const { signal, cleanup } = attachRequestAbortSignal(res);
    let brief;
    try {
      brief = await withTimeout(
        generateCreatorBrief({
          sources: Array.isArray(sources) ? sources : [],
          combinedContext,
          customApiKey,
          preferredModel,
          signal,
        }),
        85000,
        'Penyusunan brief melebihi batas waktu.'
      );
    } finally {
      cleanup();
    }
    if (signal.aborted && (res.writableEnded || res.destroyed)) return;
    res.json({ brief });
  } catch (error: any) {
    if (res.writableEnded || res.destroyed) return;
    next(error);
  }
});

app.post('/api/creator/generate-script', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { brief, settings, combinedContext, versionNumber, variationNote, preferredModel, mode, engine } =
      req.body as any;
    const customApiKey =
      (req.body as any)?.apiKey || (req.headers['x-gemini-api-key'] as string) || undefined;

    if (mode && mode !== 'creator') {
      return res.status(400).json({
        error: 'Endpoint Mesin Creator tidak dapat digunakan untuk mode non-creator.',
      });
    }

    if (!brief || !settings) {
      return res.status(400).json({ error: 'Brief dan pengaturan skrip wajib tersedia.' });
    }

    const durPreset = settings?.foundation?.durationPreset;
    const durSeconds =
      durPreset === 'custom'
        ? Number(settings?.foundation?.customDurationSeconds) || 60
        : Number(durPreset) || 60;
    const creatorTimeoutMs = Math.min(
      360000,
      Math.max(120000, Math.round((durSeconds / 60) * 28000) + 90000)
    );

    const { signal, cleanup } = attachRequestAbortSignal(res);
    let scriptVersion;
    try {
      scriptVersion = await withTimeout(
        generateCreatorScript({
          brief,
          settings,
          combinedContext: combinedContext || '',
          versionNumber: Number(versionNumber) || 1,
          variationNote,
          customApiKey,
          preferredModel,
          signal,
        }),
        creatorTimeoutMs,
        'Pembuatan skrip melebihi batas waktu.'
      );
    } finally {
      cleanup();
    }
    if (signal.aborted && (res.writableEnded || res.destroyed)) return;
    res.json({
      mode: 'creator',
      engine: engine || 'creator-script-engine',
      scriptVersion,
    });
  } catch (error: any) {
    if (res.writableEnded || res.destroyed) return;
    next(error);
  }
});

app.post('/api/creator/refine-script', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { version, brief, settings, instruction, preferredModel, mode } = req.body as any;
    const customApiKey =
      (req.body as any)?.apiKey || (req.headers['x-gemini-api-key'] as string) || undefined;

    if (mode && mode !== 'creator') {
      return res.status(400).json({
        error: 'Endpoint revisi Mesin Creator tidak dapat digunakan untuk mode non-creator.',
      });
    }

    if (!version || !brief || !settings || !instruction) {
      return res.status(400).json({ error: 'Parameter revisi skrip tidak lengkap.' });
    }

    const { signal, cleanup } = attachRequestAbortSignal(res);
    let updated;
    try {
      updated = await withTimeout(
        refineCreatorScript({
          version,
          brief,
          settings,
          instruction,
          customApiKey,
          preferredModel,
          signal,
        }),
        120000,
        'Penyempurnaan skrip melebihi batas waktu.'
      );
    } finally {
      cleanup();
    }
    if (signal.aborted && (res.writableEnded || res.destroyed)) return;
    res.json({
      mode: 'creator',
      engine: 'creator-script-engine',
      scriptVersion: updated,
    });
  } catch (error: any) {
    if (res.writableEnded || res.destroyed) return;
    next(error);
  }
});

// ============================================================
// FOCUSFLOW OS: ZERO-CODE API SYNC & WEBHOOK ENGINE
// ============================================================
app.post('/api/focusflow/sync', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = req.body as Record<string, any>;
    const platform = body?.platform;
    if (
      platform !== 'tiktok' &&
      platform !== 'instagram' &&
      platform !== 'youtube' &&
      platform !== 'webhook'
    ) {
      return res.status(400).json({
        error: 'Platform konektor tidak valid. Gunakan tiktok, instagram, youtube, atau webhook.',
      });
    }

    const result = await withTimeout(
      syncExternalFocusAnalytics({
        platform,
        accessToken: typeof body.accessToken === 'string' ? body.accessToken : undefined,
        targetId: typeof body.targetId === 'string' ? body.targetId : undefined,
        accountHandle: typeof body.accountHandle === 'string' ? body.accountHandle : undefined,
        webhookUrl: typeof body.webhookUrl === 'string' ? body.webhookUrl : undefined,
        scheduleId: typeof body.scheduleId === 'string' ? body.scheduleId : undefined,
        contentId: typeof body.contentId === 'string' ? body.contentId : undefined,
        productTitle: typeof body.productTitle === 'string' ? body.productTitle : undefined,
        targetPlatform:
          body.targetPlatform === 'tiktok' ||
          body.targetPlatform === 'instagram' ||
          body.targetPlatform === 'youtube'
            ? body.targetPlatform
            : undefined,
      }),
      20000,
      'Sinkronisasi API FocusFlow melebihi batas waktu.'
    );

    res.json(result);
  } catch (error: any) {
    next(error);
  }
});

app.post('/api/focusflow/webhook', (req: Request, res: Response, next: NextFunction) => {
  try {
    const configuredSecret = (process.env.FOCUSFLOW_WEBHOOK_SECRET || '').trim();
    if (configuredSecret) {
      const providedSecret = String(req.headers['x-focusflow-secret'] || '').trim();
      const expectedDigest = crypto.createHash('sha256').update(configuredSecret).digest();
      const providedDigest = crypto.createHash('sha256').update(providedSecret).digest();
      if (!providedSecret || !crypto.timingSafeEqual(expectedDigest, providedDigest)) {
        return res.status(401).json({
          error: 'Webhook secret tidak valid atau belum disertakan pada header x-focusflow-secret.',
        });
      }
    }

    const rawChannel =
      (typeof req.query.channel === 'string' ? req.query.channel : '') ||
      String(req.headers['x-focusflow-channel'] || '') ||
      (req.body && typeof req.body === 'object' ? String((req.body as any).channel || '') : '');
    const channelToken = normalizeWebhookChannelToken(rawChannel);

    if (!configuredSecret && !channelToken) {
      return res.status(401).json({
        error: 'Token channel webhook (?channel=...) wajib disertakan dengan format valid.',
      });
    }

    const event = recordInboundWebhookEvent(req.body, channelToken || 'default');
    res.json({ ok: true, event });
  } catch (error: any) {
    next(error);
  }
});

app.get('/api/focusflow/webhook-events', (req: Request, res: Response) => {
  const configuredSecret = (process.env.FOCUSFLOW_WEBHOOK_SECRET || '').trim();
  if (configuredSecret) {
    const providedSecret = String(req.headers['x-focusflow-secret'] || '').trim();
    const expectedDigest = crypto.createHash('sha256').update(configuredSecret).digest();
    const providedDigest = crypto.createHash('sha256').update(providedSecret).digest();
    if (!providedSecret || !crypto.timingSafeEqual(expectedDigest, providedDigest)) {
      return res.status(401).json({
        error: 'Webhook secret tidak valid.',
      });
    }
  }

  const rawChannel =
    (typeof req.query.channel === 'string' ? req.query.channel : '') ||
    String(req.headers['x-focusflow-channel'] || '');
  const channelToken = normalizeWebhookChannelToken(rawChannel);

  if (!channelToken) {
    return res.json({ events: [] });
  }

  return res.json({
    events: getInboundWebhookEvents(channelToken),
  });
});

// ============================================================
// CLIPCUT STUDIO ENGINE: /api/clipcut/* ROUTERS
// ============================================================
app.use(createClipcutMediaRouter());
app.use(createClipcutCampaignsRouter());
app.use(createClipcutSettingsRouter());
app.use(createClipcutQueueRouter());
app.use('/api/clipcut', clipcutApiErrorHandler);

// Return JSON 404 for unknown /api/* routes before global error handler and SPA/Vite fallback
app.all('/api/*', (req: Request, res: Response) => {
  res.status(404).json({
    error: `Endpoint API ${req.method} ${req.path} tidak tersedia di server ini.`,
    isEndpointNotFound: true,
  });
});

// Global Error Handler - never leak credentials or internal stack traces
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  let rawMsg = sanitizeServerErrorText(err?.message || '');

  // Parse nested json error if returned by API
  try {
    if (rawMsg.startsWith('{') && rawMsg.endsWith('}')) {
      const parsed = JSON.parse(rawMsg);
      if (parsed.error?.message) {
        rawMsg = sanitizeServerErrorText(parsed.error.message);
      }
    }
  } catch {
    // keep rawMsg
  }

  const isQuota =
    Boolean((err as any)?.isQuotaExhausted) ||
    rawMsg.includes('TOKEN_QUOTA_EXHAUSTED') ||
    rawMsg.includes('429') ||
    rawMsg.includes('RESOURCE_EXHAUSTED') ||
    rawMsg.includes('quota') ||
    rawMsg.includes('Quota exceeded');
  const isMissingKey =
    Boolean((err as any)?.isMissingKey) ||
    err?.status === 401 ||
    rawMsg.includes('API Key Google AI Studio belum diatur');
  const isTimeout = err.status === 504 || rawMsg.includes('timeout') || rawMsg.includes('melebihi batas waktu');
  const isProxyDisabled = isGeminiProxyDisabledError({ message: rawMsg });
  let status = isQuota ? 429 : isMissingKey ? 401 : isProxyDisabled ? 400 : (err.status || (isTimeout ? 504 : 500));

  if (isTimeout) {
    console.log('[Server Timeout Notice] Permintaan melebihi batas waktu.');
  } else if (isQuota) {
    console.log('[Server Quota Notice] Batas kuota gratis Gemini tercapai.');
  } else if (isMissingKey) {
    console.info('[Server Auth Notice] API Key Google AI Studio belum diatur.');
  } else {
    console.error('[Server Error]', rawMsg || sanitizeServerErrorText(String(err || 'Unknown error')));
  }

  let message = 'Terjadi kesalahan saat memproses permintaan AI. Silakan coba kembali.';

  if (isQuota) {
    status = 429;
    message = 'Token/kuota dari seluruh API Key Google Anda telah habis. Harap ganti atau masukkan API Key Google AI Studio baru yang masih memiliki kuota.';
  } else if (isMissingKey) {
    status = 401;
    message =
      rawMsg ||
      'API Key Google AI Studio belum diatur. Atur GEMINI_API_KEY atau masukkan API Key di menu akun.';
  } else if (isProxyDisabled) {
    status = 400;
    message =
      'API Key atau jalur akses Gemini menolak metode generateContent (PROXY_GENERATION_DISABLED). Pastikan Anda menggunakan API Key Google AI Studio yang aktif (format AIzaSy...) atau perbarui API Key di menu Profil.';
  } else if (
    rawMsg.includes('API_KEY_INVALID') ||
    rawMsg.includes('API key not valid') ||
    rawMsg.includes('PERMISSION_DENIED')
  ) {
    message = 'API Key Google AI Studio tidak valid atau tidak memiliki izin akses. Silakan periksa kembali API Key Anda di menu profil.';
  } else if (
    rawMsg.includes('503') ||
    rawMsg.includes('high demand') ||
    rawMsg.includes('UNAVAILABLE')
  ) {
    message = 'Layanan AI sedang mengalami lonjakan antrean sementara (503). Sistem telah mencoba kembali otomatis. Silakan coba klik tombol sekali lagi dalam beberapa detik.';
  } else if (
    status === 504 ||
    rawMsg.includes('timeout') ||
    rawMsg.includes('ETIMEDOUT')
  ) {
    message = 'Permintaan ke layanan AI melebihi batas waktu (timeout). Silakan periksa koneksi internet Anda dan coba kembali.';
  } else if (
    rawMsg.includes('ECONNREFUSED') ||
    rawMsg.includes('ENOTFOUND')
  ) {
    message = 'Koneksi ke server AI terputus. Pastikan perangkat Anda terhubung ke internet.';
  } else if (rawMsg && !rawMsg.includes('API_KEY') && !rawMsg.includes('Bearer')) {
    message = sanitizeServerErrorText(rawMsg);
  }

  res.status(status).json({
    error: message,
    isQuotaExhausted: isQuota,
    isMissingKey,
  });
});

// Background TTL sweep for abandoned video/MP3 upload temp directories & ClipCut staging/temp caches
const uploadSweepInterval = setInterval(() => {
  void cleanupStaleVideoUploadSessions();
  void cleanupStaleMp3UploadSessions();
}, 5 * 60 * 1000);
uploadSweepInterval.unref();

const workspaceHousekeepingInterval = setInterval(() => {
  try {
    cleanupClipcutTempFiles(clipcutAppState.folderUtama);
    cleanupClipcutStagingBatches(clipcutAppState.folderUtama);
  } catch {
    // non-fatal background housekeeping
  }
}, 30 * 60 * 1000);
workspaceHousekeepingInterval.unref();

async function cleanupAllUploadSessionsOnShutdown() {
  clearInterval(uploadSweepInterval);
  clearInterval(workspaceHousekeepingInterval);
  const dirs: string[] = [];
  for (const [id, session] of videoRenderUploadSessions.entries()) {
    dirs.push(session.tmpDir);
    videoRenderUploadSessions.delete(id);
  }
  for (const [id, session] of mp3ConvertUploadSessions.entries()) {
    dirs.push(session.tmpDir);
    mp3ConvertUploadSessions.delete(id);
  }
  await Promise.all(dirs.map((dir) => fs.rm(dir, { recursive: true, force: true }).catch(() => {})));
}

// Start dev server with Vite middlewares or static files in production
async function startServer() {
  const server = http.createServer(app);
  let viteDevServer: { close: () => Promise<void> } | null = null;

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server },
      },
      appType: 'spa',
    });
    viteDevServer = vite;
    app.use(vite.middlewares);
  } else {
    const distDir = resolveDistDir();
    const compressibleExtMime: Record<string, string> = {
      '.js': 'application/javascript; charset=utf-8',
      '.mjs': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.html': 'text/html; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.svg': 'image/svg+xml; charset=utf-8',
    };

    // On-the-fly gzip streaming for textual production bundle assets when supported by client
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      const acceptEncoding = String(req.headers['accept-encoding'] || '');
      if (
        !acceptEncoding.includes('gzip') ||
        req.headers.range ||
        req.path === '/sw.js'
      ) {
        return next();
      }
      const ext = path.extname(req.path).toLowerCase();
      const mimeType = compressibleExtMime[ext];
      if (!mimeType) return next();

      const relPath = req.path.replace(/^\/+/, '');
      const candidatePath = path.resolve(distDir, relPath);
      if (!candidatePath.startsWith(distDir + path.sep)) {
        return next();
      }

      fsSync.stat(candidatePath, (statErr, stats) => {
        if (statErr || !stats.isFile() || stats.size < 1024) {
          return next();
        }
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        if (req.path.startsWith('/assets/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (ext === '.html') {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=3600');
        }

        const stream = fsSync.createReadStream(candidatePath);
        const gzip = zlib.createGzip({ level: zlib.constants.Z_BEST_SPEED });
        stream.on('error', () => {
          if (!res.headersSent) next();
          else res.destroy();
        });
        stream.pipe(gzip).pipe(res);
      });
    });

    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        setHeaders: (staticRes, filePath) => {
          if (filePath.endsWith('.html') || filePath.endsWith('sw.js')) {
            staticRes.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Startup housekeeping & ClipCut queue worker initialization
  cleanupClipcutTempFiles(clipcutAppState.folderUtama);
  cleanupClipcutStagingBatches(clipcutAppState.folderUtama);
  const clipcutCfg = getClipcutStudioSettings(clipcutAppState.folderUtama);
  setClipcutFfmpegMaxConcurrency(
    computeClipcutFfmpegConcurrency(clipcutCfg.jumlah_worker_render)
  );
  initClipcutQueueWorker(clipcutAppState.folderUtama, clipcutAppState.folderOutput, {
    autoResume: true,
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[KataKlip] Server running on port ${PORT}`);
  });
  server.timeout = 360000;
  server.keepAliveTimeout = 65000;

  const handleShutdown = (signalName: string) => {
    console.info(`[Server] Menerima sinyal ${signalName}, membersihkan file sementara...`);
    void Promise.allSettled([
      cleanupAllUploadSessionsOnShutdown(),
      viteDevServer ? viteDevServer.close() : Promise.resolve(),
    ]).finally(() => {
      server.closeAllConnections?.();
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 2500).unref();
    });
  };
  process.once('SIGINT', () => handleShutdown('SIGINT'));
  process.once('SIGTERM', () => handleShutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
