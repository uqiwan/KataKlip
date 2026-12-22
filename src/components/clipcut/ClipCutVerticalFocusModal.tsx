/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsUpDown,
  Download,
  Film,
  GripVertical,
  Keyboard,
  Loader2,
  Lock,
  Magnet,
  Mic,
  Minus,
  MoreVertical,
  Pause,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  Repeat,
  RotateCcw,
  Save,
  Scissors,
  ShieldCheck,
  Sliders,
  SplitSquareHorizontal,
  Trash2,
  Type,
  Undo2,
  Unlock,
  X,
} from 'lucide-react';
import { clipcutApi } from '../../services/clipcutApi';
import { BlueprintSyncPanel } from './BlueprintSyncPanel';
import { QcCoveragePanel } from './QcCoveragePanel';
import {
  candidateAlignmentLabel,
  revealDiagnostikSatuBaris,
  summarizeQcCoverage,
} from './qcCoverageView';
import type {
  BlueprintSyncAudit,
  PanduanVisualPreflightReport,
} from '../../../shared/clipcutBlueprintSync';
import type {
  ColorLookPreset,
  CtaPosisi,
  CtaWarnaTema,
  FontGaya,
  HookPosisi,
  HookWarna,
  KandidatItem,
  ModeBingkai,
  MotionPresetId,
  PlatformTarget,
  Rencana,
  SlotRencana,
  SubtitlePosisi,
  TransisiGaya,
  ValidasiResult,
  VideoUnitSummary,
  WatermarkPosisi,
} from '../../types/clipcut';
import { formatConsistentScriptTitle } from '../../../shared/scriptNaming';
import {
  applyOptimisticTrim,
  clampTimelineHeightScale,
  computeMagneticTrimSnap,
  computeTimelineTrackMetrics,
  extractVoNarrationMarkers,
  formatTimecode,
  getSourceVideoDuration,
  getTimelineTotalDuration,
  isVideoMp4OrMovFile,
  nextTimelineHeightPresetScale,
  resolveTimelineSlotTapAction,
  TIMELINE_HEIGHT_STORAGE_KEY,
  type LiveOverlaySettings,
} from '../../utils/clipcutTimelineHelpers';
import { useVoWaveform } from '../../utils/voWaveformExtractor';
import {
  ClipCutLivePreviewPlayer,
  type ClipCutLivePreviewHandle,
  type LivePlayerMode,
  type OverlayCanvasTarget,
} from './ClipCutLivePreviewPlayer';
import {
  ClipCutVerticalAudioStyleDrawer,
  type AudioStyleEditorState,
} from './ClipCutVerticalAudioStyleDrawer';

const BASE_PX_PER_SEC = 56;
const MIN_CLIP_WIDTH_PX = 56;
const ADD_CLIP_TILE_SPACE_PX = 48;
const LONG_PRESS_MS = 370;
const SWIPE_DELETE_THRESHOLD_PX = 62;

const timelineViewportStore = new Map<string, { zoom: number; scrollLeft: number }>();

function rememberTimelineViewport(key: string, val: { zoom: number; scrollLeft: number }): void {
  if (!key) return;
  if (timelineViewportStore.size >= 25 && !timelineViewportStore.has(key)) {
    const oldest = timelineViewportStore.keys().next().value;
    if (oldest) timelineViewportStore.delete(oldest);
  }
  timelineViewportStore.delete(key);
  timelineViewportStore.set(key, val);
}

export interface DirectOverlayPatch {
  hookAktif?: boolean;
  hookText?: string;
  hookWarna?: HookWarna;
  hookPosisi?: HookPosisi;
  hookPosX?: number | null;
  hookPosY?: number | null;
  hookScale?: number | null;
  ctaAktif?: boolean;
  ctaText?: string;
  ctaWarna?: CtaWarnaTema;
  ctaPosisi?: CtaPosisi;
  ctaPosX?: number | null;
  ctaPosY?: number | null;
  ctaScale?: number | null;
  subAktif?: boolean;
  subPosisi?: SubtitlePosisi;
  subPosX?: number | null;
  subPosY?: number | null;
  subFontSize?: number;
  modeBingkai?: ModeBingkai;
  profilWarna?: ColorLookPreset;
  transisiGaya?: TransisiGaya;
  motionPreset?: MotionPresetId;
  efekVignette?: boolean;
  fontGaya?: FontGaya;
  watermarkText?: string;
  watermarkPosisi?: WatermarkPosisi;
  bgmAktif?: boolean;
  bgmVol?: number;
  bgmFile?: string | null;
  sfxAktif?: boolean;
  voMastering?: boolean;
}

interface ClipCutVerticalFocusModalProps {
  open: boolean;
  proyekKey: string;
  title: string;
  rencana: Rencana | null;
  skripTeks?: string;
  hasOutput: boolean;
  hasPreviewReady: boolean;
  hasVoAudio: boolean;
  playerMode: LivePlayerMode;
  onChangePlayerMode: (mode: LivePlayerMode) => void;
  previewStale: boolean;
  hasUnsavedChanges?: boolean;
  playerBust: number;
  editRevision: number;
  swapEvent?: { slotIdx: number; filename: string; nonce: number } | null;
  selectedSlotIdx: number | null;
  onSelectSlot: (idx: number | null) => void;
  modeBingkai: ModeBingkai;
  efekVignette: boolean;
  platformTarget: PlatformTarget;
  overlaySettings: LiveOverlaySettings;
  audioStyleState?: AudioStyleEditorState;
  bgmFiles?: string[];
  uploadingBgm?: boolean;
  onUploadBgmFiles?: (files: FileList) => void;
  onOpenSwapModal: (slot: SlotRencana) => void;
  onApplyInlineSwap?: (slot: SlotRencana, kandidat: KandidatItem) => void;
  onSaveSceneClassOverride?: (
    slot: SlotRencana,
    sceneClass: 'HOOK' | 'PRODUK_SOLUSI' | 'DETAIL' | 'CTA' | 'BUANG'
  ) => void;
  onTrimCommit: (
    slotIdx: number,
    sumberMulai: number,
    durasi: number,
    opts?: { boomerang?: boolean | null }
  ) => void;
  onSplitCommit: (slotIdx: number, localSplitSec?: number) => void;
  onReorderCommit: (fromIdx: number, toIdx: number) => void;
  onToggleLock: (slotIdx: number, nextLocked: boolean) => void;
  onSlotFramingCommit?: (slotIdx: number, zoom: number, panX: number, panY: number) => void;
  onSwipeDelete: (slotIdx: number) => void;
  onAddClipFile: (file: File) => void;
  uploadingClip?: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSaveDraft?: () => void;
  isSavingDraft?: boolean;
  validasi?: ValidasiResult | null;
  isAuditingQuality?: boolean;
  onRunQualityAudit?: () => void;
  onRenderFinal: () => void;
  isRendering?: boolean;
  onDownloadFinal?: () => void;
  downloadingPct?: number | null;
  projectVideos?: VideoUnitSummary[];
  selectedVideoId?: string;
  onSelectVideo?: (videoId: string) => void;
  onDirectOverlayPatch: (patch: DirectOverlayPatch, commitToServer?: boolean) => void;
  pendingUndoDelete: { slotLabel: string } | null;
  onUndoDelete: () => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onClose: () => void;
}

type GesturePhase =
  | 'idle'
  | 'pending'
  | 'longpress-ready'
  | 'reordering'
  | 'swipe-delete';

interface TrimDragState {
  slotIdx: number;
  edge: 'left' | 'right';
  pointerId: number;
  startX: number;
  clientX: number;
  clientY: number;
  baseRencana: Rencana;
  previewLabel: string;
  previewSumberMulai: number;
  previewDurasi: number;
  frameTime: number;
  snappedToSec: number | null;
  snapLabel: string | null;
}

export const ClipCutVerticalFocusModal: React.FC<ClipCutVerticalFocusModalProps> = ({
  open,
  proyekKey,
  title,
  rencana,
  skripTeks = '',
  hasOutput,
  hasPreviewReady,
  hasVoAudio,
  playerMode,
  onChangePlayerMode,
  previewStale,
  hasUnsavedChanges = false,
  playerBust,
  editRevision,
  swapEvent = null,
  selectedSlotIdx,
  onSelectSlot,
  modeBingkai,
  efekVignette,
  platformTarget,
  overlaySettings,
  audioStyleState,
  bgmFiles = [],
  uploadingBgm = false,
  onUploadBgmFiles,
  onOpenSwapModal,
  onApplyInlineSwap,
  onSaveSceneClassOverride,
  onTrimCommit,
  onSplitCommit,
  onReorderCommit,
  onToggleLock,
  onSlotFramingCommit,
  onSwipeDelete,
  onAddClipFile,
  uploadingClip = false,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSaveDraft,
  isSavingDraft = false,
  validasi = null,
  isAuditingQuality = false,
  onRunQualityAudit,
  onRenderFinal,
  isRendering = false,
  onDownloadFinal,
  downloadingPct = null,
  projectVideos,
  selectedVideoId,
  onSelectVideo,
  onDirectOverlayPatch,
  pendingUndoDelete,
  onUndoDelete,
  notify,
  onClose,
}) => {
  const previewRef = useRef<ClipCutLivePreviewHandle | null>(null);
  const trackScrollRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const addClipInputRef = useRef<HTMLInputElement | null>(null);
  const pinchStartRef = useRef<{ dist: number; scale: number } | null>(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [zoomScale, setZoomScale] = useState<number>(
    () => timelineViewportStore.get(proyekKey)?.zoom ?? 1
  );
  const [timelineHeightScale, setTimelineHeightScale] = useState<number>(() => {
    try {
      if (typeof window !== 'undefined') {
        const raw = window.localStorage.getItem(TIMELINE_HEIGHT_STORAGE_KEY);
        if (raw !== null) {
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) return clampTimelineHeightScale(parsed);
        }
      }
    } catch {
      // ignore storage errors
    }
    return 1;
  });
  const [isResizingTimeline, setIsResizingTimeline] = useState(false);
  const resizeDragRef = useRef<{
    pointerId: number;
    startY: number;
    startScale: number;
    moved: boolean;
  } | null>(null);
  const [trimPanelOpen, setTrimPanelOpen] = useState(false);
  const [loopingScene, setLoopingScene] = useState(false);
  const [directOverlayTarget, setDirectOverlayTarget] = useState<OverlayCanvasTarget | null>(null);
  const [audioStyleOpen, setAudioStyleOpen] = useState(false);
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false);
  const [headerMoreOpen, setHeaderMoreOpen] = useState(false);
  const [qcPanelOpen, setQcPanelOpen] = useState(false);

  // Floating context pill after long-press release in place
  const [contextPillIdx, setContextPillIdx] = useState<number | null>(null);
  const [lockedShakeIdx, setLockedShakeIdx] = useState<number | null>(null);

  // Active gesture visuals
  const [activeDragIdx, setActiveDragIdx] = useState<number | null>(null);
  const [gesturePhaseUI, setGesturePhaseUI] = useState<GesturePhase>('idle');
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [dropTargetIdx, setDropTargetIdx] = useState<number | null>(null);
  const [swipeOffsetY, setSwipeOffsetY] = useState(0);
  const [trimDrag, setTrimDrag] = useState<TrimDragState | null>(null);

  const pxPerSec = useMemo(() => Math.round(BASE_PX_PER_SEC * zoomScale), [zoomScale]);
  const trackMetrics = useMemo(
    () => computeTimelineTrackMetrics(timelineHeightScale),
    [timelineHeightScale]
  );

  const slots = useMemo(
    () => (trimDrag ? trimDrag.baseRencana.slot : rencana?.slot || []),
    [rencana?.slot, trimDrag]
  );

  const previewRencana = useMemo(
    () => (trimDrag ? trimDrag.baseRencana : rencana),
    [rencana, trimDrag]
  );

  const totalDuration = useMemo(() => getTimelineTotalDuration(previewRencana), [previewRencana]);

  const voMarkers = useMemo(
    () => extractVoNarrationMarkers(previewRencana, skripTeks),
    [previewRencana, skripTeks]
  );

  const voStreamUrl = useMemo(
    () => (hasVoAudio ? clipcutApi.videoStreamUrl(proyekKey, 'vo', { bust: playerBust }) : null),
    [hasVoAudio, playerBust, proyekKey]
  );
  const voWaveformPeaks = useVoWaveform(voStreamUrl, 120);

  // Compute proportional pixel widths & cumulative X offsets for track layout
  const cardLayouts = useMemo(() => {
    let x = 0;
    return slots.map((s) => {
      const w = Math.max(MIN_CLIP_WIDTH_PX, Math.round(Math.max(0.4, s.durasi) * pxPerSec));
      const layout = { left: x, width: w, center: x + w / 2 };
      x += w + 4; // 4px gap
      return layout;
    });
  }, [pxPerSec, slots]);

  const clipsTotalWidth = useMemo(() => {
    if (!cardLayouts.length) return 260;
    const last = cardLayouts[cardLayouts.length - 1];
    return Math.max(240, last.left + last.width);
  }, [cardLayouts]);

  const totalTrackWidth = useMemo(
    () => Math.max(300, clipsTotalWidth + ADD_CLIP_TILE_SPACE_PX),
    [clipsTotalWidth]
  );

  const [trackViewportWidth, setTrackViewportWidth] = useState<number>(360);
  const halfTrackPad = useMemo(
    () => Math.max(0, Math.floor(trackViewportWidth / 2)),
    [trackViewportWidth]
  );

  const timeToTrackPx = useCallback(
    (t: number): number => {
      if (!slots.length) return Math.max(0, t * pxPerSec);
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        const lay = cardLayouts[i];
        if (!lay) continue;
        if (t <= s.akhir || i === slots.length - 1) {
          const dur = Math.max(0.1, s.durasi);
          const frac = Math.max(0, Math.min(1, (t - s.mulai) / dur));
          return lay.left + frac * lay.width;
        }
      }
      return totalTrackWidth;
    },
    [cardLayouts, pxPerSec, slots, totalTrackWidth]
  );

  const trackPxToTime = useCallback(
    (px: number): number => {
      if (!slots.length) return Math.max(0, px / Math.max(1, pxPerSec));
      const clampedPx = Math.max(0, Math.min(totalTrackWidth, px));
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        const lay = cardLayouts[i];
        if (!lay) continue;
        if (clampedPx <= lay.left + lay.width || i === slots.length - 1) {
          const frac = Math.max(0, Math.min(1, (clampedPx - lay.left) / Math.max(1, lay.width)));
          return Math.max(0, Math.min(totalDuration, s.mulai + frac * s.durasi));
        }
      }
      return totalDuration;
    },
    [cardLayouts, pxPerSec, slots, totalDuration, totalTrackWidth]
  );

  const playheadBarRef = useRef<HTMLDivElement | null>(null);
  const latestGlobalTimeRef = useRef<number>(0);
  const timeToTrackPxRef = useRef(timeToTrackPx);
  timeToTrackPxRef.current = timeToTrackPx;
  const trackPxToTimeRef = useRef(trackPxToTime);
  trackPxToTimeRef.current = trackPxToTime;
  const totalTrackWidthRef = useRef(totalTrackWidth);
  totalTrackWidthRef.current = totalTrackWidth;
  const isProgrammaticScrollRef = useRef(false);
  const programmaticScrollTimerRef = useRef<number | null>(null);
  const lastScrollSeekTsRef = useRef(0);
  const isPlayingRef = useRef(false);
  const selectedSlotIdxRef = useRef<number | null>(selectedSlotIdx);
  selectedSlotIdxRef.current = selectedSlotIdx;
  const trimDragActiveRef = useRef(false);
  trimDragActiveRef.current = Boolean(trimDrag);

  const scrollTrackToPx = useCallback((px: number) => {
    const el = trackScrollRef.current;
    if (!el) return;
    isProgrammaticScrollRef.current = true;
    el.scrollLeft = Math.max(0, Math.min(totalTrackWidthRef.current, px));
    if (programmaticScrollTimerRef.current !== null) {
      window.clearTimeout(programmaticScrollTimerRef.current);
    }
    programmaticScrollTimerRef.current = window.setTimeout(() => {
      isProgrammaticScrollRef.current = false;
    }, 65);
  }, []);

  // Refs for gesture state machine (avoid stale closures inside pointer listeners)
  const gestureRef = useRef<{
    phase: GesturePhase;
    slotIdx: number;
    pointerId: number;
    startX: number;
    startY: number;
    longPressTimer: number | null;
    targetEl: HTMLElement | null;
  }>({
    phase: 'idle',
    slotIdx: -1,
    pointerId: -1,
    startX: 0,
    startY: 0,
    longPressTimer: null,
    targetEl: null,
  });

  const lastTapRef = useRef<{ slotIdx: number; time: number; x: number; y: number } | null>(null);
  const singleTapTimerRef = useRef<number | null>(null);
  const lastScrubTsRef = useRef<number>(0);

  const clearTimers = useCallback(() => {
    if (gestureRef.current.longPressTimer !== null) {
      window.clearTimeout(gestureRef.current.longPressTimer);
      gestureRef.current.longPressTimer = null;
    }
  }, []);

  useEffect(() => {
    if (!open) {
      previewRef.current?.pause();
      setContextPillIdx(null);
      setTrimDrag(null);
      setActiveDragIdx(null);
      setGesturePhaseUI('idle');
      setLoopingScene(false);
      setDirectOverlayTarget(null);
      setAudioStyleOpen(false);
      setShortcutHelpOpen(false);
      setHeaderMoreOpen(false);
      setQcPanelOpen(false);
      setTrimPanelOpen(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const el = trackScrollRef.current;
    if (!el) return;
    const updateWidth = () => {
      if (el.clientWidth > 0) setTrackViewportWidth(el.clientWidth);
    };
    updateWidth();
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => updateWidth());
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, [open]);

  // Restore saved zoom & center-aligned horizontal scroll position when switching video
  useEffect(() => {
    if (!open) return;
    const saved = timelineViewportStore.get(proyekKey);
    setZoomScale(saved?.zoom ?? 1);
    const raf = window.requestAnimationFrame(() => {
      if (trackScrollRef.current && saved?.scrollLeft !== undefined) {
        scrollTrackToPx(saved.scrollLeft);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, proyekKey, scrollTrackToPx]);

  useEffect(() => {
    if (!open) return;
    rememberTimelineViewport(proyekKey, {
      zoom: zoomScale,
      scrollLeft: trackScrollRef.current?.scrollLeft ?? timelineViewportStore.get(proyekKey)?.scrollLeft ?? 0,
    });
  }, [open, proyekKey, zoomScale]);

  useEffect(() => {
    if (selectedSlotIdx === null) {
      setTrimPanelOpen(false);
      setLoopingScene(false);
    }
  }, [selectedSlotIdx]);

  useEffect(() => {
    if (!open || !swapEvent) return;
    setLoopingScene(false);
  }, [open, swapEvent]);

  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(TIMELINE_HEIGHT_STORAGE_KEY, String(timelineHeightScale));
      }
    } catch {
      // ignore storage errors
    }
  }, [timelineHeightScale]);

  const pushedHistoryIdRef = useRef<string | null>(null);
  const closingFromPopstateRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const contextPillOpenRef = useRef(false);
  const directOverlayOpenRef = useRef(false);
  const audioStyleOpenRef = useRef(false);
  const shortcutHelpOpenRef = useRef(false);
  const headerMoreOpenRef = useRef(false);
  const qcPanelOpenRef = useRef(false);
  const backdropPointerStartedRef = useRef(false);
  const shortcutStateRef = useRef({
    selectedSlotIdx,
    slots,
    totalDuration,
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    onSwipeDelete,
    notify,
  });
  shortcutStateRef.current = {
    selectedSlotIdx,
    slots,
    totalDuration,
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    onSwipeDelete,
    notify,
  };

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    contextPillOpenRef.current = contextPillIdx !== null;
  }, [contextPillIdx]);

  useEffect(() => {
    directOverlayOpenRef.current = directOverlayTarget !== null;
  }, [directOverlayTarget]);

  useEffect(() => {
    audioStyleOpenRef.current = audioStyleOpen;
  }, [audioStyleOpen]);

  useEffect(() => {
    shortcutHelpOpenRef.current = shortcutHelpOpen;
  }, [shortcutHelpOpen]);

  useEffect(() => {
    headerMoreOpenRef.current = headerMoreOpen;
  }, [headerMoreOpen]);

  useEffect(() => {
    qcPanelOpenRef.current = qcPanelOpen;
  }, [qcPanelOpen]);

  // Close on Escape, handle Desktop Keyboard Shortcuts, and register Android hardware Back interceptor
  useEffect(() => {
    if (!open) return;
    const handleBack = (): boolean => {
      if (shortcutHelpOpenRef.current) {
        setShortcutHelpOpen(false);
        return true;
      }
      if (qcPanelOpenRef.current) {
        setQcPanelOpen(false);
        return true;
      }
      if (headerMoreOpenRef.current) {
        setHeaderMoreOpen(false);
        return true;
      }
      if (audioStyleOpenRef.current) {
        setAudioStyleOpen(false);
        return true;
      }
      if (directOverlayOpenRef.current) {
        setDirectOverlayTarget(null);
        return true;
      }
      if (contextPillOpenRef.current) {
        setContextPillIdx(null);
        return true;
      }
      previewRef.current?.pause();
      onCloseRef.current();
      return true;
    };

    if (typeof window !== 'undefined') {
      (window as any).__clipcutVerticalBackHandler = handleBack;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleBack();
        return;
      }

      const activeEl = document.activeElement as HTMLElement | null;
      const tag = activeEl?.tagName?.toUpperCase() || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || activeEl?.isContentEditable) {
        return;
      }

      const st = shortcutStateRef.current;
      const hasMod = e.ctrlKey || e.metaKey;

      if (hasMod && !e.altKey) {
        const low = e.key.toLowerCase();
        if (low === 'z' && e.shiftKey) {
          e.preventDefault();
          if (st.canRedo) st.onRedo();
          return;
        }
        if (low === 'z') {
          e.preventDefault();
          if (st.canUndo) st.onUndo();
          return;
        }
        if (low === 'y') {
          e.preventDefault();
          if (st.canRedo) st.onRedo();
          return;
        }
        return;
      }

      if (e.altKey) return;

      if (e.key === ' ') {
        e.preventDefault();
        setLoopingScene(false);
        previewRef.current?.togglePlay();
        return;
      }

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const step = e.shiftKey ? 0.5 : 0.1;
        const delta = e.key === 'ArrowLeft' ? -step : step;
        const maxDur = Math.max(0.2, st.totalDuration || 60);
        const nextSec = Math.max(0, Math.min(maxDur, Number((latestGlobalTimeRef.current + delta).toFixed(2))));
        setLoopingScene(false);
        previewRef.current?.seekToGlobalTime(nextSec, { autoplay: false });
        return;
      }

      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        setShortcutHelpOpen((v) => !v);
        return;
      }

      if (e.key.toLowerCase() === 's') {
        if (st.selectedSlotIdx !== null && st.slots[st.selectedSlotIdx]) {
          e.preventDefault();
          splitFnRef.current?.();
        }
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (st.selectedSlotIdx !== null && st.slots[st.selectedSlotIdx]) {
          e.preventDefault();
          const slot = st.slots[st.selectedSlotIdx];
          if (slot.terkunci) {
            st.notify('Buka kunci adegan terlebih dahulu untuk menghapus.', 'info');
          } else if (st.slots.length <= 1) {
            st.notify('Minimal 1 adegan harus tersisa.', 'info');
          } else {
            st.onSwipeDelete(st.selectedSlotIdx);
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      if (typeof window !== 'undefined' && (window as any).__clipcutVerticalBackHandler === handleBack) {
        delete (window as any).__clipcutVerticalBackHandler;
      }
      window.removeEventListener('keydown', onKeyDown);
      clearTimers();
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
    };
  }, [clearTimers, open]);

  // Support Android/browser Back gesture strictly once per open/close lifecycle
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    closingFromPopstateRef.current = false;
    const modalToken = `cvf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    try {
      const prevState =
        window.history.state && typeof window.history.state === 'object'
          ? window.history.state
          : {};
      window.history.pushState({ ...prevState, clipcutVerticalFocusId: modalToken }, '');
      pushedHistoryIdRef.current = modalToken;
    } catch {
      pushedHistoryIdRef.current = null;
    }

    const handlePopState = (e: PopStateEvent) => {
      const activeToken = pushedHistoryIdRef.current;
      if (!activeToken) return;
      const stateToken =
        e.state && typeof e.state === 'object' ? (e.state as any).clipcutVerticalFocusId : null;
      if (stateToken === activeToken) return;
      pushedHistoryIdRef.current = null;
      closingFromPopstateRef.current = true;
      previewRef.current?.pause();
      onCloseRef.current();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      const tokenToPop = pushedHistoryIdRef.current;
      pushedHistoryIdRef.current = null;
      if (tokenToPop && !closingFromPopstateRef.current) {
        try {
          const curState = window.history.state;
          if (
            curState &&
            typeof curState === 'object' &&
            (curState as any).clipcutVerticalFocusId === tokenToPop
          ) {
            window.history.back();
          }
        } catch {
          // ignore
        }
      }
      closingFromPopstateRef.current = false;
    };
  }, [open]);

  // Lock background document scroll while fullscreen editor is open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Auto-seek preview when newly opened on selected slot
  useEffect(() => {
    if (!open || !slots.length) return;
    const targetIdx = selectedSlotIdx !== null ? Math.min(selectedSlotIdx, slots.length - 1) : 0;
    const s = slots[targetIdx];
    if (s) {
      const t = Number(s.mulai) || 0;
      setCurrentTime(t);
      window.setTimeout(() => {
        previewRef.current?.seekToGlobalTime(t, { autoplay: false });
        scrollTrackToPx(timeToTrackPxRef.current(t));
      }, 60);
    }
  }, [open, scrollTrackToPx]);

  const computeDropTarget = useCallback(
    (fromIdx: number, deltaX: number): number => {
      const fromLayout = cardLayouts[fromIdx];
      if (!fromLayout) return fromIdx;
      const draggedCenter = fromLayout.center + deltaX;
      let bestIdx = fromIdx;
      let bestDist = Infinity;
      for (let i = 0; i < cardLayouts.length; i++) {
        const dist = Math.abs(draggedCenter - cardLayouts[i].center);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      return bestIdx;
    },
    [cardLayouts]
  );

  const resetGestureState = useCallback(() => {
    clearTimers();
    gestureRef.current = {
      phase: 'idle',
      slotIdx: -1,
      pointerId: -1,
      startX: 0,
      startY: 0,
      longPressTimer: null,
      targetEl: null,
    };
    setActiveDragIdx(null);
    setGesturePhaseUI('idle');
    setDragOffsetX(0);
    setDropTargetIdx(null);
    setSwipeOffsetY(0);
  }, [clearTimers]);

  const handleCardPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    idx: number
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    setContextPillIdx(null);
    clearTimers();

    const targetEl = e.currentTarget;
    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;

    gestureRef.current = {
      phase: 'pending',
      slotIdx: idx,
      pointerId,
      startX,
      startY,
      longPressTimer: null,
      targetEl,
    };

    gestureRef.current.longPressTimer = window.setTimeout(() => {
      if (gestureRef.current.phase !== 'pending' || gestureRef.current.pointerId !== pointerId) {
        return;
      }
      gestureRef.current.phase = 'longpress-ready';
      setActiveDragIdx(idx);
      setGesturePhaseUI('longpress-ready');
      setDropTargetIdx(idx);
      setDragOffsetX(0);

      try {
        targetEl.setPointerCapture(pointerId);
      } catch {
        // ignore if pointer already lifted
      }
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(25);
      }
    }, LONG_PRESS_MS);
  };

  const handleCardPointerMove = (
    e: React.PointerEvent<HTMLDivElement>,
    idx: number,
    slot: SlotRencana
  ) => {
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId || g.slotIdx !== idx || g.phase === 'idle') return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (g.phase === 'pending') {
      if (absY > 18 && absY > absX * 1.35) {
        clearTimers();
        g.phase = 'swipe-delete';
        setActiveDragIdx(idx);
        setGesturePhaseUI('swipe-delete');
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        const clampedY = slot.terkunci
          ? Math.max(-18, Math.min(18, dy * 0.35))
          : Math.max(-96, Math.min(96, dy));
        setSwipeOffsetY(clampedY);
        return;
      }

      if (absX > 12) {
        clearTimers();
        g.phase = 'idle';
      }
      return;
    }

    if (g.phase === 'swipe-delete') {
      const clampedY = slot.terkunci
        ? Math.max(-18, Math.min(18, dy * 0.35))
        : Math.max(-96, Math.min(96, dy));
      setSwipeOffsetY(clampedY);
      return;
    }

    if (g.phase === 'longpress-ready' || g.phase === 'reordering') {
      if (absX > 10 || g.phase === 'reordering') {
        g.phase = 'reordering';
        setGesturePhaseUI('reordering');
        setDragOffsetX(dx);
        setDropTargetIdx(computeDropTarget(idx, dx));
      }
    }
  };

  const handleCardPointerUpOrCancel = (
    e: React.PointerEvent<HTMLDivElement>,
    idx: number,
    slot: SlotRencana,
    isCancel = false
  ) => {
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId || g.slotIdx !== idx) return;
    clearTimers();

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    const phase = g.phase;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    const movedLessThanTap = Math.hypot(dx, dy) < 12;

    if (isCancel) {
      resetGestureState();
      return;
    }

    if (phase === 'swipe-delete') {
      if (slot.terkunci) {
        setLockedShakeIdx(idx);
        window.setTimeout(() => setLockedShakeIdx((cur) => (cur === idx ? null : cur)), 550);
        notify('Buka kunci adegan terlebih dahulu untuk menghapus.', 'info');
      } else if (Math.abs(dy) >= SWIPE_DELETE_THRESHOLD_PX) {
        if (slots.length <= 1) {
          notify('Minimal 1 adegan harus tersisa di timeline.', 'info');
        } else {
          onSwipeDelete(idx);
        }
      }
      resetGestureState();
      return;
    }

    if (phase === 'reordering') {
      const target = computeDropTarget(idx, dx);
      resetGestureState();
      if (target !== idx) {
        onReorderCommit(idx, target);
      }
      return;
    }

    if (phase === 'longpress-ready') {
      resetGestureState();
      onSelectSlot(idx);
      setContextPillIdx(idx);
      return;
    }

    if (phase === 'pending' && movedLessThanTap) {
      resetGestureState();
      const now = Date.now();
      const prevTap = lastTapRef.current;
      const isDoubleTap =
        prevTap !== null &&
        prevTap.slotIdx === idx &&
        now - prevTap.time < 280 &&
        Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y) < 28;

      if (isDoubleTap) {
        lastTapRef.current = null;
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        onSelectSlot(idx);
        setLoopingScene(false);
        previewRef.current?.pause();
        onOpenSwapModal(slot);
      } else {
        const wasPlaying = isPlayingRef.current;
        if (wasPlaying) {
          // Pause immediately on single tap while playing so playhead freezes accurately without jumping back.
          setLoopingScene(false);
          previewRef.current?.pause();
        }
        lastTapRef.current = { slotIdx: idx, time: now, x: e.clientX, y: e.clientY };
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
        }
        singleTapTimerRef.current = window.setTimeout(() => {
          singleTapTimerRef.current = null;
          if (wasPlaying) {
            onSelectSlot(idx);
            return;
          }
          const slotStart = Number(slot.mulai) || 0;
          const slotEnd =
            Number(slot.akhir) || slotStart + Math.max(0.25, Number(slot.durasi) || 0);
          const tapDecision = resolveTimelineSlotTapAction({
            isPlaying: false,
            tappedSlotIdx: idx,
            selectedSlotIdx: selectedSlotIdxRef.current,
            currentTime: latestGlobalTimeRef.current,
            slotStart,
            slotEnd,
          });
          onSelectSlot(tapDecision.selectSlotIdx);
          setLoopingScene(false);
          if (tapDecision.action === 'resume') {
            previewRef.current?.play();
          } else if (tapDecision.action === 'seek-and-play') {
            previewRef.current?.seekSlot(idx, {
              autoplay: true,
              stopAtSlotEnd: false,
            });
          }
        }, 180);
      }
      return;
    }

    resetGestureState();
  };

  // Edge Trim Handle Pointer Handlers (with Magnetic Snapping + ~60px Finger-Free Magnifier HUD)
  const handleTrimPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    idx: number,
    edge: 'left' | 'right'
  ) => {
    e.stopPropagation();
    if (!rencana) return;
    setContextPillIdx(null);
    setLoopingScene(false);
    previewRef.current?.pause();
    const s = rencana.slot[idx];
    if (!s) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    const frameTime =
      edge === 'left' ? s.sumber_mulai : s.sumber_mulai + Math.max(0.1, s.durasi - 0.15);

    setTrimDrag({
      slotIdx: idx,
      edge,
      pointerId: e.pointerId,
      startX: e.clientX,
      clientX: e.clientX,
      clientY: e.clientY,
      baseRencana: rencana,
      previewLabel: `${s.durasi.toFixed(1)} dtk · Mulai ${s.sumber_mulai.toFixed(1)} dtk`,
      previewSumberMulai: s.sumber_mulai,
      previewDurasi: s.durasi,
      frameTime,
      snappedToSec: null,
      snapLabel: null,
    });
  };

  const handleTrimPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!trimDrag || e.pointerId !== trimDrag.pointerId || !rencana) return;
    e.stopPropagation();

    const dx = e.clientX - trimDrag.startX;
    const rawDeltaSec = dx / pxPerSec;
    const snap = computeMagneticTrimSnap({
      rencana,
      slotIdx: trimDrag.slotIdx,
      edge: trimDrag.edge,
      rawDeltaSec,
      pxPerSec,
      markers: voMarkers,
      snapPx: 10,
    });

    const { nextRencana, sumberMulai, durasi } = applyOptimisticTrim(
      rencana,
      trimDrag.slotIdx,
      trimDrag.edge,
      snap.deltaSec
    );

    const editedSlot = nextRencana.slot[trimDrag.slotIdx];
    const frameTime = editedSlot
      ? trimDrag.edge === 'left'
        ? editedSlot.sumber_mulai
        : editedSlot.sumber_mulai + Math.max(0.1, editedSlot.durasi - 0.15)
      : trimDrag.frameTime;

    const label = `${durasi.toFixed(1)} dtk · Mulai ${sumberMulai.toFixed(1)} dtk`;

    setTrimDrag((cur) =>
      cur
        ? {
            ...cur,
            clientX: e.clientX,
            clientY: e.clientY,
            baseRencana: nextRencana,
            previewLabel: label,
            previewSumberMulai: sumberMulai,
            previewDurasi: durasi,
            frameTime,
            snappedToSec: snap.snappedToSec,
            snapLabel: snap.snapLabel,
          }
        : null
    );

    const now = performance.now();
    if (now - lastScrubTsRef.current >= 85 && editedSlot) {
      lastScrubTsRef.current = now;
      previewRef.current?.scrubSourceFrame(editedSlot.video_id, frameTime);
    }
  };

  const handleTrimPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!trimDrag || e.pointerId !== trimDrag.pointerId) return;
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    const { slotIdx, previewSumberMulai, previewDurasi } = trimDrag;
    setTrimDrag(null);
    onTrimCommit(slotIdx, previewSumberMulai, previewDurasi);
  };

  const handleRulerSeek = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = Math.max(0, Math.min(totalTrackWidth, e.clientX - rect.left));
    for (let i = 0; i < slots.length; i++) {
      const lay = cardLayouts[i];
      const s = slots[i];
      if (!lay || !s) continue;
      if (clickX <= lay.left + lay.width || i === slots.length - 1) {
        const frac = Math.max(0, Math.min(1, (clickX - lay.left) / Math.max(1, lay.width)));
        const t = s.mulai + frac * s.durasi;
        setLoopingScene(false);
        previewRef.current?.seekToGlobalTime(t, { autoplay: false });
        scrollTrackToPx(clickX);
        onSelectSlot(i);
        break;
      }
    }
  };

  const handleMicroNudge = (field: 'start' | 'durasi', delta: number) => {
    if (selectedSlotIdx === null || !rencana) return;
    const s = rencana.slot[selectedSlotIdx];
    if (!s) return;
    const edge = field === 'start' ? 'left' : 'right';
    const { sumberMulai, durasi } = applyOptimisticTrim(rencana, selectedSlotIdx, edge, delta);
    const frameTime = edge === 'left' ? sumberMulai : sumberMulai + Math.max(0.1, durasi - 0.15);
    previewRef.current?.scrubSourceFrame(s.video_id, frameTime);
    onTrimCommit(selectedSlotIdx, sumberMulai, durasi);
    if (loopingScene) {
      window.setTimeout(() => {
        previewRef.current?.seekSlot(selectedSlotIdx, { autoplay: true, loopSlot: true });
      }, 60);
    }
  };

  const handleToggleLoopScene = () => {
    if (selectedSlotIdx === null) return;
    if (loopingScene) {
      setLoopingScene(false);
      previewRef.current?.pause();
    } else {
      setLoopingScene(true);
      previewRef.current?.seekSlot(selectedSlotIdx, { autoplay: true, loopSlot: true });
    }
  };

  const handleTrimToPlayhead = (side: 'left' | 'right') => {
    if (selectedSlotIdx === null || !rencana) return;
    const slot = rencana.slot[selectedSlotIdx];
    if (!slot) return;
    const nowTime = latestGlobalTimeRef.current || currentTime;
    if (nowTime <= slot.mulai + 0.15 || nowTime >= slot.akhir - 0.15) {
      notify('Geser playhead putih ke bagian dalam adegan terlebih dahulu.', 'info');
      return;
    }
    setLoopingScene(false);
    previewRef.current?.pause();

    if (side === 'left') {
      const cutDur = Number((nowTime - slot.mulai).toFixed(3));
      const newDur = Number((slot.durasi - cutDur).toFixed(3));
      if (newDur < 0.6) {
        notify('Sisa durasi minimal adegan adalah 0.6 detik.', 'info');
        return;
      }
      const slowmo = Math.max(1, Number(slot.faktor_slowmo) || 1);
      const durVid = getSourceVideoDuration(rencana, slot.video_id);
      const maxStart = durVid < 990 ? Math.max(0, durVid - 0.35) : 9999;
      const newStart = Number(
        Math.max(0, Math.min(maxStart, slot.sumber_mulai + cutDur / slowmo)).toFixed(3)
      );
      previewRef.current?.scrubSourceFrame(slot.video_id, newStart);
      onTrimCommit(selectedSlotIdx, newStart, newDur);
      return;
    }

    const newDur = Number((nowTime - slot.mulai).toFixed(3));
    if (newDur < 0.6) {
      notify('Durasi minimal adegan adalah 0.6 detik.', 'info');
      return;
    }
    previewRef.current?.scrubSourceFrame(
      slot.video_id,
      slot.sumber_mulai + Math.max(0.1, newDur - 0.15)
    );
    onTrimCommit(selectedSlotIdx, slot.sumber_mulai, newDur);
  };

  const handleToggleBoomerang = () => {
    if (selectedSlotIdx === null || !rencana) return;
    const slot = rencana.slot[selectedSlotIdx];
    if (!slot) return;
    const nextBoomerang = !Boolean(slot.boomerang);
    setLoopingScene(false);
    onTrimCommit(selectedSlotIdx, slot.sumber_mulai, slot.durasi, {
      boomerang: nextBoomerang,
    });
    notify(
      nextBoomerang
        ? 'Boomerang aktif: klip diputar maju-mundur mulus mengikuti panjang adegan.'
        : 'Efek Boomerang dimatikan.',
      'info'
    );
  };

  const handleSplitAtPlayhead = (explicitIdx?: number) => {
    const nowTime = latestGlobalTimeRef.current || currentTime;
    const autoIdx = slots.findIndex(
      (s) => s.durasi >= 0.8 && nowTime >= s.mulai + 0.35 && nowTime <= s.akhir - 0.35
    );
    const targetIdx =
      typeof explicitIdx === 'number'
        ? explicitIdx
        : selectedSlotIdx !== null && slots[selectedSlotIdx]
          ? selectedSlotIdx
          : autoIdx >= 0
            ? autoIdx
            : -1;
    if (targetIdx < 0 || !slots[targetIdx]) return;
    const slot = slots[targetIdx];
    if (slot.durasi < 0.8) {
      notify('Adegan terlalu pendek untuk dipisah (min. 0.8 detik).', 'info');
      return;
    }
    const insideSlot = nowTime >= slot.mulai + 0.35 && nowTime <= slot.akhir - 0.35;
    const localSplitSec = insideSlot ? nowTime - slot.mulai : slot.durasi * 0.5;
    setLoopingScene(false);
    previewRef.current?.pause();
    onSplitCommit(targetIdx, Number(localSplitSec.toFixed(2)));
  };

  const splitFnRef = useRef<(() => void) | null>(null);
  splitFnRef.current = () => handleSplitAtPlayhead();

  // Pinch-to-Zoom on Timeline Track
  const handleTrackTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      pinchStartRef.current = { dist: Math.max(10, dist), scale: zoomScale };
    }
  };

  const handleTrackTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartRef.current) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const nextScale = Math.max(
        0.5,
        Math.min(2.5, Number((pinchStartRef.current.scale * (dist / pinchStartRef.current.dist)).toFixed(2)))
      );
      setZoomScale(nextScale);
    }
  };

  const handleTrackTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchStartRef.current = null;
    }
  };

  if (!open) return null;

  const hasSelection = selectedSlotIdx !== null && Boolean(slots[selectedSlotIdx]);
  const safeSelectedIdx = hasSelection
    ? Math.min(selectedSlotIdx as number, Math.max(0, slots.length - 1))
    : 0;
  const selectedSlot = hasSelection ? slots[safeSelectedIdx] : null;
  const contextSlot =
    contextPillIdx !== null && slots[contextPillIdx] ? slots[contextPillIdx] : null;
  const lockTimelineScroll =
    gesturePhaseUI === 'reordering' ||
    gesturePhaseUI === 'longpress-ready' ||
    gesturePhaseUI === 'swipe-delete' ||
    Boolean(trimDrag);
  const needsRender = hasUnsavedChanges || previewStale;
  const trimPreviewSlot = trimDrag ? trimDrag.baseRencana.slot[trimDrag.slotIdx] : null;

  const slotScore =
    typeof selectedSlot?.verifier_score === 'number' && Number.isFinite(selectedSlot.verifier_score)
      ? selectedSlot.verifier_score
      : selectedSlot?.skor_bukti_klaim;
  const hasSlotScore = typeof slotScore === 'number' && Number.isFinite(slotScore);
  const slotSeverity: 'red' | 'yellow' | 'green' =
    selectedSlot?.footage_kurang ||
    selectedSlot?.verifier_verdict === 'SALAH' ||
    selectedSlot?.scene_class === 'BUANG' ||
    (hasSlotScore && slotScore! < 55)
      ? 'red'
      : selectedSlot?.verifier_verdict === 'RAGU' ||
          selectedSlot?.unmatched_visual_gap ||
          (hasSlotScore && slotScore! < 75)
        ? 'yellow'
        : 'green';
  const missingHints = Array.isArray(rencana?.ringkasan?.missing_clip_hints)
    ? (rencana!.ringkasan!.missing_clip_hints as string[]).filter(Boolean)
    : [];
  const dualVal = validasi?.dual_footage_validation;
  const dualNeedsAction = Boolean(
    dualVal?.wajib_dua_kategori &&
      (dualVal.status === 'butuh_penyesuaian' || dualVal.status === 'peringatan')
  );
  const postQc = validasi?.post_render_qc;
  const fourAnchors = validasi?.four_anchors_audit;
  const dim = validasi?.qc_audit?.dimensi;
  const editingTelemetry = rencana?.ringkasan?.editing_telemetry as
    | { editorial_shot_count?: number; held_sentence_count?: number }
    | undefined;
  const blueprintSyncAudit = rencana?.ringkasan?.blueprint_sync_audit as
    | BlueprintSyncAudit
    | undefined;
  const panduanVisualPreflight = rencana?.ringkasan?.panduan_visual_preflight as
    | PanduanVisualPreflightReport
    | undefined;
  const qcCoverage = summarizeQcCoverage(rencana?.ringkasan?.qc_coverage_pra_render);
  const revealDiagnostik = revealDiagnostikSatuBaris(
    rencana?.slot,
    rencana?.video_sumber
  );
  const qcCoverageNeedsAction = Boolean(
    qcCoverage &&
      (qcCoverage.status === 'perlu_swap' || qcCoverage.status === 'perlu_footage')
  );
  const hasSlotAlignment = Boolean(
    rencana?.slot?.some((s) => s.skor_keselarasan || s.syarat_keras)
  );
  const isWeakSlot = slotSeverity !== 'green';
  const missingSlotIndices = useMemo(
    () =>
      (rencana?.slot || [])
        .map((sl, idx) =>
          sl.footage_kurang || sl.unmatched_visual_gap || sl.anchor_status === 'perlu_perbaikan'
            ? idx
            : -1
        )
        .filter((idx) => idx >= 0),
    [rencana?.slot]
  );
  const problemSlotIndices = useMemo(() => {
    const scored = (rencana?.slot || [])
      .map((sl, idx) => {
        const sc =
          typeof sl.verifier_score === 'number' && Number.isFinite(sl.verifier_score)
            ? sl.verifier_score
            : sl.skor_bukti_klaim;
        const sev =
          sl.footage_kurang || sl.verifier_verdict === 'SALAH' || sl.scene_class === 'BUANG' || (typeof sc === 'number' && sc < 55)
            ? 0
            : sl.verifier_verdict === 'RAGU' || sl.unmatched_visual_gap || (typeof sc === 'number' && sc < 75)
              ? 1
              : 2;
        return { idx, sev, sc: typeof sc === 'number' ? sc : 100 };
      })
      .filter((item) => item.sev < 2)
      .sort((a, b) => a.sev - b.sev || a.sc - b.sc || a.idx - b.idx);
    return scored.map((item) => item.idx);
  }, [rencana?.slot]);
  const hasSceneInfo = Boolean(hasSlotScore || missingHints.length > 0 || dualNeedsAction || selectedSlot);
  const hasQcDiagnostics = Boolean(
    dim || postQc || dualVal?.wajib_dua_kategori || fourAnchors || blueprintSyncAudit || panduanVisualPreflight || missingSlotIndices.length > 0 || qcCoverage || hasSlotAlignment
  );
  const infoText =
    selectedSlot?.verifier_reason ||
    selectedSlot?.missing_reason ||
    (selectedSlot?.unmatched_visual_gap && selectedSlot?.gap_hint) ||
    (dualNeedsAction && dualVal?.pesan?.[0]) ||
    selectedSlot?.catatan_bukti ||
    missingHints[0] ||
    'Adegan selaras dengan narasi.';
  const holdTag = selectedSlot?.hold_with_prev
    ? 'Tahan Visual'
    : selectedSlot?.anchor_type && selectedSlot.anchor_type !== 'PENDUKUNG'
      ? ({
          HOOK: 'Anchor: Hook',
          SOLUSI_PRODUK: 'Anchor: Solusi',
          DETAIL_PRODUK: 'Anchor: Detail',
          CTA: 'Anchor: CTA',
        }[selectedSlot.anchor_type] || null)
      : selectedSlot?.affiliate_pillar
        ? ({
            hook: 'Hook',
            solusi_produk: 'Solusi',
            penjelasan_produk: 'Detail',
            penutup: 'Penutup',
          }[selectedSlot.affiliate_pillar] || null)
        : null;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      data-testid="clipcut-vertical-focus-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Editor Manual Video"
      className="fixed inset-0 z-[120] h-[100dvh] w-full bg-[#090C14] text-white flex flex-col overflow-hidden overscroll-contain select-none"
    >
      {/* Hidden File Input for "Tambah Klip" */}
      <input
        ref={addClipInputRef}
        type="file"
        accept=".mp4,.mov,video/mp4,video/quicktime"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            if (!isVideoMp4OrMovFile(f)) {
              notify('Hanya file video .mp4 atau .mov yang didukung.', 'error');
            } else {
              onAddClipFile(f);
            }
          }
          e.target.value = '';
        }}
      />

      {/* 1. COMPACT & CLEAN TOP HEADER */}
      <header className="relative z-30 shrink-0 pt-[env(safe-area-inset-top)] px-2 sm:px-3 min-h-[calc(46px+env(safe-area-inset-top))] py-1 border-b border-white/10 bg-[#0D1322]/96 backdrop-blur-md flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-1.5">
          <button
            type="button"
            data-testid="clipcut-vertical-back-btn"
            aria-label="Kembali ke Hasil & Render"
            title="Kembali ke Hasil & Render"
            onClick={() => {
              setHeaderMoreOpen(false);
              previewRef.current?.pause();
              onClose();
            }}
            className="h-9 w-9 rounded-xl bg-white/5 hover:bg-white/15 text-white flex items-center justify-center cursor-pointer border border-white/10 shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          {projectVideos && projectVideos.length > 1 && selectedVideoId && onSelectVideo ? (() => {
            const curIdx = projectVideos.findIndex((pv) => pv.id === selectedVideoId);
            const prevVid = curIdx > 0 ? projectVideos[curIdx - 1] : null;
            const nextVid = curIdx >= 0 && curIdx < projectVideos.length - 1 ? projectVideos[curIdx + 1] : null;
            return (
              <div className="inline-flex items-center gap-0.5 bg-white/5 border border-white/10 rounded-xl p-0.5 min-w-0 max-w-[165px] sm:max-w-[240px]">
                <button
                  type="button"
                  aria-label="Video sebelumnya"
                  disabled={!prevVid}
                  onClick={() => prevVid && onSelectVideo(prevVid.id)}
                  className="h-7 w-6 rounded-lg flex items-center justify-center text-zinc-200 hover:bg-white/10 disabled:opacity-30 cursor-pointer shrink-0"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <select
                  aria-label="Pilih video"
                  value={selectedVideoId}
                  onChange={(e) => onSelectVideo(e.target.value)}
                  className="h-7 min-w-0 flex-1 bg-transparent text-[11px] font-bold text-zinc-100 truncate cursor-pointer focus:outline-none px-0.5"
                >
                  {projectVideos.map((pv, i) => (
                    <option key={pv.id} value={pv.id} className="bg-[#0E1320] text-white">
                      {i + 1}/{projectVideos.length} ·{' '}
                      {formatConsistentScriptTitle({
                        order: pv.order || i + 1,
                        rawTitle: pv.title,
                      })}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label="Video berikutnya"
                  disabled={!nextVid}
                  onClick={() => nextVid && onSelectVideo(nextVid.id)}
                  className="h-7 w-6 rounded-lg flex items-center justify-center text-zinc-200 hover:bg-white/10 disabled:opacity-30 cursor-pointer shrink-0"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })() : (
            <span className="text-xs font-bold text-zinc-200 truncate max-w-[140px] sm:max-w-xs">
              {title}
            </span>
          )}
        </div>

        <div className="relative flex items-center gap-1.5 shrink-0">
          {(onRunQualityAudit || hasQcDiagnostics || hasSceneInfo) && (() => {
            const qcSkor = validasi?.qc_audit?.skor;
            const qcStatus = validasi?.qc_audit?.status;
            const hasAttentionAlert =
              dualNeedsAction || isWeakSlot || qcCoverageNeedsAction;
            const badgeTone = qcPanelOpen
              ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
              : qcStatus === 'siap_tayang'
                ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : qcStatus === 'perlu_perbaikan' || hasAttentionAlert
                  ? 'border-amber-400/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  : 'border-white/15 bg-white/5 text-zinc-200 hover:bg-white/15';
            return (
              <button
                type="button"
                data-testid="clipcut-vertical-audit-qc-btn"
                aria-expanded={qcPanelOpen}
                onClick={() => {
                  setHeaderMoreOpen(false);
                  setQcPanelOpen((v) => !v);
                }}
                title="Lihat detail adegan, rincian skor QC, & jalankan audit otomatis"
                className={`relative h-8 px-2 sm:px-2.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap ${badgeTone}`}
              >
                {isAuditingQuality ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{typeof qcSkor === 'number' ? `QC ${qcSkor}%` : 'QC'}</span>
                {hasAttentionAlert && !qcPanelOpen && (
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                  />
                )}
              </button>
            );
          })()}

          <div className="relative shrink-0">
            <button
              type="button"
              data-testid="clipcut-vertical-more-menu-btn"
              aria-label="Menu opsi lainnya"
              aria-expanded={headerMoreOpen}
              title="Opsi Lainnya (Simpan, Unduh, Mode Pratinjau)"
              onClick={() => {
                setQcPanelOpen(false);
                setHeaderMoreOpen((v) => !v);
              }}
              className={`relative h-8 w-8 rounded-xl flex items-center justify-center border cursor-pointer shrink-0 ${
                headerMoreOpen
                  ? 'bg-white/20 text-white border-white/30'
                  : 'bg-white/5 hover:bg-white/15 text-zinc-200 border-white/10'
              }`}
            >
              {downloadingPct !== null ? (
                <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
              ) : (
                <MoreVertical className="w-4 h-4" />
              )}
              {downloadingPct === null && hasUnsavedChanges && (
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-cyan-400"
                />
              )}
            </button>

            {headerMoreOpen && (
              <>
                <div
                  aria-hidden="true"
                  onClick={() => setHeaderMoreOpen(false)}
                  className="fixed inset-0 z-30"
                />
                <div
                  role="menu"
                  aria-label="Menu opsi editor video"
                  className="absolute right-0 top-full mt-1.5 z-40 w-56 rounded-2xl bg-[#141A29] border border-white/15 shadow-2xl p-1.5 flex flex-col gap-1 text-xs text-white"
                >

                  {onSaveDraft && (
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="clipcut-vertical-save-draft-btn"
                      disabled={isSavingDraft || isRendering}
                      onClick={() => {
                        setHeaderMoreOpen(false);
                        onSaveDraft();
                      }}
                      className="w-full min-h-[38px] px-2.5 py-2 rounded-xl hover:bg-white/10 disabled:opacity-45 flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2 font-semibold text-cyan-200">
                        {isSavingDraft ? (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        ) : (
                          <Save className="w-4 h-4 shrink-0" />
                        )}
                        <span>Simpan Draft</span>
                      </span>
                      {hasUnsavedChanges && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300">
                          Ubah
                        </span>
                      )}
                    </button>
                  )}

                  {hasOutput && onDownloadFinal && (
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="clipcut-vertical-download-btn"
                      disabled={downloadingPct !== null}
                      onClick={() => {
                        setHeaderMoreOpen(false);
                        previewRef.current?.pause();
                        onDownloadFinal();
                      }}
                      className="w-full min-h-[38px] px-2.5 py-2 rounded-xl hover:bg-emerald-500/15 disabled:opacity-50 flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2 font-semibold text-emerald-300">
                        {downloadingPct !== null ? (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        ) : (
                          <Download className="w-4 h-4 shrink-0" />
                        )}
                        <span>
                          {downloadingPct !== null
                            ? `Mengunduh ${downloadingPct}%`
                            : 'Unduh Video MP4'}
                        </span>
                      </span>
                    </button>
                  )}

                  {hasOutput && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMoreOpen(false);
                        onChangePlayerMode(playerMode === 'final' ? 'live' : 'final');
                      }}
                      className="w-full min-h-[38px] px-2.5 py-2 rounded-xl hover:bg-white/10 flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2 font-semibold text-sky-200">
                        <Film className="w-4 h-4 shrink-0" />
                        <span>Pratinjau: {playerMode === 'final' ? 'MP4 Final' : 'Live Edit'}</span>
                      </span>
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          playerMode === 'final' ? 'bg-emerald-400' : 'bg-sky-400'
                        }`}
                      />
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    data-testid="clipcut-vertical-shortcuts-btn"
                    onClick={() => {
                      setHeaderMoreOpen(false);
                      setShortcutHelpOpen((v) => !v);
                    }}
                    className="w-full min-h-[38px] px-2.5 py-2 rounded-xl hover:bg-white/10 flex items-center justify-between gap-2 text-left cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 font-semibold text-zinc-200">
                      <Keyboard className="w-4 h-4 shrink-0 text-zinc-400" />
                      <span>Panduan & Pintasan</span>
                    </span>
                  </button>
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            data-testid="clipcut-vertical-render-btn"
            disabled={isRendering}
            aria-label={needsRender ? 'Simpan & Render Video (Draft berubah)' : 'Simpan & Render Video'}
            title={needsRender ? 'Draft berubah — Ketuk untuk Simpan & Render' : 'Simpan & Render Video MP4'}
            onClick={() => {
              setHeaderMoreOpen(false);
              previewRef.current?.pause();
              onRenderFinal();
            }}
            className="relative h-8 px-2.5 sm:px-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white flex items-center justify-center gap-1.5 cursor-pointer shadow shrink-0"
          >
            {isRendering ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <ArrowUpFromLine className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="text-[11px] font-extrabold whitespace-nowrap">
              Simpan &amp; Render
            </span>
            {needsRender && (
              <span
                data-testid="clipcut-vertical-needs-render-badge"
                aria-label="Draft belum dirender"
                className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-[#0E1320]"
              />
            )}
          </button>
        </div>
      </header>

      {/* Peringatan reveal sebelum render (Gelombang 11): terlihat
          tanpa membuka QC, tidak memblokir render. Ketuk untuk detail. */}
      {revealDiagnostik?.peringatan && (
        <button
          type="button"
          data-testid="clipcut-reveal-warning-banner"
          onClick={() => setQcPanelOpen(true)}
          className="mx-2 mt-2 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-left text-[11px] font-bold leading-snug text-amber-200 cursor-pointer"
        >
          Peringatan sebelum render — {revealDiagnostik.teks}. Render
          tetap bisa dilanjutkan; ketuk untuk detail QC.
        </button>
      )}

      {/* 2. UPPER STAGE: 9:16 VERTICAL VIDEO PREVIEW (MAXIMIZED AREA) */}
      <main
        data-testid="clipcut-vertical-backdrop"
        className="flex-1 min-h-0 w-full flex flex-col items-center justify-center px-0.5 py-0.5 relative overflow-hidden"
        onPointerDown={(e) => {
          const target = e.target as HTMLElement | null;
          backdropPointerStartedRef.current = !target?.closest('[data-live-stage-interactive="true"]');
        }}
        onClick={() => {
          backdropPointerStartedRef.current = false;
          if (headerMoreOpen) {
            setHeaderMoreOpen(false);
          }
          if (qcPanelOpen) {
            setQcPanelOpen(false);
          }
          if (directOverlayTarget !== null) {
            setDirectOverlayTarget(null);
            return;
          }
          if (contextPillIdx !== null) {
            setContextPillIdx(null);
            return;
          }
        }}
      >
        {/* DESKTOP LEFT PANEL: INFO ADEGAN AKTIF (Di sisi kiri kanvas 9:16, bebas dari timeline) */}
        {hasSceneInfo && (
          <aside
            data-live-stage-interactive="true"
            data-testid="clipcut-vertical-match-indicator"
            onClick={(e) => e.stopPropagation()}
            className="hidden xl:flex flex-col gap-2 w-60 absolute left-4 top-1/2 -translate-y-1/2 z-10 rounded-2xl bg-[#111624]/90 backdrop-blur-md border border-white/10 p-3.5 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-zinc-400">
                Adegan #{safeSelectedIdx + 1}
              </span>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold border ${
                  slotSeverity === 'red'
                    ? 'bg-rose-500/20 border-rose-400/35 text-rose-200'
                    : slotSeverity === 'yellow'
                      ? 'bg-amber-500/20 border-amber-400/35 text-amber-200'
                      : 'bg-emerald-500/20 border-emerald-400/35 text-emerald-200'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    slotSeverity === 'red'
                      ? 'bg-rose-400'
                      : slotSeverity === 'yellow'
                        ? 'bg-amber-400'
                        : 'bg-emerald-400'
                  }`}
                />
                {slotSeverity === 'red'
                  ? 'Perlu Ganti'
                  : slotSeverity === 'yellow'
                    ? 'Cek Ulang'
                    : 'Cocok'}
              </span>
            </div>

            {problemSlotIndices.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const curPos = problemSlotIndices.indexOf(safeSelectedIdx);
                  const nextIdx =
                    curPos >= 0
                      ? problemSlotIndices[(curPos + 1) % problemSlotIndices.length]
                      : problemSlotIndices[0];
                  onSelectSlot(nextIdx);
                }}
                className="h-7 px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/25 text-rose-200 text-[10px] font-bold cursor-pointer flex items-center justify-between transition-colors"
              >
                <span>Bermasalah Dulu ({problemSlotIndices.length})</span>
                <span className="tabular-nums">Lompat →</span>
              </button>
            )}

            {holdTag && (
              <span className="text-[10px] font-bold text-sky-300">{holdTag}</span>
            )}

            {hasSlotScore && (
              <div className="flex items-baseline justify-between gap-2 border-b border-white/10 pb-2">
                <span className="text-[11px] text-zinc-400">
                  {selectedSlot?.verifier_score != null ? 'Skor Verifikasi' : 'Kecocokan'}
                </span>
                <span
                  className={`text-sm font-extrabold tabular-nums ${
                    slotSeverity === 'red'
                      ? 'text-rose-300'
                      : slotSeverity === 'yellow'
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                  }`}
                >
                  {Math.round(slotScore!)}%
                </span>
              </div>
            )}

            {selectedSlot?.footage_kurang && (
              <div className="px-2 py-1 rounded-lg bg-rose-500/20 border border-rose-400/35 text-rose-200 text-[10px] font-bold">
                Footage Kurang · Belum Sesuai Struktur
              </div>
            )}

            <p
              className={`text-[11px] leading-relaxed ${
                selectedSlot?.footage_kurang
                  ? 'text-rose-200 font-semibold'
                  : dualNeedsAction
                    ? 'text-amber-200 font-semibold'
                    : 'text-zinc-300'
              }`}
            >
              {infoText}
            </p>

            {selectedSlot?.suggested_shot_to_record && (
              <p className="text-[10px] leading-snug text-amber-200/90 bg-amber-500/10 border border-amber-400/20 rounded-lg p-2">
                <span className="font-bold">Saran rekaman:</span>{' '}
                {selectedSlot.suggested_shot_to_record}
              </p>
            )}

            {selectedSlot && onSaveSceneClassOverride && (
              <label className="flex flex-col gap-1 pt-1 border-t border-white/10">
                <span className="text-[10px] font-semibold text-zinc-400">
                  Koreksi Label Permanen (SHA-256)
                </span>
                <select
                  value={selectedSlot.scene_class || ''}
                  onChange={(e) => {
                    const val = e.target.value as
                      | 'HOOK'
                      | 'PRODUK_SOLUSI'
                      | 'DETAIL'
                      | 'CTA'
                      | 'BUANG';
                    if (val) onSaveSceneClassOverride(selectedSlot, val);
                  }}
                  className="h-7 rounded-lg bg-black/40 border border-white/15 px-2 text-[10px] font-semibold text-zinc-100 focus:outline-none focus:border-sky-400"
                >
                  <option value="" disabled>
                    Pilih kelas adegan...
                  </option>
                  <option value="HOOK">HOOK (Stop Scroll)</option>
                  <option value="PRODUK_SOLUSI">PRODUK / SOLUSI (Unboxing/Merek)</option>
                  <option value="DETAIL">DETAIL (Close-up/Fitur)</option>
                  <option value="CTA">CTA (Terbaik/Varian)</option>
                  <option value="BUANG">BUANG (Jangan Pakai)</option>
                </select>
              </label>
            )}

            {selectedSlot &&
              onApplyInlineSwap &&
              Array.isArray(selectedSlot.kandidat_alternatif) &&
              selectedSlot.kandidat_alternatif.length > 0 && (
                <div className="flex flex-col gap-1 pt-1 border-t border-white/10">
                  <span className="text-[10px] font-semibold text-zinc-400">
                    Ganti Cepat (1 Klik)
                  </span>
                  {selectedSlot.kandidat_alternatif.slice(0, 3).map((alt, altIdx) => (
                    <button
                      key={`${alt.video_id}-${alt.sumber_mulai}-${altIdx}`}
                      type="button"
                      onClick={() => {
                        previewRef.current?.pause();
                        setLoopingScene(false);
                        onApplyInlineSwap(selectedSlot, alt as KandidatItem);
                      }}
                      className="text-left px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-zinc-200 cursor-pointer transition-colors"
                    >
                      <div className="font-bold truncate">
                        #{altIdx + 1} · {alt.video_file || `Video ${alt.video_id}`}
                      </div>
                      <div className="text-[9px] text-zinc-400 truncate">
                        {alt.event_label || alt.jenis_bidikan || alt.alasan}
                      </div>
                      {(() => {
                        const altScore = candidateAlignmentLabel(alt);
                        if (altScore.percent == null && !altScore.gagalSyarat) return null;
                        return (
                          <div
                            className={`text-[9px] font-bold tabular-nums ${
                              altScore.gagalSyarat ? 'text-rose-300' : 'text-emerald-300'
                            }`}
                          >
                            Keselarasan {altScore.label}
                          </div>
                        );
                      })()}
                    </button>
                  ))}
                </div>
              )}

            {isWeakSlot && selectedSlot && (
              <button
                type="button"
                onClick={() => {
                  previewRef.current?.pause();
                  setLoopingScene(false);
                  onOpenSwapModal(selectedSlot);
                }}
                className="mt-1 h-8 px-3 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 text-amber-200 text-[11px] font-bold cursor-pointer transition-colors"
              >
                Lihat Semua Kandidat
              </button>
            )}
          </aside>
        )}

        {/* DESKTOP RIGHT PANEL: RINGKASAN SKOR QC (Di sisi kanan kanvas 9:16, bebas dari timeline) */}
        {(hasQcDiagnostics || onRunQualityAudit) && (
          <aside
            data-live-stage-interactive="true"
            data-testid="clipcut-vertical-qc-strip"
            onClick={(e) => e.stopPropagation()}
            className="hidden xl:flex flex-col gap-2 w-60 absolute right-4 top-1/2 -translate-y-1/2 z-10 rounded-2xl bg-[#111624]/90 backdrop-blur-md border border-white/10 p-3.5 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
              <span className="text-[11px] font-extrabold text-white">Kualitas Video</span>
              {typeof validasi?.qc_audit?.skor === 'number' && (
                <span className="text-xs font-extrabold text-emerald-300 tabular-nums">
                  {validasi.qc_audit.skor}%
                </span>
              )}
            </div>

            {missingSlotIndices.length > 0 && (
              <button
                type="button"
                data-testid="clipcut-jump-missing-slot"
                onClick={() => {
                  const curPos = missingSlotIndices.indexOf(selectedSlotIdx ?? -1);
                  const nextIdx = missingSlotIndices[(curPos + 1) % missingSlotIndices.length];
                  onSelectSlot(nextIdx);
                }}
                className="w-full h-8 px-2.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-rose-200 text-[10px] font-extrabold cursor-pointer transition-colors text-center"
              >
                Slot Kurang / Perlu Cek ({missingSlotIndices.length}) · Loncat
              </button>
            )}

            <div className="space-y-1.5 text-[11px]">
              {typeof dim?.keutuhan_kalimat === 'number' && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">Kalimat Utuh</span>
                  <span
                    className={`font-bold tabular-nums ${
                      dim.keutuhan_kalimat >= 85 ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {Math.round(dim.keutuhan_kalimat)}%
                  </span>
                </div>
              )}
              {typeof dim?.kejelasan_4_pilar === 'number' && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">4 Pilar</span>
                  <span
                    className={`font-bold tabular-nums ${
                      dim.kejelasan_4_pilar >= 80 ? 'text-emerald-300' : 'text-zinc-200'
                    }`}
                  >
                    {Math.round(dim.kejelasan_4_pilar)}%
                  </span>
                </div>
              )}
              {dualVal?.wajib_dua_kategori && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">Demo · Detail</span>
                  <span
                    className={`font-bold tabular-nums ${
                      dualVal.status === 'valid' ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {dualVal.demo_terpakai} · {dualVal.detail_terpakai}
                  </span>
                </div>
              )}
              {typeof dim?.bebas_blur_hitam === 'number' && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">Bebas Blur/Freeze</span>
                  <span
                    className={`font-bold tabular-nums ${
                      dim.bebas_blur_hitam >= 80 ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {Math.round(dim.bebas_blur_hitam)}%
                  </span>
                </div>
              )}
              {postQc && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">MP4 Final</span>
                  <span
                    className={`font-bold tabular-nums ${
                      postQc.lulus ? 'text-cyan-300' : 'text-amber-300'
                    }`}
                  >
                    {postQc.lulus ? `Lulus ${Math.round(postQc.skor)}%` : `Cek ${Math.round(postQc.skor)}%`}
                  </span>
                </div>
              )}
              {qcCoverage && (
                <button
                  type="button"
                  data-testid="clipcut-qc-coverage-strip-btn"
                  onClick={() => setQcPanelOpen(true)}
                  title="Lihat QC coverage pra-render & skor keselarasan per slot"
                  className="w-full flex items-center justify-between gap-2 cursor-pointer hover:bg-white/5 rounded-lg px-1 py-0.5 -mx-1 transition-colors"
                >
                  <span className="text-zinc-400">QC Coverage</span>
                  <span
                    className={`font-bold tabular-nums ${
                      qcCoverage.tone === 'ok'
                        ? 'text-emerald-300'
                        : qcCoverage.tone === 'warn'
                          ? 'text-amber-300'
                          : qcCoverage.tone === 'swap'
                            ? 'text-orange-300'
                            : 'text-rose-300'
                    }`}
                  >
                    {qcCoverage.statusLabel}
                    {qcCoverage.skor != null ? ` · ${qcCoverage.skor}%` : ''}
                  </span>
                </button>
              )}
              {editingTelemetry && editingTelemetry.held_sentence_count ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">Ritme Potongan</span>
                  <span className="font-bold text-zinc-200 tabular-nums">
                    {editingTelemetry.editorial_shot_count} Shot · {editingTelemetry.held_sentence_count} Tahan
                  </span>
                </div>
              ) : null}
              {postQc?.repaired_slots && postQc.repaired_slots.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">Auto-Perbaikan</span>
                  <span className="font-bold text-emerald-300 tabular-nums">
                    {postQc.repaired_slots.length} slot
                  </span>
                </div>
              )}
            </div>

            {onRunQualityAudit && (
              <button
                type="button"
                disabled={isAuditingQuality || isRendering}
                onClick={onRunQualityAudit}
                className="mt-1 h-8 px-3 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-45 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                {isAuditingQuality ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                )}
                <span>Audit &amp; Perbaiki</span>
              </button>
            )}
          </aside>
        )}
        <ClipCutLivePreviewPlayer
          ref={previewRef}
          proyekKey={proyekKey}
          mode={playerMode}
          rencana={previewRencana}
          hasOutput={hasOutput}
          hasPreviewReady={hasPreviewReady}
          hasVoAudio={hasVoAudio}
          playerBust={playerBust}
          editRevision={editRevision}
          swapEvent={swapEvent}
          selectedSlotIdx={safeSelectedIdx}
          sourcePreviewVideoId={slots[safeSelectedIdx]?.video_id ?? null}
          modeBingkai={modeBingkai}
          efekVignette={efekVignette}
          platformTarget={platformTarget}
          overlaySettings={overlaySettings}
          activeOverlayTarget={directOverlayTarget}
          onTapOverlayElement={(target) => {
            previewRef.current?.pause();
            setLoopingScene(false);
            setDirectOverlayTarget(target);
          }}
          onChangeOverlayPosition={(target, pos) => {
            if (target === 'hook') {
              onDirectOverlayPatch({ hookPosisi: pos }, false);
            } else if (target === 'subtitle') {
              onDirectOverlayPatch(
                { subPosisi: pos === 'bawah' ? 'standar' : pos },
                false
              );
            } else {
              onDirectOverlayPatch({ ctaPosisi: pos }, false);
            }
          }}
          onChangeOverlayCoords={(target, coords, commit) => {
            if (target === 'hook') {
              onDirectOverlayPatch(
                {
                  ...(coords.posX !== undefined ? { hookPosX: coords.posX } : {}),
                  ...(coords.posY !== undefined ? { hookPosY: coords.posY } : {}),
                  ...(coords.scale !== undefined ? { hookScale: coords.scale } : {}),
                },
                Boolean(commit)
              );
            } else if (target === 'subtitle') {
              onDirectOverlayPatch(
                {
                  ...(coords.posX !== undefined ? { subPosX: coords.posX } : {}),
                  ...(coords.posY !== undefined ? { subPosY: coords.posY } : {}),
                  ...(coords.scale !== undefined && coords.scale !== null
                    ? { subFontSize: Math.round(Math.max(34, Math.min(88, coords.scale * 54))) }
                    : {}),
                },
                Boolean(commit)
              );
            } else {
              onDirectOverlayPatch(
                {
                  ...(coords.posX !== undefined ? { ctaPosX: coords.posX } : {}),
                  ...(coords.posY !== undefined ? { ctaPosY: coords.posY } : {}),
                  ...(coords.scale !== undefined ? { ctaScale: coords.scale } : {}),
                },
                Boolean(commit)
              );
            }
          }}
          onOverlayDragActiveChange={(dragging) => {
            if (!dragging) {
              // Commit dragged position cleanly to server once finger releases
              onDirectOverlayPatch({}, true);
            }
          }}
          onActiveSlotChange={(idx) => {
            if (hasSelection && idx !== safeSelectedIdx) onSelectSlot(idx);
          }}
          onSlotFramingCommit={onSlotFramingCommit}
          onTimeChange={(t) => {
            latestGlobalTimeRef.current = t;
            setCurrentTime(t);
          }}
          onPlayheadTick={(t) => {
            latestGlobalTimeRef.current = t;
            if (!trimDragActiveRef.current) {
              scrollTrackToPx(timeToTrackPxRef.current(t));
            }
          }}
          onPlayingChange={(playing) => {
            isPlayingRef.current = playing;
            setIsPlaying(playing);
            if (!playing) setLoopingScene(false);
          }}
          compact={false}
          showScrubber={false}
          suspended={!open}
          className="flex-1 min-h-0 h-full w-full justify-center"
        />
      </main>

      {/* 3. LOWER STAGE: FLEXIBLE TIMELINE + COMPACT TRANSPORT + MULTI-TRACK + BOTTOM DOCK */}
      <section className="shrink-0 bg-[#111624] border-t border-white/10 pt-0.5 pb-[max(8px,env(safe-area-inset-bottom))] relative">
        {/* Top Resize Grip Bar (Drag up/down for continuous height, tap to cycle Ringkas / Normal / Luas) */}
        <div
          data-testid="clipcut-timeline-resize-handle"
          role="slider"
          aria-label="Atur tinggi timeline"
          aria-valuemin={78}
          aria-valuemax={160}
          aria-valuenow={Math.round(trackMetrics.scale * 100)}
          title={`Tinggi Timeline: ${
            trackMetrics.preset === 'compact'
              ? 'Ringkas'
              : trackMetrics.preset === 'expanded'
                ? 'Luas'
                : 'Normal'
          } (Seret atas/bawah atau ketuk untuk ubah)`}
          onPointerDown={(e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            e.stopPropagation();
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            resizeDragRef.current = {
              pointerId: e.pointerId,
              startY: e.clientY,
              startScale: timelineHeightScale,
              moved: false,
            };
            setIsResizingTimeline(true);
          }}
          onPointerMove={(e) => {
            const drag = resizeDragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            const dy = e.clientY - drag.startY;
            if (Math.abs(dy) >= 6) drag.moved = true;
            if (!drag.moved) return;
            const nextScale = clampTimelineHeightScale(drag.startScale + -dy / 140);
            setTimelineHeightScale(nextScale);
          }}
          onPointerUp={(e) => {
            const drag = resizeDragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            resizeDragRef.current = null;
            setIsResizingTimeline(false);
            try {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            } catch {
              // ignore
            }
            if (!drag.moved) {
              setTimelineHeightScale(nextTimelineHeightPresetScale(drag.startScale));
            }
          }}
          onPointerCancel={(e) => {
            if (resizeDragRef.current?.pointerId === e.pointerId) {
              resizeDragRef.current = null;
              setIsResizingTimeline(false);
            }
          }}
          className="relative w-full h-3.5 flex items-center justify-center cursor-ns-resize touch-none select-none group"
        >
          <span
            className={`w-10 h-1 rounded-full transition-colors ${
              isResizingTimeline ? 'bg-cyan-400' : 'bg-white/25 group-hover:bg-white/45'
            }`}
          />
          {isResizingTimeline && (
            <span className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-lg bg-slate-950/95 border border-cyan-400/50 text-[10px] font-bold text-cyan-200 whitespace-nowrap shadow-lg">
              Tinggi Timeline:{' '}
              {trackMetrics.preset === 'compact'
                ? 'Ringkas'
                : trackMetrics.preset === 'expanded'
                  ? 'Luas'
                  : 'Normal'}
            </span>
          )}
        </div>

        {/* UNIFIED COMPACT TRANSPORT & UTILITY ROW: [Duration · N adegan] [Play] [- 100% + | Undo | Redo | Height] */}
        <div className="px-2 sm:px-3 pb-1 mb-0.5 border-b border-white/10 grid grid-cols-[minmax(0,1fr)_auto_auto] sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
          <div className="justify-self-start min-w-0 flex items-center gap-1 text-[10px] sm:text-[11px] font-bold text-zinc-300 tabular-nums whitespace-nowrap overflow-hidden">
            <span className="truncate">
              {formatTimecode(currentTime)}
              <span className="text-zinc-500">/{formatTimecode(totalDuration)}</span>
            </span>
            <span className="text-zinc-600 shrink-0" aria-hidden="true">·</span>
            <span
              data-testid="clipcut-vertical-scene-count"
              className="text-[10px] sm:text-[10.5px] font-semibold text-zinc-400 shrink-0"
            >
              {slots.length} adegan
            </span>
          </div>

          <button
            type="button"
            data-testid="clipcut-transport-play-btn"
            aria-label={isPlaying ? 'Jeda video' : 'Putar video'}
            title={isPlaying ? 'Jeda (Space)' : 'Putar (Space)'}
            onClick={() => previewRef.current?.togglePlay()}
            className="justify-self-center h-7 w-7 sm:h-8 sm:w-8 rounded-full bg-white hover:bg-zinc-200 text-slate-950 flex items-center justify-center shadow cursor-pointer transition-transform active:scale-95 shrink-0"
          >
            {isPlaying ? (
              <Pause className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
            )}
          </button>

          <div className="justify-self-end flex items-center gap-1 shrink-0">
            <div className="inline-flex items-center gap-0.5 bg-white/5 border border-white/10 rounded-lg p-0.5 shrink-0 tabular-nums">
              <button
                type="button"
                data-testid="clipcut-vertical-zoom-out"
                aria-label="Perkecil zoom timeline"
                disabled={zoomScale <= 0.55}
                onClick={() => setZoomScale((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                className="h-5 w-5 sm:h-6 sm:w-6 rounded flex items-center justify-center text-zinc-300 hover:bg-white/10 disabled:opacity-30 cursor-pointer"
              >
                <Minus className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
              </button>
              <button
                type="button"
                onClick={() => setZoomScale(1)}
                className="px-0.5 sm:px-1 text-[9.5px] sm:text-[10px] font-bold text-zinc-300 hover:text-white cursor-pointer"
                title="Reset zoom timeline ke 100%"
              >
                {Math.round(zoomScale * 100)}%
              </button>
              <button
                type="button"
                data-testid="clipcut-vertical-zoom-in"
                aria-label="Perbesar zoom timeline"
                disabled={zoomScale >= 2.45}
                onClick={() => setZoomScale((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                className="h-5 w-5 sm:h-6 sm:w-6 rounded flex items-center justify-center text-zinc-300 hover:bg-white/10 disabled:opacity-30 cursor-pointer"
              >
                <Plus className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
              </button>
            </div>

            <button
              type="button"
              data-testid="clipcut-vertical-undo-btn"
              aria-label="Urungkan perubahan"
              title="Urungkan (Undo)"
              disabled={!canUndo}
              onClick={onUndo}
              className="h-6 w-6 sm:h-7 sm:w-7 rounded-lg bg-white/5 hover:bg-white/15 disabled:opacity-30 disabled:cursor-not-allowed text-white flex items-center justify-center cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-testid="clipcut-vertical-redo-btn"
              aria-label="Ulangi perubahan"
              title="Ulangi (Redo)"
              disabled={!canRedo}
              onClick={onRedo}
              className="h-6 w-6 sm:h-7 sm:w-7 rounded-lg bg-white/5 hover:bg-white/15 disabled:opacity-30 disabled:cursor-not-allowed text-white flex items-center justify-center cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <div className="inline-flex items-center gap-0.5 bg-white/5 border border-white/10 rounded-lg p-0.5 shrink-0">
              <button
                type="button"
                data-testid="clipcut-timeline-height-decrease-btn"
                aria-label="Kecilkan tinggi timeline"
                title="Perkecil tinggi timeline"
                disabled={timelineHeightScale <= 0.79}
                onClick={() =>
                  setTimelineHeightScale((cur) => clampTimelineHeightScale(cur - 0.18))
                }
                className="h-5 w-4 sm:h-6 sm:w-5 rounded flex items-center justify-center text-zinc-300 hover:bg-white/10 disabled:opacity-30 cursor-pointer"
              >
                <ChevronDown className="w-3 h-3" />
              </button>
              <button
                type="button"
                data-testid="clipcut-timeline-height-cycle-btn"
                aria-label={`Ubah tinggi timeline (${trackMetrics.preset})`}
                title={`Tinggi Timeline: ${
                  trackMetrics.preset === 'compact'
                    ? 'Ringkas'
                    : trackMetrics.preset === 'expanded'
                      ? 'Luas'
                      : 'Normal'
                } — Ketuk untuk ganti`}
                onClick={() => setTimelineHeightScale((cur) => nextTimelineHeightPresetScale(cur))}
                className={`h-5 w-5 sm:h-6 sm:w-6 rounded flex items-center justify-center cursor-pointer transition-colors ${
                  trackMetrics.preset !== 'normal'
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-zinc-200 hover:bg-white/10'
                }`}
              >
                <ChevronsUpDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                data-testid="clipcut-timeline-height-increase-btn"
                aria-label="Besarkan tinggi timeline"
                title="Perbesar tinggi timeline"
                disabled={timelineHeightScale >= 1.59}
                onClick={() =>
                  setTimelineHeightScale((cur) => clampTimelineHeightScale(cur + 0.18))
                }
                className="h-5 w-4 sm:h-6 sm:w-5 rounded flex items-center justify-center text-zinc-300 hover:bg-white/10 disabled:opacity-30 cursor-pointer"
              >
                <ChevronUp className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>

        {/* DOCKED NON-OBSCURING TRIM HUD (Anchored neatly above timeline dock, never under finger) */}
        {trimDrag && trimPreviewSlot && (
          <div
            data-testid="clipcut-vertical-trim-magnifier"
            className="pointer-events-none absolute -top-[74px] left-1/2 -translate-x-1/2 z-35 px-3 py-1.5 rounded-2xl bg-slate-950/95 backdrop-blur-md border border-cyan-400/60 shadow-2xl flex items-center gap-2.5 animate-page-enter"
          >
            <div className="w-[34px] aspect-[9/16] rounded-lg overflow-hidden border border-cyan-400 bg-slate-900 shrink-0 relative">
              <img
                src={clipcutApi.thumbUrl(proyekKey, trimPreviewSlot.video_id, trimDrag.frameTime)}
                alt="Frame potong"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[1.5px] bg-cyan-300/90" />
            </div>
            <div className="min-w-0 text-left tabular-nums">
              <div className="text-[9.5px] font-extrabold uppercase tracking-wide text-cyan-300 flex items-center gap-1.5">
                <span>
                  {trimDrag.edge === 'left' ? 'Titik Mulai Klip' : 'Batas Akhir Adegan'}
                </span>
                {trimDrag.snapLabel && (
                  <span className="inline-flex items-center gap-0.5 text-amber-300">
                    <Magnet className="w-3 h-3" />
                    <span>{trimDrag.snapLabel}</span>
                  </span>
                )}
              </div>
              <div className="text-[11px] font-extrabold text-white whitespace-nowrap">
                {trimDrag.previewLabel} · Akhir{' '}
                {(trimDrag.previewSumberMulai + trimDrag.previewDurasi).toFixed(1)} dtk
              </div>
            </div>
          </div>
        )}

        {/* Floating Long-Press Context Pill (Icon-Only Quick Actions) */}
        {contextSlot && contextPillIdx !== null && (
          <div
            data-testid="clipcut-vertical-context-pill"
            className="absolute -top-12 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-1.5 py-1 rounded-2xl bg-[#192136]/95 backdrop-blur-md border border-white/20 shadow-2xl animate-page-enter"
          >
            <span className="text-[10.5px] font-extrabold text-sky-300 px-1.5 whitespace-nowrap tabular-nums">
              #{contextPillIdx + 1}
            </span>
            <button
              type="button"
              data-testid="clipcut-vertical-lock-btn"
              aria-label={contextSlot.terkunci ? 'Buka kunci adegan' : 'Kunci adegan'}
              title={contextSlot.terkunci ? 'Buka Kunci' : 'Kunci Adegan'}
              onClick={() => {
                onToggleLock(contextPillIdx, !contextSlot.terkunci);
                setContextPillIdx(null);
              }}
              className={`h-8 w-8 rounded-xl flex items-center justify-center cursor-pointer ${
                contextSlot.terkunci
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              {contextSlot.terkunci ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              aria-label="Ganti klip adegan"
              title="Ganti Klip"
              onClick={() => {
                setContextPillIdx(null);
                onOpenSwapModal(contextSlot);
              }}
              className="h-8 w-8 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Atur presisi pangkas adegan"
              title="Pangkas Presisi"
              onClick={() => {
                onSelectSlot(contextPillIdx);
                setTrimPanelOpen(true);
                setContextPillIdx(null);
              }}
              className="h-8 w-8 rounded-xl bg-white/10 hover:bg-white/20 text-sky-300 flex items-center justify-center cursor-pointer"
            >
              <Scissors className="w-3.5 h-3.5" />
            </button>
            {contextSlot.durasi >= 0.8 && (
              <button
                type="button"
                aria-label="Pisah adegan di playhead"
                title="Pisah Adegan"
                onClick={() => {
                  const targetIdx = contextPillIdx;
                  setContextPillIdx(null);
                  handleSplitAtPlayhead(targetIdx);
                }}
                className="h-8 w-8 rounded-xl bg-white/10 hover:bg-white/20 text-emerald-300 flex items-center justify-center cursor-pointer"
              >
                <SplitSquareHorizontal className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              aria-label="Hapus adegan"
              title="Hapus Adegan"
              onClick={() => {
                const idx = contextPillIdx;
                setContextPillIdx(null);
                if (contextSlot.terkunci) {
                  notify('Buka kunci adegan terlebih dahulu untuk menghapus.', 'info');
                } else if (slots.length <= 1) {
                  notify('Minimal 1 adegan harus tersisa.', 'info');
                } else {
                  onSwipeDelete(idx);
                }
              }}
              className="h-8 w-8 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 flex items-center justify-center cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Tutup menu adegan"
              onClick={() => setContextPillIdx(null)}
              className="h-8 w-7 rounded-lg text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}



        {/* CapCut-Style Scrollable Multi-Track Viewport with Fixed Center Playhead */}
        <div className="relative">
          {/* Fixed Center Playhead Indicator Line + Direct Playhead Split Trigger */}
          {(() => {
            const playheadSplitIdx = slots.findIndex(
              (s) =>
                !s.terkunci &&
                s.durasi >= 0.8 &&
                currentTime >= s.mulai + 0.35 &&
                currentTime <= s.akhir - 0.35
            );
            return (
              <div
                ref={playheadBarRef}
                aria-hidden={playheadSplitIdx < 0}
                data-testid="clipcut-vertical-center-playhead"
                className="pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 z-30 w-0.5 bg-white shadow-[0_0_8px_rgba(255,255,255,0.9)]"
              >
                <div className="w-2.5 h-2.5 rounded-full bg-white -translate-x-[4px] -translate-y-0.5 shadow" />
                {playheadSplitIdx >= 0 && (
                  <button
                    type="button"
                    data-testid="clipcut-playhead-split-badge"
                    title="Ketuk untuk memisah adegan tepat di garis putih ini"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSplitAtPlayhead(playheadSplitIdx);
                    }}
                    className="pointer-events-auto absolute top-4 left-1/2 -translate-x-1/2 w-6 h-6 rounded-full bg-[#13192B]/95 hover:bg-emerald-500 text-emerald-300 hover:text-slate-950 border border-emerald-400/70 shadow-lg flex items-center justify-center cursor-pointer transition-colors active:scale-90"
                  >
                    <SplitSquareHorizontal className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })()}

          <div
            ref={trackScrollRef}
            onScroll={(e) => {
              const sl = e.currentTarget.scrollLeft;
              rememberTimelineViewport(proyekKey, {
                zoom: zoomScale,
                scrollLeft: sl,
              });
              if (
                isProgrammaticScrollRef.current ||
                lockTimelineScroll ||
                isPlayingRef.current
              ) {
                return;
              }
              const targetSec = trackPxToTimeRef.current(sl);
              latestGlobalTimeRef.current = targetSec;
              const now = performance.now();
              if (now - lastScrollSeekTsRef.current >= 45) {
                lastScrollSeekTsRef.current = now;
                setLoopingScene(false);
                previewRef.current?.seekToGlobalTime(targetSec, { autoplay: false });
              }
            }}
            onTouchStart={handleTrackTouchStart}
            onTouchMove={handleTrackTouchMove}
            onTouchEnd={handleTrackTouchEnd}
            className={`pb-0.5 ${
              lockTimelineScroll ? 'overflow-x-hidden touch-none' : 'overflow-x-auto no-scrollbar'
            }`}
          >
            <div
              className="relative pt-0.5 box-border"
              style={{
                width: `${totalTrackWidth + halfTrackPad * 2}px`,
                paddingLeft: `${halfTrackPad}px`,
                paddingRight: `${halfTrackPad}px`,
              }}
            >
              <div className="relative" style={{ width: `${totalTrackWidth}px` }}>
                {/* Time Ruler (Tap anywhere on ruler to jump playhead) */}
                <div
                  onPointerDown={handleRulerSeek}
                  className="flex items-end justify-between text-[9px] font-bold text-zinc-500 tabular-nums border-b border-white/10 mb-1 cursor-pointer relative"
                  style={{ width: `${clipsTotalWidth}px`, height: `${trackMetrics.rulerHeightPx}px` }}
                >
                  {Array.from({ length: Math.max(2, Math.ceil(totalDuration / 2) + 1) }).map((_, i) => {
                    const sec = i * 2;
                    if (sec > totalDuration + 0.5) return null;
                    return (
                      <div
                        key={sec}
                        className="flex flex-col items-start pointer-events-none"
                        style={{
                          position: 'absolute',
                          left: `${Math.min(Math.max(20, clipsTotalWidth - 20), timeToTrackPx(sec))}px`,
                          bottom: 0,
                        }}
                      >
                        <span>{sec}s</span>
                        <span className="w-px h-1.5 bg-zinc-600 mt-0.5" />
                      </div>
                    );
                  })}
                </div>

                {/* Magnetic Snap Guide Line during Trimming */}
                {trimDrag?.snappedToSec !== null && trimDrag?.snappedToSec !== undefined && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 bottom-0 z-25 w-0.5 bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.95)]"
                    style={{ left: `${timeToTrackPx(trimDrag.snappedToSec)}px` }}
                  />
                )}

            {/* TRACK 0: NAMA STRUKTUR BAGIAN DI ATAS SETIAP ADEGAN */}
            {slots.length > 0 && (
              <div
                data-testid="clipcut-vertical-section-track"
                className="flex items-end gap-1 mb-0.5"
                style={{ width: `${clipsTotalWidth}px` }}
              >
                {slots.map((slot, idx) => {
                  const lay = cardLayouts[idx];
                  const widthPx = lay ? lay.width : 84;
                  const isSelected = hasSelection && idx === safeSelectedIdx;
                  const sectionLabel = slot.segmen_nama || slot.peran_alur || `Bagian ${idx + 1}`;
                  return (
                    <button
                      key={`sec-${slot.indeks}-${slot.video_id}-${idx}`}
                      type="button"
                      title={`${sectionLabel} (${slot.durasi.toFixed(1)} dtk)`}
                      onClick={() => {
                        if (isPlayingRef.current) {
                          setLoopingScene(false);
                          previewRef.current?.pause();
                          onSelectSlot(idx);
                          return;
                        }
                        const slotStart = Number(slot.mulai) || 0;
                        const slotEnd =
                          Number(slot.akhir) || slotStart + Math.max(0.25, Number(slot.durasi) || 0);
                        const tapDecision = resolveTimelineSlotTapAction({
                          isPlaying: false,
                          tappedSlotIdx: idx,
                          selectedSlotIdx: selectedSlotIdxRef.current,
                          currentTime: latestGlobalTimeRef.current,
                          slotStart,
                          slotEnd,
                        });
                        onSelectSlot(tapDecision.selectSlotIdx);
                        setLoopingScene(false);
                        if (tapDecision.action === 'resume') {
                          previewRef.current?.play();
                        } else if (tapDecision.action === 'seek-and-play') {
                          previewRef.current?.seekSlot(idx, {
                            autoplay: true,
                            stopAtSlotEnd: false,
                          });
                        }
                      }}
                      style={{ width: `${widthPx}px`, height: `${trackMetrics.sectionTrackHeightPx}px` }}
                      className={`px-1.5 rounded text-[9.5px] font-bold truncate text-left shrink-0 flex items-center cursor-pointer transition-colors border ${
                        isSelected
                          ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                          : 'bg-white/5 hover:bg-white/10 border-white/10 text-zinc-300'
                      }`}
                    >
                      <span className="truncate">{sectionLabel}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* TRACK 1: VISUAL SCENE FILMSTRIP */}
            <div
              data-testid="clipcut-vertical-track"
              className="relative flex items-center gap-1 touch-pan-x"
              style={{ height: `${trackMetrics.filmstripHeightPx}px` }}
            >
              {slots.map((slot, idx) => {
                const lay = cardLayouts[idx];
                const widthPx = lay ? lay.width : 84;
                const isSelected = hasSelection && idx === safeSelectedIdx;
                const isDragged = activeDragIdx === idx;
                const isReordering =
                  isDragged &&
                  (gesturePhaseUI === 'reordering' || gesturePhaseUI === 'longpress-ready');
                const isSwiping = isDragged && gesturePhaseUI === 'swipe-delete';
                const willDelete =
                  isSwiping &&
                  !slot.terkunci &&
                  Math.abs(swipeOffsetY) >= SWIPE_DELETE_THRESHOLD_PX;
                const isShaking = lockedShakeIdx === idx;

                return (
                  <div
                    key={`${slot.indeks}-${slot.video_id}-${idx}`}
                    ref={(el) => {
                      cardRefs.current[idx] = el;
                    }}
                    data-testid={`clipcut-vertical-slot-${idx}`}
                    style={{
                      width: `${widthPx}px`,
                      height: `${trackMetrics.cardHeightPx}px`,
                      transform: isReordering
                        ? `translate3d(${dragOffsetX}px, -4px, 0) scale(1.06)`
                        : isSwiping
                          ? `translate3d(0, ${swipeOffsetY}px, 0)`
                          : undefined,
                      zIndex: isDragged ? 30 : isSelected ? 10 : 1,
                      touchAction: isDragged ? 'none' : 'pan-x',
                    }}
                    onPointerDown={(e) => handleCardPointerDown(e, idx)}
                    onPointerMove={(e) => handleCardPointerMove(e, idx, slot)}
                    onPointerUp={(e) => handleCardPointerUpOrCancel(e, idx, slot, false)}
                    onPointerCancel={(e) => handleCardPointerUpOrCancel(e, idx, slot, true)}
                    className={`relative shrink-0 rounded-xl overflow-visible select-none transition-shadow ${
                      isReordering
                        ? 'shadow-2xl ring-2 ring-amber-400'
                        : willDelete
                          ? 'ring-2 ring-rose-500'
                          : isSelected
                            ? 'ring-2 ring-white shadow-lg'
                            : 'ring-1 ring-white/15 opacity-90'
                    } ${isShaking ? 'animate-pulse ring-2 ring-amber-400' : ''}`}
                  >
                    {gesturePhaseUI === 'reordering' &&
                      dropTargetIdx === idx &&
                      activeDragIdx !== idx && (
                        <div
                          aria-hidden="true"
                          className="absolute -left-1.5 top-0 bottom-0 w-1 rounded-full bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.9)] z-40"
                        />
                      )}

                    <div
                      className={`relative w-full h-full rounded-xl overflow-hidden bg-slate-900 ${
                        willDelete ? 'brightness-75' : ''
                      }`}
                    >
                      <img
                        src={clipcutApi.thumbUrl(proyekKey, slot.video_id, slot.sumber_mulai)}
                        alt={slot.video_file}
                        draggable={false}
                        className="w-full h-full object-cover pointer-events-none"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-black/45 pointer-events-none" />

                      <div className="absolute top-1 left-1.5 right-1.5 flex items-center justify-between pointer-events-none">
                        <span className="px-1 py-0.2 rounded bg-black/70 text-[9.5px] font-extrabold text-white tabular-nums">
                          #{idx + 1}
                        </span>
                        <div className="flex items-center gap-0.5">
                          {slot.boomerang && (
                            <span
                              title="Efek Maju-Mundur aktif"
                              className="px-1 py-0.2 rounded bg-cyan-500 text-slate-950 text-[8px] font-black shadow whitespace-nowrap"
                            >
                              Maju-Mundur
                            </span>
                          )}
                          {slot.terkunci && (
                            <span className="p-0.5 rounded bg-amber-500 text-slate-950 shadow">
                              <Lock className="w-2.5 h-2.5" />
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="absolute bottom-1 left-1.5 right-1.5 flex items-center justify-between gap-1 pointer-events-none">
                        <span className="text-[9.5px] font-medium text-zinc-200 truncate">
                          {slot.video_file}
                        </span>
                        <span className="text-[9px] font-bold text-zinc-300 tabular-nums shrink-0">
                          {slot.durasi.toFixed(1)}s
                        </span>
                      </div>

                      {isReordering && (
                        <div className="absolute inset-0 bg-amber-500/20 border border-amber-300/60 flex items-center justify-center pointer-events-none">
                          <GripVertical className="w-5 h-5 text-amber-200 drop-shadow" />
                        </div>
                      )}

                      {isSwiping && !slot.terkunci && (
                        <div
                          className={`absolute inset-0 flex flex-col items-center justify-center gap-0.5 pointer-events-none ${
                            willDelete ? 'bg-rose-600/80' : 'bg-rose-600/45'
                          }`}
                        >
                          <Trash2 className="w-4 h-4 text-white" />
                          <span className="text-[9px] font-extrabold text-white">
                            {willDelete ? 'Lepas' : 'Hapus'}
                          </span>
                        </div>
                      )}
                    </div>

                    {isSelected && !isReordering && !isSwiping && (
                      <>
                        <div
                          data-testid={`clipcut-vertical-trim-left-${idx}`}
                          title="Geser kiri/kanan untuk atur titik mulai klip"
                          onPointerDown={(e) => handleTrimPointerDown(e, idx, 'left')}
                          onPointerMove={handleTrimPointerMove}
                          onPointerUp={handleTrimPointerUp}
                          onPointerCancel={handleTrimPointerUp}
                          className="touch-none absolute -left-2 top-0 bottom-0 w-7 flex items-center justify-start cursor-ew-resize z-20"
                        >
                          <div className="w-2.5 h-7 rounded-l-md bg-white shadow-md flex items-center justify-center">
                            <span className="w-0.5 h-3.5 rounded-full bg-slate-800" />
                          </div>
                        </div>

                        <div
                          data-testid={`clipcut-vertical-trim-right-${idx}`}
                          title="Geser kanan/kiri untuk pangkas durasi adegan"
                          onPointerDown={(e) => handleTrimPointerDown(e, idx, 'right')}
                          onPointerMove={handleTrimPointerMove}
                          onPointerUp={handleTrimPointerUp}
                          onPointerCancel={handleTrimPointerUp}
                          className="touch-none absolute -right-2 top-0 bottom-0 w-7 flex items-center justify-end cursor-ew-resize z-20"
                        >
                          <div className="w-2.5 h-7 rounded-r-md bg-white shadow-md flex items-center justify-center">
                            <span className="w-0.5 h-3.5 rounded-full bg-slate-800" />
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
              {/* CAPCUT-STYLE WHITE '+' ADD CLIP TILE AT END OF TRACK */}
              <button
                type="button"
                data-testid="clipcut-dock-add-clip-btn"
                disabled={uploadingClip}
                aria-label="Tambah Klip Video Baru"
                title="Tambah Klip Video (.mp4 / .mov)"
                onClick={(e) => {
                  e.stopPropagation();
                  addClipInputRef.current?.click();
                }}
                style={{ height: `${trackMetrics.cardHeightPx}px` }}
                className="w-10 shrink-0 rounded-xl bg-white hover:bg-zinc-200 active:scale-95 text-slate-950 flex items-center justify-center shadow-md cursor-pointer transition-all disabled:opacity-45"
              >
                {uploadingClip ? (
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                ) : (
                  <Plus className="w-4 h-4 stroke-[2.75]" />
                )}
              </button>
            </div>

            {/* TRACK 2: VOICE OVER AUDIO STRIP WITH ALIGNED SENTENCE MARKERS */}
            {(hasVoAudio || voMarkers.length > 0) && (
              <div
                data-testid="clipcut-vertical-vo-track"
                onClick={(e) => {
                  const target = e.target as HTMLElement | null;
                  if (!target?.closest('[data-vo-marker="true"]')) {
                    if (isPlayingRef.current) {
                      setLoopingScene(false);
                      previewRef.current?.pause();
                    } else {
                      onSelectSlot(null);
                    }
                  }
                }}
                className="mt-1 rounded-lg bg-emerald-950/60 border border-emerald-500/30 relative overflow-hidden cursor-pointer"
                style={{ width: `${clipsTotalWidth}px`, height: `${trackMetrics.voTrackHeightPx}px` }}
              >
                {/* Real VO Audio Waveform (falls back cleanly to deterministic bars if unavailable) */}
                <div className="pointer-events-none absolute inset-x-1 inset-y-1 flex items-center justify-between gap-[2px] opacity-40 overflow-hidden">
                  {voWaveformPeaks.length > 0
                    ? voWaveformPeaks.map((amp, i) => (
                        <span
                          key={i}
                          className="flex-1 min-w-[2px] max-w-[4px] rounded-full bg-emerald-400"
                          style={{ height: `${Math.round(amp * 94)}%` }}
                        />
                      ))
                    : Array.from({ length: Math.max(24, Math.round(totalTrackWidth / 8)) }).map(
                        (_, i) => (
                          <span
                            key={i}
                            className="w-[3px] rounded-full bg-emerald-400 shrink-0"
                            style={{ height: `${28 + ((i * 37) % 68)}%` }}
                          />
                        )
                      )}
                </div>

                {/* Aligned Spoken Phrases / SRT Sentence Markers */}
                {voMarkers.map((m) => {
                  const leftPx = timeToTrackPx(m.start);
                  const rightPx = Math.max(leftPx + 28, timeToTrackPx(m.end));
                  const widthPx = Math.max(28, rightPx - leftPx - 2);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      data-vo-marker="true"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isPlayingRef.current) {
                          setLoopingScene(false);
                          previewRef.current?.pause();
                          return;
                        }
                        setLoopingScene(false);
                        previewRef.current?.seekToGlobalTime(m.start, { autoplay: false });
                      }}
                      title={`${formatTimecode(m.start)}: ${m.text}`}
                      style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                      className={`absolute top-1 bottom-1 px-1.5 rounded-md border text-[9.5px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                        m.emphasis === 'cta'
                          ? 'bg-amber-500/25 border-amber-400/60 text-amber-200 hover:bg-amber-500/35'
                          : m.emphasis === 'product'
                            ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-100 hover:bg-cyan-500/30'
                            : 'bg-emerald-900/80 border-emerald-400/35 text-emerald-100 hover:bg-emerald-800/80'
                      }`}
                    >
                      <Mic className="w-2.5 h-2.5 shrink-0 opacity-80" />
                      <span
                        className={
                          trackMetrics.voTwoLine
                            ? 'line-clamp-2 text-left leading-tight'
                            : 'truncate'
                        }
                      >
                        {m.text}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
              </div>
            </div>
          </div>
        </div>

        {/* PRECISION MICRO-NUDGE (-0.1s / +0.1s), PLAYHEAD TRIM, & BOOMERANG BAR */}
        {trimPanelOpen && selectedSlot && (() => {
          const durVid = rencana ? getSourceVideoDuration(rencana, selectedSlot.video_id) : 999;
          const remSrc = durVid < 990 ? Math.max(0, durVid - Number(selectedSlot.sumber_mulai)) : 999;
          const maxNormalDur = durVid < 990 ? remSrc * 1.35 : 999;
          const needsBoomerang = !selectedSlot.boomerang && durVid < 990 && selectedSlot.durasi > maxNormalDur + 0.05;
          return (
            <div
              data-testid="clipcut-vertical-precision-trim-bar"
              className="mx-3 mt-1 mb-1.5 px-2.5 py-2 rounded-2xl bg-[#182034] border border-white/15 flex flex-col gap-2 text-[11px] tabular-nums animate-page-enter"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <div className="inline-flex items-center gap-1 bg-white/5 rounded-xl p-1 border border-white/10">
                    <span className="text-[10px] font-bold text-zinc-400 px-1">Mulai</span>
                    <button
                      type="button"
                      data-testid="clipcut-trim-nudge-start-minus"
                      onClick={() => handleMicroNudge('start', -0.1)}
                      className="h-7 px-2 rounded-lg bg-white/10 hover:bg-white/20 font-bold text-white cursor-pointer"
                    >
                      -0.1
                    </button>
                    <span className="px-1 font-extrabold text-sky-300">
                      {selectedSlot.sumber_mulai.toFixed(1)}s
                    </span>
                    <button
                      type="button"
                      data-testid="clipcut-trim-nudge-start-plus"
                      onClick={() => handleMicroNudge('start', 0.1)}
                      className="h-7 px-2 rounded-lg bg-white/10 hover:bg-white/20 font-bold text-white cursor-pointer"
                    >
                      +0.1
                    </button>
                  </div>

                  <div className="inline-flex items-center gap-1 bg-white/5 rounded-xl p-1 border border-white/10">
                    <span className="text-[10px] font-bold text-zinc-400 px-1">Durasi</span>
                    <button
                      type="button"
                      data-testid="clipcut-trim-nudge-dur-minus"
                      onClick={() => handleMicroNudge('durasi', -0.1)}
                      className="h-7 px-2 rounded-lg bg-white/10 hover:bg-white/20 font-bold text-white cursor-pointer"
                    >
                      -0.1
                    </button>
                    <span className="px-1 font-extrabold text-emerald-300">
                      {selectedSlot.durasi.toFixed(1)}s
                    </span>
                    <button
                      type="button"
                      data-testid="clipcut-trim-nudge-dur-plus"
                      onClick={() => handleMicroNudge('durasi', 0.1)}
                      className="h-7 px-2 rounded-lg bg-white/10 hover:bg-white/20 font-bold text-white cursor-pointer"
                    >
                      +0.1
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 ml-auto">
                  <button
                    type="button"
                    data-testid="clipcut-vertical-loop-scene-btn"
                    aria-label={loopingScene ? 'Hentikan putar ulang adegan' : 'Putar ulang adegan ini'}
                    title={loopingScene ? 'Hentikan Ulang Adegan' : 'Putar Ulang Adegan Ini'}
                    onClick={handleToggleLoopScene}
                    className={`h-8 w-8 rounded-xl flex items-center justify-center cursor-pointer ${
                      loopingScene
                        ? 'bg-emerald-500 text-slate-950 shadow'
                        : 'bg-white/10 hover:bg-white/20 text-white'
                    }`}
                  >
                    <Repeat className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Tutup panel presisi"
                    title="Tutup"
                    onClick={() => {
                      setTrimPanelOpen(false);
                      setLoopingScene(false);
                    }}
                    className="h-8 w-8 rounded-xl bg-white/5 hover:bg-white/15 text-zinc-300 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Quick Playhead Trim Row (CapCut style) + Boomerang */}
              <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-white/10">
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    data-testid="clipcut-trim-playhead-left"
                    onClick={() => handleTrimToPlayhead('left')}
                    title="Pangkas bagian kiri adegan hingga posisi playhead putih"
                    className="min-h-[30px] px-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Scissors className="w-3 h-3 text-sky-300" />
                    <span>Kiri</span>
                  </button>
                  <button
                    type="button"
                    data-testid="clipcut-trim-playhead-split"
                    onClick={() => handleSplitAtPlayhead()}
                    title="Pisah adegan tepat di posisi playhead putih"
                    className="min-h-[30px] px-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <SplitSquareHorizontal className="w-3 h-3 text-amber-300" />
                    <span>Pisah</span>
                  </button>
                  <button
                    type="button"
                    data-testid="clipcut-trim-playhead-right"
                    onClick={() => handleTrimToPlayhead('right')}
                    title="Pangkas bagian kanan adegan hingga posisi playhead putih"
                    className="min-h-[30px] px-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Scissors className="w-3 h-3 text-emerald-300" />
                    <span>Kanan</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5 ml-auto">
                  <button
                    type="button"
                    data-testid="clipcut-trim-boomerang-btn"
                    onClick={handleToggleBoomerang}
                    title="Putar klip maju-mundur agar adegan panjang bebas kedip/beku"
                    className={`min-h-[30px] px-2 rounded-lg text-[10.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap border ${
                      selectedSlot.boomerang
                        ? 'bg-cyan-500 text-slate-950 border-cyan-300 shadow'
                        : needsBoomerang
                          ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border-amber-400/50'
                          : 'bg-white/10 hover:bg-white/20 text-zinc-200 border-white/15'
                    }`}
                  >
                    <Repeat className="w-3 h-3" />
                    <span>Maju-Mundur</span>
                  </button>
                  {durVid < 990 && (
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                        needsBoomerang
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'text-zinc-400'
                      }`}
                    >
                      {selectedSlot.boomerang
                        ? `Maju-Mundur · ${remSrc.toFixed(1)}s`
                        : needsBoomerang
                          ? `Klip ${remSrc.toFixed(1)}s (< ${selectedSlot.durasi.toFixed(1)}s)`
                          : `Stok ${remSrc.toFixed(1)}s`}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* COMPACT BEGINNER-FRIENDLY BOTTOM TOOL DOCK */}
        {!trimPanelOpen && (
          <div
            data-testid="clipcut-vertical-bottom-dock"
            className={`mx-2 sm:mx-3 mt-1 pt-1 border-t border-white/10 grid gap-1 ${
              audioStyleState ? 'grid-cols-4' : 'grid-cols-3'
            }`}
          >
            <button
              type="button"
              disabled={!slots.length}
              onClick={() => {
                const targetSlot = selectedSlot || slots[safeSelectedIdx];
                if (!targetSlot) return;
                if (!hasSelection) onSelectSlot(safeSelectedIdx);
                previewRef.current?.pause();
                setLoopingScene(false);
                onOpenSwapModal(targetSlot);
              }}
              className="min-h-[34px] sm:min-h-[36px] px-1 py-0.5 rounded-xl bg-white/5 hover:bg-white/12 disabled:opacity-40 text-zinc-100 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5 text-sky-300 shrink-0" />
              <span className="text-[9.5px] sm:text-[10.5px] font-bold leading-none whitespace-nowrap">Ganti Klip</span>
            </button>

            <button
              type="button"
              disabled={!slots.length}
              onClick={() => {
                if (!hasSelection) onSelectSlot(safeSelectedIdx);
                setTrimPanelOpen(true);
              }}
              className="min-h-[34px] sm:min-h-[36px] px-1 py-0.5 rounded-xl bg-white/5 hover:bg-white/12 disabled:opacity-40 text-zinc-100 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 cursor-pointer transition-colors"
            >
              <Scissors className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <span className="text-[9.5px] sm:text-[10.5px] font-bold leading-none whitespace-nowrap">Pangkas</span>
            </button>

            <button
              type="button"
              data-testid="clipcut-dock-style-btn"
              onClick={() => {
                setAudioStyleOpen(false);
                setDirectOverlayTarget('hook');
              }}
              className={`min-h-[34px] sm:min-h-[36px] px-1 py-0.5 rounded-xl flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 cursor-pointer transition-colors ${
                directOverlayTarget !== null
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-white/5 hover:bg-white/12 text-zinc-100'
              }`}
            >
              <Type
                className={`w-3.5 h-3.5 shrink-0 ${
                  directOverlayTarget !== null ? 'text-slate-950' : 'text-amber-300'
                }`}
              />
              <span className="text-[9.5px] sm:text-[10.5px] font-bold leading-none whitespace-nowrap">Teks</span>
            </button>

            {audioStyleState && (
              <button
                type="button"
                data-testid="clipcut-vertical-audio-style-btn"
                onClick={() => {
                  setHeaderMoreOpen(false);
                  setDirectOverlayTarget(null);
                  setAudioStyleOpen((v) => !v);
                }}
                className={`min-h-[34px] sm:min-h-[36px] px-1 py-0.5 rounded-xl flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 cursor-pointer transition-colors ${
                  audioStyleOpen
                    ? 'bg-cyan-500 text-slate-950'
                    : 'bg-white/5 hover:bg-white/12 text-zinc-100'
                }`}
              >
                <Sliders
                  className={`w-3.5 h-3.5 shrink-0 ${
                    audioStyleOpen ? 'text-slate-950' : 'text-cyan-300'
                  }`}
                />
                <span className="text-[9.5px] sm:text-[10.5px] font-bold leading-none whitespace-nowrap">Audio &amp; Gaya</span>
              </button>
            )}
          </div>
        )}
      </section>

      {/* DIRECT CANVAS OVERLAY MINI-DRAWER (Bottom Sheet) */}
      {directOverlayTarget && (
        <div
          data-testid="clipcut-vertical-overlay-drawer"
          className="fixed inset-x-0 bottom-0 z-[138] bg-[#13192B] border-t border-white/15 rounded-t-3xl shadow-2xl p-4 pb-[calc(env(safe-area-inset-bottom)+16px)] space-y-3 max-w-xl mx-auto animate-page-enter"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex justify-center -mt-1 mb-1">
            <span className="w-10 h-1 rounded-full bg-white/20" />
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/5 border border-white/10">
              {(['hook', 'subtitle', 'cta'] as OverlayCanvasTarget[]).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setDirectOverlayTarget(tab)}
                  className={`min-h-[32px] px-3 rounded-lg text-xs font-extrabold cursor-pointer transition-colors ${
                    directOverlayTarget === tab
                      ? 'bg-blue-600 text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {tab === 'hook' ? 'Hook' : tab === 'subtitle' ? 'Subtitle' : 'CTA'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                onDirectOverlayPatch({}, true);
                setDirectOverlayTarget(null);
              }}
              className="min-h-[32px] px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Terapkan</span>
            </button>
          </div>

          {directOverlayTarget === 'hook' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-zinc-200">Tampilkan Teks Hook</span>
                <button
                  type="button"
                  onClick={() => onDirectOverlayPatch({ hookAktif: !overlaySettings.hookAktif }, false)}
                  className={`min-h-[30px] px-3 rounded-lg text-xs font-extrabold cursor-pointer ${
                    overlaySettings.hookAktif ? 'bg-emerald-500 text-slate-950' : 'bg-white/10 text-zinc-300'
                  }`}
                >
                  {overlaySettings.hookAktif ? 'Aktif' : 'Nonaktif'}
                </button>
              </div>
              <textarea
                rows={2}
                value={overlaySettings.hookText}
                onChange={(e) => onDirectOverlayPatch({ hookText: e.target.value }, false)}
                placeholder="Tulis hook pembuka yang menarik..."
                className="w-full p-2.5 rounded-xl bg-white/5 border border-white/15 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
              <div>
                <span className="block text-[10.5px] font-bold text-zinc-400 mb-1">Warna Kontras</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['kuning', 'merah'] as HookWarna[]).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => onDirectOverlayPatch({ hookWarna: w }, false)}
                      className={`min-h-[34px] rounded-xl text-xs font-extrabold cursor-pointer border ${
                        overlaySettings.hookWarna === w
                          ? 'border-cyan-400 ring-1 ring-cyan-400'
                          : 'border-white/10 opacity-80'
                      } ${w === 'kuning' ? 'bg-amber-400 text-slate-950' : 'bg-rose-600 text-white'}`}
                    >
                      {w === 'kuning' ? 'Kuning' : 'Merah'}
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-[10px] text-zinc-400">
                  Geser teks Hook langsung di canvas preview &amp; tarik sudutnya untuk ubah ukuran.
                </p>
              </div>
            </div>
          )}

          {directOverlayTarget === 'subtitle' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-zinc-200">Tampilkan Subtitle</span>
                <button
                  type="button"
                  onClick={() => onDirectOverlayPatch({ subAktif: !overlaySettings.subAktif }, false)}
                  className={`min-h-[30px] px-3 rounded-lg text-xs font-extrabold cursor-pointer ${
                    overlaySettings.subAktif ? 'bg-emerald-500 text-slate-950' : 'bg-white/10 text-zinc-300'
                  }`}
                >
                  {overlaySettings.subAktif ? 'Aktif' : 'Nonaktif'}
                </button>
              </div>
              <div>
                <span className="block text-[10.5px] font-bold text-zinc-400 mb-1">Ukuran Teks</span>
                <div className="grid grid-cols-3 gap-1">
                  {[
                    { label: 'Kecil', val: 46 },
                    { label: 'Sedang', val: 54 },
                    { label: 'Besar', val: 62 },
                  ].map((sz) => (
                    <button
                      key={sz.val}
                      type="button"
                      onClick={() => onDirectOverlayPatch({ subFontSize: sz.val }, false)}
                      className={`min-h-[34px] rounded-xl text-[11px] font-bold cursor-pointer border ${
                        overlaySettings.subFontSize === sz.val
                          ? 'bg-blue-600 border-blue-400 text-white'
                          : 'bg-white/5 border-white/10 text-zinc-300'
                      }`}
                    >
                      {sz.label}
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-[10px] text-zinc-400">
                  Geser kotak Subtitle langsung di canvas preview untuk memindahkan posisi bebas, atau seret sudutnya / scroll untuk mengubah ukuran.
                </p>
              </div>
            </div>
          )}

          {directOverlayTarget === 'cta' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-zinc-200">Tampilkan Kartu CTA</span>
                <button
                  type="button"
                  onClick={() => onDirectOverlayPatch({ ctaAktif: !overlaySettings.ctaAktif }, false)}
                  className={`min-h-[30px] px-3 rounded-lg text-xs font-extrabold cursor-pointer ${
                    overlaySettings.ctaAktif ? 'bg-emerald-500 text-slate-950' : 'bg-white/10 text-zinc-300'
                  }`}
                >
                  {overlaySettings.ctaAktif ? 'Aktif' : 'Nonaktif'}
                </button>
              </div>
              <input
                type="text"
                value={overlaySettings.ctaText}
                onChange={(e) => onDirectOverlayPatch({ ctaText: e.target.value }, false)}
                placeholder="Teks ajakan beli (mis. Cek Keranjang Kuning)"
                className="w-full h-10 px-3 rounded-xl bg-white/5 border border-white/15 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
              <div>
                <span className="block text-[10.5px] font-bold text-zinc-400 mb-1">Warna Kartu</span>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: 'coral_amber', label: 'Coral', cls: 'bg-orange-500 text-white' },
                      { id: 'emerald_trust', label: 'Emerald', cls: 'bg-emerald-500 text-white' },
                      { id: 'gold_accent', label: 'Gold', cls: 'bg-amber-400 text-slate-950' },
                      { id: 'dark_glass', label: 'Dark', cls: 'bg-slate-900 text-white' },
                    ] as Array<{ id: CtaWarnaTema; label: string; cls: string }>
                  ).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onDirectOverlayPatch({ ctaWarna: c.id }, false)}
                      className={`min-h-[32px] rounded-lg text-[10.5px] font-extrabold cursor-pointer border ${
                        overlaySettings.ctaWarna === c.id
                          ? 'border-cyan-400 ring-1 ring-cyan-400'
                          : 'border-white/10 opacity-85'
                      } ${c.cls}`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-[10px] text-zinc-400">
                  Geser kartu CTA langsung di canvas preview &amp; tarik sudutnya untuk ubah ukuran.
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* AUDIO & GAYA DRAWER */}
      {audioStyleState && (
        <ClipCutVerticalAudioStyleDrawer
          open={audioStyleOpen}
          modeBingkai={modeBingkai}
          efekVignette={efekVignette}
          audioStyleState={audioStyleState}
          bgmFiles={bgmFiles}
          uploadingBgm={uploadingBgm}
          onUploadBgmFiles={onUploadBgmFiles}
          onPatch={onDirectOverlayPatch}
          onClose={() => setAudioStyleOpen(false)}
        />
      )}

      {/* GESTURES & KEYBOARD SHORTCUTS GUIDE */}
      {shortcutHelpOpen && (
        <div
          data-testid="clipcut-vertical-shortcuts-popover"
          onClick={() => setShortcutHelpOpen(false)}
          className="fixed inset-0 z-[142] bg-black/55 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#141A29] border border-white/15 p-4 shadow-2xl space-y-3 text-xs text-white"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-extrabold text-sm">
                <Keyboard className="w-4 h-4 text-cyan-300" />
                <span>Panduan Gestur & Pintasan</span>
              </div>
              <button
                type="button"
                onClick={() => setShortcutHelpOpen(false)}
                className="h-7 w-7 rounded-lg bg-white/5 hover:bg-white/15 flex items-center justify-center text-zinc-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1 text-[11px] pb-2 border-b border-white/10">
              <div className="text-[10.5px] font-extrabold uppercase tracking-wide text-cyan-300 mb-1">
                Gestur Timeline
              </div>
              <div className="flex justify-between gap-2 text-zinc-300">
                <span>Ketuk 2x adegan</span>
                <span className="font-bold text-white">Ganti klip</span>
              </div>
              <div className="flex justify-between gap-2 text-zinc-300">
                <span>Tahan adegan</span>
                <span className="font-bold text-white">Menu cepat / Geser urutan</span>
              </div>
              <div className="flex justify-between gap-2 text-zinc-300">
                <span>Seret tepi putih / Geser atas</span>
                <span className="font-bold text-white">Pangkas / Hapus</span>
              </div>
            </div>
            <div className="space-y-1.5 text-[11.5px]">
              {[
                { key: 'Space', desc: 'Putar / Jeda video pratinjau' },
                { key: '← / →', desc: 'Geser playhead ±0,1 detik (Shift ±0,5 dtk)' },
                { key: 'S', desc: 'Pisah adegan terpilih di posisi playhead' },
                { key: 'Ctrl / ⌘ + Z', desc: 'Urungkan perubahan (Undo)' },
                { key: 'Ctrl / ⌘ + Shift + Z', desc: 'Ulangi perubahan (Redo)' },
                { key: 'Delete / Backspace', desc: 'Hapus adegan yang sedang dipilih' },
                { key: 'Esc', desc: 'Tutup panel aktif atau keluar editor' },
              ].map((row) => (
                <div
                  key={row.key}
                  className="flex items-center justify-between gap-3 py-1 border-b border-white/10 last:border-b-0"
                >
                  <span className="text-zinc-300">{row.desc}</span>
                  <kbd className="px-2 py-0.5 rounded bg-white/10 border border-white/15 font-mono text-[10.5px] font-bold text-cyan-200 whitespace-nowrap shrink-0">
                    {row.key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* QC & SCENE INFO SHEET (Dibuka via tombol QC di Header untuk layar mobile/tablet & audit 1-klik) */}
      {qcPanelOpen && (
        <div
          data-testid="clipcut-vertical-qc-sheet"
          onClick={() => setQcPanelOpen(false)}
          className="fixed inset-0 z-[141] bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-2xl bg-[#141A29] border-t sm:border border-white/15 p-4 pb-[calc(env(safe-area-inset-bottom)+16px)] sm:pb-4 shadow-2xl space-y-3 text-xs text-white animate-page-enter"
          >
            <div className="sm:hidden flex justify-center -mt-1">
              <span className="w-10 h-1 rounded-full bg-white/20" />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-extrabold text-sm">
                <ShieldCheck className="w-4 h-4 text-emerald-300" />
                <span>Info Adegan &amp; Kualitas Video</span>
              </div>
              <button
                type="button"
                aria-label="Tutup info kualitas"
                onClick={() => setQcPanelOpen(false)}
                className="h-7 w-7 rounded-lg bg-white/5 hover:bg-white/15 flex items-center justify-center text-zinc-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {hasSceneInfo && (
              <div className="rounded-xl bg-white/5 border border-white/10 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-white">
                    Adegan #{safeSelectedIdx + 1}
                    {holdTag ? ` · ${holdTag}` : ''}
                  </span>
                  {hasSlotScore && (
                    <span
                      className={`font-extrabold tabular-nums ${
                        isWeakSlot ? 'text-amber-300' : 'text-emerald-300'
                      }`}
                    >
                      Cocok {Math.round(slotScore!)}%
                    </span>
                  )}
                </div>
                <p className={`text-[11px] leading-relaxed ${dualNeedsAction ? 'text-amber-200' : 'text-zinc-300'}`}>
                  {infoText}
                </p>
                {isWeakSlot && selectedSlot && (
                  <button
                    type="button"
                    onClick={() => {
                      setQcPanelOpen(false);
                      previewRef.current?.pause();
                      setLoopingScene(false);
                      onOpenSwapModal(selectedSlot);
                    }}
                    className="h-7 px-2.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 text-amber-200 text-[11px] font-bold cursor-pointer"
                  >
                    Ganti Klip Lemah
                  </button>
                )}
              </div>
            )}

            {(qcCoverage || hasSlotAlignment || revealDiagnostik) && (
              <QcCoveragePanel
                rencana={rencana}
                defaultExpanded={qcCoverageNeedsAction}
                selectedSlotIdx={safeSelectedIdx}
                onSelectSlot={(idx) => {
                  onSelectSlot(idx);
                  setQcPanelOpen(false);
                }}
              />
            )}

            {hasQcDiagnostics ? (
              <div className="rounded-xl bg-white/5 border border-white/10 p-3 space-y-1.5 text-[11px]">
                {typeof dim?.keutuhan_kalimat === 'number' && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-400">Kalimat Utuh</span>
                    <span className="font-bold tabular-nums text-emerald-300">
                      {Math.round(dim.keutuhan_kalimat)}%
                    </span>
                  </div>
                )}
                {typeof dim?.kejelasan_4_pilar === 'number' && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-400">4 Pilar Konten</span>
                    <span className="font-bold tabular-nums text-emerald-300">
                      {Math.round(dim.kejelasan_4_pilar)}%
                    </span>
                  </div>
                )}
                {fourAnchors && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-400">4 Visual Anchors</span>
                      <span
                        className={`font-bold tabular-nums ${
                          fourAnchors.semua_anchor_valid ? 'text-emerald-300' : 'text-amber-300'
                        }`}
                      >
                        {fourAnchors.skor}%
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {(
                        [
                          ['HOOK', 'Hook'],
                          ['SOLUSI_PRODUK', 'Solusi'],
                          ['DETAIL_PRODUK', 'Detail'],
                          ['CTA', 'CTA'],
                        ] as const
                      ).map(([k, label]) => {
                        const st = fourAnchors.ringkasan[k];
                        if (st === 'tidak_ada') return null;
                        return (
                          <span
                            key={k}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              st === 'valid'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {label}: {st === 'valid' ? 'OK' : 'Perlu Cek'}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
                {dualVal?.wajib_dua_kategori && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-400">Keseimbangan Demo · Detail</span>
                    <span
                      className={`font-bold tabular-nums ${
                        dualVal.status === 'valid' ? 'text-emerald-300' : 'text-amber-300'
                      }`}
                    >
                      {dualVal.demo_terpakai} · {dualVal.detail_terpakai}
                    </span>
                  </div>
                )}
                {typeof dim?.bebas_blur_hitam === 'number' && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-400">Bebas Blur / Freeze</span>
                    <span className="font-bold tabular-nums text-emerald-300">
                      {Math.round(dim.bebas_blur_hitam)}%
                    </span>
                  </div>
                )}
                {postQc && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-400">Hasil Pemeriksaan MP4</span>
                    <span className={`font-bold tabular-nums ${postQc.lulus ? 'text-cyan-300' : 'text-amber-300'}`}>
                      {postQc.lulus ? `Lulus ${Math.round(postQc.skor)}%` : `Cek ${Math.round(postQc.skor)}%`}
                    </span>
                  </div>
                )}
                {editingTelemetry && editingTelemetry.held_sentence_count ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-400">Ritme Potongan</span>
                    <span className="font-bold tabular-nums text-zinc-200">
                      {editingTelemetry.editorial_shot_count} Shot · {editingTelemetry.held_sentence_count} Tahan
                    </span>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-[11px] text-zinc-400">
                Jalankan audit kualitas untuk memeriksa sinkronisasi VO, keutuhan kalimat, dan ketajaman klip.
              </p>
            )}

            {(blueprintSyncAudit || panduanVisualPreflight) && (
              <BlueprintSyncPanel
                compact
                defaultExpanded={Boolean(blueprintSyncAudit?.warnings?.length)}
                audit={blueprintSyncAudit}
                preflight={panduanVisualPreflight}
                slots={rencana?.slot}
              />
            )}

            {onRunQualityAudit && (
              <button
                type="button"
                disabled={isAuditingQuality || isRendering}
                onClick={() => {
                  setQcPanelOpen(false);
                  onRunQualityAudit();
                }}
                className="w-full min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {isAuditingQuality ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                )}
                <span>Audit &amp; Perbaiki Otomatis</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Undo Toast for Swipe Delete */}
      {pendingUndoDelete && (
        <div
          data-testid="clipcut-vertical-undo-toast"
          className="fixed bottom-[calc(env(safe-area-inset-bottom)+152px)] left-1/2 -translate-x-1/2 z-[130] px-3.5 py-2 rounded-2xl bg-slate-900/95 border border-white/20 shadow-2xl flex items-center gap-3 text-xs font-bold text-white animate-page-enter"
        >
          <span>Adegan {pendingUndoDelete.slotLabel} dihapus</span>
          <button
            type="button"
            onClick={onUndoDelete}
            className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Urungkan</span>
          </button>
        </div>
      )}
    </div>,
    document.body
  );
};
