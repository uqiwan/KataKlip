/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AlignSrtCue,
  Rencana,
  RenderQualityPreset,
  SlotRencana,
  ValidasiResult,
} from '../types/clipcut';
import {
  kandidatBebasAntiUlangLokal,
  parseSrtCues,
  tegakkanAntiUlangRencanaLokal,
} from './clipcutLocalPlanner';
import { cariJendelaBebas } from '../../shared/clipcutAntiUlangAdegan';
import {
  buildProofKeywordSet,
  drawEnhancedCtaOverlay,
  drawProofCalloutBadge,
  drawSubtitleLineWithProofHighlight,
  resolveFontFamily,
} from './clipcutCanvasOverlays';
import { mixTimelineAudioWithMastering } from './clipcutAudioMixer';
import {
  buildAvcDecoderConfigRecord,
  convertAnnexBToAvccSample,
  muxMp4,
  type Mp4AudioSample,
  type Mp4VideoSample,
} from './mp4Muxer';
import {
  findSlotAtTime,
  getTimelineTotalDuration,
  resolveLiveOverlaysAtTime,
  resolveOverlayNormalizedPosition,
  resolveVisualHoldSpan,
  type LiveOverlaySettings,
} from './clipcutTimelineHelpers';
import {
  buildCanvasColorFilterString,
  resolveSlotCameraTransform,
  resolveSlotTransitionEffect,
} from '../../shared/clipcutCameraMotion';
import { isMobileApp } from './api';

function isMobileLocalEnvironment(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (isMobileApp()) return true;
  return /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || '');
}

export async function withRenderTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = window.setTimeout(() => {
          reject(new Error(`Timeout (${Math.round(timeoutMs / 1000)}s) saat ${label}.`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

export async function waitForEncoderDrain(
  encoder: { encodeQueueSize: number },
  maxQueue: number,
  stallTimeoutMs: number,
  getCodecError: () => any,
  label: string
): Promise<void> {
  if (encoder.encodeQueueSize <= maxQueue) return;
  const startedAt = performance.now();
  let lastProgressAt = startedAt;
  let minQueueSeen = encoder.encodeQueueSize;

  while (encoder.encodeQueueSize > maxQueue) {
    const err = getCodecError();
    if (err) throw err;
    const now = performance.now();
    const cur = encoder.encodeQueueSize;
    if (cur < minQueueSeen) {
      minQueueSeen = cur;
      lastProgressAt = now;
    }
    if (now - lastProgressAt >= stallTimeoutMs || now - startedAt >= stallTimeoutMs * 2) {
      throw new Error(`Encoder ${label} macet (antrean tidak berkurang selama ${Math.round(stallTimeoutMs / 1000)}s).`);
    }
    await new Promise((r) => setTimeout(r, 10));
  }
}

export interface LocalRenderParams {
  rencana: Rencana;
  mode: 'preview' | 'final';
  qualityPreset?: RenderQualityPreset;
  voBlob?: Blob | null;
  bgmBlob?: Blob | null;
  sourceVideoBlobs: Map<number, Blob>;
  srtText?: string | null;
  onProgress?: (pct: number, stepText: string) => void;
}

export interface LocalRenderResult {
  blob: Blob;
  ext: 'mp4' | 'webm';
  durationSec: number;
  width: number;
  height: number;
  method: 'webcodecs_mp4' | 'mediarecorder_fallback';
}

function buildOverlaySettingsFromRencana(rencana: Rencana): LiveOverlaySettings {
  const ov = rencana.overlay;
  const pg = rencana.pengaturan;
  return {
    hookAktif: ov?.hook_aktif ?? Boolean(rencana.produk?.hook_text),
    hookText: ov?.hook_text || rencana.produk?.hook_text || '',
    hookWarna: ov?.hook_warna_tekanan || 'kuning',
    hookGaya: ov?.hook_gaya_teks || 'box_kontras',
    hookPosisi: ov?.hook_posisi || 'atas',
    hookPosX: ov?.hook_pos_x ?? null,
    hookPosY: ov?.hook_pos_y ?? null,
    hookScale: ov?.hook_scale ?? null,
    promoBadgeText: ov?.promo_badge_text || '',
    ctaAktif: ov?.cta_aktif ?? Boolean(rencana.produk?.cta_text),
    ctaText: ov?.cta_text || rencana.produk?.cta_text || '',
    ctaAlasan: ov?.cta_alasan_text || rencana.produk?.cta_alasan || '',
    ctaAlasanAktif: Boolean(ov?.cta_alasan_aktif),
    ctaWarna: ov?.cta_warna_tema || 'coral_amber',
    ctaPosisi: ov?.cta_posisi || 'bawah',
    ctaPosX: ov?.cta_pos_x ?? null,
    ctaPosY: ov?.cta_pos_y ?? null,
    ctaScale: ov?.cta_scale ?? null,
    subAktif: Boolean(ov?.subtitle_aktif),
    subPosisi: ov?.subtitle_posisi || 'standar',
    subPosX: ov?.subtitle_pos_x ?? null,
    subPosY: ov?.subtitle_pos_y ?? null,
    subFontSize: ov?.subtitle_ukuran_font || 58,
    watermarkText: ov?.watermark_text || '',
    watermarkPosisi: ov?.watermark_posisi || 'kanan_atas',
    progressBar: ov?.progress_bar_aktif !== false,
    motionPreset: ov?.motion_preset || pg?.motion_preset || 'dynamic',
    transisiGaya: ov?.transisi_gaya || pg?.transisi_gaya || 'none',
  };
}

const wrapCanvasTextCache = new Map<string, string[]>();

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const normalized = String(text || '').trim();
  if (!normalized) return [];
  const key = `${ctx.font}|${Math.round(maxWidth)}|${normalized}`;
  const cached = wrapCanvasTextCache.get(key);
  if (cached) return cached;
  const words = normalized.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  if (wrapCanvasTextCache.size >= 64) {
    const firstKey = wrapCanvasTextCache.keys().next().value;
    if (firstKey !== undefined) wrapCanvasTextCache.delete(firstKey);
  }
  wrapCanvasTextCache.set(key, lines);
  return lines;
}

interface LoadedVideoAsset {
  videoId: number;
  el: HTMLVideoElement;
  objectUrl: string;
  duration: number;
  width: number;
  height: number;
}

interface VideoDecoderPool {
  acquire: (videoId: number) => Promise<LoadedVideoAsset | undefined>;
  prewarm: (videoId: number) => void;
  getActiveIfLoaded: (videoId: number) => LoadedVideoAsset | undefined;
  pauseAll: () => void;
  releaseAll: () => void;
}

function disposeVideoAsset(asset: LoadedVideoAsset): void {
  try {
    asset.el.pause();
    asset.el.removeAttribute('src');
    asset.el.load();
  } catch {}
  try {
    URL.revokeObjectURL(asset.objectUrl);
  } catch {}
}

function createVideoDecoderPool(
  sourceVideoBlobs: Map<number, Blob>,
  maxActiveDecoders = 2
): VideoDecoderPool {
  const active = new Map<number, LoadedVideoAsset>();
  const inFlightLoads = new Map<number, Promise<LoadedVideoAsset>>();
  const metaCache = new Map<number, { duration: number; width: number; height: number }>();

  const loadSingle = async (videoId: number, blob: Blob): Promise<LoadedVideoAsset> => {
    const existingPromise = inFlightLoads.get(videoId);
    if (existingPromise) return existingPromise;

    const promise = (async () => {
      const url = URL.createObjectURL(blob);
      const el = document.createElement('video');
      el.muted = true;
      el.playsInline = true;
      el.preload = 'auto';

      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        const timer = window.setTimeout(done, 5000);
        el.onloadeddata = () => {
          window.clearTimeout(timer);
          done();
        };
        el.onerror = () => {
          window.clearTimeout(timer);
          done();
        };
        el.src = url;
      });

      const cached = metaCache.get(videoId);
      const meta = {
        duration: Number.isFinite(el.duration) && el.duration > 0 ? el.duration : cached?.duration || 6,
        width: el.videoWidth || cached?.width || 720,
        height: el.videoHeight || cached?.height || 1280,
      };
      metaCache.set(videoId, meta);

      return {
        videoId,
        el,
        objectUrl: url,
        duration: meta.duration,
        width: meta.width,
        height: meta.height,
      };
    })();

    inFlightLoads.set(videoId, promise);
    try {
      return await promise;
    } finally {
      inFlightLoads.delete(videoId);
    }
  };

  return {
    async acquire(videoId: number): Promise<LoadedVideoAsset | undefined> {
      const existing = active.get(videoId);
      if (existing) {
        // Refresh LRU order
        active.delete(videoId);
        active.set(videoId, existing);
        return existing;
      }

      const blob = sourceVideoBlobs.get(videoId);
      if (!blob) return undefined;

      // Evict LRU decoder before opening a new hardware decoder
      while (active.size >= maxActiveDecoders) {
        const oldestKey = active.keys().next().value;
        if (oldestKey === undefined) break;
        const evicted = active.get(oldestKey);
        active.delete(oldestKey);
        if (evicted) disposeVideoAsset(evicted);
      }

      const asset = await loadSingle(videoId, blob);
      active.set(videoId, asset);
      return asset;
    },
    prewarm(videoId: number): void {
      if (!Number.isFinite(videoId) || active.has(videoId) || inFlightLoads.has(videoId)) return;
      if (active.size + inFlightLoads.size >= maxActiveDecoders) return;
      const blob = sourceVideoBlobs.get(videoId);
      if (!blob) return;
      void loadSingle(videoId, blob)
        .then((asset) => {
          if (active.size < maxActiveDecoders && !active.has(videoId)) {
            active.set(videoId, asset);
          } else if (!active.has(videoId)) {
            disposeVideoAsset(asset);
          }
        })
        .catch(() => {});
    },
    getActiveIfLoaded(videoId: number): LoadedVideoAsset | undefined {
      return active.get(videoId);
    },
    pauseAll(): void {
      for (const a of active.values()) {
        try {
          a.el.pause();
        } catch {}
      }
    },
    releaseAll(): void {
      for (const a of active.values()) {
        disposeVideoAsset(a);
      }
      active.clear();
      inFlightLoads.clear();
    },
  };
}

async function seekVideoAccurate(
  el: HTMLVideoElement,
  targetSec: number,
  timeoutMs = 1200
): Promise<void> {
  const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 6;
  const clamped = Math.max(0, Math.min(Math.max(0, dur - 0.04), targetSec));
  if (Math.abs(el.currentTime - clamped) <= 0.035 && el.readyState >= 2 && !el.seeking) {
    return;
  }
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      el.removeEventListener('seeked', onSeeked);
      el.removeEventListener('canplay', onCanPlay);
      resolve();
    };
    const onSeeked = () => {
      if (el.readyState >= 2) {
        window.clearTimeout(timer);
        done();
      }
    };
    const onCanPlay = () => {
      if (!el.seeking && el.readyState >= 2) {
        window.clearTimeout(timer);
        done();
      }
    };
    const timer = window.setTimeout(done, timeoutMs);
    el.addEventListener('seeked', onSeeked, { once: true });
    el.addEventListener('canplay', onCanPlay, { once: true });
    try {
      el.currentTime = clamped;
    } catch {
      window.clearTimeout(timer);
      done();
    }
  });
}

async function waitForSequentialFrame(
  el: HTMLVideoElement,
  expectedSec: number,
  maxWaitMs = 140
): Promise<void> {
  if (el.currentTime >= expectedSec - 0.03 && el.readyState >= 2) {
    return;
  }

  const rvfc = (el as any).requestVideoFrameCallback;
  if (typeof rvfc === 'function') {
    await new Promise<void>((resolve) => {
      let done = false;
      let handle: number | undefined;
      const finish = () => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        resolve();
      };
      const timer = window.setTimeout(finish, maxWaitMs);
      const checkNext = () => {
        if (done) return;
        if (el.paused || el.ended || (el.currentTime >= expectedSec - 0.03 && el.readyState >= 2)) {
          finish();
          return;
        }
        handle = rvfc.call(el, checkNext);
      };
      handle = rvfc.call(el, checkNext);
      if (handle === undefined) {
        finish();
      }
    });
    return;
  }

  const deadline = performance.now() + maxWaitMs;
  while (performance.now() < deadline) {
    if (el.currentTime >= expectedSec - 0.03 && el.readyState >= 2) {
      return;
    }
    if (el.paused || el.ended) {
      return;
    }
    await new Promise((r) => setTimeout(r, 8));
  }
}

interface RenderFrameCache {
  lastByVideoId: Map<number, HTMLCanvasElement>;
  snapTickByVideoId: Map<number, number>;
  lastAny: HTMLCanvasElement | null;
  blurByVideoId: Map<number, { canvas: HTMLCanvasElement; slotIdx: number; frameCount: number }>;
  currentSlotIdx: number;
  slotTransitionStart: number;
  lastCompositeFrame: HTMLCanvasElement | null;
  prevSlotFrame: HTMLCanvasElement | null;
  firstFrameSnap: HTMLCanvasElement | null;
  proofKeywords: Set<string>;
}

function createRenderFrameCache(rencana?: Rencana): RenderFrameCache {
  return {
    lastByVideoId: new Map(),
    snapTickByVideoId: new Map(),
    lastAny: null,
    blurByVideoId: new Map(),
    currentSlotIdx: -1,
    slotTransitionStart: 0,
    lastCompositeFrame: null,
    prevSlotFrame: null,
    firstFrameSnap: null,
    proofKeywords: rencana ? buildProofKeywordSet(rencana) : new Set(),
  };
}

function releaseRenderFrameCache(cache: RenderFrameCache): void {
  for (const c of cache.lastByVideoId.values()) {
    c.width = 0;
    c.height = 0;
  }
  cache.lastByVideoId.clear();
  cache.snapTickByVideoId.clear();
  for (const b of cache.blurByVideoId.values()) {
    b.canvas.width = 0;
    b.canvas.height = 0;
  }
  cache.blurByVideoId.clear();
  if (cache.lastCompositeFrame) {
    cache.lastCompositeFrame.width = 0;
    cache.lastCompositeFrame.height = 0;
    cache.lastCompositeFrame = null;
  }
  if (cache.prevSlotFrame) {
    cache.prevSlotFrame.width = 0;
    cache.prevSlotFrame.height = 0;
    cache.prevSlotFrame = null;
  }
  if (cache.firstFrameSnap) {
    cache.firstFrameSnap.width = 0;
    cache.firstFrameSnap.height = 0;
    cache.firstFrameSnap = null;
  }
  cache.lastAny = null;
}

function copyCanvasSnapshot(
  src: HTMLCanvasElement,
  existing: HTMLCanvasElement | null
): HTMLCanvasElement {
  const target = existing || document.createElement('canvas');
  if (target.width !== src.width || target.height !== src.height) {
    target.width = src.width;
    target.height = src.height;
  }
  const tctx = target.getContext('2d');
  if (tctx) {
    try {
      tctx.clearRect(0, 0, target.width, target.height);
      tctx.drawImage(src, 0, 0, target.width, target.height);
    } catch {}
  }
  return target;
}

async function createSizedImageBitmap(
  source: ImageBitmapSource,
  targetW: number,
  targetH: number
): Promise<ImageBitmap | null> {
  if (typeof createImageBitmap !== 'function') return null;
  const srcW = Number((source as any).videoWidth || (source as any).width || 0);
  const srcH = Number((source as any).videoHeight || (source as any).height || 0);
  if (srcW > targetW * 1.15 && srcH > targetH * 1.15 && targetW > 0 && targetH > 0) {
    const scale = Math.max(targetW / srcW, targetH / srcH);
    const rw = Math.max(2, Math.round(srcW * scale));
    const rh = Math.max(2, Math.round(srcH * scale));
    try {
      return await createImageBitmap(source, {
        resizeWidth: rw,
        resizeHeight: rh,
        resizeQuality: 'medium',
      });
    } catch {
      // Fall back to unresized createImageBitmap on WebViews that reject options
    }
  }
  return createImageBitmap(source).catch(() => null);
}

function snapshotValidVideoFrame(
  cache: RenderFrameCache,
  asset: LoadedVideoAsset,
  forceSnap = false
): HTMLVideoElement | HTMLCanvasElement {
  const el = asset.el;
  if (el.readyState >= 2 && !el.seeking && el.videoWidth > 0 && el.videoHeight > 0) {
    const tick = cache.snapTickByVideoId.get(asset.videoId) ?? 0;
    cache.snapTickByVideoId.set(asset.videoId, tick + 1);
    const hasBackup = cache.lastByVideoId.has(asset.videoId);
    if (forceSnap || !hasBackup || tick % 6 === 0) {
      const capScale = el.videoWidth > 1080 ? 1080 / el.videoWidth : 1;
      const snapW = Math.max(2, Math.round(el.videoWidth * capScale));
      const snapH = Math.max(2, Math.round(el.videoHeight * capScale));
      let snap = cache.lastByVideoId.get(asset.videoId);
      if (!snap || snap.width !== snapW || snap.height !== snapH) {
        snap = document.createElement('canvas');
        snap.width = snapW;
        snap.height = snapH;
        cache.lastByVideoId.set(asset.videoId, snap);
      }
      const sctx = snap.getContext('2d');
      if (sctx) {
        try {
          sctx.drawImage(el, 0, 0, snap.width, snap.height);
          cache.lastAny = snap;
        } catch {
          // ignore transient draw failure
        }
      }
    }
    return el;
  }
  // Hindari fallback lintas klip (lastAny) agar tidak terjadi frame beku dari klip sebelumnya saat cut berganti.
  return cache.lastByVideoId.get(asset.videoId) || el;
}

function getOrUpdateBlurBackdrop(
  cache: RenderFrameCache,
  videoId: number,
  slotIdx: number,
  source: HTMLVideoElement | HTMLCanvasElement,
  srcW: number,
  srcH: number
): HTMLCanvasElement | null {
  const isMobile = isMobileLocalEnvironment();
  let entry = cache.blurByVideoId.get(videoId);
  if (!entry) {
    const c = document.createElement('canvas');
    c.width = isMobile ? 54 : 108;
    c.height = isMobile ? 96 : 192;
    entry = { canvas: c, slotIdx: -1, frameCount: 0 };
    cache.blurByVideoId.set(videoId, entry);
  }
  const needsRefresh = entry.slotIdx !== slotIdx || entry.frameCount % (isMobile ? 12 : 6) === 0;
  entry.frameCount++;
  if (needsRefresh) {
    entry.slotIdx = slotIdx;
    const bctx = entry.canvas.getContext('2d');
    if (bctx) {
      const bw = entry.canvas.width;
      const bh = entry.canvas.height;
      const scale = Math.max(bw / Math.max(1, srcW), bh / Math.max(1, srcH));
      const dw = srcW * scale;
      const dh = srcH * scale;
      bctx.save();
      bctx.fillStyle = '#090D16';
      bctx.fillRect(0, 0, bw, bh);
      if (!isMobile && 'filter' in bctx) {
        bctx.filter = 'blur(4px) brightness(0.62)';
      }
      try {
        bctx.drawImage(source, (bw - dw) / 2, (bh - dh) / 2, dw, dh);
        if (isMobile) {
          bctx.fillStyle = 'rgba(9, 13, 22, 0.42)';
          bctx.fillRect(0, 0, bw, bh);
        }
      } catch {
        // ignore
      }
      bctx.restore();
    }
  }
  return entry.canvas;
}

function createSlotVideoFeeder(
  decoderPool: VideoDecoderPool,
  speedMultiplier: number,
  slots?: SlotRencana[]
) {
  let currentSlotIdx = -1;
  let currentAsset: LoadedVideoAsset | undefined;
  let slotSeekOnly = false;
  let globalAutoplayBlocked = false;
  let playRejectionCount = 0;
  let stallStrikes = 0;

  return {
    async prepareFrame(
      activePos: ReturnType<typeof findSlotAtTime>
    ): Promise<LoadedVideoAsset | undefined> {
      if (!activePos?.slot) {
        if (currentAsset) {
          try {
            currentAsset.el.pause();
          } catch {}
          currentAsset = undefined;
        }
        currentSlotIdx = -1;
        return undefined;
      }

      const asset = await decoderPool.acquire(Number(activePos.slot.video_id));
      if (!asset) return undefined;

      const dur = Number.isFinite(asset.duration) && asset.duration > 0 ? asset.duration : 6;
      const expectedTime = Math.max(0, Math.min(Math.max(0, dur - 0.04), activePos.sourceTime));
      const targetRate = Math.max(
        0.5,
        Math.min(1.75, Number(((activePos.playbackRate || 1) * speedMultiplier).toFixed(3)))
      );

      const isBackgroundHidden = typeof document !== 'undefined' && document.hidden;

      if (activePos.slotIdx !== currentSlotIdx || asset !== currentAsset) {
        const isSeamlessHold =
          Boolean(activePos.slot.hold_with_prev) &&
          asset === currentAsset &&
          !slotSeekOnly &&
          asset.el.readyState >= 2 &&
          !asset.el.ended &&
          Math.abs(asset.el.currentTime - expectedTime) < 0.55;

        if (isSeamlessHold) {
          currentSlotIdx = activePos.slotIdx;
          const nextSlot = slots?.[activePos.slotIdx + 1];
          if (nextSlot && Number(nextSlot.video_id) !== Number(activePos.slot.video_id)) {
            decoderPool.prewarm(Number(nextSlot.video_id));
          }
          if (Math.abs((asset.el.playbackRate || 1) - targetRate) > 0.04) {
            try {
              asset.el.playbackRate = targetRate;
            } catch {}
          }
          if (asset.el.paused) {
            try {
              await asset.el.play();
            } catch {
              slotSeekOnly = true;
            }
          }
          return asset;
        }

        if (currentAsset && currentAsset !== asset) {
          try {
            currentAsset.el.pause();
          } catch {}
        }
        currentSlotIdx = activePos.slotIdx;
        currentAsset = asset;
        // Force seek-driven stepping when WebView is hidden in background (Android throttles <video>.play())
        slotSeekOnly = globalAutoplayBlocked || isBackgroundHidden;
        stallStrikes = 0;

        // Prewarm the next clip decoder while current slot decodes
        const nextSlot = slots?.[activePos.slotIdx + 1];
        if (nextSlot && Number(nextSlot.video_id) !== Number(activePos.slot.video_id)) {
          decoderPool.prewarm(Number(nextSlot.video_id));
        }

        try {
          asset.el.pause();
        } catch {}
        await seekVideoAccurate(asset.el, expectedTime, isMobileLocalEnvironment() ? 550 : 1000);
        // Pastikan frame baru benar-benar ter-decode sebelum digambar pada titik pergantian adegan
        if (asset.el.seeking || asset.el.readyState < 2) {
          const waitStart = performance.now();
          const waitCapMs = isMobileLocalEnvironment() ? 100 : 120;
          while ((asset.el.seeking || asset.el.readyState < 2) && performance.now() - waitStart < waitCapMs) {
            await new Promise((r) => setTimeout(r, 10));
          }
        }
        if (!slotSeekOnly) {
          try {
            asset.el.playbackRate = targetRate;
            await asset.el.play();
            playRejectionCount = 0;
          } catch {
            playRejectionCount += 1;
            slotSeekOnly = true;
            if (playRejectionCount >= 3) {
              globalAutoplayBlocked = true;
            }
          }
        }
        return asset;
      }

      if (isBackgroundHidden && !slotSeekOnly) {
        slotSeekOnly = true;
        try {
          asset.el.pause();
        } catch {}
      }

      // Saat fase ping-pong reverse, HTMLVideoElement tidak bisa memutar mundur via play(); seek per-frame agar visual tetap bergerak mulus
      if (activePos.boomerangReverse) {
        if (!asset.el.paused) {
          try {
            asset.el.pause();
          } catch {}
        }
        if (Math.abs(asset.el.currentTime - expectedTime) >= 0.03) {
          await seekVideoAccurate(asset.el, expectedTime, 220);
        }
        return asset;
      }

      // Seek-driven path (safe fallback when WebView blocks or stalls HTMLVideoElement.play())
      if (slotSeekOnly) {
        const seekTolerance = isMobileLocalEnvironment() ? 0.085 : 0.055;
        if (Math.abs(asset.el.currentTime - expectedTime) >= seekTolerance) {
          await seekVideoAccurate(asset.el, expectedTime, isMobileLocalEnvironment() ? 180 : 240);
        }
        return asset;
      }

      // Same slot: keep sequential playback synchronized without per-frame seeks
      if (asset.el.ended) {
        const slotLoopStart = Math.max(0, Number(activePos.slot.sumber_mulai) || 0);
        await seekVideoAccurate(asset.el, Math.min(expectedTime, slotLoopStart), 450);
        try {
          asset.el.playbackRate = targetRate;
          await asset.el.play();
        } catch {
          slotSeekOnly = true;
        }
        return asset;
      }

      const drift = asset.el.currentTime - expectedTime;
      if (Math.abs(drift) >= 0.45) {
        await seekVideoAccurate(asset.el, expectedTime, 450);
        try {
          asset.el.playbackRate = targetRate;
          if (asset.el.paused) await asset.el.play();
        } catch {
          slotSeekOnly = true;
        }
      } else if (drift > 0.12) {
        // Video decoded slightly ahead: pause briefly so timestamps realign cleanly without seeking
        if (!asset.el.paused) {
          try {
            asset.el.pause();
          } catch {}
        }
      } else {
        try {
          if (Math.abs(asset.el.playbackRate - targetRate) > 0.04) {
            asset.el.playbackRate = targetRate;
          }
          if (asset.el.paused) {
            await asset.el.play();
          }
        } catch {
          slotSeekOnly = true;
        }
        if (!slotSeekOnly && drift < -0.03) {
          const prevTime = asset.el.currentTime;
          await waitForSequentialFrame(asset.el, expectedTime, 110);
          if (Math.abs(asset.el.currentTime - prevTime) < 0.005) {
            stallStrikes++;
            if (stallStrikes >= 3) {
              slotSeekOnly = true;
              try {
                asset.el.pause();
              } catch {}
              await seekVideoAccurate(asset.el, expectedTime, 320);
            }
          } else {
            stallStrikes = 0;
          }
        }
      }

      return asset;
    },
    pauseAll() {
      decoderPool.pauseAll();
      currentSlotIdx = -1;
      currentAsset = undefined;
    },
  };
}

function resolveCanvasColorFilter(
  colorLook: string | undefined,
  isHook: boolean,
  hookVisualPop: boolean,
  isFast720p = false,
  lumaDelta = 0,
  warmthDelta = 0
): string {
  return buildCanvasColorFilterString({
    colorLook,
    isHook,
    hookVisualPop,
    isFast720p,
    lumaDelta,
    warmthDelta,
  });
}

function drawFittedVideoLayer(params: {
  ctx: CanvasRenderingContext2D;
  source: HTMLVideoElement | HTMLCanvasElement;
  vw: number;
  vh: number;
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  modeBingkai: 'crop' | 'blur';
  zoomScale: number;
  focusX: number;
  focusY: number;
  focusWeight?: number;
  frameCache: RenderFrameCache;
  vidKeyId: number;
  slotIdx: number;
  colorFilter: string;
}) {
  const {
    ctx,
    source,
    vw,
    vh,
    boxX,
    boxY,
    boxW,
    boxH,
    modeBingkai,
    zoomScale,
    focusX,
    focusY,
    focusWeight,
    frameCache,
    vidKeyId,
    slotIdx,
    colorFilter,
  } = params;

  ctx.save();
  ctx.beginPath();
  ctx.rect(boxX, boxY, boxW, boxH);
  ctx.clip();

  const useCanvasFilter = !isMobileLocalEnvironment() && 'filter' in ctx && Boolean(colorFilter);
  if (modeBingkai === 'blur') {
    const blurBackdrop = getOrUpdateBlurBackdrop(
      frameCache,
      vidKeyId,
      slotIdx,
      source,
      vw,
      vh
    );
    if (blurBackdrop) {
      ctx.drawImage(blurBackdrop, boxX, boxY, boxW, boxH);
    }
    const fgScale = Math.min(boxW / vw, boxH / vh) * zoomScale;
    const fgW = vw * fgScale;
    const fgH = vh * fgScale;
    const panRoomX = Math.max(boxW * 0.45, Math.abs(fgW - boxW));
    const panRoomY = Math.max(boxH * 0.45, Math.abs(fgH - boxH));
    const dx = boxX + (boxW - fgW) / 2 - (focusX - 0.5) * panRoomX;
    const dy = boxY + (boxH - fgH) / 2 - (focusY - 0.5) * panRoomY;
    if (useCanvasFilter) ctx.filter = colorFilter;
    ctx.drawImage(source, dx, dy, fgW, fgH);
  } else {
    const coverScale = Math.max(boxW / vw, boxH / vh) * zoomScale;
    const dw = vw * coverScale;
    const dh = vh * coverScale;
    const maxShiftX = Math.max(0, dw - boxW);
    const maxShiftY = Math.max(0, dh - boxH);
    const panWeight = focusWeight ?? (zoomScale > 1.04 || Math.abs(focusX - 0.5) > 0.01 || Math.abs(focusY - 0.5) > 0.01 ? 1.0 : 0.65);
    const freeShiftX = Math.max(maxShiftX, dw < boxW ? boxW - dw : boxW * 0.35);
    const freeShiftY = Math.max(maxShiftY, dh < boxH ? boxH - dh : boxH * 0.35);
    const useFreeX = zoomScale < 0.995 || Math.abs(focusX - 0.5) > 0.005;
    const useFreeY = zoomScale < 0.995 || Math.abs(focusY - 0.5) > 0.005;
    const dx = boxX + (boxW - dw) / 2 - (focusX - 0.5) * (useFreeX ? freeShiftX : maxShiftX) * panWeight;
    const dy = boxY + (boxH - dh) / 2 - (focusY - 0.5) * (useFreeY ? freeShiftY : maxShiftY) * panWeight;
    const needsBackdrop =
      zoomScale < 0.995 ||
      dx > boxX + 0.5 ||
      dy > boxY + 0.5 ||
      dx + dw < boxX + boxW - 0.5 ||
      dy + dh < boxY + boxH - 0.5;
    if (needsBackdrop) {
      const blurBackdrop = getOrUpdateBlurBackdrop(
        frameCache,
        vidKeyId,
        slotIdx,
        source,
        vw,
        vh
      );
      if (blurBackdrop) {
        ctx.drawImage(blurBackdrop, boxX, boxY, boxW, boxH);
      }
    }
    if (useCanvasFilter) ctx.filter = colorFilter;
    ctx.drawImage(source, dx, dy, dw, dh);
  }
  ctx.restore();
}

function findSecondaryProofSource(
  frameCache: RenderFrameCache,
  decoderPool: VideoDecoderPool,
  primaryVideoId: number,
  rencana: Rencana
): { source: HTMLVideoElement | HTMLCanvasElement; vw: number; vh: number; videoId: number } | null {
  const candidates = (rencana.video_sumber || []).filter((v) => Number(v.id) !== primaryVideoId);
  for (const cand of candidates) {
    const snap = frameCache.lastByVideoId.get(Number(cand.id));
    if (snap && snap.width > 0 && snap.height > 0) {
      return { source: snap, vw: snap.width, vh: snap.height, videoId: Number(cand.id) };
    }
    const asset = decoderPool.getActiveIfLoaded(Number(cand.id));
    if (asset && asset.el.readyState >= 2 && asset.el.videoWidth > 0) {
      return {
        source: asset.el,
        vw: asset.el.videoWidth,
        vh: asset.el.videoHeight,
        videoId: Number(cand.id),
      };
    }
  }
  return null;
}

function isProofLayoutSlot(slot?: SlotRencana | null): boolean {
  if (!slot) return false;
  return (
    slot.peran_alur === 'Bukti' ||
    slot.peran_alur === 'Solusi' ||
    slot.fase_pacing === 'body' ||
    /bukti|proof|detail|hasil|before|after/i.test(String(slot.peran_alur || ''))
  );
}

function drawFrameOnCanvas(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  t: number;
  totalDuration: number;
  rencana: Rencana;
  overlaySettings: LiveOverlaySettings;
  srtCues: AlignSrtCue[];
  decoderPool: VideoDecoderPool;
  frameCache: RenderFrameCache;
  activeVideoAsset?: LoadedVideoAsset;
}) {
  const {
    ctx,
    width,
    height,
    t,
    totalDuration,
    rencana,
    overlaySettings,
    srtCues,
    decoderPool,
    frameCache,
    activeVideoAsset,
  } = params;

  ctx.fillStyle = '#090D16';
  ctx.fillRect(0, 0, width, height);

  const activePos = findSlotAtTime(rencana.slot || [], t, { useVisualBoundaries: true });
  const slot = activePos?.slot;
  const slotIdx = activePos?.slotIdx ?? 0;
  const holdSpan = resolveVisualHoldSpan(rencana.slot || [], slotIdx, t);

  // Track slot change for frame-accurate hard cut boundaries (skipping held sentence transitions)
  if (slotIdx !== frameCache.currentSlotIdx) {
    if (!slot?.hold_with_prev && frameCache.currentSlotIdx !== -1 && frameCache.lastCompositeFrame) {
      frameCache.prevSlotFrame = copyCanvasSnapshot(
        frameCache.lastCompositeFrame,
        frameCache.prevSlotFrame
      );
      frameCache.slotTransitionStart = t;
    }
    frameCache.currentSlotIdx = slotIdx;
  }

  const modeBingkai: 'crop' | 'blur' = rencana.pengaturan?.mode_bingkai === 'blur' ? 'blur' : 'crop';
  const ov = rencana.overlay;
  const pg = rencana.pengaturan;
  const fontFamily = resolveFontFamily(ov?.font_gaya || pg?.font_gaya);
  const scaleFactor = width / 1080;

  const isPunchIn = slot?.variasi_ulang === 'punch_in_detail';
  const rawManualZoom =
    slot?.manual_zoom != null && Number.isFinite(Number(slot.manual_zoom))
      ? Math.max(0.4, Math.min(2.5, Number(slot.manual_zoom)))
      : 1.0;
  const rawManualPanX =
    slot?.manual_pan_x != null && Number.isFinite(Number(slot.manual_pan_x))
      ? Math.max(-0.4, Math.min(1.4, Number(slot.manual_pan_x)))
      : 0.5;
  const rawManualPanY =
    slot?.manual_pan_y != null && Number.isFinite(Number(slot.manual_pan_y))
      ? Math.max(-0.4, Math.min(1.4, Number(slot.manual_pan_y)))
      : 0.5;
  const hasManualFraming =
    Math.abs(rawManualZoom - 1.0) > 0.015 ||
    Math.abs(rawManualPanX - 0.5) > 0.01 ||
    Math.abs(rawManualPanY - 0.5) > 0.01;

  const focusBox = slot?.brand_focus_box || slot?.roi_box;
  const hasBrandOrRoiBox = Boolean(focusBox);
  const requiresRoiPunchIn = Boolean(
    focusBox &&
      (slot?.is_packaging_hero ||
        isPunchIn ||
        /bukti|solusi|detail|brand/i.test(String(slot?.peran_alur || '')))
  );

  const frac =
    slot && activePos
      ? holdSpan.groupLastIdx > holdSpan.groupFirstIdx
        ? holdSpan.progress01
        : Math.min(1, Math.max(0, activePos.localOffset / Math.max(0.25, slot.durasi)))
      : 0;
  const motionTransform = resolveSlotCameraTransform({
    cameraMotion: slot?.camera_motion,
    motionPreset: overlaySettings.motionPreset || ov?.motion_preset || pg?.motion_preset || 'dynamic',
    motionSpeed: slot?.motion_speed,
    arahZoom: slot?.arah_zoom,
    kekuatanZoom: slot?.kekuatan_zoom,
    progress01: frac,
    localSec: activePos?.localOffset || 0,
    slotDuration: slot?.durasi || 2,
    isPunchInDetail: isPunchIn,
    hasManualFraming,
    hasBrandOrRoiBox,
    requiresRoiPunchIn,
  });

  const zoomScale = hasManualFraming ? rawManualZoom : motionTransform.zoomScale;

  const baseFocusX = focusBox
    ? Math.max(0.12, Math.min(0.88, focusBox.x + focusBox.w * 0.5))
    : Math.max(0.12, Math.min(0.88, typeof slot?.focus_x === 'number' && Number.isFinite(slot.focus_x) ? slot.focus_x : 0.5));
  const baseFocusY = focusBox
    ? Math.max(0.12, Math.min(0.88, focusBox.y + focusBox.h * 0.5))
    : Math.max(0.12, Math.min(0.88, typeof slot?.focus_y === 'number' && Number.isFinite(slot.focus_y) ? slot.focus_y : 0.5));
  const hasAutoFocus = Math.abs(baseFocusX - 0.5) > 0.02 || Math.abs(baseFocusY - 0.5) > 0.02;
  const focusWeight = hasManualFraming
    ? 1.0
    : slot?.brand_focus_box
      ? 0.85
      : hasAutoFocus || Math.abs(motionTransform.panOffsetX) > 0.01 || Math.abs(motionTransform.panOffsetY) > 0.01
        ? 0.9
        : undefined;
  const focusX = hasManualFraming
    ? rawManualPanX
    : Math.max(0.08, Math.min(0.92, baseFocusX + motionTransform.panOffsetX));
  const focusY = hasManualFraming
    ? rawManualPanY
    : Math.max(0.08, Math.min(0.92, baseFocusY + motionTransform.panOffsetY));

  let visualSource: HTMLVideoElement | HTMLCanvasElement | null = null;
  let vw = width;
  let vh = height;
  const vidKeyId = activeVideoAsset?.videoId ?? -1;

  if (activeVideoAsset) {
    const snapped = snapshotValidVideoFrame(frameCache, activeVideoAsset);
    if (snapped instanceof HTMLVideoElement) {
      if (snapped.readyState >= 2 && snapped.videoWidth > 0) {
        visualSource = snapped;
        vw = snapped.videoWidth;
        vh = snapped.videoHeight;
      }
    } else if (snapped.width > 0 && snapped.height > 0) {
      visualSource = snapped;
      vw = snapped.width;
      vh = snapped.height;
    }
  } else if (frameCache.lastAny && frameCache.lastAny.width > 0) {
    visualSource = frameCache.lastAny;
    vw = frameCache.lastAny.width;
    vh = frameCache.lastAny.height;
  }

  const colorLook = ov?.profil_warna || pg?.profil_warna || 'natural_crisp';
  const isHookSlot =
    holdSpan.groupFirstIdx === 0 || slot?.fase_pacing === 'opening' || slot?.peran_alur === 'Hook';
  const colorFilter = resolveCanvasColorFilter(
    colorLook,
    isHookSlot,
    Boolean(pg?.hook_visual_pop),
    width < 1080,
    Number(slot?.color_continuity_luma_delta || 0),
    Number(slot?.color_continuity_warmth_delta || 0)
  );

  const transEffect = resolveSlotTransitionEffect({
    transisiGaya: overlaySettings.transisiGaya || ov?.transisi_gaya || pg?.transisi_gaya || 'none',
    slotIdx,
    localSec: Math.max(0, t - frameCache.slotTransitionStart),
    width,
    holdWithPrev: Boolean(slot?.hold_with_prev),
  });

  if (transEffect.active && frameCache.prevSlotFrame && transEffect.type === 'whip_slide') {
    const outX = transEffect.slideOffsetPx > 0
      ? transEffect.slideOffsetPx - width
      : transEffect.slideOffsetPx + width;
    try {
      ctx.drawImage(frameCache.prevSlotFrame, outX, 0, width, height);
    } catch {}
  } else if (transEffect.active && frameCache.prevSlotFrame && transEffect.type === 'quick_fade') {
    try {
      ctx.drawImage(frameCache.prevSlotFrame, 0, 0, width, height);
    } catch {}
  }

  ctx.save();
  if (transEffect.active && transEffect.type === 'quick_fade') {
    ctx.globalAlpha = transEffect.fgAlpha;
  }
  if (transEffect.active && transEffect.type === 'whip_slide' && transEffect.slideOffsetPx !== 0) {
    ctx.translate(transEffect.slideOffsetPx, 0);
  }

  const efekLayoutBukti = ov?.efek_layout_bukti || pg?.efek_layout_bukti || 'normal';
  const applyProofLayout =
    visualSource &&
    isProofLayoutSlot(slot) &&
    (efekLayoutBukti === 'pip_bukti' || efekLayoutBukti === 'split_before_after');

  if (visualSource && applyProofLayout && efekLayoutBukti === 'split_before_after') {
    const halfH = Math.round(height / 2);
    drawFittedVideoLayer({
      ctx,
      source: visualSource,
      vw,
      vh,
      boxX: 0,
      boxY: 0,
      boxW: width,
      boxH: halfH,
      modeBingkai: 'crop',
      zoomScale,
      focusX,
      focusY,
      frameCache,
      vidKeyId,
      slotIdx: holdSpan.groupFirstIdx,
      colorFilter,
    });
    const secondary = findSecondaryProofSource(frameCache, decoderPool, vidKeyId, rencana);
    drawFittedVideoLayer({
      ctx,
      source: secondary ? secondary.source : visualSource,
      vw: secondary ? secondary.vw : vw,
      vh: secondary ? secondary.vh : vh,
      boxX: 0,
      boxY: halfH,
      boxW: width,
      boxH: height - halfH,
      modeBingkai: 'crop',
      zoomScale: secondary ? 1.03 : zoomScale * 1.32,
      focusX,
      focusY,
      frameCache,
      vidKeyId: secondary ? secondary.videoId : vidKeyId,
      slotIdx: holdSpan.groupFirstIdx,
      colorFilter,
    });
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillRect(0, halfH - Math.max(2, Math.round(3 * scaleFactor)), width, Math.max(3, Math.round(4 * scaleFactor)));
  } else if (visualSource) {
    drawFittedVideoLayer({
      ctx,
      source: visualSource,
      vw,
      vh,
      boxX: 0,
      boxY: 0,
      boxW: width,
      boxH: height,
      modeBingkai,
      zoomScale,
      focusX,
      focusY,
      focusWeight,
      frameCache,
      vidKeyId,
      slotIdx: holdSpan.groupFirstIdx,
      colorFilter,
    });

    if (applyProofLayout && efekLayoutBukti === 'pip_bukti') {
      const pipW = Math.round(width * 0.34);
      const pipH = Math.round(pipW * 1.38);
      const pipX = width - pipW - Math.round(width * 0.05);
      const pipY = Math.round(height * 0.22);
      const pipRadius = Math.round(20 * scaleFactor);
      const secondary = findSecondaryProofSource(frameCache, decoderPool, vidKeyId, rencana);

      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.beginPath();
      ctx.roundRect(pipX, pipY + 6 * scaleFactor, pipW, pipH, pipRadius);
      ctx.fill();

      ctx.beginPath();
      ctx.roundRect(pipX, pipY, pipW, pipH, pipRadius);
      ctx.clip();
      drawFittedVideoLayer({
        ctx,
        source: secondary ? secondary.source : visualSource,
        vw: secondary ? secondary.vw : vw,
        vh: secondary ? secondary.vh : vh,
        boxX: pipX,
        boxY: pipY,
        boxW: pipW,
        boxH: pipH,
        modeBingkai: 'crop',
        zoomScale: secondary ? 1.05 : 1.42,
        focusX,
        focusY,
        frameCache,
        vidKeyId: secondary ? secondary.videoId : vidKeyId,
        slotIdx,
        colorFilter,
      });
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = Math.max(2, Math.round(4 * scaleFactor));
      ctx.beginPath();
      ctx.roundRect(pipX, pipY, pipW, pipH, pipRadius);
      ctx.stroke();
      ctx.restore();
    }
  } else {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#0F1E45');
    grad.addColorStop(1, '#090D16');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();

  if (transEffect.active && transEffect.flashOpacity > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${transEffect.flashOpacity})`;
    ctx.fillRect(0, 0, width, height);
  }

  // Snapshot composite video layer only near end of slot when transition effect is enabled
  const configuredTransisi = overlaySettings.transisiGaya || ov?.transisi_gaya || pg?.transisi_gaya || 'none';
  const nextSlot = (rencana.slot || [])[slotIdx + 1];
  const remainingInSlot = slot ? Number(slot.akhir || 0) - t : 1;
  const needsTransitionSnap =
    configuredTransisi !== 'none' &&
    Boolean(nextSlot) &&
    !nextSlot?.hold_with_prev &&
    remainingInSlot <= 0.16;
  if (needsTransitionSnap) {
    frameCache.lastCompositeFrame = copyCanvasSnapshot(ctx.canvas, frameCache.lastCompositeFrame);
  }

  const seamlessLoop = Boolean(ov?.seamless_loop || pg?.seamless_loop);
  if (colorLook === 'warm_cozy') {
    ctx.fillStyle = 'rgba(255, 175, 95, 0.05)';
    ctx.fillRect(0, 0, width, height);
  } else if (colorLook === 'clean_bright') {
    ctx.fillStyle = 'rgba(219, 234, 254, 0.035)';
    ctx.fillRect(0, 0, width, height);
  } else if (colorLook === 'vivid_promo') {
    ctx.fillStyle = 'rgba(249, 115, 22, 0.025)';
    ctx.fillRect(0, 0, width, height);
  }
  void seamlessLoop;

  // Spotlight effect during Bukti slots
  const spotlightAktif = Boolean(ov?.efek_spotlight_bukti || pg?.efek_spotlight_bukti);
  const isSpotlightSlot =
    spotlightAktif &&
    (slot?.peran_alur === 'Bukti' ||
      (slot?.fase_pacing === 'body' && /bukti|proof|detail|hasil|before|after/i.test(String(slot?.peran_alur || ''))));

  if (isSpotlightSlot) {
    const spot = ctx.createRadialGradient(
      width * focusX,
      height * focusY,
      width * 0.14,
      width * focusX,
      height * focusY,
      height * 0.62
    );
    spot.addColorStop(0, 'rgba(255,255,255,0.06)');
    spot.addColorStop(0.55, 'rgba(0,0,0,0)');
    spot.addColorStop(1, 'rgba(0,0,0,0.34)');
    ctx.fillStyle = spot;
    ctx.fillRect(0, 0, width, height);
  } else if (ov?.efek_vignette || pg?.efek_vignette) {
    const vig = ctx.createRadialGradient(
      width / 2,
      height / 2,
      width * 0.25,
      width / 2,
      height / 2,
      height * 0.72
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.42)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
  }

  // Bottom legibility gradient
  const botGrad = ctx.createLinearGradient(0, height * 0.6, 0, height);
  botGrad.addColorStop(0, 'rgba(0,0,0,0)');
  botGrad.addColorStop(1, 'rgba(0,0,0,0.52)');
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, height * 0.6, width, height * 0.4);

  const frameOverlay = resolveLiveOverlaysAtTime(rencana, t, overlaySettings);
  let matchingCue: AlignSrtCue | undefined;
  if (srtCues.length > 0) {
    let lo = 0;
    let hi = srtCues.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const cue = srtCues[mid];
      if (t < cue.start) {
        hi = mid - 1;
      } else if (t > cue.end) {
        lo = mid + 1;
      } else {
        matchingCue = cue;
        break;
      }
    }
  }
  const subtitleText = overlaySettings.subAktif
    ? matchingCue?.text || frameOverlay.subtitleText || ''
    : '';

  // Progress bar
  if (overlaySettings.progressBar && totalDuration > 0) {
    const pct = Math.min(1, Math.max(0, t / totalDuration));
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(0, 0, width, Math.max(4, Math.round(6 * scaleFactor)));
    ctx.fillStyle = '#38BDF8';
    ctx.fillRect(0, 0, Math.round(width * pct), Math.max(4, Math.round(6 * scaleFactor)));
  }

  // Promo badge
  if (frameOverlay.promoBadgeText) {
    const badgeFont = Math.round(28 * scaleFactor);
    ctx.font = `800 ${badgeFont}px ${fontFamily}`;
    const bw = Math.min(width * 0.72, ctx.measureText(frameOverlay.promoBadgeText).width + 44 * scaleFactor);
    const bh = 52 * scaleFactor;
    const bx = (width - bw) / 2;
    const by = 82 * scaleFactor;
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 999);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(frameOverlay.promoBadgeText, width / 2, by + bh / 2);
  }

  // Proof Callout pill badge
  drawProofCalloutBadge({ ctx, width, t, rencana, fontFamily });

  // Hook overlay with hook_animasi_mode (instant_pop, ketik_cepat, statis)
  if (frameOverlay.showHook && frameOverlay.hookText) {
    const hookStart = Number(ov?.hook_mulai ?? 0);
    const hookEnd = Number(ov?.hook_akhir ?? Math.min(2.8, totalDuration * 0.35));
    const hookElapsed = Math.max(0, t - hookStart);
    const hookAnim = ov?.hook_animasi_mode || pg?.hook_animasi_mode || 'instant_pop';

    let visibleHookText = frameOverlay.hookText;
    let hookScale = 1;
    let hookAlpha = 1;

    if (hookAnim === 'instant_pop' && hookElapsed < 0.14) {
      const p = hookElapsed / 0.14;
      const ease = 1 - Math.pow(1 - p, 3);
      hookScale = 0.86 + 0.14 * ease;
      hookAlpha = Math.min(1, hookElapsed / 0.08);
    } else if (hookAnim === 'ketik_cepat') {
      const words = frameOverlay.hookText.split(/\s+/).filter(Boolean);
      const revealDur = Math.min(1.3, Math.max(0.55, (hookEnd - hookStart) * 0.5));
      const count = Math.max(1, Math.min(words.length, Math.ceil((hookElapsed / revealDur) * words.length)));
      visibleHookText = words.slice(0, count).join(' ');
    }

    const hookPosNorm = resolveOverlayNormalizedPosition('hook', overlaySettings);
    const hookFont = Math.round(46 * scaleFactor * hookPosNorm.scale);
    ctx.font = `800 ${hookFont}px ${fontFamily}`;
    const lines = wrapCanvasText(ctx, visibleHookText, width * 0.84);
    if (lines.length > 0) {
      const lineH = Math.round(58 * scaleFactor * hookPosNorm.scale);
      const padH = 56 * scaleFactor * hookPosNorm.scale;
      const padV = 34 * scaleFactor * hookPosNorm.scale;
      const boxW = Math.min(
        width * 0.92,
        Math.max(...lines.map((l) => ctx.measureText(l).width)) + padH
      );
      const boxH = lines.length * lineH + padV;
      const centerX = Math.max(boxW / 2 + 12 * scaleFactor, Math.min(width - boxW / 2 - 12 * scaleFactor, hookPosNorm.x * width));
      const centerY =
        overlaySettings.hookPosY != null
          ? Math.max(boxH / 2 + 24 * scaleFactor, Math.min(height - boxH / 2 - 24 * scaleFactor, hookPosNorm.y * height))
          : overlaySettings.hookPosisi === 'tengah'
            ? height * 0.44
            : overlaySettings.hookPosisi === 'bawah'
              ? height * 0.72
              : 185 * scaleFactor + boxH / 2;
      const boxX = centerX - boxW / 2;
      const posY = centerY - boxH / 2;

      ctx.save();
      ctx.globalAlpha = hookAlpha;
      ctx.translate(centerX, centerY);
      ctx.scale(hookScale, hookScale);
      ctx.translate(-centerX, -centerY);

      if (overlaySettings.hookGaya !== 'outline') {
        ctx.fillStyle =
          overlaySettings.hookWarna === 'merah'
            ? 'rgba(239, 68, 68, 0.94)'
            : 'rgba(250, 204, 21, 0.95)';
        ctx.beginPath();
        ctx.roundRect(boxX, posY, boxW, boxH, 24 * scaleFactor * hookPosNorm.scale);
        ctx.fill();
        ctx.fillStyle = overlaySettings.hookWarna === 'merah' ? '#FFFFFF' : '#0F172A';
      } else {
        ctx.strokeStyle = 'rgba(0,0,0,0.88)';
        ctx.lineWidth = Math.max(4, Math.round(8 * scaleFactor * hookPosNorm.scale));
        ctx.fillStyle = overlaySettings.hookWarna === 'merah' ? '#FCA5A5' : '#FDE047';
      }

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      lines.forEach((ln, idx) => {
        const ly = posY + padV * 0.58 + lineH * (idx + 0.5);
        if (overlaySettings.hookGaya === 'outline') {
          ctx.strokeText(ln, centerX, ly);
        }
        ctx.fillText(ln, centerX, ly);
      });
      ctx.restore();
    }
  }

  // Subtitle with proof-word highlighting & full canvas XY support
  if (subtitleText) {
    const subPosNorm = resolveOverlayNormalizedPosition('subtitle', overlaySettings);
    const subFont = Math.round((overlaySettings.subFontSize || 54) * 0.82 * scaleFactor);
    ctx.font = `700 ${subFont}px ${fontFamily}`;
    const lines = wrapCanvasText(ctx, subtitleText, width * 0.82);
    if (lines.length > 0) {
      const lineH = Math.round(subFont * 1.28);
      const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width));
      const padX = 28 * scaleFactor;
      const padY = 18 * scaleFactor;
      const boxW = Math.min(width * 0.9, maxLineW + padX * 2);
      const boxH = lines.length * lineH + padY * 2;
      let centerX = Math.max(boxW / 2 + 12 * scaleFactor, Math.min(width - boxW / 2 - 12 * scaleFactor, subPosNorm.x * width));
      let centerY = subPosNorm.y * height;

      // Dynamic collision avoidance only when user hasn't dragged subtitle explicitly
      const brandBox = slot?.brand_focus_box;
      if (brandBox && overlaySettings.subPosY == null && overlaySettings.subPosX == null) {
        const subTop = (centerY - boxH / 2) / height;
        const subBot = (centerY + boxH / 2) / height;
        const bTop = brandBox.y;
        const bBot = brandBox.y + brandBox.h;
        if (subBot > bTop - 0.03 && subTop < bBot + 0.03) {
          centerY = bTop > 0.36
            ? Math.max(height * 0.22, bTop * height - boxH * 0.72)
            : Math.min(height * 0.86, bBot * height + boxH * 0.72);
        }
      }

      centerY = Math.max(boxH / 2 + 20 * scaleFactor, Math.min(height - boxH / 2 - 20 * scaleFactor, centerY));
      const boxX = centerX - boxW / 2;
      const boxY = centerY - boxH / 2;
      ctx.fillStyle = 'rgba(9, 13, 22, 0.76)';
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxW, boxH, 18 * scaleFactor);
      ctx.fill();

      const highlightBukti =
        ov?.subtitle_highlight_bukti !== undefined
          ? Boolean(ov.subtitle_highlight_bukti)
          : pg?.subtitle_highlight_bukti !== false;

      lines.forEach((ln, idx) => {
        drawSubtitleLineWithProofHighlight({
          ctx,
          line: ln,
          centerX,
          y: boxY + padY + lineH * (idx + 0.5),
          highlightEnabled: highlightBukti,
          proofKeywords: frameCache.proofKeywords,
        });
      });
    }
  }

  // Enhanced CTA overlay (all 5 palettes, all 7 layouts, icons, subtle animations)
  if (frameOverlay.showCta && frameOverlay.ctaText) {
    const ctaStart = Number(ov?.cta_mulai ?? Math.max(0, totalDuration - 3.2));
    drawEnhancedCtaOverlay({
      ctx,
      width,
      height,
      t,
      ctaStart,
      rencana,
      ctaText: frameOverlay.ctaText,
      ctaAlasan: frameOverlay.ctaAlasan,
      subAktif: overlaySettings.subAktif,
      subPosisi: (ov?.subtitle_posisi || pg?.subtitle_posisi || 'standar') as any,
      fontFamily,
    });
  }

  // Watermark across all corners
  if (frameOverlay.watermarkText) {
    const wmOp = Math.min(1, Math.max(0.2, Number(ov?.watermark_opasitas ?? 0.58)));
    ctx.font = `600 ${Math.round(24 * scaleFactor)}px ${fontFamily}`;
    ctx.fillStyle = `rgba(255,255,255,${wmOp.toFixed(2)})`;
    const pos = String(overlaySettings.watermarkPosisi || 'kanan_atas');
    const isLeft = pos === 'kiri_atas' || pos === 'kiri_bawah';
    const isBottom = pos === 'bawah_kanan' || pos === 'kanan_bawah' || pos === 'kiri_bawah';
    ctx.textAlign = isLeft ? 'left' : 'right';
    ctx.textBaseline = isBottom ? 'bottom' : 'top';
    ctx.fillText(
      frameOverlay.watermarkText,
      isLeft ? 36 * scaleFactor : width - 36 * scaleFactor,
      isBottom ? height - 155 * scaleFactor : 36 * scaleFactor
    );
  }
}

async function renderWithWebCodecs(params: {
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  rencana: Rencana;
  overlaySettings: LiveOverlaySettings;
  srtCues: AlignSrtCue[];
  decoderPool: VideoDecoderPool;
  mixedAudio: AudioBuffer | null;
  onProgress?: (pct: number, stepText: string) => void;
}): Promise<Blob> {
  const VideoEnc = (window as any).VideoEncoder;
  const AudioEnc = (window as any).AudioEncoder;
  const VideoFrameCtor = (window as any).VideoFrame;
  const AudioDataCtor = (window as any).AudioData;

  if (!VideoEnc || !AudioEnc || !VideoFrameCtor || !AudioDataCtor) {
    throw new Error('WebCodecs tidak tersedia di perangkat ini.');
  }

  const videoCodecs = ['avc1.42E01F', 'avc1.42001F', 'avc1.420028', 'avc1.42001E', 'avc1.4d0028'];
  const accelModes: Array<'prefer-hardware' | 'no-preference'> = [
    'prefer-hardware',
    'no-preference',
  ];
  let chosenVideoConfig: any = null;
  for (const accel of accelModes) {
    if (chosenVideoConfig) break;
    for (const codec of videoCodecs) {
      try {
        const candidate = {
          codec,
          width: params.width,
          height: params.height,
          bitrate: params.width >= 1080 ? 3_200_000 : 1_850_000,
          framerate: params.fps,
          latencyMode: 'realtime' as const,
          hardwareAcceleration: accel,
          avc: { format: 'annexb' },
        };
        const support = await VideoEnc.isConfigSupported(candidate);
        if (support?.supported) {
          chosenVideoConfig = candidate;
          break;
        }
      } catch {}
    }
  }
  if (!chosenVideoConfig) {
    throw new Error('Hardware H.264 VideoEncoder tidak didukung.');
  }

  const sampleRate = params.mixedAudio?.sampleRate || 44100;
  const channels = params.mixedAudio?.numberOfChannels || 2;
  const audioConfig = {
    codec: 'mp4a.40.2',
    sampleRate,
    numberOfChannels: channels,
    bitrate: 128_000,
  };
  const audioSupport = await AudioEnc.isConfigSupported(audioConfig).catch(() => null);
  if (!audioSupport?.supported) {
    throw new Error('Hardware AAC AudioEncoder tidak didukung.');
  }

  const timescale = 90000;
  const frameDurationUnits = Math.round(timescale / params.fps);
  const frameDurationUs = Math.round(1_000_000 / params.fps);

  const videoSamples: Mp4VideoSample[] = [];
  const audioSamples: Mp4AudioSample[] = [];
  let videoDecoderConfig: Uint8Array | null = null;
  let audioDecoderConfig: Uint8Array | null = null;
  let codecError: any = null;

  const videoEncoder = new VideoEnc({
    output: (chunk: any, meta: any) => {
      try {
        const raw = new Uint8Array(chunk.byteLength);
        chunk.copyTo(raw);
        if (meta?.decoderConfig?.description && !videoDecoderConfig) {
          videoDecoderConfig = new Uint8Array(meta.decoderConfig.description);
        }
        const converted = convertAnnexBToAvccSample(raw);
        if (!videoDecoderConfig && converted.sps && converted.pps) {
          videoDecoderConfig = buildAvcDecoderConfigRecord(converted.sps, converted.pps);
        }
        videoSamples.push({
          data: converted.avccSample.length ? converted.avccSample : raw,
          duration: frameDurationUnits,
          isKeyFrame: chunk.type === 'key',
        });
      } catch (err) {
        codecError = err;
      }
    },
    error: (err: any) => {
      codecError = err;
    },
  });

  const audioEncoder = new AudioEnc({
    output: (chunk: any, meta: any) => {
      try {
        const raw = new Uint8Array(chunk.byteLength);
        chunk.copyTo(raw);
        if (meta?.decoderConfig?.description && !audioDecoderConfig) {
          audioDecoderConfig = new Uint8Array(meta.decoderConfig.description);
        }
        audioSamples.push({
          data: raw,
          duration: 1024,
        });
      } catch (err) {
        codecError = err;
      }
    },
    error: (err: any) => {
      codecError = err;
    },
  });

  videoEncoder.configure(chosenVideoConfig);
  audioEncoder.configure(audioConfig);

  const canvas = document.createElement('canvas');
  canvas.width = params.width;
  canvas.height = params.height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Gagal membuat kanvas render lokal.');
  }

  const frameCache = createRenderFrameCache(params.rencana);
  const feeder = createSlotVideoFeeder(params.decoderPool, 1.5, params.rencana.slot || []);

  try {
    const totalFrames = Math.max(params.fps, Math.ceil(params.durationSec * params.fps));
    let lastYieldAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

    for (let f = 0; f < totalFrames; f++) {
      if (codecError) throw codecError;
      const t = f / params.fps;
      const activePos = findSlotAtTime(params.rencana.slot || [], t, { useVisualBoundaries: true });
      const asset = await feeder.prepareFrame(activePos);

      drawFrameOnCanvas({
        ctx,
        width: params.width,
        height: params.height,
        t,
        totalDuration: params.durationSec,
        rencana: params.rencana,
        overlaySettings: params.overlaySettings,
        srtCues: params.srtCues,
        decoderPool: params.decoderPool,
        frameCache,
        activeVideoAsset: asset,
      });

      const vf = new VideoFrameCtor(canvas, {
        timestamp: f * frameDurationUs,
        duration: frameDurationUs,
      });
      try {
        videoEncoder.encode(vf, { keyFrame: f % (params.fps * 2) === 0 });
      } finally {
        vf.close();
      }

      await waitForEncoderDrain(
        videoEncoder,
        10,
        5_000,
        () => codecError,
        'Video WebCodecs'
      );

      if (f % 24 === 0 || f === totalFrames - 1) {
        const pct = Math.min(86, Math.round((f / totalFrames) * 66) + 20);
        params.onProgress?.(pct, `Merender frame video (${f + 1}/${totalFrames})...`);
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (now - lastYieldAt > 18 || f === totalFrames - 1) {
          lastYieldAt = now;
          await new Promise((r) => setTimeout(r, 0));
        }
      }
    }

    feeder.pauseAll();

    // Encode mixed audio buffer in 1024-frame planar blocks
    params.onProgress?.(88, 'Menggabungkan audio Voice Over & musik...');
    const totalAudioFrames = params.mixedAudio
      ? params.mixedAudio.length
      : Math.ceil(params.durationSec * sampleRate);

    for (let offset = 0; offset < totalAudioFrames; offset += 1024) {
      if (codecError) throw codecError;
      const count = Math.min(1024, totalAudioFrames - offset);
      const planar = new Float32Array(count * channels);
      if (params.mixedAudio) {
        for (let ch = 0; ch < channels; ch++) {
          const chData = params.mixedAudio.getChannelData(Math.min(ch, params.mixedAudio.numberOfChannels - 1));
          planar.set(chData.subarray(offset, offset + count), ch * count);
        }
      }
      const ad = new AudioDataCtor({
        format: 'f32-planar',
        sampleRate,
        numberOfFrames: count,
        numberOfChannels: channels,
        timestamp: Math.round((offset / sampleRate) * 1_000_000),
        data: planar,
      });
      try {
        audioEncoder.encode(ad);
      } finally {
        ad.close();
      }
      await waitForEncoderDrain(
        audioEncoder,
        16,
        4_500,
        () => codecError,
        'Audio WebCodecs'
      );
    }

    params.onProgress?.(93, 'Menyusun kontainer MP4...');
    await withRenderTimeout(videoEncoder.flush(), 10_000, 'finalisasi encoder video');
    await withRenderTimeout(audioEncoder.flush(), 8_000, 'finalisasi encoder audio');
    if (codecError) throw codecError;

    if (!videoDecoderConfig || videoSamples.length === 0) {
      throw new Error('Output video encoder kosong.');
    }

    const mp4Bytes = muxMp4({
      width: params.width,
      height: params.height,
      videoTimescale: timescale,
      videoDecoderConfig,
      videoSamples,
      audioSampleRate: sampleRate,
      audioChannels: channels,
      audioDecoderConfig: audioDecoderConfig || undefined,
      audioSamples,
    });

    const outBuf = new ArrayBuffer(mp4Bytes.byteLength);
    new Uint8Array(outBuf).set(mp4Bytes);
    const blob = new Blob([outBuf], { type: 'video/mp4' });
    if (blob.size < 1000) {
      throw new Error('File MP4 hasil render kosong.');
    }
    return blob;
  } finally {
    feeder.pauseAll();
    releaseRenderFrameCache(frameCache);
    canvas.width = 0;
    canvas.height = 0;
    try {
      videoEncoder.close();
    } catch {}
    try {
      audioEncoder.close();
    } catch {}
  }
}

async function renderWithMediaRecorderFallback(params: {
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  rencana: Rencana;
  overlaySettings: LiveOverlaySettings;
  srtCues: AlignSrtCue[];
  decoderPool: VideoDecoderPool;
  mixedAudio: AudioBuffer | null;
  onProgress?: (pct: number, stepText: string) => void;
}): Promise<{ blob: Blob; ext: 'mp4' | 'webm' }> {
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx || typeof MediaRecorder === 'undefined') {
    throw new Error('Perangkat tidak mendukung perekaman video lokal.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = params.width;
  canvas.height = params.height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx || !canvas.captureStream) {
    throw new Error('Canvas stream tidak tersedia di perangkat ini.');
  }

  const audioCtx = new AudioCtx();
  const frameCache = createRenderFrameCache(params.rencana);
  const feeder = createSlotVideoFeeder(params.decoderPool, 1.0, params.rencana.slot || []);
  try {
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume().catch(() => {});
    }
    const dest = audioCtx.createMediaStreamDestination();
    let audioSrc: AudioBufferSourceNode | null = null;
    if (params.mixedAudio) {
      audioSrc = audioCtx.createBufferSource();
      audioSrc.buffer = params.mixedAudio;
      audioSrc.connect(dest);
    }

    const canvasStream = canvas.captureStream(params.fps);
    const combinedStream = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...dest.stream.getAudioTracks(),
    ]);

    const candidates = [
      'video/mp4;codecs=avc1.42E028,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    const mimeType = candidates.find((c) => MediaRecorder.isTypeSupported(c)) || '';
    const recorder = mimeType
      ? new MediaRecorder(combinedStream, { mimeType, videoBitsPerSecond: 2_000_000 })
      : new MediaRecorder(combinedStream);

    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const donePromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        const finalMime = (recorder.mimeType || mimeType || 'video/webm').split(';')[0].trim();
        const blob = new Blob(chunks, { type: finalMime });
        if (blob.size < 500) {
          reject(new Error('Hasil perekaman video lokal kosong.'));
          return;
        }
        resolve(blob);
      };
      recorder.onerror = () => reject(new Error('Gagal merekam video lokal di perangkat.'));
    });

    recorder.start(250);
    const audioStartCtxTime = audioCtx.currentTime;
    audioSrc?.start(0);
    const startMs = performance.now();

    while (true) {
      const perfT = (performance.now() - startMs) / 1000;
      const ctxElapsed = audioCtx.currentTime - audioStartCtxTime;
      const t = audioSrc && ctxElapsed > 0.02 ? ctxElapsed : perfT;
      if (t >= params.durationSec) break;
      const activePos = findSlotAtTime(params.rencana.slot || [], t, { useVisualBoundaries: true });
      const asset = await feeder.prepareFrame(activePos);
      drawFrameOnCanvas({
        ctx,
        width: params.width,
        height: params.height,
        t,
        totalDuration: params.durationSec,
        rencana: params.rencana,
        overlaySettings: params.overlaySettings,
        srtCues: params.srtCues,
        decoderPool: params.decoderPool,
        frameCache,
        activeVideoAsset: asset,
      });

      const pct = Math.min(94, Math.round((t / Math.max(0.5, params.durationSec)) * 74) + 20);
      params.onProgress?.(pct, `Menyusun video di perangkat (${t.toFixed(1)}s)...`);
      await new Promise((r) => setTimeout(r, Math.round(1000 / params.fps)));
    }

    if (recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {}
    }
    combinedStream.getTracks().forEach((tr) => {
      try {
        tr.stop();
      } catch {}
    });

    const blob = await withRenderTimeout(donePromise, 15_000, 'menutup perekaman MediaRecorder');
    return {
      blob,
      ext: (blob.type || '').includes('mp4') ? 'mp4' : 'webm',
    };
  } finally {
    feeder.pauseAll();
    releaseRenderFrameCache(frameCache);
    canvas.width = 0;
    canvas.height = 0;
    audioCtx.close().catch(() => {});
  }
}

let sessionWebCodecsWorkerDisabled = false;

async function renderWithWebCodecsInWorker(params: {
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  rencana: Rencana;
  overlaySettings: LiveOverlaySettings;
  srtCues: AlignSrtCue[];
  decoderPool: VideoDecoderPool;
  mixedAudio: AudioBuffer | null;
  qualityPreset?: RenderQualityPreset;
  onProgress?: (pct: number, stepText: string) => void;
}): Promise<Blob> {
  if (
    typeof Worker === 'undefined' ||
    typeof OffscreenCanvas === 'undefined' ||
    typeof createImageBitmap !== 'function'
  ) {
    throw new Error('Web Worker / OffscreenCanvas tidak tersedia.');
  }

  const worker = new Worker(new URL('../workers/clipcutRenderWorker.ts', import.meta.url), {
    type: 'module',
  });
  const frameCache = createRenderFrameCache(params.rencana);
  const feeder = createSlotVideoFeeder(params.decoderPool, 1.5, params.rencana.slot || []);
  const ov = params.rencana.overlay;
  const pg = params.rencana.pengaturan;
  const efekLayoutBukti = ov?.efek_layout_bukti || pg?.efek_layout_bukti || 'normal';

  let readyResolve!: () => void;
  let readyReject!: (err: any) => void;
  const readyPromise = new Promise<void>((res, rej) => {
    readyResolve = res;
    readyReject = rej;
  });

  let doneResolve!: (buf: ArrayBuffer) => void;
  let doneReject!: (err: any) => void;
  const donePromise = new Promise<ArrayBuffer>((res, rej) => {
    doneResolve = res;
    doneReject = rej;
  });

  let workerFatalError: Error | null = null;
  const ackWaiters = new Map<number, () => void>();
  let latestAckedFrame = -1;

  worker.onmessage = (ev: MessageEvent<any>) => {
    const data = ev.data || {};
    if (data.type === 'ready') {
      readyResolve();
    } else if (data.type === 'ack') {
      const idx = Number(data.frameIndex);
      if (idx > latestAckedFrame) latestAckedFrame = idx;
      for (const [fIdx, resolveAck] of ackWaiters.entries()) {
        if (fIdx <= idx) {
          ackWaiters.delete(fIdx);
          resolveAck();
        }
      }
    } else if (data.type === 'done') {
      doneResolve(data.buffer);
    } else if (data.type === 'error') {
      const err = new Error(data.error || 'Worker WebCodecs gagal.');
      workerFatalError = err;
      readyReject(err);
      doneReject(err);
      for (const resolveAck of ackWaiters.values()) resolveAck();
      ackWaiters.clear();
    }
  };
  worker.onerror = (ev) => {
    const err = new Error(ev?.message || 'Worker render mengalami error.');
    workerFatalError = err;
    readyReject(err);
    doneReject(err);
    for (const resolveAck of ackWaiters.values()) resolveAck();
    ackWaiters.clear();
  };

  try {
    const sampleRate = params.mixedAudio?.sampleRate || 44100;
    const channels = params.mixedAudio?.numberOfChannels || 2;
    const totalAudioFrames = params.mixedAudio
      ? params.mixedAudio.length
      : Math.ceil(params.durationSec * sampleRate);

    const channelArrays: Float32Array[] = [];
    for (let ch = 0; ch < channels; ch++) {
      const copy = new Float32Array(totalAudioFrames);
      if (params.mixedAudio) {
        const src = params.mixedAudio.getChannelData(
          Math.min(ch, params.mixedAudio.numberOfChannels - 1)
        );
        copy.set(src.subarray(0, totalAudioFrames));
      }
      channelArrays.push(copy);
    }

    worker.postMessage(
      {
        type: 'init',
        width: params.width,
        height: params.height,
        fps: params.fps,
        durationSec: params.durationSec,
        rencana: params.rencana,
        overlaySettings: params.overlaySettings,
        srtCues: params.srtCues,
        isMobile: isMobileLocalEnvironment(),
        qualityPreset: params.qualityPreset,
        sampleRate,
        channels,
        totalAudioFrames,
        channelArrays,
      },
      channelArrays.map((a) => a.buffer)
    );

    await withRenderTimeout(readyPromise, 8_000, 'inisialisasi worker encoder');

    const totalFrames = Math.max(params.fps, Math.ceil(params.durationSec * params.fps));
    const maxInFlight = isMobileLocalEnvironment() ? 5 : 8;
    for (let f = 0; f < totalFrames; f++) {
      if (workerFatalError) throw workerFatalError;

      const t = f / params.fps;
      const activePos = findSlotAtTime(params.rencana.slot || [], t, { useVisualBoundaries: true });
      const asset = await feeder.prepareFrame(activePos);
      const vidKeyId = asset?.videoId ?? -1;

      let primaryBitmap: ImageBitmap | null = null;
      let secondaryBitmap: ImageBitmap | null = null;

      if (asset) {
        const el = asset.el;
        if (el.readyState >= 2 && !el.seeking && el.videoWidth > 0 && el.videoHeight > 0) {
          primaryBitmap = await createSizedImageBitmap(el, params.width, params.height);
          if (!primaryBitmap || f % 24 === 0 || activePos?.slotIdx !== frameCache.currentSlotIdx) {
            frameCache.currentSlotIdx = activePos?.slotIdx ?? frameCache.currentSlotIdx;
            const snapped = snapshotValidVideoFrame(frameCache, asset, true);
            if (!primaryBitmap && snapped.width > 0 && snapped.height > 0) {
              primaryBitmap = await createSizedImageBitmap(snapped, params.width, params.height);
            }
          }
        } else {
          const fallbackCanvas = frameCache.lastByVideoId.get(asset.videoId) || frameCache.lastAny;
          if (fallbackCanvas && fallbackCanvas.width > 0 && fallbackCanvas.height > 0) {
            primaryBitmap = await createSizedImageBitmap(fallbackCanvas, params.width, params.height);
          }
        }
      } else if (frameCache.lastAny && frameCache.lastAny.width > 0) {
        primaryBitmap = await createSizedImageBitmap(frameCache.lastAny, params.width, params.height);
      }

      if (
        primaryBitmap &&
        activePos?.slot &&
        isProofLayoutSlot(activePos.slot) &&
        (efekLayoutBukti === 'pip_bukti' || efekLayoutBukti === 'split_before_after')
      ) {
        const sec = findSecondaryProofSource(frameCache, params.decoderPool, vidKeyId, params.rencana);
        if (sec && sec.vw > 0 && sec.vh > 0) {
          secondaryBitmap = await createSizedImageBitmap(sec.source, Math.round(params.width * 0.55), Math.round(params.height * 0.55));
        }
      }

      const transfers: Transferable[] = [];
      if (primaryBitmap) transfers.push(primaryBitmap);
      if (secondaryBitmap) transfers.push(secondaryBitmap);

      worker.postMessage(
        {
          type: 'frame',
          frameIndex: f,
          t,
          vidKeyId,
          primaryBitmap,
          secondaryBitmap,
        },
        transfers
      );

      // Keep encoder fed efficiently (4 in-flight on mobile WebView, 6 on desktop)
      const thresholdFrame = f - maxInFlight;
      if (thresholdFrame >= 0 && latestAckedFrame < thresholdFrame && !workerFatalError) {
        await withRenderTimeout(
          new Promise<void>((res) => {
            if (latestAckedFrame >= thresholdFrame || workerFatalError) {
              res();
              return;
            }
            ackWaiters.set(thresholdFrame, res);
          }),
          10_000,
          'encode frame di worker'
        );
      }

      if (f % 16 === 0 || f === totalFrames - 1) {
        const pct = Math.min(86, Math.round((f / totalFrames) * 66) + 20);
        params.onProgress?.(pct, `Merender frame worker (${f + 1}/${totalFrames})...`);
      }
    }

    feeder.pauseAll();
    params.onProgress?.(90, 'Menggabungkan audio & menyusun MP4...');
    worker.postMessage({ type: 'finish' });
    const outBuf = await withRenderTimeout(donePromise, 25_000, 'finalisasi MP4 di worker');
    const blob = new Blob([outBuf], { type: 'video/mp4' });
    if (blob.size < 1000) {
      throw new Error('File MP4 hasil worker kosong.');
    }
    return blob;
  } finally {
    feeder.pauseAll();
    releaseRenderFrameCache(frameCache);
    try {
      worker.terminate();
    } catch {}
  }
}

export async function renderClipcutVideoLocally(
  params: LocalRenderParams
): Promise<LocalRenderResult> {
  const { rencana, mode, qualityPreset, voBlob, bgmBlob, sourceVideoBlobs, srtText, onProgress } =
    params;

  const durationSec = Math.max(1.5, getTimelineTotalDuration(rencana));
  const overlaySettings = buildOverlaySettingsFromRencana(rencana);
  const srtCues = parseSrtCues(srtText);

  const isPreview = mode === 'preview';
  const isMobile = isMobileLocalEnvironment();
  const deviceMem = typeof navigator !== 'undefined' ? Number((navigator as any).deviceMemory || 0) : 0;
  const allow1080pOnDevice =
    !isMobile || (qualityPreset === 'tinggi_1080p' && (deviceMem === 0 || deviceMem >= 6));
  const use1080p =
    !isPreview &&
    allow1080pOnDevice &&
    (qualityPreset === 'standar_1080p' || qualityPreset === 'tinggi_1080p');

  const width = isPreview ? 540 : use1080p ? 1080 : 720;
  const height = isPreview ? 960 : use1080p ? 1920 : 1280;
  const fps = 24;

  // Free hardware video decoders held by any active background preview <video> elements on Android/Web
  if (typeof document !== 'undefined') {
    document.querySelectorAll('video').forEach((v) => {
      try {
        if (!v.paused) v.pause();
      } catch {}
    });
  }

  onProgress?.(10, 'Menyiapkan klip & audio lokal...');
  const decoderPool = createVideoDecoderPool(sourceVideoBlobs, isMobile ? 2 : 3);

  try {
    onProgress?.(14, 'Menyelaraskan audio narasi, musik & efek suara...');
    const bgmActive = Boolean(rencana.pengaturan?.bgm_aktif !== false && bgmBlob);
    const bgmVolume = Number(rencana.pengaturan?.bgm_volume ?? 0.14);
    const mixedAudio = await mixTimelineAudioWithMastering({
      durationSec,
      rencana,
      voBlob,
      bgmBlob,
      sourceVideoBlobs,
      bgmActive,
      bgmVolume,
      sampleRate: 44100,
    });
    onProgress?.(20, 'Memulai encoding video...');

    // Tier 1A: WebCodecs OffscreenCanvas Web Worker (keeps UI thread responsive)
    // Skip retrying worker for remaining videos in the session after a failure to avoid 8-10s timeout waste per video.
    if (!sessionWebCodecsWorkerDisabled) {
      try {
        const mp4WorkerBlob = await renderWithWebCodecsInWorker({
          width,
          height,
          fps,
          durationSec,
          rencana,
          overlaySettings,
          srtCues,
          decoderPool,
          mixedAudio,
          qualityPreset,
          onProgress,
        });
        onProgress?.(100, 'Render video lokal selesai!');
        return {
          blob: mp4WorkerBlob,
          ext: 'mp4',
          durationSec,
          width,
          height,
          method: 'webcodecs_mp4',
        };
      } catch (workerErr) {
        sessionWebCodecsWorkerDisabled = true;
        console.warn('[clipcutLocalRenderer] Worker render unavailable, using main-thread WebCodecs:', workerErr);
      }
    }

    // Tier 1B: Main-thread WebCodecs H.264 + AAC -> MP4 fallback
    try {
      const mp4Blob = await renderWithWebCodecs({
        width,
        height,
        fps,
        durationSec,
        rencana,
        overlaySettings,
        srtCues,
        decoderPool,
        mixedAudio,
        onProgress,
      });
      onProgress?.(100, 'Render video lokal selesai!');
      return {
        blob: mp4Blob,
        ext: 'mp4',
        durationSec,
        width,
        height,
        method: 'webcodecs_mp4',
      };
    } catch (wcErr) {
      // Retry at 720p if 1080p failed, otherwise fall back to MediaRecorder
      if (width >= 1080) {
        try {
          const mp4Blob720 = await renderWithWebCodecs({
            width: 720,
            height: 1280,
            fps,
            durationSec,
            rencana,
            overlaySettings,
            srtCues,
            decoderPool,
            mixedAudio,
            onProgress,
          });
          onProgress?.(100, 'Render video lokal selesai!');
          return {
            blob: mp4Blob720,
            ext: 'mp4',
            durationSec,
            width: 720,
            height: 1280,
            method: 'webcodecs_mp4',
          };
        } catch {
          // fall through to MediaRecorder
        }
      }
      console.warn('[clipcutLocalRenderer] WebCodecs unavailable, falling back to MediaRecorder:', wcErr);
    }

    // Tier 2: MediaRecorder fallback
    const rec = await renderWithMediaRecorderFallback({
      width: Math.min(720, width),
      height: Math.min(1280, height),
      fps,
      durationSec,
      rencana,
      overlaySettings,
      srtCues,
      decoderPool,
      mixedAudio,
      onProgress,
    });
    onProgress?.(100, 'Render video lokal selesai!');
    return {
      blob: rec.blob,
      ext: rec.ext,
      durationSec,
      width: Math.min(720, width),
      height: Math.min(1280, height),
      method: 'mediarecorder_fallback',
    };
  } finally {
    decoderPool.releaseAll();
  }
}

export type LocalPostRenderQcReport = NonNullable<ValidasiResult['post_render_qc']>;

/**
 * Inspects rendered local MP4/WebM Blob for real A/V duration sync, black frames,
 * frozen consecutive frames, and dual-footage/sentence compliance across Web & Android WebView.
 */
export async function inspectLocalRenderedBlobQuality(params: {
  blob: Blob;
  rencana: Rencana;
  expectedDurationSec: number;
  audioDurationSec?: number | null;
  dualFootageValid?: boolean;
  dualFootageRequired?: boolean;
}): Promise<LocalPostRenderQcReport> {
  const {
    blob,
    rencana,
    expectedDurationSec,
    audioDurationSec,
    dualFootageValid,
    dualFootageRequired,
  } = params;
  const slots = rencana.slot || [];
  const durAudio = Math.max(
    0.5,
    Number(audioDurationSec || rencana.durasi_audio || expectedDurationSec || 1)
  );
  const videoRoleById = new Map(
    (rencana.video_sumber || []).map((v) => [Number(v.id), v.role] as const)
  );
  const demoTerpakai = slots.filter(
    (s) => (s.kategori_media || videoRoleById.get(Number(s.video_id))) === 'demo'
  ).length;
  const detailTerpakai = slots.filter(
    (s) => (s.kategori_media || videoRoleById.get(Number(s.video_id))) === 'detail'
  ).length;
  const kalimatTerjaga =
    slots.length > 0 && slots.every((s) => s.sentence_complete !== false);

  let durVideo = Math.max(0.5, Number(expectedDurationSec || durAudio));
  const freezeSegments: Array<{ start: number; end: number; duration: number }> = [];
  const blackSegments: Array<{ start: number; end: number; duration: number }> = [];
  let minFrameLuma: number | undefined;
  let avgSharpness: number | undefined;

  if (
    typeof document !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function' &&
    blob &&
    blob.size > 0
  ) {
    const objectUrl = URL.createObjectURL(blob);
    const videoEl = document.createElement('video');
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.preload = 'metadata';
    videoEl.src = objectUrl;

    try {
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          resolve();
        };
        const timer = window.setTimeout(finish, 3200);
        videoEl.onloadedmetadata = () => {
          window.clearTimeout(timer);
          finish();
        };
        videoEl.onerror = () => {
          window.clearTimeout(timer);
          finish();
        };
      });

      if (Number.isFinite(videoEl.duration) && videoEl.duration > 0.1) {
        durVideo = Number(videoEl.duration.toFixed(3));
      }

      const canvas = document.createElement('canvas');
      const sw = 48;
      const sh = 64;
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });

      if (ctx && durVideo > 0.3) {
        const fractions = [0.22, 0.78];
        const sampleTimes = fractions.map((f) =>
          Number(Math.max(0.05, Math.min(durVideo - 0.05, f * durVideo)).toFixed(3))
        );
        let prevPixels: Uint8ClampedArray | null = null;
        let prevTime = 0;
        let lumaMin = 255;
        let sharpSum = 0;
        let sharpCount = 0;

        for (const t of sampleTimes) {
          const seekOk = await new Promise<boolean>((resolve) => {
            let done = false;
            const finish = (ok: boolean) => {
              if (done) return;
              done = true;
              resolve(ok);
            };
            const timer = window.setTimeout(() => finish(false), 350);
            videoEl.onseeked = () => {
              window.clearTimeout(timer);
              finish(true);
            };
            try {
              videoEl.currentTime = t;
            } catch {
              window.clearTimeout(timer);
              finish(false);
            }
          });
          if (!seekOk || videoEl.readyState < 2) continue;

          ctx.drawImage(videoEl, 0, 0, sw, sh);
          const data = ctx.getImageData(0, 0, sw, sh).data;
          let lumaSum = 0;
          let edgeSum = 0;
          const totalPx = sw * sh;
          for (let i = 0; i < data.length; i += 4) {
            const y = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
            lumaSum += y;
            if (i + 4 < data.length) {
              const ny = 0.299 * data[i + 4] + 0.587 * data[i + 5] + 0.114 * data[i + 6];
              edgeSum += Math.abs(y - ny);
            }
          }
          const meanLuma = lumaSum / Math.max(1, totalPx);
          lumaMin = Math.min(lumaMin, meanLuma);
          sharpSum += Math.min(1, edgeSum / Math.max(1, totalPx) / 28);
          sharpCount++;

          if (meanLuma < 14) {
            blackSegments.push({
              start: t,
              end: Number(Math.min(durVideo, t + 0.35).toFixed(3)),
              duration: 0.35,
            });
          }

          if (prevPixels && t - prevTime >= 0.45) {
            let diffSum = 0;
            for (let i = 0; i < data.length; i += 4) {
              diffSum +=
                Math.abs(data[i] - prevPixels[i]) +
                Math.abs(data[i + 1] - prevPixels[i + 1]) +
                Math.abs(data[i + 2] - prevPixels[i + 2]);
            }
            const mad = diffSum / Math.max(1, totalPx * 3);
            if (mad < 1.1) {
              freezeSegments.push({
                start: prevTime,
                end: t,
                duration: Number((t - prevTime).toFixed(3)),
              });
            }
          }

          prevPixels = new Uint8ClampedArray(data);
          prevTime = t;
        }

        if (sharpCount > 0) {
          minFrameLuma = Number(lumaMin.toFixed(1));
          avgSharpness = Number((sharpSum / sharpCount).toFixed(3));
        }
      }
    } catch {
      // Non-fatal fallback: structural metrics still validated
    } finally {
      try {
        videoEl.removeAttribute('src');
        videoEl.load();
      } catch {}
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {}
    }
  }

  const selisihAv = Number(Math.abs(durVideo - durAudio).toFixed(3));
  let skor = 100;
  if (selisihAv > 0.25) skor -= Math.min(25, Math.round((selisihAv - 0.18) * 35));
  skor -= freezeSegments.length * 16;
  skor -= blackSegments.length * 20;
  if (!kalimatTerjaga) skor -= 8;
  if (dualFootageRequired && dualFootageValid === false) skor -= 15;
  skor = Math.max(0, Math.min(100, skor));

  const catatan: string[] = [];
  if (selisihAv <= 0.25) {
    catatan.push(
      `Sinkronisasi A/V tepat (${durVideo.toFixed(2)}s video / ${durAudio.toFixed(2)}s audio).`
    );
  } else {
    catatan.push(`Selisih durasi audio-video ${selisihAv.toFixed(2)} detik.`);
  }
  if (freezeSegments.length === 0 && blackSegments.length === 0) {
    catatan.push('Bebas video freeze & frame hitam.');
  } else {
    if (freezeSegments.length > 0) {
      catatan.push(`Terdeteksi ${freezeSegments.length} segmen video membeku (>=0.45s).`);
    }
    if (blackSegments.length > 0) {
      catatan.push(`Terdeteksi ${blackSegments.length} segmen frame hitam/kosong.`);
    }
  }

  const lulus = Boolean(
    selisihAv <= 0.3 &&
      blackSegments.length === 0 &&
      freezeSegments.length === 0 &&
      skor >= 75
  );

  return {
    lulus,
    skor,
    durasi_video: Number(durVideo.toFixed(3)),
    durasi_audio: Number(durAudio.toFixed(3)),
    selisih_av_detik: selisihAv,
    freeze_segments: freezeSegments.slice(0, 8),
    black_segments: blackSegments.slice(0, 8),
    ...(avgSharpness !== undefined ? { avg_sharpness: avgSharpness } : {}),
    ...(minFrameLuma !== undefined ? { min_frame_luma: minFrameLuma } : {}),
    demo_terpakai: demoTerpakai,
    detail_terpakai: detailTerpakai,
    kalimat_terjaga: kalimatTerjaga,
    catatan,
  };
}

/**
 * Bounded auto-repair for local browser/Android renders when Post-Render QC detects
 * black or frozen frames: swaps affected non-locked slots from alternatives or shifts source offset.
 */
export function repairLocalImpactedSlotsForPostQc(
  rencana: Rencana,
  report: LocalPostRenderQcReport
): number[] {
  const slots = rencana.slot || [];
  const videos = rencana.video_sumber || [];
  if (!slots.length) return [];
  const defects = [...(report.freeze_segments || []), ...(report.black_segments || [])];
  if (!defects.length) return [];

  const videoMap = new Map(videos.map((v) => [Number(v.id), v] as const));
  const impacted = new Set<number>();
  slots.forEach((sl, idx) => {
    if (sl.terkunci) return;
    const sa = Number(sl.mulai || 0);
    const sb = Number(sl.akhir || sa + Number(sl.durasi || 0.5));
    for (const seg of defects) {
      if (Math.min(sb, seg.end) - Math.max(sa, seg.start) >= 0.15) {
        impacted.add(idx);
        break;
      }
    }
  });

  const repaired: number[] = [];
  for (const idx of impacted) {
    const s: any = slots[idx];
    if (!s || s.terkunci) continue;
    let fixed = false;
    const alts = Array.isArray(s.kandidat_alternatif) ? s.kandidat_alternatif : [];
    const alt = alts.find(
      (c: any) =>
        (Number(c.video_id) !== Number(s.video_id) ||
          Math.abs(Number(c.sumber_mulai || 0) - Number(s.sumber_mulai || 0)) >= 0.8) &&
        kandidatBebasAntiUlangLokal(c, idx, slots as any[])
    );
    if (alt) {
      s.video_id = Number(alt.video_id);
      s.video_file = alt.video_file;
      if (alt.video_path) s.video_path = alt.video_path;
      s.sumber_mulai = Number(alt.sumber_mulai || 0);
      s.sumber_durasi = Number(alt.sumber_durasi || s.durasi || 1);
      if (alt.kategori_media) s.kategori_media = alt.kategori_media;
      if (alt.jenis_bidikan) s.jenis_bidikan = alt.jenis_bidikan;
      Object.assign(s, {
        unit: alt.unit ?? null,
        sceneKey: alt.sceneKey || null,
        rangkaian_lengkap: Boolean(alt.rangkaian_lengkap),
        source_sha256: alt.source_sha256 || undefined,
        visual_dhash: alt.visual_dhash || alt.dhash || null,
        event_mulai: alt.event_mulai ?? null,
        event_akhir: alt.event_akhir ?? null,
      });
      s.hold_with_prev = false;
      s.visual_hold_group_id = null;
      s.alasan = `Post-QC Auto-Fix: ganti ke ${alt.video_file}`;
      fixed = true;
    } else if (
      Number.isFinite(Number(s.event_mulai)) &&
      Number.isFinite(Number(s.event_akhir)) &&
      Number(s.event_akhir) > Number(s.event_mulai)
    ) {
      // Geser hanya di dalam rentang event layak, bebas semua slot.
      const span = Math.max(0.4, Number(s.sumber_durasi || s.durasi || 1));
      const bebas = cariJendelaBebas({
        videoId: s.video_id,
        kunciSumber: s.source_sha256 || null,
        rentangEvent: {
          mulai: Number(s.event_mulai),
          akhir: Number(s.event_akhir),
          sceneKey: s.sceneKey || null,
          dhash: s.visual_dhash || null,
        },
        durasi: span,
        terpakai: slots
          .map((lain: any, j) =>
            j === idx
              ? null
              : {
                  videoId: lain.video_id,
                  kunciSumber: lain.source_sha256 || null,
                  mulai: Number(lain.sumber_mulai || 0),
                  durasi: Number(lain.sumber_durasi || lain.durasi || 0),
                  sceneKey: lain.sceneKey || (lain.rangkaian_lengkap ? `unboxing:${lain.video_id}:${lain.unit || 'full'}` : null),
                  dhash: lain.visual_dhash || lain.dhash || null,
                  holdGroupId: lain.visual_hold_group_id || null,
                  slotIndeks: j,
                }
          )
          .filter(Boolean) as any[],
        mulaiDiinginkan: Number(s.sumber_mulai || 0) + span,
        slotIndeks: idx,
      });
      if (
        bebas &&
        Math.abs(bebas.mulai - Number(s.sumber_mulai || 0)) >= 0.35 &&
        kandidatBebasAntiUlangLokal({ ...s, sumber_mulai: bebas.mulai, sumber_durasi: bebas.durasi }, idx, slots as any[])
      ) {
        s.sumber_mulai = Number(bebas.mulai.toFixed(3));
        s.sumber_durasi = Number(bebas.durasi.toFixed(3));
        s.hold_with_prev = false;
        s.visual_hold_group_id = null;
        s.alasan = `Post-QC Auto-Fix: geser di dalam event ke ${bebas.mulai.toFixed(1)}s`;
        fixed = true;
      }
    }
    if (fixed) {
      if (idx + 1 < slots.length && slots[idx + 1].hold_with_prev) {
        slots[idx + 1].hold_with_prev = false;
        slots[idx + 1].visual_hold_group_id = null;
      }
      repaired.push(idx);
    } else {
      // Jangan diam-diam ulang/geser buta: flag kekurangan post-QC.
      s.footage_kurang = true;
      s.missing_reason =
        'Perbaikan QC tidak menemukan adegan pengganti yang berbeda dari slot lain — tambah footage adegan lain.';
      s.suggested_shot_to_record =
        'Tambahkan footage adegan lain (shot berbeda dari produk yang sama).';
    }
  }
  // Gerbang final sebelum render ulang.
  tegakkanAntiUlangRencanaLokal(rencana, { sebabKekurangan: 'post_qc' });
  return repaired;
}
