/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  Loader2,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  ZoomIn,
} from 'lucide-react';
import { clipcutApi } from '../../services/clipcutApi';
import type {
  ModeBingkai,
  PlatformTarget,
  Rencana,
  SlotRencana,
} from '../../types/clipcut';
import {
  clampManualFraming,
  findSlotAtTime,
  formatTimecode,
  getTimelineTotalDuration,
  resolveLiveOverlaysAtTime,
  resolveOverlayNormalizedPosition,
  type LiveOverlaySettings,
} from '../../utils/clipcutTimelineHelpers';
import {
  buildCanvasColorFilterString,
  resolveSlotCameraTransform,
  resolveSlotTransitionEffect,
} from '../../../shared/clipcutCameraMotion';
import { fetchValidatedMediaBlobUrl } from '../../utils/mediaDownload';

export type LivePlayerMode = 'live' | 'source' | 'preview' | 'final';

export type OverlayCanvasTarget = 'hook' | 'subtitle' | 'cta';

export interface ClipCutLivePreviewHandle {
  seekToGlobalTime: (
    t: number,
    opts?: {
      autoplay?: boolean;
      stopAtTime?: number | null;
      loopRange?: { start: number; end: number } | null;
    }
  ) => void;
  seekSlot: (
    slotIdx: number,
    opts?: {
      autoplay?: boolean;
      stopAtSlotEnd?: boolean;
      loopSlot?: boolean;
      highlightSwap?: boolean;
      highlightFilename?: string;
    }
  ) => void;
  scrubSourceFrame: (videoId: number, sourceTime: number) => void;
  togglePlay: () => void;
  play: () => void;
  pause: () => void;
}

interface ClipCutLivePreviewPlayerProps {
  proyekKey: string;
  mode: LivePlayerMode;
  rencana: Rencana | null;
  hasOutput: boolean;
  hasPreviewReady: boolean;
  hasVoAudio: boolean;
  playerBust: number;
  editRevision: number;
  swapEvent?: { slotIdx: number; filename: string; nonce: number } | null;
  selectedSlotIdx: number;
  sourcePreviewVideoId: number | null;
  modeBingkai: ModeBingkai;
  efekVignette: boolean;
  platformTarget?: PlatformTarget;
  overlaySettings: LiveOverlaySettings;
  activeOverlayTarget?: OverlayCanvasTarget | null;
  onTapOverlayElement?: (target: OverlayCanvasTarget) => void;
  onChangeOverlayPosition?: (
    target: OverlayCanvasTarget,
    pos: 'atas' | 'tengah' | 'bawah'
  ) => void;
  onChangeOverlayCoords?: (
    target: OverlayCanvasTarget,
    coords: { posX?: number | null; posY?: number | null; scale?: number | null },
    commit?: boolean
  ) => void;
  onOverlayDragActiveChange?: (active: boolean) => void;
  onActiveSlotChange?: (slotIdx: number) => void;
  onTimeChange?: (globalTime: number) => void;
  onPlayheadTick?: (globalTime: number) => void;
  onPlayingChange?: (playing: boolean) => void;
  onStageTap?: () => void;
  onExpandVertical?: () => void;
  onSlotFramingCommit?: (slotIdx: number, zoom: number, panX: number, panY: number) => void;
  compact?: boolean;
  showScrubber?: boolean;
  suspended?: boolean;
  className?: string;
}

export const ClipCutLivePreviewPlayer = forwardRef<
  ClipCutLivePreviewHandle,
  ClipCutLivePreviewPlayerProps
>(
  (
    {
      proyekKey,
      mode,
      rencana,
      hasOutput,
      hasPreviewReady,
      hasVoAudio,
      playerBust,
      editRevision,
      swapEvent = null,
      selectedSlotIdx,
      sourcePreviewVideoId,
      modeBingkai,
      efekVignette,
      platformTarget: _platformTarget,
      overlaySettings,
      activeOverlayTarget = null,
      onTapOverlayElement,
      onChangeOverlayPosition,
      onChangeOverlayCoords,
      onOverlayDragActiveChange,
      onActiveSlotChange,
      onTimeChange,
      onPlayheadTick,
      onPlayingChange,
      onStageTap,
      onExpandVertical,
      onSlotFramingCommit,
      compact = false,
      showScrubber = true,
      suspended = false,
      className = '',
    },
    ref
  ) => {
    const slots = rencana?.slot || [];
    const totalDuration = useMemo(() => getTimelineTotalDuration(rencana), [rencana]);

    const [isPlaying, setIsPlaying] = useState(false);
    const [isMuted, setIsMuted] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [activeBuffer, setActiveBuffer] = useState<0 | 1>(0);
    const [activeSlotIdx, setActiveSlotIdx] = useState<number>(selectedSlotIdx);
    const [liveVideoReady, setLiveVideoReady] = useState(false);
    const hasLoadedLiveFrameForProjectRef = useRef<string | null>(null);
    const [liveErrorMsg, setLiveErrorMsg] = useState<string | null>(null);
    const [singleLoading, setSingleLoading] = useState(false);
    const [singleErrorMsg, setSingleErrorMsg] = useState<string | null>(null);
    const [singleBlobFallback, setSingleBlobFallback] = useState<{ src: string; url: string } | null>(
      null
    );
    const [singleRetryNonce, setSingleRetryNonce] = useState(0);

    // Dual-buffer video refs for seamless live timeline playback
    const videoARef = useRef<HTMLVideoElement | null>(null);
    const videoBRef = useRef<HTMLVideoElement | null>(null);
    const singleVideoRef = useRef<HTMLVideoElement | null>(null);
    const voAudioRef = useRef<HTMLAudioElement | null>(null);

    const isPlayingRef = useRef(false);
    const globalTimeRef = useRef(0);
    const activeBufferRef = useRef<0 | 1>(0);
    const activeSlotIdxRef = useRef<number>(selectedSlotIdx);
    const bufferVideoIdsRef = useRef<[number | null, number | null]>([null, null]);
    const bufferVideoUrlsRef = useRef<[string | null, string | null]>([null, null]);
    const sourceBlobCacheRef = useRef<Map<string, string>>(new Map());
    const liveFallbackTriedRef = useRef<Set<string>>(new Set());
    const singleFallbackTriedRef = useRef<string | null>(null);
    const singleFallbackAbortRef = useRef<AbortController | null>(null);
    const singleBlobFallbackRef = useRef<{ src: string; url: string } | null>(null);
    singleBlobFallbackRef.current = singleBlobFallback;
    const rafRef = useRef<number | null>(null);
    const lastFrameTsRef = useRef<number>(0);
    const lastReportedTimeRef = useRef<number>(0);
    const pendingSingleSeekRef = useRef<{ time: number; autoplay: boolean } | null>(null);
    const pendingSeekSlotRef = useRef<{
      slotIdx: number;
      opts?: {
        autoplay?: boolean;
        stopAtSlotEnd?: boolean;
        loopSlot?: boolean;
        highlightSwap?: boolean;
        highlightFilename?: string;
      };
    } | null>(null);
    const lastSwapNonceRef = useRef<number | null>(null);
    const bufferReadyListenerRef = useRef<[(() => void) | null, (() => void) | null]>([
      null,
      null,
    ]);
    const standbyReadyListenerRef = useRef<(() => void) | null>(null);
    const [swapHighlight, setSwapHighlight] = useState<{ label: string } | null>(null);
    const swapHighlightTimerRef = useRef<number | null>(null);
    const sourceBoundsRef = useRef<{ start: number; end: number } | null>(null);
    const slotStopTimeRef = useRef<number | null>(null);
    const loopRangeRef = useRef<{ start: number; end: number } | null>(null);
    const stageRef = useRef<HTMLDivElement | null>(null);
    const overlayDragRef = useRef<{
      target: OverlayCanvasTarget;
      mode: 'move' | 'scale';
      pointerId: number;
      startX: number;
      startY: number;
      startPosX: number;
      startPosY: number;
      startScale: number;
      startDist: number;
      moved: boolean;
      lastPos: 'atas' | 'tengah' | 'bawah' | null;
      lastCoords: { posX: number; posY: number; scale: number } | null;
    } | null>(null);
    const [canvasGuides, setCanvasGuides] = useState<{
      active: boolean;
      snapX: boolean;
      snapY: boolean;
    }>({ active: false, snapX: false, snapY: false });
    const [videoDragging, setVideoDragging] = useState(false);
    const wheelCommitTimerRef = useRef<number | null>(null);
    const overlayWheelCommitTimerRef = useRef<number | null>(null);
    const lastVideoTapTsRef = useRef<number>(0);
    const suspendedRef = useRef<boolean>(suspended);
    suspendedRef.current = suspended;
    const hudTimecodeRef = useRef<HTMLDivElement | null>(null);
    const scrubberTimecodeRef = useRef<HTMLSpanElement | null>(null);
    const scrubberInputRef = useRef<HTMLInputElement | null>(null);
    const frameTransformRef = useRef<HTMLDivElement | null>(null);
    const transFlashRef = useRef<HTMLDivElement | null>(null);
    const zoomReadoutRef = useRef<HTMLSpanElement | null>(null);
    const liveFramingRef = useRef<{ zoom: number; panX: number; panY: number }>({
      zoom: 1,
      panX: 0.5,
      panY: 0.5,
    });
    const framingGestureRef = useRef<{
      active: boolean;
      mode: 'pinch' | 'pan' | 'resize';
      pointerId?: number;
      slotIdx: number;
      dist0: number;
      midX0: number;
      midY0: number;
      startX: number;
      startY: number;
      startZoom: number;
      startPanX: number;
      startPanY: number;
      moved: boolean;
    } | null>(null);
    const suppressNextClickRef = useRef<number>(0);

    const setPlayingSynced = useCallback(
      (next: boolean) => {
        isPlayingRef.current = next;
        setIsPlaying(next);
        onPlayingChange?.(next);
      },
      [onPlayingChange]
    );

    const updateGlobalTime = useCallback(
      (t: number, forceReactUpdate = false) => {
        const clamped = Math.max(0, Math.min(totalDuration || 0, t));
        globalTimeRef.current = clamped;
        onPlayheadTick?.(clamped);

        if (hudTimecodeRef.current) {
          hudTimecodeRef.current.textContent = `${formatTimecode(clamped)} / ${formatTimecode(totalDuration)}`;
        }
        if (scrubberTimecodeRef.current) {
          scrubberTimecodeRef.current.textContent = formatTimecode(clamped);
        }
        if (scrubberInputRef.current) {
          scrubberInputRef.current.value = String(Math.min(clamped, Math.max(0.5, totalDuration)));
        }

        if (forceReactUpdate || Math.abs(clamped - lastReportedTimeRef.current) >= 0.16) {
          lastReportedTimeRef.current = clamped;
          setCurrentTime(clamped);
          onTimeChange?.(clamped);
        }
      },
      [onPlayheadTick, onTimeChange, totalDuration]
    );

    const getBufferEl = (buf: 0 | 1): HTMLVideoElement | null =>
      buf === 0 ? videoARef.current : videoBRef.current;

    const getSourceUrl = useCallback(
      (vidId: number) =>
        clipcutApi.videoStreamUrl(proyekKey, 'source', {
          videoId: vidId,
          bust: playerBust,
          proxy: true,
        }),
      [proyekKey, playerBust]
    );

    const getEffectiveSourceUrl = useCallback(
      (vidId: number) => {
        const raw = getSourceUrl(vidId);
        return sourceBlobCacheRef.current.get(raw) || raw;
      },
      [getSourceUrl]
    );

    const loadBufferWithSlot = useCallback(
      (
        buf: 0 | 1,
        slot: SlotRencana,
        sourceTime: number,
        playbackRate: number,
        shouldPlay: boolean
      ) => {
        const el = getBufferEl(buf);
        if (!el) return;
        const targetUrl = getEffectiveSourceUrl(slot.video_id);
        const currentVidId = bufferVideoIdsRef.current[buf];
        const currentBufUrl = bufferVideoUrlsRef.current[buf];

        const applyTimeAndPlay = (fromAsyncReady = false) => {
          try {
            const safeMax =
              Number.isFinite(el.duration) && el.duration > 0.1
                ? Math.max(0, el.duration - 0.05)
                : sourceTime;
            const target = Math.max(0, Math.min(sourceTime, safeMax));
            if (Math.abs(el.currentTime - target) > 0.008) {
              el.currentTime = target;
            }
            if (Math.abs(el.playbackRate - playbackRate) > 0.04) {
              el.playbackRate = playbackRate;
            }
            const allowPlay =
              shouldPlay &&
              !suspendedRef.current &&
              (!fromAsyncReady || isPlayingRef.current);
            if (allowPlay) {
              if (el.paused) void el.play().catch(() => {});
            } else if (!el.paused) {
              el.pause();
            }
          } catch {
            // ignore seek errors before metadata
          }
        };

        const prevReady = bufferReadyListenerRef.current[buf];
        if (prevReady) {
          el.removeEventListener('loadedmetadata', prevReady);
          bufferReadyListenerRef.current[buf] = null;
        }

        if (currentVidId !== slot.video_id || currentBufUrl !== targetUrl || !el.getAttribute('src')) {
          bufferVideoIdsRef.current[buf] = slot.video_id;
          bufferVideoUrlsRef.current[buf] = targetUrl;
          setLiveErrorMsg(null);
          el.src = targetUrl;
          el.preload = 'auto';
          const onReady = () => {
            el.removeEventListener('loadedmetadata', onReady);
            if (bufferReadyListenerRef.current[buf] === onReady) {
              bufferReadyListenerRef.current[buf] = null;
            }
            setLiveVideoReady(true);
            applyTimeAndPlay(true);
          };
          bufferReadyListenerRef.current[buf] = onReady;
          el.addEventListener('loadedmetadata', onReady);
          el.load();
        } else if (el.readyState >= 1) {
          setLiveVideoReady(true);
          applyTimeAndPlay(false);
        } else {
          const onReady = () => {
            el.removeEventListener('loadedmetadata', onReady);
            if (bufferReadyListenerRef.current[buf] === onReady) {
              bufferReadyListenerRef.current[buf] = null;
            }
            setLiveVideoReady(true);
            applyTimeAndPlay(true);
          };
          bufferReadyListenerRef.current[buf] = onReady;
          el.addEventListener('loadedmetadata', onReady);
        }
      },
      [getEffectiveSourceUrl]
    );

    const preloadNextSlot = useCallback(
      (currentIdx: number) => {
        if (!slots.length) return;
        const nextIdx = currentIdx + 1;
        if (nextIdx >= slots.length) return;
        const nextSlot = slots[nextIdx];
        const standbyBuf: 0 | 1 = activeBufferRef.current === 0 ? 1 : 0;
        const standbyEl = getBufferEl(standbyBuf);
        if (!standbyEl) return;

        if (standbyReadyListenerRef.current) {
          standbyEl.removeEventListener('loadedmetadata', standbyReadyListenerRef.current);
          standbyReadyListenerRef.current = null;
        }

        const targetUrl = getEffectiveSourceUrl(nextSlot.video_id);
        if (
          bufferVideoIdsRef.current[standbyBuf] !== nextSlot.video_id ||
          bufferVideoUrlsRef.current[standbyBuf] !== targetUrl ||
          !standbyEl.getAttribute('src')
        ) {
          bufferVideoIdsRef.current[standbyBuf] = nextSlot.video_id;
          bufferVideoUrlsRef.current[standbyBuf] = targetUrl;
          standbyEl.src = targetUrl;
          standbyEl.preload = 'auto';
          const onMeta = () => {
            standbyEl.removeEventListener('loadedmetadata', onMeta);
            if (standbyReadyListenerRef.current === onMeta) {
              standbyReadyListenerRef.current = null;
            }
            try {
              standbyEl.currentTime = Math.max(0, Number(nextSlot.sumber_mulai) || 0);
              standbyEl.pause();
            } catch {
              // ignore
            }
          };
          standbyReadyListenerRef.current = onMeta;
          standbyEl.addEventListener('loadedmetadata', onMeta);
          standbyEl.load();
        } else if (standbyEl.readyState >= 1) {
          try {
            const target = Math.max(0, Number(nextSlot.sumber_mulai) || 0);
            if (Math.abs(standbyEl.currentTime - target) > 0.015) {
              standbyEl.currentTime = target;
            }
            if (!standbyEl.paused) standbyEl.pause();
          } catch {
            // ignore
          }
        }
      },
      [getEffectiveSourceUrl, slots]
    );

    const syncLiveBuffersToTime = useCallback(
      (t: number, shouldPlay: boolean, forceSeek = false) => {
        if (mode !== 'live' || !slots.length) return;
        const pos = findSlotAtTime(slots, t, { useVisualBoundaries: true });
        if (!pos) return;

        const prevSlotIdx = activeSlotIdxRef.current;
        if (pos.slotIdx !== prevSlotIdx) {
          // If standby buffer already holds the new slot's video, swap buffers cleanly!
          const curBuf = activeBufferRef.current;
          const standbyBuf: 0 | 1 = curBuf === 0 ? 1 : 0;
          const curEl = getBufferEl(curBuf);
          const standbyVidId = bufferVideoIdsRef.current[standbyBuf];

          if (standbyVidId === pos.slot.video_id) {
            if (curEl && !curEl.paused) curEl.pause();
            activeBufferRef.current = standbyBuf;
            setActiveBuffer(standbyBuf);
          }

          activeSlotIdxRef.current = pos.slotIdx;
          setActiveSlotIdx(pos.slotIdx);
          onActiveSlotChange?.(pos.slotIdx);
        }

        const activeBuf = activeBufferRef.current;
        const activeEl = getBufferEl(activeBuf);
        const allowPlay =
          shouldPlay &&
          !suspendedRef.current &&
          !pos.boomerangReverse;
        const driftTooLarge =
          !pos.boomerangReverse &&
          activeEl &&
          Math.abs(activeEl.currentTime - pos.sourceTime) > 0.35;
        const needHardSync =
          forceSeek ||
          pos.slotIdx !== prevSlotIdx ||
          bufferVideoIdsRef.current[activeBuf] !== pos.slot.video_id ||
          Boolean(driftTooLarge);

        if (needHardSync) {
          loadBufferWithSlot(
            activeBuf,
            pos.slot,
            pos.sourceTime,
            pos.playbackRate,
            allowPlay
          );
          preloadNextSlot(pos.slotIdx);
        } else if (activeEl) {
          if (pos.boomerangReverse) {
            if (!activeEl.paused) {
              activeEl.pause();
            }
            if (
              activeEl.readyState >= 1 &&
              !activeEl.seeking &&
              Math.abs(activeEl.currentTime - pos.sourceTime) > 0.045
            ) {
              try {
                activeEl.currentTime = pos.sourceTime;
              } catch {
                // ignore reverse seek error
              }
            }
            return;
          }
          if (Math.abs(activeEl.playbackRate - pos.playbackRate) > 0.04) {
            activeEl.playbackRate = pos.playbackRate;
          }
          if (allowPlay && activeEl.paused) {
            void activeEl.play().catch(() => {});
          } else if (!allowPlay && !activeEl.paused) {
            activeEl.pause();
          }
        }
      },
      [loadBufferWithSlot, mode, onActiveSlotChange, preloadNextSlot, slots]
    );

    const syncVoAudio = useCallback(
      (t: number, shouldPlay: boolean, forceSeek = false) => {
        const audio = voAudioRef.current;
        if (!audio || !hasVoAudio || mode !== 'live') return;
        audio.muted = isMuted;
        if (forceSeek || Math.abs(audio.currentTime - t) > 0.28) {
          try {
            const safeMax =
              Number.isFinite(audio.duration) && audio.duration > 0
                ? Math.max(0, audio.duration - 0.05)
                : t;
            audio.currentTime = Math.max(0, Math.min(t, safeMax));
          } catch {
            // ignore
          }
        }
        if (shouldPlay && !suspendedRef.current) {
          if (audio.paused) void audio.play().catch(() => {});
        } else if (!audio.paused) {
          audio.pause();
        }
      },
      [hasVoAudio, isMuted, mode]
    );

    const stopAllMedia = useCallback(() => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      pendingSingleSeekRef.current = null;
      slotStopTimeRef.current = null;
      loopRangeRef.current = null;
      videoARef.current?.pause();
      videoBRef.current?.pause();
      singleVideoRef.current?.pause();
      voAudioRef.current?.pause();
      setPlayingSynced(false);
    }, [setPlayingSynced]);

    // Force-freeze background player immediately when suspended (e.g. vertical focus modal open)
    useEffect(() => {
      if (suspended) {
        stopAllMedia();
      }
    }, [suspended, stopAllMedia]);

    // Reset cached buffer URLs cleanly whenever proyekKey or playerBust changes
    useEffect(() => {
      stopAllMedia();
      bufferVideoIdsRef.current = [null, null];
      bufferVideoUrlsRef.current = [null, null];
      sourceBoundsRef.current = null;
      slotStopTimeRef.current = null;
      activeSlotIdxRef.current = selectedSlotIdx;
      setActiveSlotIdx(selectedSlotIdx);
      const sameProject = hasLoadedLiveFrameForProjectRef.current === proyekKey;
      if (!sameProject) {
        hasLoadedLiveFrameForProjectRef.current = null;
        setLiveVideoReady(false);
      }
      setLiveErrorMsg(null);
      liveFallbackTriedRef.current.clear();
      for (const blobUrl of sourceBlobCacheRef.current.values()) {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // ignore
        }
      }
      sourceBlobCacheRef.current.clear();

      for (const el of [videoARef.current, videoBRef.current]) {
        if (el) {
          for (const fn of bufferReadyListenerRef.current) {
            if (fn) el.removeEventListener('loadedmetadata', fn);
          }
          if (standbyReadyListenerRef.current) {
            el.removeEventListener('loadedmetadata', standbyReadyListenerRef.current);
          }
          el.removeAttribute('src');
          el.load();
        }
      }
      bufferReadyListenerRef.current = [null, null];
      standbyReadyListenerRef.current = null;
      if (mode === 'live' && slots.length && !(swapEvent && swapEvent.nonce !== lastSwapNonceRef.current)) {
        updateGlobalTime(0, true);
        syncLiveBuffersToTime(0, false, true);
      }
    }, [proyekKey, playerBust]);

    // Pause cleanly if mode changes (skip stale seek if a swapped slot seek is queued)
    useEffect(() => {
      stopAllMedia();
      const hasQueuedSwap = Boolean(
        pendingSeekSlotRef.current || (swapEvent && swapEvent.nonce !== lastSwapNonceRef.current)
      );
      if (mode === 'live' && slots.length && !hasQueuedSwap) {
        const targetT = Math.min(globalTimeRef.current, totalDuration);
        syncLiveBuffersToTime(targetT, false, true);
      }
    }, [mode]);

    // Immediately resync live buffers whenever slots/edits change!
    useEffect(() => {
      if (mode !== 'live' || !slots.length) return;
      const hasQueuedSwap = Boolean(
        pendingSeekSlotRef.current || (swapEvent && swapEvent.nonce !== lastSwapNonceRef.current)
      );
      if (hasQueuedSwap) return;
      const clamped = Math.max(0, Math.min(globalTimeRef.current, totalDuration));
      updateGlobalTime(clamped, true);
      const keepPlaying = isPlayingRef.current && !suspendedRef.current;
      syncLiveBuffersToTime(clamped, keepPlaying, true);
      if (keepPlaying) {
        syncVoAudio(clamped, true, true);
      }
    }, [editRevision, slots.length]);

    // Keep VO muted property updated immediately
    useEffect(() => {
      if (voAudioRef.current) voAudioRef.current.muted = isMuted;
      if (singleVideoRef.current) singleVideoRef.current.muted = isMuted;
    }, [isMuted]);

    // RAF loop for smooth Live Timeline Sequencer playback
    useEffect(() => {
      if (mode !== 'live' || !isPlaying || !slots.length) {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        return;
      }

      lastFrameTsRef.current = performance.now();

      const tick = (now: number) => {
        if (!isPlayingRef.current || suspendedRef.current) {
          if (suspendedRef.current) stopAllMedia();
          return;
        }
        const dt = Math.min(0.12, Math.max(0, (now - lastFrameTsRef.current) / 1000));
        lastFrameTsRef.current = now;

        const audio = voAudioRef.current;
        let nextT = globalTimeRef.current + dt;

        // When VO audio is playing cleanly, let VO clock keep lip/narration sync tight
        if (hasVoAudio && audio && !audio.paused && Number.isFinite(audio.currentTime) && dt > 0) {
          const drift = Math.abs(audio.currentTime - nextT);
          if (drift > 0.14 && drift < 1.2) {
            nextT = audio.currentTime;
          }
        }

        const loopRange = loopRangeRef.current;
        if (loopRange && nextT >= loopRange.end) {
          updateGlobalTime(loopRange.start, true);
          syncLiveBuffersToTime(loopRange.start, true, true);
          syncVoAudio(loopRange.start, true, true);
          rafRef.current = requestAnimationFrame(tick);
          return;
        }

        const stopLimit = slotStopTimeRef.current;
        if (stopLimit !== null && nextT >= stopLimit) {
          slotStopTimeRef.current = null;
          updateGlobalTime(stopLimit, true);
          syncLiveBuffersToTime(stopLimit, false, true);
          syncVoAudio(stopLimit, false, true);
          setPlayingSynced(false);
          return;
        }

        if (nextT >= totalDuration) {
          slotStopTimeRef.current = null;
          updateGlobalTime(0, true);
          syncLiveBuffersToTime(0, false, true);
          syncVoAudio(0, false, true);
          setPlayingSynced(false);
          return;
        }

        updateGlobalTime(nextT);
        syncLiveBuffersToTime(nextT, true, false);
        if (!framingGestureRef.current?.active) {
          applyMotionAndFramingDOM(
            nextT,
            liveFramingRef.current.zoom,
            liveFramingRef.current.panX,
            liveFramingRef.current.panY
          );
        }
        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
      return () => {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
      };
    }, [
      hasVoAudio,
      isPlaying,
      mode,
      setPlayingSynced,
      slots.length,
      syncLiveBuffersToTime,
      syncVoAudio,
      totalDuration,
      updateGlobalTime,
    ]);

    // Cleanup on unmount
    useEffect(() => {
      return () => {
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
        if (swapHighlightTimerRef.current !== null) {
          window.clearTimeout(swapHighlightTimerRef.current);
        }
        singleFallbackAbortRef.current?.abort();
        for (const el of [
          videoARef.current,
          videoBRef.current,
          singleVideoRef.current,
          voAudioRef.current,
        ]) {
          if (!el) continue;
          try {
            el.pause();
            el.removeAttribute('src');
            el.load();
          } catch {
            // ignore
          }
        }
        if (singleBlobFallbackRef.current?.url) {
          try {
            URL.revokeObjectURL(singleBlobFallbackRef.current.url);
          } catch {
            // ignore
          }
        }
        for (const blobUrl of sourceBlobCacheRef.current.values()) {
          try {
            URL.revokeObjectURL(blobUrl);
          } catch {
            // ignore
          }
        }
        sourceBlobCacheRef.current.clear();
      };
    }, []);

    const startPlayback = useCallback(() => {
      if (suspendedRef.current) return;
      slotStopTimeRef.current = null;
      if (mode === 'live') {
        if (!slots.length) return;
        const startT = globalTimeRef.current >= totalDuration - 0.1 ? 0 : globalTimeRef.current;
        updateGlobalTime(startT, true);
        setPlayingSynced(true);
        syncLiveBuffersToTime(startT, true, true);
        syncVoAudio(startT, true, true);
        return;
      }
      const v = singleVideoRef.current;
      if (v) {
        void v.play().catch(() => {});
      }
    }, [
      mode,
      setPlayingSynced,
      slots.length,
      syncLiveBuffersToTime,
      syncVoAudio,
      totalDuration,
      updateGlobalTime,
    ]);

    const pausePlayback = useCallback(() => {
      stopAllMedia();
    }, [stopAllMedia]);

    const seekToGlobalTime = useCallback(
      (
        t: number,
        opts?: {
          autoplay?: boolean;
          stopAtTime?: number | null;
          loopRange?: { start: number; end: number } | null;
        }
      ) => {
        const clamped = Math.max(0, Math.min(totalDuration || 0, t));
        const shouldPlay = (opts?.autoplay ?? isPlayingRef.current) && !suspendedRef.current;
        loopRangeRef.current =
          opts?.loopRange && opts.loopRange.end > opts.loopRange.start + 0.15
            ? {
                start: Math.max(0, opts.loopRange.start),
                end: Math.min(totalDuration || opts.loopRange.end, opts.loopRange.end),
              }
            : null;
        slotStopTimeRef.current =
          !loopRangeRef.current && opts?.stopAtTime !== undefined && opts.stopAtTime !== null
            ? Math.max(clamped, Math.min(totalDuration || clamped, opts.stopAtTime))
            : null;

        if (mode === 'live') {
          updateGlobalTime(clamped, true);
          if (shouldPlay !== isPlayingRef.current) {
            setPlayingSynced(shouldPlay);
          }
          syncLiveBuffersToTime(clamped, shouldPlay, true);
          syncVoAudio(clamped, shouldPlay, true);
          return;
        }

        if (mode === 'preview' || mode === 'final') {
          updateGlobalTime(clamped, true);
          const v = singleVideoRef.current;
          if (v && v.readyState >= 1) {
            try {
              v.currentTime = clamped;
              if (shouldPlay) void v.play().catch(() => {});
              else v.pause();
            } catch {
              pendingSingleSeekRef.current = { time: clamped, autoplay: shouldPlay };
            }
          } else {
            pendingSingleSeekRef.current = { time: clamped, autoplay: shouldPlay };
          }
          return;
        }

        // 'source' mode: seek active slot's source timestamp
        const pos = findSlotAtTime(slots, clamped);
        if (pos) {
          sourceBoundsRef.current = {
            start: pos.slot.sumber_mulai,
            end: pos.slot.sumber_mulai + Math.max(0.4, pos.slot.sumber_durasi || pos.slot.durasi),
          };
          const v = singleVideoRef.current;
          if (v && v.readyState >= 1) {
            try {
              v.currentTime = pos.sourceTime;
              if (shouldPlay) void v.play().catch(() => {});
              else v.pause();
            } catch {
              pendingSingleSeekRef.current = { time: pos.sourceTime, autoplay: shouldPlay };
            }
          } else {
            pendingSingleSeekRef.current = { time: pos.sourceTime, autoplay: shouldPlay };
          }
        }
      },
      [
        mode,
        setPlayingSynced,
        slots,
        syncLiveBuffersToTime,
        syncVoAudio,
        totalDuration,
        updateGlobalTime,
      ]
    );

    const triggerSwapVisualFeedback = useCallback((label: string) => {
      if (swapHighlightTimerRef.current !== null) {
        window.clearTimeout(swapHighlightTimerRef.current);
      }
      setSwapHighlight({ label });
      swapHighlightTimerRef.current = window.setTimeout(() => {
        swapHighlightTimerRef.current = null;
        setSwapHighlight(null);
      }, 450);
    }, []);

    const seekSlot = useCallback(
      (
        slotIdx: number,
        opts?: {
          autoplay?: boolean;
          stopAtSlotEnd?: boolean;
          loopSlot?: boolean;
          highlightSwap?: boolean;
          highlightFilename?: string;
        }
      ) => {
        const s = slots[slotIdx];
        if (!s || mode !== 'live' || (!videoARef.current && !videoBRef.current)) {
          pendingSeekSlotRef.current = { slotIdx, opts };
          return;
        }
        pendingSeekSlotRef.current = null;
        activeSlotIdxRef.current = slotIdx;
        setActiveSlotIdx(slotIdx);
        onActiveSlotChange?.(slotIdx);
        const slotStart = Number(s.mulai) || 0;
        const slotEnd =
          Number(s.akhir) || slotStart + Math.max(0.4, Number(s.durasi) || 0);
        seekToGlobalTime(slotStart, {
          autoplay: opts?.autoplay,
          stopAtTime: !opts?.loopSlot && opts?.stopAtSlotEnd ? slotEnd : null,
          loopRange: opts?.loopSlot ? { start: slotStart, end: slotEnd } : null,
        });
        if (opts?.highlightSwap) {
          const fallbackName =
            opts.highlightFilename ||
            rencana?.video_sumber?.find((v) => v.id === s.video_id)?.file ||
            s.video_file ||
            `Slot #${slotIdx + 1}`;
          triggerSwapVisualFeedback(fallbackName);
        }
      },
      [mode, onActiveSlotChange, rencana?.video_sumber, seekToGlobalTime, slots, triggerSwapVisualFeedback]
    );

    useEffect(() => {
      const hasNewSwap = Boolean(swapEvent && swapEvent.nonce !== lastSwapNonceRef.current);
      if (hasNewSwap && swapEvent) {
        if (mode !== 'live' || !slots[swapEvent.slotIdx] || (!videoARef.current && !videoBRef.current)) {
          pendingSeekSlotRef.current = {
            slotIdx: swapEvent.slotIdx,
            opts: {
              autoplay: false,
              highlightSwap: true,
              highlightFilename: swapEvent.filename,
            },
          };
          return;
        }
        lastSwapNonceRef.current = swapEvent.nonce;
        pendingSeekSlotRef.current = null;
        seekSlot(swapEvent.slotIdx, {
          autoplay: false,
          highlightSwap: true,
          highlightFilename: swapEvent.filename,
        });
        return;
      }

      const pending = pendingSeekSlotRef.current;
      if (!pending) return;
      if (mode !== 'live' || !slots[pending.slotIdx] || (!videoARef.current && !videoBRef.current)) {
        return;
      }
      if (swapEvent) lastSwapNonceRef.current = swapEvent.nonce;
      pendingSeekSlotRef.current = null;
      seekSlot(pending.slotIdx, pending.opts);
    }, [editRevision, mode, seekSlot, slots, swapEvent]);

    const scrubSourceFrame = useCallback(
      (vidId: number, sourceTime: number) => {
        if (isPlayingRef.current) {
          stopAllMedia();
        }
        if (mode === 'live') {
          const buf = activeBufferRef.current;
          const el = getBufferEl(buf);
          if (!el) return;
          const targetUrl = getEffectiveSourceUrl(vidId);
          if (
            bufferVideoIdsRef.current[buf] !== vidId ||
            bufferVideoUrlsRef.current[buf] !== targetUrl ||
            !el.getAttribute('src')
          ) {
            bufferVideoIdsRef.current[buf] = vidId;
            bufferVideoUrlsRef.current[buf] = targetUrl;
            el.src = targetUrl;
            const onMeta = () => {
              el.removeEventListener('loadedmetadata', onMeta);
              setLiveVideoReady(true);
              try {
                el.currentTime = Math.max(0, sourceTime);
              } catch {
                // ignore
              }
            };
            el.addEventListener('loadedmetadata', onMeta);
            el.load();
          } else if (el.readyState >= 1) {
            try {
              el.currentTime = Math.max(0, Math.min(sourceTime, Math.max(0, (el.duration || 999) - 0.05)));
            } catch {
              // ignore
            }
          }
          return;
        }
        const sv = singleVideoRef.current;
        if (sv && sv.readyState >= 1) {
          try {
            sv.currentTime = Math.max(0, sourceTime);
          } catch {
            // ignore
          }
        }
      },
      [getEffectiveSourceUrl, mode, stopAllMedia]
    );

    useImperativeHandle(
      ref,
      () => ({
        seekToGlobalTime,
        seekSlot,
        scrubSourceFrame,
        togglePlay: () => {
          if (isPlayingRef.current) pausePlayback();
          else startPlayback();
        },
        play: startPlayback,
        pause: pausePlayback,
      }),
      [pausePlayback, scrubSourceFrame, seekSlot, seekToGlobalTime, startPlayback]
    );

    const activeSourceVideoId =
      sourcePreviewVideoId ??
      slots[selectedSlotIdx]?.video_id ??
      rencana?.video_sumber?.[0]?.id ??
      null;

    const singleVideoSrc =
      mode === 'final' && hasOutput
        ? clipcutApi.videoStreamUrl(proyekKey, 'final', { bust: playerBust })
        : mode === 'preview' && hasPreviewReady
          ? clipcutApi.videoStreamUrl(proyekKey, 'preview', { bust: playerBust })
          : mode === 'source' && activeSourceVideoId !== null
            ? clipcutApi.videoStreamUrl(proyekKey, 'source', {
                videoId: activeSourceVideoId,
                bust: playerBust,
                proxy: true,
              })
            : '';

    const canRenderLive = mode === 'live' && slots.length > 0;
    const canRenderSingle = mode !== 'live' && Boolean(singleVideoSrc);

    const effectiveSingleSrc =
      singleBlobFallback && singleBlobFallback.src === singleVideoSrc
        ? singleBlobFallback.url
        : singleVideoSrc;

    useEffect(() => {
      singleFallbackAbortRef.current?.abort();
      singleFallbackAbortRef.current = null;
      singleFallbackTriedRef.current = null;
      setSingleErrorMsg(null);
      setSingleLoading(Boolean(singleVideoSrc));
      setSingleBlobFallback((prev) => {
        if (prev && prev.src !== singleVideoSrc) {
          try {
            URL.revokeObjectURL(prev.url);
          } catch {
            // ignore
          }
          return null;
        }
        return prev;
      });
    }, [singleVideoSrc, singleRetryNonce]);

    const handleSingleVideoError = useCallback(async () => {
      if (!singleVideoSrc) {
        setSingleLoading(false);
        return;
      }
      if (singleFallbackTriedRef.current === singleVideoSrc) {
        setSingleLoading(false);
        setSingleErrorMsg('Video pratinjau gagal dimuat. Ketuk Muat Ulang untuk mencoba lagi.');
        return;
      }
      singleFallbackTriedRef.current = singleVideoSrc;
      setSingleLoading(true);
      setSingleErrorMsg(null);

      singleFallbackAbortRef.current?.abort();
      const ctrl = new AbortController();
      singleFallbackAbortRef.current = ctrl;

      try {
        const res = await fetchValidatedMediaBlobUrl({
          url: singleVideoSrc,
          filename: `preview_${mode}.mp4`,
          expectedKind: 'mp4',
          signal: ctrl.signal,
        });
        if (ctrl.signal.aborted) {
          URL.revokeObjectURL(res.objectUrl);
          return;
        }
        setSingleBlobFallback({ src: singleVideoSrc, url: res.objectUrl });
      } catch (err: any) {
        if (ctrl.signal.aborted) return;
        setSingleLoading(false);
        setSingleErrorMsg(
          err?.message || 'Gagal memuat aliran video pratinjau dari server.'
        );
      }
    }, [mode, singleVideoSrc]);

    const handleLiveBufferError = useCallback(
      async (buf: 0 | 1) => {
        const vidId = bufferVideoIdsRef.current[buf];
        if (vidId === null) return;
        const rawUrl = getSourceUrl(vidId);
        if (sourceBlobCacheRef.current.has(rawUrl) || liveFallbackTriedRef.current.has(rawUrl)) {
          setLiveErrorMsg('Klip sumber gagal dimuat. Muat ulang pratinjau untuk mencoba lagi.');
          return;
        }
        liveFallbackTriedRef.current.add(rawUrl);
        try {
          const res = await fetchValidatedMediaBlobUrl({
            url: rawUrl,
            filename: `clip_${vidId}.mp4`,
            expectedKind: 'mp4',
          });
          sourceBlobCacheRef.current.set(rawUrl, res.objectUrl);
          const el = getBufferEl(buf);
          if (el && bufferVideoIdsRef.current[buf] === vidId) {
            bufferVideoUrlsRef.current[buf] = res.objectUrl;
            el.src = res.objectUrl;
            el.load();
            setLiveErrorMsg(null);
          }
        } catch (err: any) {
          setLiveErrorMsg(err?.message || 'Gagal memuat klip video sumber.');
        }
      },
      [getSourceUrl]
    );

    const overlayFrame = useMemo(
      () => resolveLiveOverlaysAtTime(rencana, currentTime, overlaySettings),
      [currentTime, overlaySettings, rencana]
    );

    const showLiveCssOverlays = mode === 'live' || mode === 'source';

    const canDirectEditCanvas = Boolean(
      onTapOverlayElement || onChangeOverlayPosition || onChangeOverlayCoords
    );

    const resolvedHookPos = useMemo(
      () => resolveOverlayNormalizedPosition('hook', overlaySettings),
      [overlaySettings]
    );
    const resolvedSubtitlePos = useMemo(
      () => resolveOverlayNormalizedPosition('subtitle', overlaySettings),
      [overlaySettings]
    );
    const resolvedCtaPos = useMemo(
      () => resolveOverlayNormalizedPosition('cta', overlaySettings),
      [overlaySettings]
    );

    const getResolvedTargetPos = (target: OverlayCanvasTarget) => {
      if (target === 'hook') return resolvedHookPos;
      if (target === 'subtitle') return resolvedSubtitlePos;
      return resolvedCtaPos;
    };

    const handleOverlayPointerDown = (
      e: React.PointerEvent<HTMLElement>,
      target: OverlayCanvasTarget,
      dragMode: 'move' | 'scale' = 'move'
    ) => {
      if (!canDirectEditCanvas) return;
      e.stopPropagation();
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      const pos = getResolvedTargetPos(target);
      const rect = stageRef.current?.getBoundingClientRect();
      const cx = rect ? rect.left + pos.x * rect.width : e.clientX;
      const cy = rect ? rect.top + pos.y * rect.height : e.clientY;
      const startDist = Math.max(16, Math.hypot(e.clientX - cx, e.clientY - cy));
      overlayDragRef.current = {
        target,
        mode: dragMode,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startPosX: pos.x,
        startPosY: pos.y,
        startScale: pos.scale,
        startDist,
        moved: dragMode === 'scale',
        lastPos: null,
        lastCoords: { posX: pos.x, posY: pos.y, scale: pos.scale },
      };
      if (dragMode === 'scale') {
        onOverlayDragActiveChange?.(true);
        setCanvasGuides({ active: true, snapX: false, snapY: false });
      }
    };

    const handleOverlayPointerMove = (e: React.PointerEvent<HTMLElement>) => {
      const d = overlayDragRef.current;
      if (!d || d.pointerId !== e.pointerId) return;
      e.stopPropagation();
      const distMoved = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
      if (!d.moved && distMoved > 5) {
        d.moved = true;
        onOverlayDragActiveChange?.(true);
      }
      if (!d.moved || !stageRef.current) return;
      const rect = stageRef.current.getBoundingClientRect();
      const stageW = Math.max(1, rect.width);
      const stageH = Math.max(1, rect.height);

      if (d.mode === 'scale') {
        const cx = rect.left + d.startPosX * stageW;
        const cy = rect.top + d.startPosY * stageH;
        const curDist = Math.max(12, Math.hypot(e.clientX - cx, e.clientY - cy));
        const minScale = d.target === 'subtitle' ? 0.62 : 0.55;
        const maxScale = d.target === 'subtitle' ? 1.63 : d.target === 'cta' ? 1.9 : 2.0;
        const nextScale = Number(
          Math.max(minScale, Math.min(maxScale, d.startScale * (curDist / d.startDist))).toFixed(3)
        );
        d.lastCoords = { posX: d.startPosX, posY: d.startPosY, scale: nextScale };
        if (onChangeOverlayCoords) {
          onChangeOverlayCoords(d.target, { scale: nextScale }, false);
        }
        return;
      }

      const rawX = d.startPosX + (e.clientX - d.startX) / stageW;
      const rawY = d.startPosY + (e.clientY - d.startY) / stageH;
      const clampedX = Math.max(0.12, Math.min(0.88, rawX));
      const clampedY = Math.max(0.08, Math.min(0.88, rawY));
      const snapX = Math.abs(clampedX - 0.5) <= 0.025;
      const snapY = Math.abs(clampedY - 0.5) <= 0.025;
      const finalX = Number((snapX ? 0.5 : clampedX).toFixed(4));
      const finalY = Number((snapY ? 0.5 : clampedY).toFixed(4));
      setCanvasGuides({ active: true, snapX, snapY });
      d.lastCoords = { posX: finalX, posY: finalY, scale: d.startScale };

      if (onChangeOverlayCoords) {
        onChangeOverlayCoords(d.target, { posX: finalX, posY: finalY }, false);
      } else if (onChangeOverlayPosition) {
        const nextPos: 'atas' | 'tengah' | 'bawah' =
          finalY < 0.36 ? 'atas' : finalY <= 0.68 ? 'tengah' : 'bawah';
        if (nextPos !== d.lastPos) {
          d.lastPos = nextPos;
          onChangeOverlayPosition(d.target, nextPos);
        }
      }
    };

    const handleOverlayPointerUpOrCancel = (
      e: React.PointerEvent<HTMLElement>,
      isCancel = false
    ) => {
      const d = overlayDragRef.current;
      if (!d || d.pointerId !== e.pointerId) return;
      e.stopPropagation();
      overlayDragRef.current = null;
      setCanvasGuides({ active: false, snapX: false, snapY: false });
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      if (d.moved) {
        suppressNextClickRef.current = Date.now();
        if (!isCancel && onChangeOverlayCoords && d.lastCoords) {
          onChangeOverlayCoords(
            d.target,
            d.mode === 'scale'
              ? { scale: d.lastCoords.scale }
              : { posX: d.lastCoords.posX, posY: d.lastCoords.posY },
            true
          );
        }
        onOverlayDragActiveChange?.(false);
      } else if (!isCancel) {
        onTapOverlayElement?.(d.target);
      }
    };

    const handleOverlayWheel = (
      e: React.WheelEvent<HTMLElement>,
      target: OverlayCanvasTarget
    ) => {
      if (!canDirectEditCanvas || !onChangeOverlayCoords) return;
      e.preventDefault();
      e.stopPropagation();
      const pos = getResolvedTargetPos(target);
      const minScale = target === 'subtitle' ? 0.62 : 0.55;
      const maxScale = target === 'subtitle' ? 1.63 : target === 'cta' ? 1.9 : 2.0;
      const step = -e.deltaY * 0.002;
      const nextScale = Number(
        Math.max(minScale, Math.min(maxScale, pos.scale + step)).toFixed(3)
      );
      onChangeOverlayCoords(target, { scale: nextScale }, false);
      if (overlayWheelCommitTimerRef.current) {
        window.clearTimeout(overlayWheelCommitTimerRef.current);
      }
      overlayWheelCommitTimerRef.current = window.setTimeout(() => {
        onChangeOverlayCoords(target, { scale: nextScale }, true);
      }, 280);
    };

    const watermarkPosClass =
      overlaySettings.watermarkPosisi === 'kiri_atas'
        ? 'top-3 left-2.5'
        : overlaySettings.watermarkPosisi === 'kiri_bawah'
          ? 'bottom-3 left-2.5'
          : overlaySettings.watermarkPosisi === 'bawah_kanan' ||
              overlaySettings.watermarkPosisi === 'kanan_bawah'
            ? 'bottom-3 right-2.5'
            : 'top-3 right-2.5';

    const displayedSlot = slots[activeSlotIdx] || slots[selectedSlotIdx] || null;
    const displayedSlotIdx = slots[activeSlotIdx] ? activeSlotIdx : selectedSlotIdx;
    const activeFocusBox = displayedSlot?.brand_focus_box || displayedSlot?.roi_box;
    const activeFocusX = activeFocusBox
      ? activeFocusBox.x + activeFocusBox.w * 0.5
      : typeof displayedSlot?.focus_x === 'number' && Number.isFinite(displayedSlot.focus_x)
        ? displayedSlot.focus_x
        : 0.5;
    const activeFocusY = activeFocusBox
      ? activeFocusBox.y + activeFocusBox.h * 0.5
      : typeof displayedSlot?.focus_y === 'number' && Number.isFinite(displayedSlot.focus_y)
        ? displayedSlot.focus_y
        : 0.5;
    const activeObjectPosition = `${Math.round(Math.max(12, Math.min(88, activeFocusX * 100)))}% ${Math.round(Math.max(12, Math.min(88, activeFocusY * 100)))}%`;
    const canManualZoom = Boolean(
      onSlotFramingCommit && (mode === 'live' || mode === 'source') && displayedSlot
    );
    const clampedDisplayed = clampManualFraming(
      displayedSlot?.manual_zoom,
      displayedSlot?.manual_pan_x,
      displayedSlot?.manual_pan_y
    );
    const isNeutralFraming = (z: number, px: number, py: number) =>
      Math.abs(z - 1.0) <= 0.015 &&
      Math.abs(px - 0.5) <= 0.01 &&
      Math.abs(py - 0.5) <= 0.01;
    const hasDisplayedManualFraming =
      (mode === 'live' || mode === 'source') &&
      !isNeutralFraming(clampedDisplayed.zoom, clampedDisplayed.panX, clampedDisplayed.panY);
    const displayedManualZoom =
      (mode === 'live' || mode === 'source') && hasDisplayedManualFraming
        ? clampedDisplayed.zoom
        : 1.0;
    const displayedManualPanX =
      (mode === 'live' || mode === 'source') && hasDisplayedManualFraming
        ? clampedDisplayed.panX
        : 0.5;
    const displayedManualPanY =
      (mode === 'live' || mode === 'source') && hasDisplayedManualFraming
        ? clampedDisplayed.panY
        : 0.5;

    const applyMotionAndFramingDOM = useCallback(
      (t: number, manualZoom: number, manualPanX: number, manualPanY: number) => {
        const el = frameTransformRef.current;
        const flashEl = transFlashRef.current;
        if (!el) return;

        const pos = mode === 'live' && slots.length ? findSlotAtTime(slots, t, { useVisualBoundaries: true }) : null;
        const slot = pos?.slot || slots[displayedSlotIdx] || null;
        const hasManual = !isNeutralFraming(manualZoom, manualPanX, manualPanY);

        let motionZoom = 1;
        let motionPanX = 0;
        let motionPanY = 0;
        let slideOffsetPx = 0;
        let fgAlpha = 1;
        let flashOpacity = 0;

        if (mode === 'live' && pos && slot) {
          const slotDur = Math.max(0.25, Number(slot.durasi) || 1);
          const progress01 = Math.max(0, Math.min(1, pos.localOffset / slotDur));
          const motionPreset =
            overlaySettings.motionPreset ||
            rencana?.overlay?.motion_preset ||
            rencana?.pengaturan?.motion_preset ||
            'dynamic';
          const isPunchIn = slot.variasi_ulang === 'punch_in_detail';
          const focusBox = slot.brand_focus_box || slot.roi_box;
          const hasBrandOrRoiBox = Boolean(focusBox);
          const requiresRoiPunchIn = Boolean(
            focusBox &&
              (slot.is_packaging_hero ||
                isPunchIn ||
                /bukti|solusi|detail|brand/i.test(String(slot.peran_alur || '')))
          );
          const cam = resolveSlotCameraTransform({
            cameraMotion: slot.camera_motion,
            motionPreset,
            motionSpeed: slot.motion_speed,
            arahZoom: slot.arah_zoom,
            kekuatanZoom: slot.kekuatan_zoom,
            progress01,
            localSec: pos.localOffset,
            slotDuration: slotDur,
            isPunchInDetail: isPunchIn,
            hasManualFraming: hasManual,
            hasBrandOrRoiBox,
            requiresRoiPunchIn,
          });
          motionZoom = cam.zoomScale;
          motionPanX = cam.panOffsetX;
          motionPanY = cam.panOffsetY;

          const transisiGaya =
            overlaySettings.transisiGaya ||
            rencana?.overlay?.transisi_gaya ||
            rencana?.pengaturan?.transisi_gaya ||
            'none';
          const trans = resolveSlotTransitionEffect({
            transisiGaya,
            slotIdx: pos.slotIdx,
            localSec: pos.localOffset,
            width: stageRef.current?.clientWidth || 320,
            holdWithPrev: slot.hold_with_prev,
          });
          slideOffsetPx = trans.slideOffsetPx;
          fgAlpha = trans.fgAlpha;
          flashOpacity = trans.flashOpacity;
        }

        const totalZoom = Math.max(0.4, Math.min(2.6, manualZoom * motionZoom));
        let txStr = '0%';
        let tyStr = '0%';
        if (hasManual) {
          const shiftPctX = (0.5 - manualPanX) * 35;
          const shiftPctY = (0.5 - manualPanY) * 35;
          if (manualZoom > 1.04) {
            const zoomPct = Math.max(18, ((totalZoom - 1) / (2 * totalZoom)) * 100);
            const clampTx = Math.max(-zoomPct, Math.min(zoomPct, (0.5 - manualPanX) * 2 * zoomPct));
            const clampTy = Math.max(-zoomPct, Math.min(zoomPct, (0.5 - manualPanY) * 2 * zoomPct));
            txStr = `${clampTx.toFixed(3)}%`;
            tyStr = `${clampTy.toFixed(3)}%`;
          } else {
            txStr = `${shiftPctX.toFixed(3)}%`;
            tyStr = `${shiftPctY.toFixed(3)}%`;
          }
        } else if (motionZoom > 1.001) {
          const maxPct = ((motionZoom - 1) / (2 * motionZoom)) * 100;
          const tx = -Math.max(-maxPct, Math.min(maxPct, motionPanX * 2 * maxPct));
          const ty = -Math.max(-maxPct, Math.min(maxPct, motionPanY * 2 * maxPct));
          txStr = `${tx.toFixed(3)}%`;
          tyStr = `${ty.toFixed(3)}%`;
        }

        const slideTransform = slideOffsetPx !== 0 ? ` translateX(${slideOffsetPx}px)` : '';
        el.style.transform = `translate3d(${txStr}, ${tyStr}, 0) scale(${totalZoom.toFixed(4)})${slideTransform}`;
        el.style.opacity = fgAlpha < 0.999 ? String(fgAlpha.toFixed(3)) : '1';
        if (mode === 'live' && slot) {
          const colorFilterStr = buildCanvasColorFilterString({
            colorLook: rencana?.overlay?.profil_warna || rencana?.pengaturan?.profil_warna || 'natural_crisp',
            isHook: (pos?.slotIdx ?? displayedSlotIdx) === 0 || slot.fase_pacing === 'opening' || slot.peran_alur === 'Hook',
            hookVisualPop: Boolean(rencana?.pengaturan?.hook_visual_pop),
            isFast720p: false,
            lumaDelta: Number(slot.color_continuity_luma_delta || 0),
            warmthDelta: Number(slot.color_continuity_warmth_delta || 0),
          });
          if (videoARef.current && videoARef.current.style.filter !== colorFilterStr) {
            videoARef.current.style.filter = colorFilterStr;
          }
          if (videoBRef.current && videoBRef.current.style.filter !== colorFilterStr) {
            videoBRef.current.style.filter = colorFilterStr;
          }
        }
        if (flashEl) {
          flashEl.style.opacity = flashOpacity > 0.005 ? String(flashOpacity) : '0';
        }
      },
      [
        displayedSlotIdx,
        mode,
        overlaySettings.motionPreset,
        overlaySettings.transisiGaya,
        rencana?.overlay?.motion_preset,
        rencana?.overlay?.profil_warna,
        rencana?.overlay?.transisi_gaya,
        rencana?.pengaturan?.hook_visual_pop,
        rencana?.pengaturan?.motion_preset,
        rencana?.pengaturan?.profil_warna,
        rencana?.pengaturan?.transisi_gaya,
        slots,
      ]
    );

    const applyVisualTransformDOM = useCallback(
      (zoom: number, panX: number, panY: number) => {
        applyMotionAndFramingDOM(globalTimeRef.current, zoom, panX, panY);
      },
      [applyMotionAndFramingDOM]
    );

    useEffect(() => {
      if (framingGestureRef.current?.active) return;
      liveFramingRef.current = {
        zoom: displayedManualZoom,
        panX: displayedManualPanX,
        panY: displayedManualPanY,
      };
      applyMotionAndFramingDOM(
        globalTimeRef.current,
        displayedManualZoom,
        displayedManualPanX,
        displayedManualPanY
      );
      if (zoomReadoutRef.current) {
        zoomReadoutRef.current.textContent =
          Math.abs(displayedManualZoom - 1) > 0.02 ? `${displayedManualZoom.toFixed(1)}x` : '';
      }
    }, [
      applyMotionAndFramingDOM,
      currentTime,
      displayedManualPanX,
      displayedManualPanY,
      displayedManualZoom,
      displayedSlotIdx,
      editRevision,
      mode,
    ]);

    const commitFramingNow = useCallback(
      (slotIdx: number, zoom: number, panX: number, panY: number) => {
        if (!onSlotFramingCommit || slotIdx < 0 || !slots[slotIdx]) return;
        const clamped = clampManualFraming(zoom, panX, panY);
        const neutral = isNeutralFraming(clamped.zoom, clamped.panX, clamped.panY);
        const finalZoom = neutral ? 1.0 : Number(clamped.zoom.toFixed(2));
        const finalPanX = neutral ? 0.5 : Number(clamped.panX.toFixed(3));
        const finalPanY = neutral ? 0.5 : Number(clamped.panY.toFixed(3));
        liveFramingRef.current = { zoom: finalZoom, panX: finalPanX, panY: finalPanY };
        applyVisualTransformDOM(finalZoom, finalPanX, finalPanY);
        onSlotFramingCommit(slotIdx, finalZoom, finalPanX, finalPanY);
      },
      [applyVisualTransformDOM, onSlotFramingCommit, slots]
    );

    const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!canManualZoom) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('button, input, a, [data-testid^="clipcut-canvas-"]')) return;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      framingGestureRef.current = {
        active: true,
        mode: 'pan',
        pointerId: e.pointerId,
        slotIdx: displayedSlotIdx,
        dist0: 0,
        midX0: 0,
        midY0: 0,
        startX: e.clientX,
        startY: e.clientY,
        startZoom: liveFramingRef.current.zoom,
        startPanX: liveFramingRef.current.panX,
        startPanY: liveFramingRef.current.panY,
        moved: false,
      };
    };

    const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      const g = framingGestureRef.current;
      if (!g?.active || !canManualZoom || g.pointerId !== e.pointerId) return;
      const rect = stageRef.current?.getBoundingClientRect();
      const stageW = Math.max(120, rect?.width || 240);
      const stageH = Math.max(200, rect?.height || 426);

      if (g.mode === 'resize' && rect) {
        const cx = rect.left + stageW * 0.5;
        const cy = rect.top + stageH * 0.5;
        const curDist = Math.max(16, Math.hypot(e.clientX - cx, e.clientY - cy));
        const nextZoom = Math.max(0.4, Math.min(2.5, g.startZoom * (curDist / Math.max(16, g.dist0))));
        liveFramingRef.current = { zoom: nextZoom, panX: g.startPanX, panY: g.startPanY };
        applyVisualTransformDOM(nextZoom, g.startPanX, g.startPanY);
        if (zoomReadoutRef.current) {
          zoomReadoutRef.current.textContent = `${Math.round(nextZoom * 100)}%`;
        }
        g.moved = true;
        return;
      }

      if (g.mode === 'pan') {
        const dx = e.clientX - g.startX;
        const dy = e.clientY - g.startY;
        if (!g.moved && Math.hypot(dx, dy) > 4) {
          g.moved = true;
          setVideoDragging(true);
        }
        if (!g.moved) return;
        const z = g.startZoom;
        const denomX = z > 1.04 ? Math.max(40, stageW * (z - 1) * 0.85) : stageW * 0.35;
        const denomY = z > 1.04 ? Math.max(60, stageH * (z - 1) * 0.85) : stageH * 0.35;
        const rawX = Math.max(-0.4, Math.min(1.4, g.startPanX - dx / denomX));
        const rawY = Math.max(-0.4, Math.min(1.4, g.startPanY - dy / denomY));
        const snapX = Math.abs(rawX - 0.5) <= 0.025;
        const snapY = Math.abs(rawY - 0.5) <= 0.025;
        const nextPanX = snapX ? 0.5 : rawX;
        const nextPanY = snapY ? 0.5 : rawY;
        setCanvasGuides({ active: true, snapX, snapY });
        liveFramingRef.current = { zoom: z, panX: nextPanX, panY: nextPanY };
        applyVisualTransformDOM(z, nextPanX, nextPanY);
      }
    };

    const handleStagePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
      const g = framingGestureRef.current;
      if (!g?.active || g.pointerId !== e.pointerId) return;
      framingGestureRef.current = null;
      setVideoDragging(false);
      setCanvasGuides({ active: false, snapX: false, snapY: false });
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      if (g.moved) {
        suppressNextClickRef.current = Date.now();
        const { zoom, panX, panY } = liveFramingRef.current;
        commitFramingNow(g.slotIdx, zoom, panX, panY);
      }
    };

    const handleVideoCornerPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
      if (!canManualZoom || !stageRef.current) return;
      e.stopPropagation();
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      const rect = stageRef.current.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const dist0 = Math.max(16, Math.hypot(e.clientX - cx, e.clientY - cy));
      framingGestureRef.current = {
        active: true,
        mode: 'resize',
        pointerId: e.pointerId,
        slotIdx: displayedSlotIdx,
        dist0,
        midX0: cx,
        midY0: cy,
        startX: e.clientX,
        startY: e.clientY,
        startZoom: liveFramingRef.current.zoom,
        startPanX: liveFramingRef.current.panX,
        startPanY: liveFramingRef.current.panY,
        moved: true,
      };
      setVideoDragging(true);
    };

    const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
      if (!canManualZoom) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('[data-testid^="clipcut-canvas-hook"], [data-testid^="clipcut-canvas-cta"]')) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const factor = e.ctrlKey ? -e.deltaY * 0.01 : -e.deltaY * 0.0022;
      const nextZoom = Math.max(0.4, Math.min(2.5, liveFramingRef.current.zoom + factor));
      const { panX, panY } = liveFramingRef.current;
      liveFramingRef.current = { zoom: nextZoom, panX, panY };
      applyVisualTransformDOM(nextZoom, panX, panY);
      if (zoomReadoutRef.current) {
        zoomReadoutRef.current.textContent = `${Math.round(nextZoom * 100)}%`;
      }
      if (wheelCommitTimerRef.current) window.clearTimeout(wheelCommitTimerRef.current);
      const slotForCommit = displayedSlotIdx;
      wheelCommitTimerRef.current = window.setTimeout(() => {
        commitFramingNow(
          slotForCommit,
          liveFramingRef.current.zoom,
          liveFramingRef.current.panX,
          liveFramingRef.current.panY
        );
      }, 280);
    };

    const handleStageTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
      if (!canManualZoom) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('button, input, a, [data-testid^="clipcut-canvas-"]')) return;

      if (e.touches.length === 2) {
        e.stopPropagation();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist0 = Math.max(12, Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY));
        const midX0 = (t0.clientX + t1.clientX) * 0.5;
        const midY0 = (t0.clientY + t1.clientY) * 0.5;
        framingGestureRef.current = {
          active: true,
          mode: 'pinch',
          slotIdx: displayedSlotIdx,
          dist0,
          midX0,
          midY0,
          startX: midX0,
          startY: midY0,
          startZoom: liveFramingRef.current.zoom,
          startPanX: liveFramingRef.current.panX,
          startPanY: liveFramingRef.current.panY,
          moved: true,
        };
        setVideoDragging(true);
      }
    };

    const handleStageTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
      const g = framingGestureRef.current;
      if (!g?.active || !canManualZoom || g.mode !== 'pinch') return;
      const rect = stageRef.current?.getBoundingClientRect();
      const stageW = Math.max(120, rect?.width || 240);
      const stageH = Math.max(200, rect?.height || 426);

      if (e.touches.length === 2) {
        e.stopPropagation();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(12, Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY));
        const midX = (t0.clientX + t1.clientX) * 0.5;
        const midY = (t0.clientY + t1.clientY) * 0.5;
        const nextZoom = Math.max(0.4, Math.min(2.5, g.startZoom * (dist / g.dist0)));
        const dx = midX - g.midX0;
        const dy = midY - g.midY0;
        const denomX = nextZoom > 1.04 ? Math.max(32, stageW * (nextZoom - 1) * 0.85) : stageW * 0.35;
        const denomY = nextZoom > 1.04 ? Math.max(54, stageH * (nextZoom - 1) * 0.85) : stageH * 0.35;
        const rawX = Math.max(-0.4, Math.min(1.4, g.startPanX - dx / denomX));
        const rawY = Math.max(-0.4, Math.min(1.4, g.startPanY - dy / denomY));
        const snapX = Math.abs(rawX - 0.5) <= 0.025;
        const snapY = Math.abs(rawY - 0.5) <= 0.025;
        const nextPanX = snapX ? 0.5 : rawX;
        const nextPanY = snapY ? 0.5 : rawY;
        setCanvasGuides({ active: true, snapX, snapY });
        liveFramingRef.current = { zoom: nextZoom, panX: nextPanX, panY: nextPanY };
        applyVisualTransformDOM(nextZoom, nextPanX, nextPanY);
        if (zoomReadoutRef.current) {
          zoomReadoutRef.current.textContent = `${Math.round(nextZoom * 100)}%`;
        }
        g.moved = true;
      }
    };

    const handleStageTouchEndOrCancel = (e: React.TouchEvent<HTMLDivElement>) => {
      const g = framingGestureRef.current;
      if (!g?.active || g.mode !== 'pinch') return;
      if (e.touches.length >= 2) return;
      framingGestureRef.current = null;
      setVideoDragging(false);
      setCanvasGuides({ active: false, snapX: false, snapY: false });
      if (g.moved) {
        suppressNextClickRef.current = Date.now();
        const { zoom, panX, panY } = liveFramingRef.current;
        commitFramingNow(g.slotIdx, zoom, panX, panY);
      }
    };

    const videoFitClass = modeBingkai === 'blur' ? 'object-contain' : 'object-cover';
    const singlePosterUrl =
      mode === 'final' || mode === 'preview'
        ? clipcutApi.videoCoverThumbUrl(proyekKey, playerBust)
        : mode === 'source' && activeSourceVideoId !== null
          ? clipcutApi.thumbUrl(proyekKey, activeSourceVideoId, displayedSlot?.sumber_mulai ?? 0.4)
          : '';
    const liveCoverThumbUrl = displayedSlot
      ? clipcutApi.thumbUrl(proyekKey, displayedSlot.video_id, displayedSlot.sumber_mulai)
      : '';
    const showStationaryBlurBackdrop =
      canRenderLive &&
      Boolean(liveCoverThumbUrl) &&
      (modeBingkai === 'blur' ||
        displayedManualZoom < 0.995 ||
        Math.abs(displayedManualPanX - 0.5) > 0.01 ||
        Math.abs(displayedManualPanY - 0.5) > 0.01);
    const activeErrorMsg = mode === 'live' ? liveErrorMsg : singleErrorMsg;

    const stageFrame = (
      <div
        ref={stageRef}
        data-live-stage-interactive="true"
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUpOrCancel}
        onPointerCancel={handleStagePointerUpOrCancel}
        onWheel={handleStageWheel}
        onTouchStart={handleStageTouchStart}
        onTouchMove={handleStageTouchMove}
        onTouchEnd={handleStageTouchEndOrCancel}
        onTouchCancel={handleStageTouchEndOrCancel}
        onClick={() => {
          if (Date.now() - suppressNextClickRef.current < 260) {
            return;
          }
          if (onStageTap) {
            if (compact && (mode === 'preview' || mode === 'final')) {
              const now = Date.now();
              if (now - lastVideoTapTsRef.current <= 340) {
                lastVideoTapTsRef.current = 0;
                pausePlayback();
                onStageTap();
              } else {
                lastVideoTapTsRef.current = now;
              }
              return;
            }
            onStageTap();
          } else {
            if (isPlayingRef.current) pausePlayback();
            else startPlayback();
          }
        }}
        onDoubleClick={(e) => {
          if (compact && onStageTap && (mode === 'preview' || mode === 'final')) {
            e.preventDefault();
            e.stopPropagation();
            pausePlayback();
            onStageTap();
          }
        }}
        className={`relative aspect-[9/16] rounded-2xl bg-slate-950 overflow-hidden shadow-xl flex items-center justify-center ${
          canManualZoom ? 'touch-none cursor-grab active:cursor-grabbing' : 'cursor-pointer'
        } select-none transition-shadow duration-150 ${
          swapHighlight
            ? 'border-2 border-cyan-400 ring-4 ring-cyan-400/70 shadow-[0_0_24px_rgba(34,211,238,0.65)]'
            : 'border border-slate-800/90'
        } ${
          compact
            ? 'h-[31dvh] min-h-[190px] max-h-[260px] lg:h-[min(420px,calc(100dvh-260px))] lg:min-h-[300px] lg:max-h-[430px] w-auto max-w-full'
            : 'w-[min(100cqw,calc(100cqh*9/16))] h-[min(100cqh,calc(100cqw*16/9))]'
        }`}
      >
          {/* Stationary Blurred Backdrop behind shrunk or panned video (stays anchored while foreground scales/moves) */}
          {showStationaryBlurBackdrop && (
            <img
              src={liveCoverThumbUrl}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full pointer-events-none object-cover scale-125 blur-xl opacity-50 z-0"
            />
          )}

          {/* Zoomable & Pannable Video Layer (Overlays & Safe Zone stay sharp above this layer) */}
          <div
            ref={frameTransformRef}
            className="absolute inset-0 origin-center will-change-transform z-[1]"
          >
          {/* Loading poster before first Live video frame decodes */}
          {canRenderLive && liveCoverThumbUrl && (
            <img
              src={liveCoverThumbUrl}
              alt=""
              aria-hidden="true"
              className={`absolute inset-0 w-full h-full pointer-events-none ${videoFitClass} transition-opacity duration-150 ${
                liveVideoReady ? 'opacity-0' : 'opacity-85'
              }`}
            />
          )}

          {/* Dual-buffer Live Sequencer Videos */}
          {canRenderLive && (
            <>
              <video
                ref={videoARef}
                playsInline
                muted
                preload="auto"
                style={{ objectPosition: activeObjectPosition }}
                onLoadedData={() => {
                  hasLoadedLiveFrameForProjectRef.current = proyekKey;
                  setLiveVideoReady(true);
                }}
                onCanPlay={() => {
                  hasLoadedLiveFrameForProjectRef.current = proyekKey;
                  setLiveVideoReady(true);
                }}
                onError={() => {
                  void handleLiveBufferError(0);
                }}
                className={`absolute inset-0 w-full h-full ${videoFitClass} transition-opacity duration-75 ${
                  activeBuffer === 0 ? 'opacity-100 z-[1]' : 'opacity-0 z-0 pointer-events-none'
                }`}
              />
              <video
                ref={videoBRef}
                playsInline
                muted
                preload="auto"
                style={{ objectPosition: activeObjectPosition }}
                onLoadedData={() => {
                  hasLoadedLiveFrameForProjectRef.current = proyekKey;
                  setLiveVideoReady(true);
                }}
                onCanPlay={() => {
                  hasLoadedLiveFrameForProjectRef.current = proyekKey;
                  setLiveVideoReady(true);
                }}
                onError={() => {
                  void handleLiveBufferError(1);
                }}
                className={`absolute inset-0 w-full h-full ${videoFitClass} transition-opacity duration-75 ${
                  activeBuffer === 1 ? 'opacity-100 z-[1]' : 'opacity-0 z-0 pointer-events-none'
                }`}
              />
            </>
          )}

          {/* Video 4-corner Direct Resize Handles (shown when framed/active on non-compact canvas) */}
          {canManualZoom && (hasDisplayedManualFraming || videoDragging || !compact) && (
            <div className="pointer-events-none absolute inset-1.5 z-[4]">
              {(
                [
                  { id: 'nw', cls: 'top-0 left-0 cursor-nwse-resize' },
                  { id: 'ne', cls: 'top-0 right-0 cursor-nesw-resize' },
                  { id: 'sw', cls: 'bottom-0 left-0 cursor-nesw-resize' },
                  { id: 'se', cls: 'bottom-0 right-0 cursor-nwse-resize' },
                ] as const
              ).map((corner) => (
                <button
                  key={corner.id}
                  type="button"
                  data-testid={`clipcut-canvas-video-handle-${corner.id}`}
                  aria-label={`Ubah ukuran video (${corner.id})`}
                  title="Tarik sudut untuk perbesar atau perkecil klip video"
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={handleVideoCornerPointerDown}
                  className={`pointer-events-auto absolute ${corner.cls} w-3.5 h-3.5 rounded-full bg-white/95 border-2 border-cyan-500 shadow-md opacity-75 hover:opacity-100 hover:scale-125 transition-transform`}
                />
              ))}
            </div>
          )}

          {/* Hidden VO audio track synced during Live mode */}
          {hasVoAudio && mode === 'live' && (
            <audio
              ref={voAudioRef}
              preload="auto"
              src={clipcutApi.videoStreamUrl(proyekKey, 'vo', { bust: playerBust })}
            />
          )}

          {/* Single-video Source / Preview / Final player */}
          {canRenderSingle && (
            <video
              ref={singleVideoRef}
              key={`${proyekKey}-${mode}-${mode === 'source' ? activeSourceVideoId : 'out'}-${playerBust}-${singleRetryNonce}-${singleBlobFallback ? 'blob' : 'stream'}`}
              poster={singlePosterUrl || undefined}
              playsInline
              controls={compact && mode !== 'source' && !suspended}
              preload="auto"
              onClick={(e) => {
                if (compact && (mode === 'preview' || mode === 'final')) {
                  e.stopPropagation();
                  if (onStageTap) {
                    const now = Date.now();
                    if (now - lastVideoTapTsRef.current <= 340) {
                      lastVideoTapTsRef.current = 0;
                      pausePlayback();
                      onStageTap();
                      return;
                    }
                    lastVideoTapTsRef.current = now;
                  }
                }
              }}
              onDoubleClick={(e) => {
                if (compact && onStageTap && (mode === 'preview' || mode === 'final')) {
                  e.preventDefault();
                  e.stopPropagation();
                  pausePlayback();
                  onStageTap();
                }
              }}
              onLoadStart={() => {
                setSingleLoading(true);
                setSingleErrorMsg(null);
              }}
              onLoadedMetadata={() => {
                setSingleLoading(false);
                const v = singleVideoRef.current;
                const p = pendingSingleSeekRef.current;
                if (!v || !p) return;
                pendingSingleSeekRef.current = null;
                try {
                  const maxD =
                    Number.isFinite(v.duration) && v.duration > 0.1
                      ? Math.max(0, v.duration - 0.05)
                      : p.time;
                  v.currentTime = Math.max(0, Math.min(p.time, maxD));
                  if (p.autoplay && !suspendedRef.current) void v.play().catch(() => {});
                  else v.pause();
                } catch {
                  // ignore
                }
              }}
              onLoadedData={() => setSingleLoading(false)}
              onCanPlay={() => setSingleLoading(false)}
              onError={() => {
                void handleSingleVideoError();
              }}
              onTimeUpdate={() => {
                const v = singleVideoRef.current;
                if (!v) return;
                if (suspendedRef.current) {
                  if (!v.paused) v.pause();
                  return;
                }
                const cur = v.currentTime;
                if (mode === 'source' && sourceBoundsRef.current) {
                  if (cur >= sourceBoundsRef.current.end) {
                    v.pause();
                  }
                  return;
                }
                const loopRange = loopRangeRef.current;
                if (loopRange && cur >= loopRange.end - 0.04) {
                  try {
                    v.currentTime = loopRange.start;
                    if (v.paused && !suspendedRef.current) void v.play().catch(() => {});
                  } catch {
                    // ignore
                  }
                  updateGlobalTime(loopRange.start, true);
                  return;
                }
                if (slotStopTimeRef.current !== null && cur >= slotStopTimeRef.current - 0.04) {
                  const stopT = slotStopTimeRef.current;
                  slotStopTimeRef.current = null;
                  v.pause();
                  try {
                    v.currentTime = Math.max(0, stopT);
                  } catch {
                    // ignore
                  }
                  updateGlobalTime(stopT, true);
                  return;
                }
                updateGlobalTime(cur);
                const pos = findSlotAtTime(slots, cur);
                if (pos && pos.slotIdx !== activeSlotIdxRef.current) {
                  activeSlotIdxRef.current = pos.slotIdx;
                  setActiveSlotIdx(pos.slotIdx);
                  onActiveSlotChange?.(pos.slotIdx);
                }
              }}
              onPlay={() => {
                if (suspendedRef.current) {
                  singleVideoRef.current?.pause();
                  return;
                }
                setPlayingSynced(true);
              }}
              onPause={() => setPlayingSynced(false)}
              className={`absolute inset-0 z-[1] w-full h-full ${videoFitClass}`}
              src={effectiveSingleSrc}
            />
          )}
          </div>

          {/* Subtle loading spinner while first video frame buffers */}
          {!activeErrorMsg &&
            ((canRenderSingle && singleLoading) || (canRenderLive && !liveVideoReady)) && (
              <div className="pointer-events-none absolute inset-0 z-[4] flex items-center justify-center bg-black/25">
                <div className="w-9 h-9 rounded-full bg-black/65 border border-white/20 flex items-center justify-center text-white shadow">
                  <Loader2 className="w-4 h-4 animate-spin" />
                </div>
              </div>
            )}

          {/* Explicit error + retry state if stream + blob fallback both failed */}
          {activeErrorMsg && (canRenderLive || canRenderSingle) && (
            <div
              data-live-stage-interactive="true"
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-0 z-[6] bg-slate-950/90 p-4 flex flex-col items-center justify-center text-center gap-2.5"
            >
              <AlertCircle className="w-6 h-6 text-amber-400" />
              <p className="text-[11px] text-zinc-200 leading-relaxed max-w-[200px]">
                {activeErrorMsg}
              </p>
              <button
                type="button"
                onClick={() => {
                  if (mode === 'live') {
                    setLiveErrorMsg(null);
                    liveFallbackTriedRef.current.clear();
                    bufferVideoIdsRef.current = [null, null];
                    bufferVideoUrlsRef.current = [null, null];
                    syncLiveBuffersToTime(globalTimeRef.current, false, true);
                  } else {
                    singleFallbackTriedRef.current = null;
                    setSingleErrorMsg(null);
                    setSingleBlobFallback(null);
                    setSingleRetryNonce((n) => n + 1);
                  }
                }}
                className="min-h-[32px] px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Muat Ulang</span>
              </button>
            </div>
          )}

          {/* Empty state */}
          {!canRenderLive && !canRenderSingle && (
            <div className="p-4 text-center text-xs text-slate-400 space-y-2 z-[2]">
              <div className="w-10 h-10 rounded-full bg-slate-900 border border-slate-800 mx-auto flex items-center justify-center">
                <Play className="w-4 h-4 text-slate-300 ml-0.5" />
              </div>
              <p className="text-[11px] leading-relaxed">
                {(rencana?.video_sumber?.length || 0) === 0
                  ? 'Tambahkan minimal 1 klip footage di bawah untuk menyusun & melihat preview.'
                  : 'Ketuk adegan di timeline untuk melihat preview klipnya.'}
              </p>
            </div>
          )}

          {/* Micro Flash Transition Overlay */}
          <div
            ref={transFlashRef}
            aria-hidden="true"
            style={{ opacity: 0 }}
            className="pointer-events-none absolute inset-0 z-[2] bg-white transition-none"
          />

          {/* Subtle Vignette */}
          {efekVignette && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-[2] shadow-[inset_0_0_55px_rgba(0,0,0,0.65)]"
            />
          )}

          {/* Swap Highlight Badge */}
          {swapHighlight && (
            <div
              data-testid="clipcut-swap-highlight-badge"
              className="pointer-events-none absolute top-11 left-1/2 -translate-x-1/2 z-[6] max-w-[88%] px-2.5 py-1 rounded-lg bg-cyan-400 text-slate-950 text-[10px] font-extrabold shadow-lg truncate animate-pulse"
            >
              Klip diganti: {swapHighlight.label}
            </div>
          )}

          {/* TikTok / Reels Safe Zone & Magnetic Center Snap Guides (shown while dragging/resizing) */}
          {(canvasGuides.active || videoDragging) && (
            <div className="pointer-events-none absolute inset-0 z-[5]">
              <div
                aria-hidden="true"
                className="absolute top-[12%] bottom-[18%] left-[8%] right-[16%] rounded-xl border border-dashed border-cyan-300/65 bg-cyan-400/[0.03]"
              >
                <span className="absolute top-1 left-1.5 text-[8px] font-bold uppercase tracking-wider text-cyan-200/80">
                  Zona Aman
                </span>
              </div>
              {canvasGuides.snapX && (
                <div
                  aria-hidden="true"
                  className="absolute inset-y-0 left-1/2 w-[1.5px] -translate-x-1/2 bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.8)]"
                />
              )}
              {canvasGuides.snapY && (
                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 top-1/2 h-[1.5px] -translate-y-1/2 bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.8)]"
                />
              )}
            </div>
          )}

          {/* LIVE OVERLAYS LAYER (Hook, Subtitle, CTA, Badge, Progress Bar, Watermark) */}
          {showLiveCssOverlays && (canRenderLive || canRenderSingle) && (
            <div className="pointer-events-none absolute inset-0 z-[3]">
              {/* Top Progress Bar */}
              {overlaySettings.progressBar && (
                <div className="absolute top-0 inset-x-0 h-[3px] bg-white/20">
                  <div
                    className="h-full bg-amber-400 transition-[width] duration-75"
                    style={{ width: `${overlayFrame.progressPct}%` }}
                  />
                </div>
              )}

              {/* Promo Badge */}
              {overlayFrame.promoBadgeText && (
                <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-rose-600/95 text-white text-[9px] font-extrabold tracking-wide uppercase shadow">
                  {overlayFrame.promoBadgeText}
                </div>
              )}

              {/* Watermark */}
              {overlayFrame.watermarkText && (
                <div
                  className={`absolute ${watermarkPosClass} text-[9.5px] font-bold text-white/60 drop-shadow`}
                >
                  {overlayFrame.watermarkText}
                </div>
              )}

              {/* Opening Hook (Free 2D XY drag + 4-corner scale + wheel scale) */}
              {overlayFrame.showHook && (
                <div
                  style={{
                    left: `${resolvedHookPos.x * 100}%`,
                    top: `${resolvedHookPos.y * 100}%`,
                    transform: `translate(-50%, -50%) scale(${resolvedHookPos.scale})`,
                  }}
                  className="absolute max-w-[88%] flex justify-center origin-center"
                >
                  <div
                    role={canDirectEditCanvas ? 'button' : undefined}
                    data-testid="clipcut-canvas-hook-overlay"
                    onClick={(e) => {
                      if (canDirectEditCanvas) e.stopPropagation();
                    }}
                    onTouchStart={(e) => {
                      if (canDirectEditCanvas) e.stopPropagation();
                    }}
                    onPointerDown={(e) => handleOverlayPointerDown(e, 'hook', 'move')}
                    onPointerMove={handleOverlayPointerMove}
                    onPointerUp={(e) => handleOverlayPointerUpOrCancel(e, false)}
                    onPointerCancel={(e) => handleOverlayPointerUpOrCancel(e, true)}
                    onWheel={(e) => handleOverlayWheel(e, 'hook')}
                    title={
                      canDirectEditCanvas
                        ? 'Geser bebas di canvas · Tarik sudut/scroll untuk ubah ukuran · Ketuk untuk edit teks'
                        : undefined
                    }
                    className={`relative px-2.5 py-1 rounded-lg text-center font-extrabold leading-tight shadow-md transition-shadow ${
                      canDirectEditCanvas
                        ? 'pointer-events-auto touch-none cursor-grab active:cursor-grabbing hover:ring-2 hover:ring-cyan-300/80'
                        : ''
                    } ${activeOverlayTarget === 'hook' ? 'ring-2 ring-cyan-400' : ''} ${
                      compact ? 'text-[10.5px]' : 'text-xs'
                    } ${
                      overlaySettings.hookGaya === 'outline'
                        ? 'bg-black/55 text-white border border-white/60'
                        : overlaySettings.hookWarna === 'merah'
                          ? 'bg-rose-600 text-white'
                          : 'bg-amber-400 text-slate-950'
                    }`}
                  >
                    {overlayFrame.hookText}
                    {canDirectEditCanvas && activeOverlayTarget === 'hook' && (
                      <>
                        {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                          <span
                            key={corner}
                            data-testid={`clipcut-canvas-hook-handle-${corner}`}
                            onPointerDown={(e) => handleOverlayPointerDown(e, 'hook', 'scale')}
                            onPointerMove={handleOverlayPointerMove}
                            onPointerUp={(e) => handleOverlayPointerUpOrCancel(e, false)}
                            onPointerCancel={(e) => handleOverlayPointerUpOrCancel(e, true)}
                            className={`absolute w-2.5 h-2.5 rounded-full bg-white border border-cyan-500 shadow ${
                              corner === 'nw'
                                ? '-top-1.5 -left-1.5 cursor-nwse-resize'
                                : corner === 'ne'
                                  ? '-top-1.5 -right-1.5 cursor-nesw-resize'
                                  : corner === 'sw'
                                    ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                                    : '-bottom-1.5 -right-1.5 cursor-nwse-resize'
                            }`}
                          />
                        ))}
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Live Subtitle (Free 2D XY drag + 4-corner scale + wheel scale) */}
              {overlayFrame.subtitleText && (
                <div
                  style={{
                    left: `${resolvedSubtitlePos.x * 100}%`,
                    top: `${resolvedSubtitlePos.y * 100}%`,
                    transform: `translate(-50%, -50%) scale(${resolvedSubtitlePos.scale})`,
                  }}
                  className="absolute max-w-[88%] flex justify-center origin-center"
                >
                  <div
                    role={canDirectEditCanvas ? 'button' : undefined}
                    data-testid="clipcut-canvas-subtitle-overlay"
                    onClick={(e) => {
                      if (canDirectEditCanvas) e.stopPropagation();
                    }}
                    onTouchStart={(e) => {
                      if (canDirectEditCanvas) e.stopPropagation();
                    }}
                    onPointerDown={(e) => handleOverlayPointerDown(e, 'subtitle', 'move')}
                    onPointerMove={handleOverlayPointerMove}
                    onPointerUp={(e) => handleOverlayPointerUpOrCancel(e, false)}
                    onPointerCancel={(e) => handleOverlayPointerUpOrCancel(e, true)}
                    onWheel={(e) => handleOverlayWheel(e, 'subtitle')}
                    title={
                      canDirectEditCanvas
                        ? 'Geser Subtitle bebas di canvas · Tarik sudut/scroll untuk ubah ukuran · Ketuk untuk edit'
                        : undefined
                    }
                    className={`relative px-2 py-1 rounded-md bg-black/70 text-white font-extrabold text-center leading-snug shadow transition-shadow ${
                      canDirectEditCanvas
                        ? 'pointer-events-auto touch-none cursor-grab active:cursor-grabbing hover:ring-2 hover:ring-cyan-300/80'
                        : ''
                    } ${activeOverlayTarget === 'subtitle' ? 'ring-2 ring-cyan-400' : ''} ${
                      compact ? 'text-[10px]' : 'text-[11.5px]'
                    }`}
                  >
                    {overlayFrame.subtitleText}
                    {canDirectEditCanvas && activeOverlayTarget === 'subtitle' && (
                      <>
                        {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                          <span
                            key={corner}
                            data-testid={`clipcut-canvas-subtitle-handle-${corner}`}
                            onPointerDown={(e) => handleOverlayPointerDown(e, 'subtitle', 'scale')}
                            onPointerMove={handleOverlayPointerMove}
                            onPointerUp={(e) => handleOverlayPointerUpOrCancel(e, false)}
                            onPointerCancel={(e) => handleOverlayPointerUpOrCancel(e, true)}
                            className={`absolute w-2.5 h-2.5 rounded-full bg-white border border-cyan-500 shadow ${
                              corner === 'nw'
                                ? '-top-1.5 -left-1.5 cursor-nwse-resize'
                                : corner === 'ne'
                                  ? '-top-1.5 -right-1.5 cursor-nesw-resize'
                                  : corner === 'sw'
                                    ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                                    : '-bottom-1.5 -right-1.5 cursor-nwse-resize'
                            }`}
                          />
                        ))}
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Closing CTA Card (Free 2D XY drag + 4-corner scale + wheel scale) */}
              {overlayFrame.showCta && (
                <div
                  style={{
                    left: `${resolvedCtaPos.x * 100}%`,
                    top: `${resolvedCtaPos.y * 100}%`,
                    transform: `translate(-50%, -50%) scale(${resolvedCtaPos.scale})`,
                  }}
                  className="absolute max-w-[88%] flex flex-col items-center gap-0.5 origin-center"
                >
                  <div
                    role={canDirectEditCanvas ? 'button' : undefined}
                    data-testid="clipcut-canvas-cta-overlay"
                    onClick={(e) => {
                      if (canDirectEditCanvas) e.stopPropagation();
                    }}
                    onTouchStart={(e) => {
                      if (canDirectEditCanvas) e.stopPropagation();
                    }}
                    onPointerDown={(e) => handleOverlayPointerDown(e, 'cta', 'move')}
                    onPointerMove={handleOverlayPointerMove}
                    onPointerUp={(e) => handleOverlayPointerUpOrCancel(e, false)}
                    onPointerCancel={(e) => handleOverlayPointerUpOrCancel(e, true)}
                    onWheel={(e) => handleOverlayWheel(e, 'cta')}
                    title={
                      canDirectEditCanvas
                        ? 'Geser kartu CTA bebas di canvas · Tarik sudut/scroll untuk ubah ukuran'
                        : undefined
                    }
                    className={`relative px-3 py-1 rounded-full font-extrabold shadow-lg text-center transition-shadow ${
                      canDirectEditCanvas
                        ? 'pointer-events-auto touch-none cursor-grab active:cursor-grabbing hover:ring-2 hover:ring-cyan-300/80'
                        : ''
                    } ${activeOverlayTarget === 'cta' ? 'ring-2 ring-cyan-400' : ''} ${
                      compact ? 'text-[10px]' : 'text-[11.5px]'
                    } ${
                      overlaySettings.ctaWarna === 'emerald_trust'
                        ? 'bg-emerald-500 text-white'
                        : overlaySettings.ctaWarna === 'gold_accent'
                          ? 'bg-amber-400 text-slate-950'
                          : overlaySettings.ctaWarna === 'dark_glass'
                            ? 'bg-slate-900/90 text-white border border-white/30'
                            : 'bg-gradient-to-r from-orange-500 to-amber-500 text-white'
                    }`}
                  >
                    {overlayFrame.ctaText}
                    {canDirectEditCanvas && activeOverlayTarget === 'cta' && (
                      <>
                        {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                          <span
                            key={corner}
                            data-testid={`clipcut-canvas-cta-handle-${corner}`}
                            onPointerDown={(e) => handleOverlayPointerDown(e, 'cta', 'scale')}
                            onPointerMove={handleOverlayPointerMove}
                            onPointerUp={(e) => handleOverlayPointerUpOrCancel(e, false)}
                            onPointerCancel={(e) => handleOverlayPointerUpOrCancel(e, true)}
                            className={`absolute w-2.5 h-2.5 rounded-full bg-white border border-cyan-500 shadow ${
                              corner === 'nw'
                                ? '-top-1.5 -left-1.5 cursor-nwse-resize'
                                : corner === 'ne'
                                  ? '-top-1.5 -right-1.5 cursor-nesw-resize'
                                  : corner === 'sw'
                                    ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                                    : '-bottom-1.5 -right-1.5 cursor-nwse-resize'
                            }`}
                          />
                        ))}
                      </>
                    )}
                  </div>
                  {overlayFrame.ctaAlasan && (
                    <div className="px-2 py-0.5 rounded bg-black/75 text-white/90 text-[8.5px] font-semibold">
                      {overlayFrame.ctaAlasan}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Top-Left / Top-Right HUD Controls inside Frame */}
          <div className="pointer-events-none absolute inset-x-0 top-0 p-2 bg-gradient-to-b from-black/75 via-black/30 to-transparent flex items-center justify-between gap-1.5 z-[5]">
            <div className="min-w-0 text-white">
              {displayedSlot && (
                <div className="text-[10px] font-extrabold truncate tabular-nums drop-shadow">
                  #{activeSlotIdx + 1} · {displayedSlot.segmen_nama || displayedSlot.peran_alur || 'Klip'}
                </div>
              )}
              <div ref={hudTimecodeRef} className="text-[9.5px] text-white/80 tabular-nums">
                {formatTimecode(currentTime)} / {formatTimecode(totalDuration)}
              </div>
            </div>

            <div className="pointer-events-auto flex items-center gap-1 shrink-0">
              {canManualZoom && (
                <button
                  type="button"
                  data-testid="clipcut-canvas-zoom-btn"
                  title={
                    hasDisplayedManualFraming
                      ? 'Ketuk untuk reset video ke 100% & Tengah'
                      : 'Zoom framing adegan (geser/scroll atau tarik sudut pada video)'
                  }
                  aria-label="Atur zoom & posisi framing video"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (hasDisplayedManualFraming) {
                      commitFramingNow(displayedSlotIdx, 1.0, 0.5, 0.5);
                    } else {
                      commitFramingNow(displayedSlotIdx, 1.35, 0.5, 0.5);
                    }
                  }}
                  className={`h-7 px-2 rounded-lg text-[10px] font-extrabold inline-flex items-center gap-1 border cursor-pointer tabular-nums ${
                    hasDisplayedManualFraming
                      ? 'bg-cyan-500/90 text-slate-950 border-cyan-300 shadow'
                      : 'bg-black/50 hover:bg-black/70 text-white border-white/15'
                  }`}
                >
                  <ZoomIn className="w-3 h-3 shrink-0" />
                  <span ref={zoomReadoutRef}>
                    {hasDisplayedManualFraming ? 'Reset 100% / Tengah' : ''}
                  </span>
                </button>
              )}

              {hasVoAudio && mode === 'live' && (
                <button
                  type="button"
                  aria-label={isMuted ? 'Nyalakan suara VO' : 'Bisukan suara VO'}
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsMuted((m) => !m);
                  }}
                  className="h-7 w-7 rounded-lg bg-black/50 hover:bg-black/70 text-white flex items-center justify-center border border-white/15 cursor-pointer"
                >
                  {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
              )}

              {onExpandVertical && (
                <button
                  type="button"
                  data-testid="clipcut-open-vertical-focus-btn"
                  title="Buka Editor Vertikal Layar Penuh"
                  aria-label="Buka Editor Vertikal"
                  onClick={(e) => {
                    e.stopPropagation();
                    pausePlayback();
                    onExpandVertical();
                  }}
                  className="h-7 px-2 rounded-lg bg-blue-600/90 hover:bg-blue-500 text-white text-[10px] font-extrabold inline-flex items-center gap-1 border border-white/20 cursor-pointer shadow"
                >
                  <Maximize2 className="w-3 h-3" />
                  <span>Edit Manual</span>
                </button>
              )}
            </div>
          </div>

          {/* Center Tap Play/Pause Indicator when paused in Live/Source/Vertical mode */}
          {!isPlaying &&
            (canRenderLive || (mode === 'source' && canRenderSingle) || (mode !== 'live' && !compact)) && (
            <button
              type="button"
              data-testid={!showScrubber ? 'clipcut-preview-play-slot-btn' : undefined}
              aria-label="Putar preview"
              onClick={(e) => {
                e.stopPropagation();
                startPlayback();
              }}
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[5] w-12 h-12 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-sm border border-white/25 text-white flex items-center justify-center shadow-lg transition-transform active:scale-95 cursor-pointer"
            >
              <Play className="w-5 h-5 fill-current ml-0.5" />
            </button>
          )}
      </div>
    );

    return (
      <div
        className={`flex flex-col items-center w-full ${!compact ? 'flex-1 min-h-0' : ''} ${className}`}
      >
        {/* 9:16 Stage Frame */}
        {compact ? (
          stageFrame
        ) : (
          <div className="flex-1 min-h-0 w-full [container-type:size] flex items-center justify-center">
            {stageFrame}
          </div>
        )}

        {/* Interactive Scrubber & Play/Pause Bar */}
        {showScrubber && (canRenderLive || canRenderSingle) && (
          <div
            data-live-stage-interactive="true"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[320px] mt-2 flex items-center gap-2 px-1"
          >
            <button
              type="button"
              data-testid="clipcut-preview-play-slot-btn"
              aria-label={isPlaying ? 'Jeda preview' : 'Putar preview'}
              onClick={() => (isPlaying ? pausePlayback() : startPlayback())}
              className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                compact
                  ? 'bg-slate-900 dark:bg-zinc-800 text-white hover:bg-slate-800'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              {isPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              )}
            </button>

            <input
              ref={scrubberInputRef}
              type="range"
              aria-label="Geser waktu preview"
              min={0}
              max={Math.max(0.5, totalDuration)}
              step={0.05}
              defaultValue={Math.min(currentTime, Math.max(0.5, totalDuration))}
              onChange={(e) => {
                seekToGlobalTime(Number(e.target.value), { autoplay: false });
              }}
              className="flex-1 h-1.5 accent-blue-500 cursor-pointer"
            />

            <span
              ref={scrubberTimecodeRef}
              className={`text-[10.5px] font-bold tabular-nums shrink-0 ${
                compact ? 'text-slate-600 dark:text-zinc-300' : 'text-zinc-300'
              }`}
            >
              {formatTimecode(currentTime)}
            </span>
          </div>
        )}
      </div>
    );
  }
);

ClipCutLivePreviewPlayer.displayName = 'ClipCutLivePreviewPlayer';
