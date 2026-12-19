/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AlignSrtCue, Rencana, RenderQualityPreset, SlotRencana } from '../types/clipcut';
import {
  buildProofKeywordSet,
  drawEnhancedCtaOverlay,
  drawProofCalloutBadge,
  drawSubtitleLineWithProofHighlight,
  resolveFontFamily,
} from '../utils/clipcutCanvasOverlays';
import {
  findSlotAtTime,
  resolveLiveOverlaysAtTime,
  resolveOverlayNormalizedPosition,
  resolveVisualHoldSpan,
  type LiveOverlaySettings,
} from '../utils/clipcutTimelineHelpers';
import {
  buildCanvasColorFilterString,
  resolveSlotCameraTransform,
  resolveSlotTransitionEffect,
} from '../../shared/clipcutCameraMotion';
import {
  buildAvcDecoderConfigRecord,
  convertAnnexBToAvccSample,
  muxMp4,
  type Mp4AudioSample,
  type Mp4VideoSample,
} from '../utils/mp4Muxer';

export interface WorkerInitPayload {
  type: 'init';
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  rencana: Rencana;
  overlaySettings: LiveOverlaySettings;
  srtCues: AlignSrtCue[];
  isMobile: boolean;
  qualityPreset?: RenderQualityPreset;
  sampleRate: number;
  channels: number;
  totalAudioFrames: number;
  channelArrays: Float32Array[];
}

export interface WorkerFramePayload {
  type: 'frame';
  frameIndex: number;
  t: number;
  vidKeyId: number;
  primaryBitmap: ImageBitmap | null;
  secondaryBitmap: ImageBitmap | null;
}

export interface WorkerFinishPayload {
  type: 'finish';
}

type WorkerIncomingMessage = WorkerInitPayload | WorkerFramePayload | WorkerFinishPayload;

interface WorkerFrameCache {
  lastAny: OffscreenCanvas | null;
  blurByVideoId: Map<number, { canvas: OffscreenCanvas; slotIdx: number; frameCount: number }>;
  currentSlotIdx: number;
  slotTransitionStart: number;
  lastCompositeFrame: OffscreenCanvas | null;
  prevSlotFrame: OffscreenCanvas | null;
  firstFrameSnap: OffscreenCanvas | null;
  proofKeywords: Set<string>;
  lastAnyTick?: number;
}

const workerScope = self as unknown as {
  addEventListener: (type: string, listener: (ev: MessageEvent<WorkerIncomingMessage>) => void) => void;
  postMessage: (msg: unknown, transfer?: Transferable[]) => void;
};

const wrapCanvasTextCache = new Map<string, string[]>();

function wrapCanvasText(
  ctx: OffscreenCanvasRenderingContext2D,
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

function copyOffscreenSnapshot(
  src: OffscreenCanvas | ImageBitmap,
  existing: OffscreenCanvas | null
): OffscreenCanvas {
  const target = existing || new OffscreenCanvas(src.width, src.height);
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

function releaseWorkerFrameCache(cache: WorkerFrameCache): void {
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
  if (cache.lastAny) {
    cache.lastAny.width = 0;
    cache.lastAny.height = 0;
    cache.lastAny = null;
  }
}

function getOrUpdateBlurBackdrop(
  cache: WorkerFrameCache,
  videoId: number,
  slotIdx: number,
  source: ImageBitmap | OffscreenCanvas,
  srcW: number,
  srcH: number,
  isMobile: boolean
): OffscreenCanvas {
  let entry = cache.blurByVideoId.get(videoId);
  if (!entry) {
    const c = new OffscreenCanvas(isMobile ? 54 : 108, isMobile ? 96 : 192);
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
        (bctx as any).filter = 'blur(4px) brightness(0.62)';
      }
      try {
        bctx.drawImage(source, (bw - dw) / 2, (bh - dh) / 2, dw, dh);
        if (isMobile) {
          bctx.fillStyle = 'rgba(9, 13, 22, 0.42)';
          bctx.fillRect(0, 0, bw, bh);
        }
      } catch {}
      bctx.restore();
    }
  }
  return entry.canvas;
}

function resolveCanvasColorFilter(
  colorLook: string | undefined,
  isHook: boolean,
  hookVisualPop: boolean,
  isFast720p: boolean,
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
  ctx: OffscreenCanvasRenderingContext2D;
  source: ImageBitmap | OffscreenCanvas;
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
  frameCache: WorkerFrameCache;
  vidKeyId: number;
  slotIdx: number;
  colorFilter: string;
  isMobile: boolean;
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
    isMobile,
  } = params;

  ctx.save();
  ctx.beginPath();
  ctx.rect(boxX, boxY, boxW, boxH);
  ctx.clip();

  const useCanvasFilter = !isMobile && 'filter' in ctx && Boolean(colorFilter);
  if (modeBingkai === 'blur') {
    const blurBackdrop = getOrUpdateBlurBackdrop(
      frameCache,
      vidKeyId,
      slotIdx,
      source,
      vw,
      vh,
      isMobile
    );
    ctx.drawImage(blurBackdrop, boxX, boxY, boxW, boxH);
    const fgScale = Math.min(boxW / vw, boxH / vh) * zoomScale;
    const fgW = vw * fgScale;
    const fgH = vh * fgScale;
    const panRoomX = Math.max(boxW * 0.45, Math.abs(fgW - boxW));
    const panRoomY = Math.max(boxH * 0.45, Math.abs(fgH - boxH));
    const dx = boxX + (boxW - fgW) / 2 - (focusX - 0.5) * panRoomX;
    const dy = boxY + (boxH - fgH) / 2 - (focusY - 0.5) * panRoomY;
    if (useCanvasFilter) (ctx as any).filter = colorFilter;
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
        vh,
        isMobile
      );
      ctx.drawImage(blurBackdrop, boxX, boxY, boxW, boxH);
    }
    if (useCanvasFilter) (ctx as any).filter = colorFilter;
    ctx.drawImage(source, dx, dy, dw, dh);
  }
  ctx.restore();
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

function drawFrameOnOffscreenCanvas(params: {
  canvas: OffscreenCanvas;
  ctx: OffscreenCanvasRenderingContext2D;
  width: number;
  height: number;
  t: number;
  totalDuration: number;
  rencana: Rencana;
  overlaySettings: LiveOverlaySettings;
  srtCues: AlignSrtCue[];
  frameCache: WorkerFrameCache;
  vidKeyId: number;
  primaryBitmap: ImageBitmap | null;
  secondaryBitmap: ImageBitmap | null;
  isMobile: boolean;
  isFast720p: boolean;
}) {
  const {
    canvas,
    ctx,
    width,
    height,
    t,
    totalDuration,
    rencana,
    overlaySettings,
    srtCues,
    frameCache,
    vidKeyId,
    primaryBitmap,
    secondaryBitmap,
    isMobile,
    isFast720p,
  } = params;

  ctx.fillStyle = '#090D16';
  ctx.fillRect(0, 0, width, height);

  const activePos = findSlotAtTime(rencana.slot || [], t, { useVisualBoundaries: true });
  const slot = activePos?.slot;
  const slotIdx = activePos?.slotIdx ?? 0;
  const holdSpan = resolveVisualHoldSpan(rencana.slot || [], slotIdx, t);

  if (slotIdx !== frameCache.currentSlotIdx) {
    if (!slot?.hold_with_prev && frameCache.currentSlotIdx !== -1 && frameCache.lastCompositeFrame) {
      frameCache.prevSlotFrame = copyOffscreenSnapshot(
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

  let visualSource: ImageBitmap | OffscreenCanvas | null = null;
  let vw = width;
  let vh = height;
  if (primaryBitmap && primaryBitmap.width > 0 && primaryBitmap.height > 0) {
    visualSource = primaryBitmap;
    vw = primaryBitmap.width;
    vh = primaryBitmap.height;
    const tick = (frameCache.lastAnyTick || 0) + 1;
    frameCache.lastAnyTick = tick;
    if (!frameCache.lastAny || tick % 4 === 1) {
      frameCache.lastAny = copyOffscreenSnapshot(primaryBitmap, frameCache.lastAny);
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
    isFast720p,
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

  const secSource: ImageBitmap | OffscreenCanvas | null =
    secondaryBitmap && secondaryBitmap.width > 0 ? secondaryBitmap : null;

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
      isMobile,
    });
    drawFittedVideoLayer({
      ctx,
      source: secSource || visualSource,
      vw: secSource ? secSource.width : vw,
      vh: secSource ? secSource.height : vh,
      boxX: 0,
      boxY: halfH,
      boxW: width,
      boxH: height - halfH,
      modeBingkai: 'crop',
      zoomScale: secSource ? 1.03 : zoomScale * 1.32,
      focusX,
      focusY,
      frameCache,
      vidKeyId: secSource ? vidKeyId + 1000 : vidKeyId,
      slotIdx: holdSpan.groupFirstIdx,
      colorFilter,
      isMobile,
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
      isMobile,
    });

    if (applyProofLayout && efekLayoutBukti === 'pip_bukti') {
      const pipW = Math.round(width * 0.34);
      const pipH = Math.round(pipW * 1.38);
      const pipX = width - pipW - Math.round(width * 0.05);
      const pipY = Math.round(height * 0.22);
      const pipRadius = Math.round(20 * scaleFactor);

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
        source: secSource || visualSource,
        vw: secSource ? secSource.width : vw,
        vh: secSource ? secSource.height : vh,
        boxX: pipX,
        boxY: pipY,
        boxW: pipW,
        boxH: pipH,
        modeBingkai: 'crop',
        zoomScale: secSource ? 1.05 : 1.42,
        focusX,
        focusY,
        frameCache,
        vidKeyId: secSource ? vidKeyId + 1000 : vidKeyId,
        slotIdx,
        colorFilter,
        isMobile,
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

  const configuredTransisi = overlaySettings.transisiGaya || ov?.transisi_gaya || pg?.transisi_gaya || 'none';
  const nextSlot = (rencana.slot || [])[slotIdx + 1];
  const remainingInSlot = slot ? Number(slot.akhir || 0) - t : 1;
  if (
    configuredTransisi !== 'none' &&
    Boolean(nextSlot) &&
    !nextSlot?.hold_with_prev &&
    remainingInSlot <= 0.16
  ) {
    frameCache.lastCompositeFrame = copyOffscreenSnapshot(canvas, frameCache.lastCompositeFrame);
  }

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

  const botGrad = ctx.createLinearGradient(0, height * 0.6, 0, height);
  botGrad.addColorStop(0, 'rgba(0,0,0,0)');
  botGrad.addColorStop(1, 'rgba(0,0,0,0.52)');
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, height * 0.6, width, height * 0.4);

  const frameOverlay = resolveLiveOverlaysAtTime(rencana, t, overlaySettings);
  const matchingCue = srtCues.find((c) => t >= c.start && t <= c.end);
  const subtitleText = overlaySettings.subAktif
    ? matchingCue?.text || frameOverlay.subtitleText || ''
    : '';

  if (overlaySettings.progressBar && totalDuration > 0) {
    const pct = Math.min(1, Math.max(0, t / totalDuration));
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(0, 0, width, Math.max(4, Math.round(6 * scaleFactor)));
    ctx.fillStyle = '#38BDF8';
    ctx.fillRect(0, 0, Math.round(width * pct), Math.max(4, Math.round(6 * scaleFactor)));
  }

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

  const ctx2d = ctx as unknown as CanvasRenderingContext2D;
  drawProofCalloutBadge({ ctx: ctx2d, width, t, rencana, fontFamily });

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
          ctx: ctx2d,
          line: ln,
          centerX,
          y: boxY + padY + lineH * (idx + 0.5),
          highlightEnabled: highlightBukti,
          proofKeywords: frameCache.proofKeywords,
        });
      });
    }
  }

  if (frameOverlay.showCta && frameOverlay.ctaText) {
    const ctaStart = Number(ov?.cta_mulai ?? Math.max(0, totalDuration - 3.2));
    drawEnhancedCtaOverlay({
      ctx: ctx2d,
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

async function waitForEncoderDrain(
  encoder: { encodeQueueSize: number },
  maxQueue: number,
  stallTimeoutMs: number,
  getCodecError: () => unknown,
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
      throw new Error(`Encoder ${label} macet (antrean tidak berkurang).`);
    }
    await new Promise((r) => setTimeout(r, 8));
  }
}

interface WorkerRenderSession {
  init: WorkerInitPayload;
  canvas: OffscreenCanvas;
  ctx: OffscreenCanvasRenderingContext2D;
  frameCache: WorkerFrameCache;
  videoEncoder: any;
  audioEncoder: any;
  videoSamples: Mp4VideoSample[];
  audioSamples: Mp4AudioSample[];
  getVideoDecoderConfig: () => Uint8Array | null;
  getAudioDecoderConfig: () => Uint8Array | null;
  getCodecError: () => unknown;
  timescale: number;
  frameDurationUnits: number;
  frameDurationUs: number;
}

let session: WorkerRenderSession | null = null;
let processingChain: Promise<void> = Promise.resolve();

function cleanupSession(): void {
  if (!session) return;
  releaseWorkerFrameCache(session.frameCache);
  session.canvas.width = 0;
  session.canvas.height = 0;
  try {
    session.videoEncoder.close();
  } catch {}
  try {
    session.audioEncoder.close();
  } catch {}
  session = null;
}

async function handleInit(msg: WorkerInitPayload): Promise<void> {
  cleanupSession();

  const VideoEnc = (self as any).VideoEncoder;
  const AudioEnc = (self as any).AudioEncoder;
  if (!VideoEnc || !AudioEnc || typeof OffscreenCanvas === 'undefined') {
    throw new Error('OffscreenCanvas / WebCodecs tidak tersedia di Web Worker.');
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
          width: msg.width,
          height: msg.height,
          bitrate: msg.width >= 1080 ? 3_200_000 : 1_850_000,
          framerate: msg.fps,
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
    throw new Error('Hardware H.264 VideoEncoder tidak didukung di worker.');
  }

  const audioConfig = {
    codec: 'mp4a.40.2',
    sampleRate: msg.sampleRate,
    numberOfChannels: msg.channels,
    bitrate: 128_000,
  };
  const audioSupport = await AudioEnc.isConfigSupported(audioConfig).catch(() => null);
  if (!audioSupport?.supported) {
    throw new Error('Hardware AAC AudioEncoder tidak didukung di worker.');
  }

  const timescale = 90000;
  const frameDurationUnits = Math.round(timescale / msg.fps);
  const frameDurationUs = Math.round(1_000_000 / msg.fps);

  const videoSamples: Mp4VideoSample[] = [];
  const audioSamples: Mp4AudioSample[] = [];
  let videoDecoderConfig: Uint8Array | null = null;
  let audioDecoderConfig: Uint8Array | null = null;
  let codecError: unknown = null;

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
    error: (err: unknown) => {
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
    error: (err: unknown) => {
      codecError = err;
    },
  });

  videoEncoder.configure(chosenVideoConfig);
  audioEncoder.configure(audioConfig);

  const canvas = new OffscreenCanvas(msg.width, msg.height);
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Gagal membuat OffscreenCanvas di worker.');
  }

  session = {
    init: msg,
    canvas,
    ctx,
    frameCache: {
      lastAny: null,
      blurByVideoId: new Map(),
      currentSlotIdx: -1,
      slotTransitionStart: 0,
      lastCompositeFrame: null,
      prevSlotFrame: null,
      firstFrameSnap: null,
      proofKeywords: buildProofKeywordSet(msg.rencana),
    },
    videoEncoder,
    audioEncoder,
    videoSamples,
    audioSamples,
    getVideoDecoderConfig: () => videoDecoderConfig,
    getAudioDecoderConfig: () => audioDecoderConfig,
    getCodecError: () => codecError,
    timescale,
    frameDurationUnits,
    frameDurationUs,
  };

  workerScope.postMessage({ type: 'ready' });
}

async function handleFrame(msg: WorkerFramePayload): Promise<void> {
  if (!session) {
    msg.primaryBitmap?.close();
    msg.secondaryBitmap?.close();
    throw new Error('Sesi render worker belum diinisialisasi.');
  }
  const s = session;
  try {
    const codecErr = s.getCodecError();
    if (codecErr) throw codecErr;

    const isFast720p = s.init.qualityPreset === 'cepat_720p' || s.init.width < 1080;
    drawFrameOnOffscreenCanvas({
      canvas: s.canvas,
      ctx: s.ctx,
      width: s.init.width,
      height: s.init.height,
      t: msg.t,
      totalDuration: s.init.durationSec,
      rencana: s.init.rencana,
      overlaySettings: s.init.overlaySettings,
      srtCues: s.init.srtCues,
      frameCache: s.frameCache,
      vidKeyId: msg.vidKeyId,
      primaryBitmap: msg.primaryBitmap,
      secondaryBitmap: msg.secondaryBitmap,
      isMobile: s.init.isMobile,
      isFast720p,
    });
  } finally {
    try {
      msg.primaryBitmap?.close();
    } catch {}
    try {
      msg.secondaryBitmap?.close();
    } catch {}
  }

  const VideoFrameCtor = (self as any).VideoFrame;
  const vf = new VideoFrameCtor(s.canvas, {
    timestamp: msg.frameIndex * s.frameDurationUs,
    duration: s.frameDurationUs,
  });
  try {
    s.videoEncoder.encode(vf, { keyFrame: msg.frameIndex % (s.init.fps * 2) === 0 });
  } finally {
    vf.close();
  }

  await waitForEncoderDrain(
    s.videoEncoder,
    6,
    5_000,
    s.getCodecError,
    'Video Worker WebCodecs'
  );
  workerScope.postMessage({ type: 'ack', frameIndex: msg.frameIndex });
}

async function handleFinish(): Promise<void> {
  if (!session) {
    throw new Error('Sesi render worker sudah tertutup.');
  }
  const s = session;
  const AudioDataCtor = (self as any).AudioData;
  const { sampleRate, channels, totalAudioFrames, channelArrays } = s.init;

  try {
    for (let offset = 0; offset < totalAudioFrames; offset += 1024) {
      const codecErr = s.getCodecError();
      if (codecErr) throw codecErr;
      const count = Math.min(1024, totalAudioFrames - offset);
      const planar = new Float32Array(count * channels);
      for (let ch = 0; ch < channels; ch++) {
        const srcCh = channelArrays[Math.min(ch, Math.max(0, channelArrays.length - 1))];
        if (srcCh) {
          planar.set(srcCh.subarray(offset, offset + count), ch * count);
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
        s.audioEncoder.encode(ad);
      } finally {
        ad.close();
      }
      await waitForEncoderDrain(
        s.audioEncoder,
        16,
        4_500,
        s.getCodecError,
        'Audio Worker WebCodecs'
      );
    }

    await s.videoEncoder.flush();
    await s.audioEncoder.flush();
    const codecErr = s.getCodecError();
    if (codecErr) throw codecErr;

    const videoDecoderConfig = s.getVideoDecoderConfig();
    if (!videoDecoderConfig || s.videoSamples.length === 0) {
      throw new Error('Output video worker kosong.');
    }

    const mp4Bytes = muxMp4({
      width: s.init.width,
      height: s.init.height,
      videoTimescale: s.timescale,
      videoDecoderConfig,
      videoSamples: s.videoSamples,
      audioSampleRate: sampleRate,
      audioChannels: channels,
      audioDecoderConfig: s.getAudioDecoderConfig() || undefined,
      audioSamples: s.audioSamples,
    });

    const outBuf = new ArrayBuffer(mp4Bytes.byteLength);
    new Uint8Array(outBuf).set(mp4Bytes);
    if (outBuf.byteLength < 1000) {
      throw new Error('File MP4 hasil worker kosong.');
    }
    workerScope.postMessage({ type: 'done', buffer: outBuf }, [outBuf]);
  } finally {
    cleanupSession();
  }
}

workerScope.addEventListener('message', (ev: MessageEvent<WorkerIncomingMessage>) => {
  const msg = ev.data;
  processingChain = processingChain
    .then(async () => {
      if (msg.type === 'init') {
        await handleInit(msg);
      } else if (msg.type === 'frame') {
        await handleFrame(msg);
      } else if (msg.type === 'finish') {
        await handleFinish();
      }
    })
    .catch((err: any) => {
      if (msg.type === 'frame') {
        try {
          msg.primaryBitmap?.close();
        } catch {}
        try {
          msg.secondaryBitmap?.close();
        } catch {}
      }
      cleanupSession();
      workerScope.postMessage({
        type: 'error',
        error: err?.message || 'Render worker gagal.',
      });
    });
});
