/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  X,
  Play,
  Pause,
  RotateCcw,
  Plus,
  Minus,
  Maximize2,
  FlipHorizontal,
  Move,
  Eye,
  PictureInPicture2,
  Type,
  Gauge,
  SlidersHorizontal,
  Check,
  Timer,
  RotateCw,
  Palette,
  Copy,
  Bookmark,
  Trash2,
  Sparkles,
} from 'lucide-react';
import { ScriptItem, ProductBrief } from '../types';
import {
  buildPrompterConcept,
  copyTextSafely,
  extractConceptsAllVisualCuesText,
  extractConceptsHookVisualCueText,
  extractProductKeywords,
  formatConceptDisplayParts,
  formatKeywordSectionsPlainText,
  formatVisualCuesCopyText,
  isHookKeywordSection,
  PrompterConcept,
} from '../utils/prompterFormatter';
import {
  SUBTITLE_PRESETS,
  SubtitlePresetId,
  normalizeSubtitlePresetId,
  getScaledPresetFontSize,
  FocusRectItem,
  MIN_PROMPTER_LINE_HEIGHT,
  MAX_PROMPTER_LINE_HEIGHT,
  normalizePrompterLineHeight,
  getTeleprompterBlockGapPx,
} from '../utils/teleprompterPresets';
import { openDocumentPip, isDocumentPipSupported } from '../utils/teleprompterPip';
import {
  launchAndroidFloatingPrompter,
  loadAndroidPrompterConfig,
  saveAndroidPrompterConfigDebounced,
  flushAndroidPrompterConfig,
  normalizePrompterTextFormat,
  PrompterTextFormat,
} from '../utils/androidPrompterSettings';
import {
  TeleprompterTheme,
  TeleprompterThemeId,
  TELEPROMPTER_THEMES,
  getStoredPrompterTheme,
  saveStoredPrompterTheme,
} from '../utils/teleprompterThemes';
import {
  BUILTIN_TELEPROMPTER_PROFILES,
  PrompterReadingWidth,
  TeleprompterSavedProfile,
  buildScriptProgressKey,
  clampScrollDeltaMs,
  computeEffectiveSpeedPxPerSec,
  computePinchFontSize,
  computeRampUpMultiplier,
  computeScrollProgressRatio,
  deleteCustomTeleprompterProfile,
  findActiveFocusKeyByScrollTop,
  getCrispBodyTextShadow,
  getCrispHighlightTextShadow,
  getEffectiveSurfaceTheme,
  getReadingWidthMaxStyle,
  loadCustomTeleprompterProfiles,
  loadPrompterSessionProgress,
  measureLayoutFocusItems,
  normalizePrompterReadingWidth,
  normalizePrompterSpeed,
  resolveScrollTopFromRatio,
  saveCustomTeleprompterProfile,
  savePrompterSessionProgress,
  stepVirtualScroll,
} from '../utils/teleprompterEngine';

interface TeleprompterModalProps {
  isOpen: boolean;
  onClose: () => void;
  scripts: ScriptItem[];
  initialConceptIndex?: number;
  openToken?: number;
  productBrief?: ProductBrief;
  onOpenFloatingPrompter?: (conceptIdx?: number) => void;
  theme?: TeleprompterTheme;
  onSelectTheme?: (themeId: TeleprompterThemeId) => void;
  onEnsureTeleprompterFormat?: (targetScripts?: ScriptItem[]) => Promise<void>;
  isFormattingTeleprompter?: boolean;
}

type SettingsTab = 'text' | 'scroll' | 'display';

export const TeleprompterModal: React.FC<TeleprompterModalProps> = ({
  isOpen,
  onClose,
  scripts,
  initialConceptIndex = -1,
  openToken = 0,
  productBrief,
  onOpenFloatingPrompter,
  theme: propTheme,
  onSelectTheme,
  onEnsureTeleprompterFormat,
  isFormattingTeleprompter = false,
}) => {
  // Tema teleprompter aktif
  const [internalTheme, setInternalTheme] = useState<TeleprompterTheme>(() => getStoredPrompterTheme());
  const activeTheme = propTheme || internalTheme;
  const isLightTheme = activeTheme.id === 'light_clean';

  useEffect(() => {
    if (propTheme) {
      setInternalTheme(propTheme);
    } else {
      setInternalTheme(getStoredPrompterTheme());
    }
  }, [propTheme, isOpen]);

  const initialConfigRef = useRef(loadAndroidPrompterConfig());

  // State manajemen kontrol prompter
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isCountingDown, setIsCountingDown] = useState<boolean>(false);
  const [countdownValue, setCountdownValue] = useState<number>(3);
  const [countdownEnabled, setCountdownEnabled] = useState<boolean>(
    () => (initialConfigRef.current.countdownSec ?? 3) > 0
  );
  const [countdownDuration, setCountdownDuration] = useState<3 | 5 | 10>(() => {
    const sec = initialConfigRef.current.countdownSec;
    if (sec === 5 || sec === 10) return sec;
    return 3;
  });

  const [speed, setSpeed] = useState<number>(() => normalizePrompterSpeed(initialConfigRef.current.speed ?? 3));
  const [fontSize, setFontSize] = useState<number>(() => Math.max(7, initialConfigRef.current.fontSize ?? 24));
  const [lineHeight, setLineHeight] = useState<number>(() =>
    normalizePrompterLineHeight(initialConfigRef.current.lineHeight)
  );
  const [opacity, setOpacity] = useState<number>(() => initialConfigRef.current.opacity ?? 95);
  const [isMirrored, setIsMirrored] = useState<boolean>(() => Boolean(initialConfigRef.current.isMirrored));
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(() => (initialConfigRef.current.rotation as any) ?? 0);
  const [showFocusZone, setShowFocusZone] = useState<boolean>(() => initialConfigRef.current.showFocusGuide ?? true);
  const [focusZonePosition, setFocusZonePosition] = useState<number>(
    () => initialConfigRef.current.focusGuidePercent ?? 14
  );
  const [isMinimized, setIsMinimized] = useState<boolean>(false);
  const [textFormat, setTextFormat] = useState<PrompterTextFormat>(() =>
    normalizePrompterTextFormat(initialConfigRef.current.textFormat)
  );
  const [showVisualCues, setShowVisualCues] = useState<boolean>(
    () => initialConfigRef.current.showVisualCues !== false
  );
  const [activePresetId, setActivePresetId] = useState<SubtitlePresetId>(() =>
    normalizeSubtitlePresetId(initialConfigRef.current.presetId)
  );

  // Opsi baru seragam lintas mode & platform
  const [readingWidth, setReadingWidth] = useState<PrompterReadingWidth>(() =>
    normalizePrompterReadingWidth(initialConfigRef.current.readingWidth)
  );
  const [textGlowEnabled, setTextGlowEnabled] = useState<boolean>(() =>
    Boolean(initialConfigRef.current.textGlowEnabled)
  );
  const [oledBlack, setOledBlack] = useState<boolean>(() => Boolean(initialConfigRef.current.oledBlack));
  const [zenAutoHide, setZenAutoHide] = useState<boolean>(() => initialConfigRef.current.zenAutoHide !== false);
  const [compactHeader, setCompactHeader] = useState<boolean>(
    () => initialConfigRef.current.compactHeader !== false
  );
  const [wpmCalibrated, setWpmCalibrated] = useState<boolean>(
    () => initialConfigRef.current.wpmCalibrated !== false
  );

  const [settingsTab, setSettingsTab] = useState<SettingsTab>('text');
  const [customProfiles, setCustomProfiles] = useState<TeleprompterSavedProfile[]>(() =>
    loadCustomTeleprompterProfiles()
  );
  const [newProfileName, setNewProfileName] = useState<string>('');
  const [isHudVisible, setIsHudVisible] = useState<boolean>(true);
  const hudHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const effectiveSurface = React.useMemo(
    () => getEffectiveSurfaceTheme(activeTheme, oledBlack),
    [activeTheme, oledBlack]
  );

  // Debounced auto-sync preferensi prompter ke SharedPreferences & localStorage
  useEffect(() => {
    saveAndroidPrompterConfigDebounced({
      ...loadAndroidPrompterConfig(),
      speed,
      fontSize,
      lineHeight,
      opacity,
      textColorHex: effectiveSurface.textColor,
      presetId: activePresetId,
      textFormat,
      showVisualCues,
      themeId: activeTheme.id,
      backgroundColorHex: effectiveSurface.backgroundColor,
      highlightColorHex: activeTheme.highlightColor,
      rotation,
      isMirrored,
      showFocusGuide: showFocusZone,
      focusGuidePercent: focusZonePosition,
      countdownSec: countdownEnabled ? countdownDuration : 0,
      readingWidth,
      textGlowEnabled,
      oledBlack,
      zenAutoHide,
      compactHeader,
      wpmCalibrated,
    });
  }, [
    speed,
    fontSize,
    lineHeight,
    opacity,
    activeTheme,
    effectiveSurface,
    activePresetId,
    textFormat,
    showVisualCues,
    rotation,
    isMirrored,
    showFocusZone,
    focusZonePosition,
    countdownEnabled,
    countdownDuration,
    readingWidth,
    textGlowEnabled,
    oledBlack,
    zenAutoHide,
    compactHeader,
    wpmCalibrated,
  ]);

  const [minimizedPos, setMinimizedPos] = useState<{ x: number; y: number }>(() => {
    if (typeof window !== 'undefined') {
      const safeX = Math.max(12, window.innerWidth - 240);
      return {
        x: Math.min(safeX, 20),
        y: 84,
      };
    }
    return { x: 16, y: 84 };
  });

  const savedScrollTopRef = useRef<number>(0);
  const isMinimizedDraggingRef = useRef<boolean>(false);
  const dragOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const tapFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copiedKeyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusScrollRafRef = useRef<number | null>(null);
  const pinchStartRef = useRef<{ dist: number; fontSize: number } | null>(null);

  const clearTimers = useCallback(() => {
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (tapFeedbackTimerRef.current) {
      clearTimeout(tapFeedbackTimerRef.current);
      tapFeedbackTimerRef.current = null;
    }
    if (copiedKeyTimerRef.current) {
      clearTimeout(copiedKeyTimerRef.current);
      copiedKeyTimerRef.current = null;
    }
    if (hudHideTimerRef.current) {
      clearTimeout(hudHideTimerRef.current);
      hudHideTimerRef.current = null;
    }
    if (focusScrollRafRef.current !== null) {
      cancelAnimationFrame(focusScrollRafRef.current);
      focusScrollRafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
      flushAndroidPrompterConfig();
    };
  }, [clearTimers]);

  const [horizontalAlignment, setHorizontalAlignment] = useState<'center' | 'left' | 'right'>('center');
  const [selectedConceptIndex, setSelectedConceptIndex] = useState<number>(initialConceptIndex);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [tapFeedback, setTapFeedback] = useState<'play' | 'pause' | null>(null);
  const [copiedVisualKey, setCopiedVisualKey] = useState<string | null>(null);
  const [activeFocusKey, setActiveFocusKey] = useState<string | null>(null);

  // Dimensi layar untuk auto-scale rotasi
  const [screenSize, setScreenSize] = useState<{ width: number; height: number }>({
    width: typeof window !== 'undefined' ? window.innerWidth : 360,
    height: typeof window !== 'undefined' ? window.innerHeight : 640,
  });

  useEffect(() => {
    const handleResize = () => {
      setScreenSize({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const rotationScale = React.useMemo(() => {
    if (rotation === 90 || rotation === 270) {
      const minDim = Math.min(screenSize.width, screenSize.height);
      const maxDim = Math.max(screenSize.width, screenSize.height);
      return Math.min(minDim / maxDim, 1);
    }
    return 1;
  }, [rotation, screenSize]);

  // References untuk engine gulir sub-piksel GPU + layout cache
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollInnerWrapperRef = useRef<HTMLDivElement | null>(null);
  const modalContainerRef = useRef<HTMLDivElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number | null>(null);
  const playStartTimeRef = useRef<number | null>(null);
  const virtualScrollTopRef = useRef<number>(0);
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const maxScrollRef = useRef<number>(0);
  const cachedFocusItemsRef = useRef<FocusRectItem[]>([]);
  const lastFocusMeasureTsRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const focusItemElementsRef = useRef<Map<string, HTMLElement>>(new Map());
  const preservedRatioRef = useRef<number | null>(null);

  const registerFocusItem = useCallback((key: string) => (el: HTMLElement | null) => {
    if (el) {
      focusItemElementsRef.current.set(key, el);
    } else {
      focusItemElementsRef.current.delete(key);
    }
  }, []);

  const applySubPixelTransform = useCallback((offsetPx: number) => {
    const wrapper = scrollInnerWrapperRef.current;
    if (!wrapper) return;
    if (offsetPx > 0.001) {
      wrapper.style.transform = `translate3d(0, -${offsetPx.toFixed(3)}px, 0)`;
    } else {
      wrapper.style.transform = '';
    }
  }, []);

  const updateMaxScrollAndFocusCache = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    maxScrollRef.current = Math.max(0, container.scrollHeight - container.clientHeight);
    cachedFocusItemsRef.current = measureLayoutFocusItems(container, focusItemElementsRef.current);
  }, []);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  // Ekstrak keyword nama produk untuk penekanan prompter
  const productKeywords = React.useMemo(() => {
    return extractProductKeywords(productBrief?.name);
  }, [productBrief?.name]);

  const prompterConcepts: PrompterConcept[] = React.useMemo(() => {
    return scripts.map((script, idx) => buildPrompterConcept(script, idx + 1, productKeywords));
  }, [scripts, productKeywords]);

  const activeConcepts = React.useMemo(() => {
    if (selectedConceptIndex >= 0 && selectedConceptIndex < prompterConcepts.length) {
      return [prompterConcepts[selectedConceptIndex]];
    }
    return prompterConcepts;
  }, [prompterConcepts, selectedConceptIndex]);

  const activePreset = React.useMemo(() => {
    return SUBTITLE_PRESETS.find((p) => p.id === activePresetId) || SUBTITLE_PRESETS[0];
  }, [activePresetId]);

  const scriptProgressKey = React.useMemo(
    () => buildScriptProgressKey(prompterConcepts),
    [prompterConcepts]
  );

  // Simpan rasio baca saat menutup atau beralih mode
  const persistCurrentProgress = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const ratio = computeScrollProgressRatio(
      virtualScrollTopRef.current || container.scrollTop,
      maxScrollRef.current || Math.max(0, container.scrollHeight - container.clientHeight)
    );
    savePrompterSessionProgress(scriptProgressKey, ratio, selectedConceptIndex);
  }, [scriptProgressKey, selectedConceptIndex]);

  // Wake Zen HUD saat interaksi
  const wakeHud = useCallback(() => {
    setIsHudVisible(true);
    if (hudHideTimerRef.current) {
      clearTimeout(hudHideTimerRef.current);
      hudHideTimerRef.current = null;
    }
    if (isPlayingRef.current && zenAutoHide && !isSettingsOpen) {
      hudHideTimerRef.current = setTimeout(() => {
        if (isPlayingRef.current) {
          setIsHudVisible(false);
        }
      }, 1500);
    }
  }, [zenAutoHide, isSettingsOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (isPlaying && zenAutoHide && !isSettingsOpen) {
      if (hudHideTimerRef.current) clearTimeout(hudHideTimerRef.current);
      hudHideTimerRef.current = setTimeout(() => {
        setIsHudVisible(false);
      }, 1500);
    } else {
      if (hudHideTimerRef.current) {
        clearTimeout(hudHideTimerRef.current);
        hudHideTimerRef.current = null;
      }
      setIsHudVisible(true);
    }
  }, [isOpen, isPlaying, zenAutoHide, isSettingsOpen]);

  // Reset / muat config saat dibuka
  useEffect(() => {
    if (isOpen) {
      const latest = loadAndroidPrompterConfig();
      setSpeed(normalizePrompterSpeed(latest.speed ?? 3));
      setFontSize(Math.max(7, latest.fontSize ?? 24));
      setLineHeight(normalizePrompterLineHeight(latest.lineHeight));
      setOpacity(latest.opacity ?? 95);
      setIsMirrored(Boolean(latest.isMirrored));
      setRotation((latest.rotation as any) ?? 0);
      setShowFocusZone(latest.showFocusGuide ?? true);
      setFocusZonePosition(latest.focusGuidePercent ?? 14);
      const sec = latest.countdownSec ?? 3;
      setCountdownEnabled(sec > 0);
      if (sec === 5 || sec === 10) setCountdownDuration(sec);
      else if (sec > 0) setCountdownDuration(3);
      setActivePresetId(normalizeSubtitlePresetId(latest.presetId));
      setTextFormat(normalizePrompterTextFormat(latest.textFormat));
      setShowVisualCues(latest.showVisualCues !== false);
      setReadingWidth(normalizePrompterReadingWidth(latest.readingWidth));
      setTextGlowEnabled(Boolean(latest.textGlowEnabled));
      setOledBlack(Boolean(latest.oledBlack));
      setZenAutoHide(latest.zenAutoHide !== false);
      setCompactHeader(latest.compactHeader !== false);
      setWpmCalibrated(latest.wpmCalibrated !== false);

      setIsMinimized(false);
      setSelectedConceptIndex(initialConceptIndex);
      setIsPlaying(false);
      setIsCountingDown(false);
      setIsSettingsOpen(false);
      setIsHudVisible(true);
      virtualScrollTopRef.current = 0;
      applySubPixelTransform(0);

      // Pulihkan posisi baca terakhir jika masih dalam sesi skrip yang sama
      const savedSession = loadPrompterSessionProgress(scriptProgressKey);
      const shouldRestore =
        savedSession &&
        savedSession.ratio > 0.01 &&
        savedSession.conceptIndex === initialConceptIndex;
      preservedRatioRef.current = shouldRestore ? savedSession.ratio : null;

      if (scrollContainerRef.current && !shouldRestore) {
        scrollContainerRef.current.scrollTop = 0;
      }
    }
  }, [isOpen, initialConceptIndex, openToken, scriptProgressKey, applySubPixelTransform]);

  // Tangkap rasio posisi baca sebelum perubahan layout (font/lineHeight/readingWidth/format/rotasi)
  const captureRatioBeforeLayoutChange = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const maxS = Math.max(0, container.scrollHeight - container.clientHeight);
    if (maxS > 0) {
      preservedRatioRef.current = computeScrollProgressRatio(
        virtualScrollTopRef.current || container.scrollTop,
        maxS
      );
    }
  }, []);

  // Trigger AI enrichment silently on demand for Kode Intonasi / Kata Kunci
  useEffect(() => {
    if (!isOpen || !onEnsureTeleprompterFormat) return;
    if (textFormat !== 'intonation' && textFormat !== 'keywords') return;
    const targets =
      selectedConceptIndex >= 0 && selectedConceptIndex < scripts.length
        ? [scripts[selectedConceptIndex]]
        : scripts;
    if (targets.length > 0) {
      void onEnsureTeleprompterFormat(targets);
    }
  }, [isOpen, textFormat, selectedConceptIndex, scripts, onEnsureTeleprompterFormat]);

  const updateActiveFocusLine = useCallback(() => {
    if (!isOpen || !activePreset.isFocusMode || !scrollContainerRef.current) {
      return;
    }
    lastFocusMeasureTsRef.current = performance.now();
    const container = scrollContainerRef.current;
    if (cachedFocusItemsRef.current.length === 0) {
      cachedFocusItemsRef.current = measureLayoutFocusItems(container, focusItemElementsRef.current);
    }
    const nextKey = findActiveFocusKeyByScrollTop(
      cachedFocusItemsRef.current,
      container.scrollTop,
      container.clientHeight,
      focusZonePosition
    );
    if (nextKey) {
      setActiveFocusKey((prev) => (prev === nextKey ? prev : nextKey));
    }
  }, [isOpen, activePreset.isFocusMode, focusZonePosition]);

  const handleReadingScroll = useCallback(() => {
    const container = scrollContainerRef.current;
    if (container && !isProgrammaticScrollRef.current) {
      virtualScrollTopRef.current = container.scrollTop;
      applySubPixelTransform(0);
    }
    isProgrammaticScrollRef.current = false;

    if (!activePreset.isFocusMode) return;
    if (isPlayingRef.current && performance.now() - lastFocusMeasureTsRef.current < 100) {
      return;
    }
    if (focusScrollRafRef.current !== null) return;
    focusScrollRafRef.current = requestAnimationFrame(() => {
      focusScrollRafRef.current = null;
      updateActiveFocusLine();
    });
  }, [activePreset.isFocusMode, updateActiveFocusLine, applySubPixelTransform]);

  // Sinkronkan ResizeObserver & pulihkan rasio scroll setelah layout update
  useEffect(() => {
    if (!isOpen || isMinimized) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const raf = requestAnimationFrame(() => {
      updateMaxScrollAndFocusCache();
      if (preservedRatioRef.current !== null) {
        const targetTop = resolveScrollTopFromRatio(preservedRatioRef.current, maxScrollRef.current);
        isProgrammaticScrollRef.current = true;
        container.scrollTop = targetTop;
        virtualScrollTopRef.current = targetTop;
        applySubPixelTransform(0);
        preservedRatioRef.current = null;
      }
      if (activePreset.isFocusMode) {
        updateActiveFocusLine();
      }
    });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(() => {
        updateMaxScrollAndFocusCache();
      });
      ro.observe(container);
    }
    return () => {
      cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
    };
  }, [
    isOpen,
    isMinimized,
    textFormat,
    showVisualCues,
    fontSize,
    lineHeight,
    readingWidth,
    activePresetId,
    selectedConceptIndex,
    activeConcepts.length,
    rotationScale,
    focusZonePosition,
    updateMaxScrollAndFocusCache,
    activePreset.isFocusMode,
    updateActiveFocusLine,
    applySubPixelTransform,
  ]);

  useEffect(() => {
    if (!isOpen || !activePreset.isFocusMode) {
      setActiveFocusKey(null);
      return;
    }
    const raf = requestAnimationFrame(() => {
      updateActiveFocusLine();
    });
    return () => cancelAnimationFrame(raf);
  }, [
    isOpen,
    activePreset.isFocusMode,
    textFormat,
    showVisualCues,
    fontSize,
    lineHeight,
    readingWidth,
    selectedConceptIndex,
    activeConcepts.length,
    updateActiveFocusLine,
  ]);

  // Kecepatan efektif (selaras ukuran font jika wpmCalibrated aktif)
  const pixelsPerSecond = computeEffectiveSpeedPxPerSec(speed, fontSize, wpmCalibrated);

  const scrollStep = useCallback(
    (timestamp: number) => {
      if (!lastTimeRef.current) {
        lastTimeRef.current = timestamp;
      }
      if (!playStartTimeRef.current) {
        playStartTimeRef.current = timestamp;
      }

      const rawDelta = timestamp - lastTimeRef.current;
      lastTimeRef.current = timestamp;
      const clampedDelta = clampScrollDeltaMs(rawDelta, 50);
      const rampMultiplier = computeRampUpMultiplier(timestamp - playStartTimeRef.current, 300);

      if (isPlayingRef.current && scrollContainerRef.current) {
        const container = scrollContainerRef.current;
        const moveDistance = (pixelsPerSecond * rampMultiplier * clampedDelta) / 1000;
        const maxScroll = maxScrollRef.current;

        const { nextVirtualTop, scrollTopInt, subPixelOffset, reachedEnd } = stepVirtualScroll(
          virtualScrollTopRef.current,
          moveDistance,
          maxScroll
        );

        virtualScrollTopRef.current = nextVirtualTop;
        if (container.scrollTop !== scrollTopInt) {
          isProgrammaticScrollRef.current = true;
          container.scrollTop = scrollTopInt;
        }
        applySubPixelTransform(subPixelOffset);

        if (activePreset.isFocusMode && timestamp - lastFocusMeasureTsRef.current >= 100) {
          updateActiveFocusLine();
        }

        if (reachedEnd) {
          applySubPixelTransform(0);
          setIsPlaying(false);
          lastTimeRef.current = null;
          playStartTimeRef.current = null;
          persistCurrentProgress();
          return;
        }
      }

      if (isPlayingRef.current) {
        animationFrameRef.current = requestAnimationFrame(scrollStep);
      }
    },
    [pixelsPerSecond, applySubPixelTransform, activePreset.isFocusMode, updateActiveFocusLine, persistCurrentProgress]
  );

  useEffect(() => {
    if (isPlaying) {
      updateMaxScrollAndFocusCache();
      if (scrollContainerRef.current) {
        virtualScrollTopRef.current = scrollContainerRef.current.scrollTop;
      }
      lastTimeRef.current = null;
      playStartTimeRef.current = null;
      animationFrameRef.current = requestAnimationFrame(scrollStep);
    } else {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
      lastTimeRef.current = null;
      playStartTimeRef.current = null;
      applySubPixelTransform(0);
      if (isOpen) {
        persistCurrentProgress();
        if (activePreset.isFocusMode) {
          requestAnimationFrame(updateActiveFocusLine);
        }
      }
    }

    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
    };
  }, [
    isPlaying,
    scrollStep,
    updateMaxScrollAndFocusCache,
    isOpen,
    activePreset.isFocusMode,
    updateActiveFocusLine,
    applySubPixelTransform,
    persistCurrentProgress,
  ]);

  const triggerPlay = useCallback(() => {
    clearTimers();
    if (countdownEnabled) {
      setIsCountingDown(true);
      setCountdownValue(countdownDuration);
      countdownTimerRef.current = setInterval(() => {
        setCountdownValue((prev) => {
          if (prev <= 1) {
            if (countdownTimerRef.current) {
              clearInterval(countdownTimerRef.current);
              countdownTimerRef.current = null;
            }
            setIsCountingDown(false);
            setIsPlaying(true);
            setTapFeedback('play');
            if (tapFeedbackTimerRef.current) clearTimeout(tapFeedbackTimerRef.current);
            tapFeedbackTimerRef.current = setTimeout(() => setTapFeedback(null), 450);
            return countdownDuration;
          }
          return prev - 1;
        });
      }, 900);
    } else {
      setIsPlaying(true);
      setTapFeedback('play');
      if (tapFeedbackTimerRef.current) clearTimeout(tapFeedbackTimerRef.current);
      tapFeedbackTimerRef.current = setTimeout(() => setTapFeedback(null), 450);
    }
  }, [countdownEnabled, countdownDuration, clearTimers]);

  const handleTogglePlay = useCallback(() => {
    wakeHud();
    if (isPlaying) {
      clearTimers();
      setIsPlaying(false);
      setTapFeedback('pause');
      if (tapFeedbackTimerRef.current) clearTimeout(tapFeedbackTimerRef.current);
      tapFeedbackTimerRef.current = setTimeout(() => setTapFeedback(null), 450);
    } else if (isCountingDown) {
      clearTimers();
      setIsCountingDown(false);
      setIsPlaying(true);
      setTapFeedback('play');
      if (tapFeedbackTimerRef.current) clearTimeout(tapFeedbackTimerRef.current);
      tapFeedbackTimerRef.current = setTimeout(() => setTapFeedback(null), 450);
    } else {
      triggerPlay();
      setIsSettingsOpen(false);
    }
  }, [isPlaying, isCountingDown, triggerPlay, clearTimers, wakeHud]);

  const handleScreenTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input, select, .no-tap-toggle')) {
      return;
    }
    const selectedText = typeof window !== 'undefined' ? window.getSelection()?.toString().trim() : '';
    if (selectedText) {
      return;
    }
    handleTogglePlay();
  };

  // Pinch-to-zoom font size dengan 2 jari di area baca
  const handleTouchStartReading = (e: React.TouchEvent<HTMLElement>) => {
    wakeHud();
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      pinchStartRef.current = { dist, fontSize };
    }
  };

  const handleTouchMoveReading = (e: React.TouchEvent<HTMLElement>) => {
    if (e.touches.length === 2 && pinchStartRef.current) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const nextFont = computePinchFontSize(
        pinchStartRef.current.fontSize,
        pinchStartRef.current.dist,
        dist,
        7,
        64
      );
      if (nextFont !== fontSize) {
        captureRatioBeforeLayoutChange();
        setFontSize(nextFont);
      }
    }
  };

  const handleTouchEndReading = () => {
    if (pinchStartRef.current) {
      pinchStartRef.current = null;
    }
  };

  const handleReset = useCallback(() => {
    wakeHud();
    clearTimers();
    setIsPlaying(false);
    setIsCountingDown(false);
    virtualScrollTopRef.current = 0;
    applySubPixelTransform(0);
    savePrompterSessionProgress(scriptProgressKey, 0, selectedConceptIndex);
    if (scrollContainerRef.current) {
      isProgrammaticScrollRef.current = true;
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [clearTimers, wakeHud, applySubPixelTransform, scriptProgressKey, selectedConceptIndex]);

  const handleCloseModal = useCallback(() => {
    persistCurrentProgress();
    flushAndroidPrompterConfig();
    onClose();
  }, [persistCurrentProgress, onClose]);

  const handleMinimizedPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    isMinimizedDraggingRef.current = true;
    dragOffsetRef.current = {
      x: e.clientX - minimizedPos.x,
      y: e.clientY - minimizedPos.y,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handleMinimizedPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!isMinimizedDraggingRef.current) return;
    const maxX = Math.max(5, window.innerWidth - 220);
    const maxY = Math.max(60, window.innerHeight - 100);
    const newX = Math.min(Math.max(5, e.clientX - dragOffsetRef.current.x), maxX);
    const newY = Math.min(Math.max(60, e.clientY - dragOffsetRef.current.y), maxY);
    setMinimizedPos({ x: newX, y: newY });
  };

  const handleMinimizedPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    isMinimizedDraggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
  };

  const handleMinimize = useCallback(() => {
    clearTimers();
    setIsPlaying(false);
    setIsCountingDown(false);
    if (scrollContainerRef.current) {
      savedScrollTopRef.current = scrollContainerRef.current.scrollTop;
    }
    if (typeof window !== 'undefined') {
      const maxX = Math.max(10, window.innerWidth - 230);
      const maxY = Math.max(64, window.innerHeight - 120);
      setMinimizedPos((prev) => ({
        x: Math.min(Math.max(12, prev.x), maxX),
        y: Math.min(Math.max(64, prev.y), maxY),
      }));
    }
    setIsMinimized(true);
  }, [clearTimers]);

  const handleRestoreFromMinimize = useCallback(() => {
    setIsMinimized(false);
  }, []);

  useEffect(() => {
    if (!isMinimized && isOpen && savedScrollTopRef.current > 0) {
      const raf = requestAnimationFrame(() => {
        if (scrollContainerRef.current) {
          isProgrammaticScrollRef.current = true;
          scrollContainerRef.current.scrollTop = savedScrollTopRef.current;
          virtualScrollTopRef.current = savedScrollTopRef.current;
        }
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [isMinimized, isOpen]);

  const handleCopyVisualText = useCallback(async (key: string, text: string) => {
    const cleanText = text.trim();
    if (!cleanText) return;
    const ok = await copyTextSafely(cleanText, '');
    if (ok) {
      setCopiedVisualKey(key);
      if (copiedKeyTimerRef.current) clearTimeout(copiedKeyTimerRef.current);
      copiedKeyTimerRef.current = setTimeout(() => {
        setCopiedVisualKey(null);
      }, 1600);
    }
  }, []);

  const hookVisualCueText = React.useMemo(() => {
    return extractConceptsHookVisualCueText(activeConcepts);
  }, [activeConcepts]);

  const allVisualCuesText = React.useMemo(() => {
    return extractConceptsAllVisualCuesText(activeConcepts);
  }, [activeConcepts]);

  // Terapkan profil cepat atau tersimpan
  const handleApplyProfile = useCallback(
    (profile: TeleprompterSavedProfile) => {
      captureRatioBeforeLayoutChange();
      const s = profile.settings;
      setFontSize(s.fontSize);
      setLineHeight(normalizePrompterLineHeight(s.lineHeight));
      setSpeed(normalizePrompterSpeed(s.speed));
      setReadingWidth(normalizePrompterReadingWidth(s.readingWidth));
      setIsMirrored(s.isMirrored);
      setShowFocusZone(s.showFocusGuide);
      setFocusZonePosition(s.focusGuidePercent);
      setOledBlack(s.oledBlack);
      setWpmCalibrated(s.wpmCalibrated);
      setTextGlowEnabled(s.textGlowEnabled);
      setOpacity(s.opacity);
      setActivePresetId(normalizeSubtitlePresetId(s.presetId));
    },
    [captureRatioBeforeLayoutChange]
  );

  const handleSaveProfile = useCallback(() => {
    const next = saveCustomTeleprompterProfile(newProfileName, {
      fontSize,
      lineHeight,
      speed,
      readingWidth,
      isMirrored,
      showFocusGuide: showFocusZone,
      focusGuidePercent: focusZonePosition,
      oledBlack,
      wpmCalibrated,
      textGlowEnabled,
      opacity,
      presetId: activePresetId,
    });
    setCustomProfiles(next);
    setNewProfileName('');
  }, [
    newProfileName,
    fontSize,
    lineHeight,
    speed,
    readingWidth,
    isMirrored,
    showFocusZone,
    focusZonePosition,
    oledBlack,
    wpmCalibrated,
    textGlowEnabled,
    opacity,
    activePresetId,
  ]);

  // Keyboard shortcut listener
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleReset();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (isSettingsOpen) {
          setIsSettingsOpen(false);
        } else if (isCountingDown) {
          clearTimers();
          setIsCountingDown(false);
        } else if (isMinimized) {
          setIsMinimized(false);
        } else {
          handleCloseModal();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        wakeHud();
        setSpeed((prev) => normalizePrompterSpeed(prev + 0.5));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        wakeHud();
        setSpeed((prev) => normalizePrompterSpeed(prev - 0.5));
      } else if (e.key === 'ArrowRight' && scrollContainerRef.current) {
        e.preventDefault();
        wakeHud();
        const nextTop = Math.min(maxScrollRef.current, scrollContainerRef.current.scrollTop + 96);
        scrollContainerRef.current.scrollTop = nextTop;
        virtualScrollTopRef.current = nextTop;
      } else if (e.key === 'ArrowLeft' && scrollContainerRef.current) {
        e.preventDefault();
        wakeHud();
        const nextTop = Math.max(0, scrollContainerRef.current.scrollTop - 96);
        scrollContainerRef.current.scrollTop = nextTop;
        virtualScrollTopRef.current = nextTop;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    handleTogglePlay,
    handleReset,
    clearTimers,
    isSettingsOpen,
    isCountingDown,
    isMinimized,
    handleCloseModal,
    wakeHud,
  ]);

  // Fitur Melayang (Android Service / Document PiP dengan kontrol lengkap / In-App Floating)
  const handleActivateFloating = async () => {
    persistCurrentProgress();
    flushAndroidPrompterConfig();

    const fullText = activeConcepts
      .map((c) => c.title + '\n\n' + c.lines.map((l) => l.rawText).join('\n'))
      .join('\n\n---\n\n');

    // 1. Android native APK
    if (typeof window !== 'undefined' && (window as any).AndroidFloatingBridge) {
      const launched = launchAndroidFloatingPrompter(
        fullText,
        {
          speed,
          fontSize,
          lineHeight,
          opacity,
          textColorHex: effectiveSurface.textColor,
          presetId: activePresetId,
          textFormat,
          showVisualCues,
          themeId: activeTheme.id,
          backgroundColorHex: effectiveSurface.backgroundColor,
          highlightColorHex: activeTheme.highlightColor,
          rotation,
          isMirrored,
          showFocusGuide: showFocusZone,
          focusGuidePercent: focusZonePosition,
          countdownSec: countdownEnabled ? countdownDuration : 0,
          readingWidth,
          textGlowEnabled,
          oledBlack,
          zenAutoHide,
          compactHeader,
          wpmCalibrated,
        },
        activeConcepts
      );
      if (launched) {
        onClose();
        return;
      }
    }

    // 2. Document Picture-in-Picture dengan sub-pixel scroll & kontrol lengkap
    if (isDocumentPipSupported()) {
      try {
        const containerClone = document.createElement('div');
        containerClone.style.display = 'flex';
        containerClone.style.flexDirection = 'column';
        containerClone.style.height = '100vh';
        containerClone.style.backgroundColor = effectiveSurface.backgroundColor;
        containerClone.style.color = effectiveSurface.textColor;
        containerClone.style.fontFamily = activePreset.fontFamily || 'system-ui, sans-serif';

        const scrollWrap = document.createElement('div');
        scrollWrap.style.position = 'relative';
        scrollWrap.style.flex = '1';
        scrollWrap.style.minHeight = '0';
        scrollWrap.style.overflowY = 'auto';
        scrollWrap.style.padding = '24px 18px 140px 18px';
        scrollWrap.style.scrollbarWidth = 'none';

        const innerText = document.createElement('div');
        innerText.style.maxWidth = getReadingWidthMaxStyle(readingWidth);
        innerText.style.margin = '0 auto';
        innerText.style.color = effectiveSurface.textColor;
        innerText.style.fontSize = `${getScaledPresetFontSize(fontSize, activePreset)}px`;
        innerText.style.fontWeight = activePreset.fontWeight;
        innerText.style.lineHeight = String(lineHeight);
        innerText.style.textShadow = getCrispBodyTextShadow(isLightTheme, textGlowEnabled, activePreset.textShadow);
        innerText.style.whiteSpace = 'pre-wrap';
        innerText.style.userSelect = 'text';
        if (isMirrored) innerText.style.transform = 'scaleX(-1)';

        const pipText = activeConcepts
          .map((c) => {
            if (textFormat === 'keywords') {
              return `=== ${c.title} ===\n\n` + formatKeywordSectionsPlainText(c.keywordSections, showVisualCues);
            }
            return (
              `=== ${c.title} ===\n\n` +
              c.lines
                .map((l) => (textFormat === 'original' ? l.rawText : l.tokens.map((t) => t.text).join(' ')))
                .join('\n')
            );
          })
          .join('\n\n------------------------\n\n');
        innerText.innerText = pipText;
        scrollWrap.appendChild(innerText);

        // Bar Kontrol Ringkas PiP
        const pipBar = document.createElement('div');
        pipBar.style.display = 'flex';
        pipBar.style.alignItems = 'center';
        pipBar.style.justifyContent = 'space-between';
        pipBar.style.gap = '8px';
        pipBar.style.padding = '8px 12px';
        pipBar.style.borderTop = `1px solid ${activeTheme.dockBorder}`;
        pipBar.style.backgroundColor = effectiveSurface.dockBg;

        let pipPlaying = false;
        let pipSpeed = speed;
        let pipLastTs: number | null = null;
        let pipStartTs: number | null = null;
        let pipVirtualTop = 0;
        let pipRaf: number | null = null;

        const mkBtn = (label: string) => {
          const btn = document.createElement('button');
          btn.textContent = label;
          btn.style.padding = '6px 10px';
          btn.style.borderRadius = '8px';
          btn.style.border = `1px solid ${activeTheme.dockBorder}`;
          btn.style.backgroundColor = activeTheme.dockBtnBg;
          btn.style.color = activeTheme.dockBtnText;
          btn.style.fontSize = '12px';
          btn.style.fontWeight = '700';
          btn.style.cursor = 'pointer';
          return btn;
        };

        const btnReset = mkBtn('Reset');
        const btnSlow = mkBtn('-');
        const speedBadge = document.createElement('span');
        speedBadge.textContent = `${pipSpeed.toFixed(1)}x`;
        speedBadge.style.fontSize = '12px';
        speedBadge.style.fontWeight = '700';
        const btnFast = mkBtn('+');
        const btnPlay = mkBtn('Mulai');
        btnPlay.style.backgroundColor = activeTheme.accentColor;
        btnPlay.style.color = '#FFFFFF';
        btnPlay.style.borderColor = 'transparent';

        const stepPip = (ts: number) => {
          if (!pipPlaying) return;
          if (!pipLastTs) pipLastTs = ts;
          if (!pipStartTs) pipStartTs = ts;
          const dt = clampScrollDeltaMs(ts - pipLastTs, 50);
          pipLastTs = ts;
          const ramp = computeRampUpMultiplier(ts - pipStartTs, 300);
          const pxSec = computeEffectiveSpeedPxPerSec(pipSpeed, fontSize, wpmCalibrated);
          const maxS = Math.max(0, scrollWrap.scrollHeight - scrollWrap.clientHeight);
          const res = stepVirtualScroll(pipVirtualTop, (pxSec * ramp * dt) / 1000, maxS);
          pipVirtualTop = res.nextVirtualTop;
          if (scrollWrap.scrollTop !== res.scrollTopInt) {
            scrollWrap.scrollTop = res.scrollTopInt;
          }
          innerText.style.transform = `${isMirrored ? 'scaleX(-1) ' : ''}translate3d(0, -${res.subPixelOffset.toFixed(3)}px, 0)`;
          if (res.reachedEnd) {
            pipPlaying = false;
            btnPlay.textContent = 'Mulai';
            return;
          }
          pipRaf = requestAnimationFrame(stepPip);
        };

        btnPlay.onclick = () => {
          pipPlaying = !pipPlaying;
          btnPlay.textContent = pipPlaying ? 'Jeda' : 'Mulai';
          if (pipPlaying) {
            pipVirtualTop = scrollWrap.scrollTop;
            pipLastTs = null;
            pipStartTs = null;
            pipRaf = requestAnimationFrame(stepPip);
          } else if (pipRaf) {
            cancelAnimationFrame(pipRaf);
          }
        };
        btnReset.onclick = () => {
          pipPlaying = false;
          btnPlay.textContent = 'Mulai';
          pipVirtualTop = 0;
          scrollWrap.scrollTop = 0;
          innerText.style.transform = isMirrored ? 'scaleX(-1)' : '';
        };
        btnSlow.onclick = () => {
          pipSpeed = normalizePrompterSpeed(pipSpeed - 0.5);
          speedBadge.textContent = `${pipSpeed.toFixed(1)}x`;
        };
        btnFast.onclick = () => {
          pipSpeed = normalizePrompterSpeed(pipSpeed + 0.5);
          speedBadge.textContent = `${pipSpeed.toFixed(1)}x`;
        };

        pipBar.append(btnReset, btnSlow, speedBadge, btnFast, btnPlay);
        containerClone.append(scrollWrap, pipBar);

        const pipWin = await openDocumentPip(containerClone, {
          width: 400,
          height: 480,
          title: 'Manuskrip Teleprompter',
          backgroundColor: effectiveSurface.backgroundColor,
          onClosed: () => {
            if (pipRaf) cancelAnimationFrame(pipRaf);
          },
        });

        if (pipWin) {
          return;
        }
      } catch (err) {
        console.warn('PiP notice, falling back to in-app floating prompter:', err);
      }
    }

    // 3. Fallback: Buka in-app FloatingTeleprompter
    if (onOpenFloatingPrompter) {
      onOpenFloatingPrompter(selectedConceptIndex);
      onClose();
    }
  };

  if (!isOpen) return null;

  const isChromeHidden = zenAutoHide && isPlaying && !isHudVisible && !isSettingsOpen;
  const readingColumnWidth = getReadingWidthMaxStyle(readingWidth);
  const bodyShadow = getCrispBodyTextShadow(isLightTheme, textGlowEnabled, activePreset.textShadow);
  const highlightShadow = getCrispHighlightTextShadow(isLightTheme, textGlowEnabled);
  const allProfiles = [...BUILTIN_TELEPROMPTER_PROFILES, ...customProfiles];

  return (
    <>
      {/* Mode Minimized */}
      {isMinimized && (
        <div
          style={{
            left: `${minimizedPos.x}px`,
            top: `${minimizedPos.y}px`,
            touchAction: 'none',
          }}
          className={`fixed z-[9999] flex items-center gap-2 px-2.5 py-1.5 rounded-2xl border backdrop-blur-md shadow-2xl select-none transition-colors duration-200 ${
            isLightTheme
              ? 'bg-white/95 text-zinc-900 border-zinc-900/12'
              : 'bg-zinc-900/95 text-zinc-100 border-white/12'
          }`}
        >
          <button
            type="button"
            onPointerDown={handleMinimizedPointerDown}
            onPointerMove={handleMinimizedPointerMove}
            onPointerUp={handleMinimizedPointerUp}
            className={`p-1.5 rounded-[10px] cursor-grab active:cursor-grabbing touch-none select-none flex items-center justify-center shrink-0 ${
              isLightTheme
                ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
            }`}
            title="Tahan dan geser untuk memindahkan posisi teleprompter"
            aria-label="Geser posisi teleprompter"
          >
            <Move className="w-3.5 h-3.5" />
          </button>

          <div
            role="button"
            tabIndex={0}
            onClick={handleRestoreFromMinimize}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleRestoreFromMinimize();
              }
            }}
            className="flex items-center gap-2 cursor-pointer group pr-1 select-none"
            title="Klik untuk membuka kembali ukuran semula"
          >
            <span
              className={`w-2 h-2 rounded-full animate-pulse shrink-0 ${
                isLightTheme ? 'bg-indigo-600' : 'bg-indigo-400'
              }`}
            />
            <span
              className={`text-xs font-bold tracking-wide whitespace-nowrap ${
                isLightTheme ? 'text-indigo-700' : 'text-indigo-300'
              }`}
            >
              Teleprompter KataKlip
            </span>
          </div>

          <button
            type="button"
            onClick={handleRestoreFromMinimize}
            className={`p-1.5 rounded-[10px] cursor-pointer shrink-0 ${
              isLightTheme ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
            }`}
            title="Buka kembali ukuran semula"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsMinimized(false);
              handleCloseModal();
            }}
            className={`p-1.5 rounded-[10px] border cursor-pointer shrink-0 ${
              isLightTheme
                ? 'bg-red-50/80 hover:bg-red-600 border-red-500/20 text-red-600 hover:text-white'
                : 'bg-red-500/12 hover:bg-red-600 border-red-400/20 text-red-300 hover:text-white'
            }`}
            title="Tutup Teleprompter"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div
        ref={modalContainerRef}
        onMouseMove={wakeHud}
        onTouchStart={wakeHud}
        style={{
          display: isMinimized ? 'none' : 'flex',
          backgroundColor: `rgba(${effectiveSurface.bgRgb}, ${opacity / 100})`,
          color: effectiveSurface.textColor,
        }}
        className="fixed inset-0 w-full h-[100dvh] max-h-[100dvh] z-50 flex flex-col font-sans select-none overflow-hidden"
      >
        {/* Tombol Tutup Mengambang di Pojok Kanan Atas (Menyamar saat Zen Mode aktif) */}
        <button
          type="button"
          onClick={handleCloseModal}
          style={{
            top: 'max(env(safe-area-inset-top), 12px)',
            right: 'max(env(safe-area-inset-right), 14px)',
          }}
          className={`no-tap-toggle fixed z-50 flex items-center justify-center w-9 h-9 rounded-full border backdrop-blur-md transition-opacity duration-300 cursor-pointer ${
            isChromeHidden ? 'opacity-0 pointer-events-none' : 'opacity-100'
          } ${
            isLightTheme
              ? 'bg-white/90 hover:bg-red-600 text-zinc-700 hover:text-white border-zinc-900/12 shadow-md'
              : 'bg-zinc-900/85 hover:bg-red-600 text-zinc-200 hover:text-white border-white/12 shadow-xl'
          }`}
          title="Tutup Teleprompter (Esc)"
          aria-label="Tutup Teleprompter"
        >
          <X className="w-4 h-4 stroke-[2.25]" />
        </button>

        {/* STRIP TIPIS ATAS */}
        <div
          style={{
            background: `linear-gradient(90deg, transparent, ${activeTheme.focusLineColor}55, transparent)`,
          }}
          className="w-full h-0.5 shrink-0"
        />

        {/* GARIS PANDUAN FOKUS MATA */}
        {showFocusZone && (
          <div
            style={{ top: `${focusZonePosition}%` }}
            className="pointer-events-none absolute left-0 right-0 z-20 -translate-y-1/2 flex items-center justify-between px-4 sm:px-12"
          >
            <div
              style={{
                background: `linear-gradient(90deg, transparent, ${activeTheme.focusLineColor}99 18%, ${activeTheme.focusLineColor} 50%, ${activeTheme.focusLineColor}99 82%, transparent)`,
              }}
              className="flex-1 h-[1.5px]"
            />
            {(!isPlaying || isSettingsOpen) && (
              <span
                style={{
                  color: activeTheme.accentText,
                  borderColor: isLightTheme ? '#C7D2FE' : 'rgba(99, 102, 241, 0.4)',
                }}
                className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ml-2 ${
                  isLightTheme ? 'bg-white/90' : 'bg-zinc-950/85'
                }`}
              >
                {focusZonePosition}%
              </span>
            )}
          </div>
        )}

        {/* COUNTDOWN OVERLAY */}
        {isCountingDown && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              clearTimers();
              setIsCountingDown(false);
              setIsPlaying(true);
            }}
            className={`absolute inset-0 z-40 flex flex-col items-center justify-center cursor-pointer ${
              isLightTheme ? 'bg-white/92' : 'bg-zinc-950/92'
            }`}
          >
            <div style={{ color: activeTheme.accentColor }} className="text-8xl sm:text-9xl font-black tracking-tight">
              {countdownValue}
            </div>
            <p className={`mt-4 text-sm font-semibold ${isLightTheme ? 'text-zinc-600' : 'text-zinc-300'}`}>
              Ketuk layar untuk langsung mulai
            </p>
          </div>
        )}

        {/* FEEDBACK ANIMASI TAP MULAI / JEDA */}
        {tapFeedback && (
          <div className="absolute inset-0 z-30 pointer-events-none flex items-center justify-center animate-out fade-out zoom-out duration-300">
            <div
              style={{
                borderColor: isLightTheme ? '#A5B4FC' : 'rgba(99, 102, 241, 0.5)',
                color: activeTheme.accentText,
              }}
              className={`p-4 rounded-full border shadow-xl ${isLightTheme ? 'bg-white/95' : 'bg-zinc-900/95'}`}
            >
              {tapFeedback === 'play' ? <Play className="w-8 h-8 fill-current" /> : <Pause className="w-8 h-8 fill-current" />}
            </div>
          </div>
        )}

        {/* MASKING GRADASI ATAS & BAWAH (Fokus penglihatan lembut) */}
        <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
          <div
            aria-hidden="true"
            style={{
              background: `linear-gradient(to bottom, rgba(${effectiveSurface.bgRgb}, 0.88) 0%, rgba(${effectiveSurface.bgRgb}, 0) 100%)`,
            }}
            className="pointer-events-none absolute top-0 left-0 right-0 h-10 z-10"
          />
          <div
            aria-hidden="true"
            style={{
              background: `linear-gradient(to top, rgba(${effectiveSurface.bgRgb}, 0.92) 0%, rgba(${effectiveSurface.bgRgb}, 0) 100%)`,
            }}
            className="pointer-events-none absolute bottom-0 left-0 right-0 h-16 z-10"
          />

          {/* AREA MEMBACA UTAMA */}
          <main
            data-testid="modal-reading-area"
            data-preset-id={activePreset.id}
            onClick={handleScreenTap}
            onScroll={handleReadingScroll}
            onTouchStart={handleTouchStartReading}
            onTouchMove={handleTouchMoveReading}
            onTouchEnd={handleTouchEndReading}
            ref={scrollContainerRef}
            style={{
              scrollBehavior: 'auto',
              transform: rotation !== 0 ? `rotate(${rotation}deg) scale(${rotationScale})` : undefined,
              transformOrigin: 'center center',
              paddingTop: `max(12px, calc(${Math.max(5, focusZonePosition - 6)}%))`,
              paddingBottom: '65dvh',
            }}
            className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 md:px-14 scrollbar-none cursor-pointer"
          >
            <div
              ref={scrollInnerWrapperRef}
              style={{
                willChange: isPlaying ? 'transform' : 'auto',
              }}
            >
              <div
                style={{
                  transform: isMirrored ? 'scaleX(-1)' : undefined,
                  transformOrigin: 'center center',
                  maxWidth: readingColumnWidth,
                }}
                className={`space-y-8 w-full ${
                  horizontalAlignment === 'left'
                    ? 'ml-2 sm:ml-10 mr-auto'
                    : horizontalAlignment === 'right'
                    ? 'mr-2 sm:mr-10 ml-auto'
                    : 'mx-auto'
                }`}
              >
                {activeConcepts.map((concept, cIdx) => {
                  const parts = formatConceptDisplayParts(concept.conceptNumber, concept.title, concept.angle);
                  return (
                    <section key={concept.id} className={`space-y-5 ${cIdx > 0 ? 'mt-8 pt-2' : ''}`}>
                      {cIdx > 0 && (
                        <>
                          <div className="w-full pt-8 flex items-center justify-center select-none">
                            <div
                              className={`w-full border-t border-dashed ${
                                isLightTheme ? 'border-zinc-900/12' : 'border-white/12'
                              }`}
                            />
                          </div>
                          <div className="w-full h-36 select-none pointer-events-none" />
                        </>
                      )}

                      {/* Header Konsep (Mode Ringkas 1 Baris atau Penuh) */}
                      {compactHeader ? (
                        <div
                          data-testid="modal-concept-divider"
                          style={{
                            backgroundColor: isLightTheme ? 'rgba(228, 228, 231, 0.45)' : 'rgba(63, 63, 70, 0.32)',
                            borderColor: isLightTheme ? 'rgba(24, 24, 27, 0.09)' : 'rgba(255, 255, 255, 0.09)',
                            color: activeTheme.cardTextColor,
                          }}
                          className="w-full my-2 px-3.5 py-2 rounded-xl border flex items-center justify-between gap-2 select-none"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              style={{ backgroundColor: activeTheme.accentColor }}
                              className="w-2 h-2 rounded-full shrink-0"
                            />
                            <span
                              style={{ color: activeTheme.cardKickerColor }}
                              className="text-xs font-black tracking-wide shrink-0"
                            >
                              {parts.line1}
                            </span>
                            <span className="text-xs font-semibold truncate opacity-85">· {parts.line2}</span>
                          </div>
                          <span
                            data-testid="modal-concept-meta"
                            style={{ color: activeTheme.secondaryTextColor }}
                            className="text-[11px] font-semibold shrink-0 tabular-nums"
                          >
                            ±{concept.estimatedDuration}s
                          </span>
                        </div>
                      ) : (
                        <div
                          data-testid="modal-concept-divider"
                          style={{
                            backgroundColor: isLightTheme ? 'rgba(228, 228, 231, 0.45)' : 'rgba(63, 63, 70, 0.36)',
                            borderColor: isLightTheme ? 'rgba(24, 24, 27, 0.10)' : 'rgba(255, 255, 255, 0.10)',
                            color: activeTheme.cardTextColor,
                          }}
                          className="w-full my-4 p-4 sm:p-5 rounded-2xl border flex flex-col gap-2 select-none"
                        >
                          <div className="flex items-center justify-between gap-3 w-full">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                style={{ backgroundColor: activeTheme.accentColor }}
                                className={`w-2.5 h-2.5 rounded-full ring-4 shrink-0 ${
                                  isLightTheme ? 'ring-indigo-100' : 'ring-indigo-500/20'
                                }`}
                              />
                              <span
                                style={{ color: activeTheme.cardKickerColor }}
                                className="text-xs sm:text-sm font-black tracking-wide leading-tight truncate"
                              >
                                {parts.line1}
                              </span>
                            </div>
                            <span
                              data-testid="modal-concept-meta"
                              style={{ color: activeTheme.secondaryTextColor }}
                              className="text-xs sm:text-sm font-semibold shrink-0 tabular-nums"
                            >
                              ±{concept.estimatedDuration}s · {concept.wordCount || 0} kata
                            </span>
                          </div>
                          <h2
                            style={{ color: activeTheme.cardTextColor }}
                            className="w-full text-base sm:text-lg md:text-xl font-black tracking-tight leading-snug break-words"
                          >
                            {parts.line2}
                          </h2>
                        </div>
                      )}

                      {/* Konten Skrip */}
                      {textFormat === 'keywords' ? (
                        <div
                          data-testid="modal-keywords-list"
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            rowGap: `${getTeleprompterBlockGapPx(lineHeight, fontSize, false)}px`,
                          }}
                        >
                          {isFormattingTeleprompter && (
                            <div
                              className={`text-[11px] font-semibold flex items-center gap-2 ${
                                isLightTheme ? 'text-indigo-600' : 'text-indigo-400'
                              }`}
                            >
                              <span
                                className={`w-2 h-2 rounded-full animate-pulse ${
                                  isLightTheme ? 'bg-indigo-600' : 'bg-indigo-400'
                                }`}
                              />
                              <span>Menyusun poin kata kunci AI...</span>
                            </div>
                          )}
                          {concept.keywordSections.map((sec, sIdx) => {
                            const effectiveHighlight = isLightTheme
                              ? activePreset.lightHighlightColor
                              : activePreset.highlightColor;
                            const effectiveTextColor = isLightTheme
                              ? activePreset.lightTextColor
                              : activePreset.textColor;
                            const scaledFontSize = getScaledPresetFontSize(fontSize, activePreset);
                            const sectionHeadingSize = Math.max(12, Math.round(scaledFontSize * 0.72));
                            const visualCueSize = Math.max(11, Math.round(fontSize * 0.76));
                            const isHookSection = isHookKeywordSection(sec, sIdx);
                            const visualCopyKey = `${concept.id}-kw-${sec.sectionNumber}-visual`;
                            const visualCopyText = formatVisualCuesCopyText(sec.visualCues);
                            const isVisualCopied = copiedVisualKey === visualCopyKey;
                            const focusKey = `${concept.id}-kw-${sec.sectionNumber}-${sIdx}`;
                            const isFocusActive =
                              activePreset.isFocusMode &&
                              (activeFocusKey === focusKey || (!activeFocusKey && cIdx === 0 && sIdx === 0));

                            let containerClass = 'transition-[opacity,background-color,border-color] duration-200 ';
                            const containerStyle: React.CSSProperties = {
                              fontFamily: activePreset.fontFamily,
                              color: effectiveTextColor,
                              textShadow: bodyShadow,
                            };

                            if (activePreset.isFocusMode) {
                              containerClass += isFocusActive
                                ? `rounded-2xl p-4 sm:p-5 border ${
                                    isLightTheme ? 'border-indigo-500/25 shadow-xs' : 'border-indigo-400/28 shadow-md'
                                  }`
                                : 'rounded-2xl p-4 sm:p-5 border border-transparent';
                              containerStyle.backgroundColor = isFocusActive
                                ? isLightTheme
                                  ? 'rgba(79, 70, 229, 0.08)'
                                  : 'rgba(99, 102, 241, 0.14)'
                                : 'transparent';
                              containerStyle.opacity = isFocusActive ? 1 : 0.38;
                            } else if (activePreset.isCardStyle) {
                              containerClass += `rounded-2xl p-4 sm:p-5 border shadow-xs ${
                                isLightTheme ? 'border-zinc-900/10' : 'border-white/10'
                              }`;
                              containerStyle.backgroundColor = effectiveSurface.cardBg;
                            } else if (activePreset.id === 'studio_bold') {
                              containerClass += `pb-5 border-b ${
                                isLightTheme ? 'border-zinc-900/10' : 'border-white/10'
                              }`;
                            } else {
                              containerClass +=
                                sIdx > 0
                                  ? `pt-4 border-t ${isLightTheme ? 'border-zinc-900/8' : 'border-white/10'}`
                                  : 'pt-1';
                            }

                            return (
                              <div
                                key={focusKey}
                                ref={registerFocusItem(focusKey)}
                                data-focus-key={focusKey}
                                data-focus-active={isFocusActive ? 'true' : 'false'}
                                style={containerStyle}
                                className={containerClass}
                              >
                                <div
                                  style={{
                                    color: effectiveHighlight,
                                    fontSize: `${sectionHeadingSize}px`,
                                    textShadow: highlightShadow,
                                  }}
                                  className="font-black uppercase tracking-wider mb-2.5"
                                >
                                  {sec.sectionNumber}. {sec.sectionTitle}
                                </div>

                                <ul
                                  style={{
                                    fontSize: `${scaledFontSize}px`,
                                    lineHeight: String(lineHeight),
                                    letterSpacing: activePreset.letterSpacing,
                                    fontWeight: activePreset.fontWeight,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    rowGap: `${Math.max(1, Math.round(getTeleprompterBlockGapPx(lineHeight, fontSize, false) * 0.45))}px`,
                                  }}
                                >
                                  {sec.spokenTriggers.map((trigger, tIdx) => (
                                    <li key={tIdx} className="flex items-start gap-2.5">
                                      <span style={{ color: effectiveHighlight }} className="font-black shrink-0">
                                        -
                                      </span>
                                      <span>{trigger}</span>
                                    </li>
                                  ))}
                                </ul>

                                {showVisualCues && sec.visualCues && sec.visualCues.length > 0 && (
                                  <div
                                    data-testid="kw-visual-box"
                                    style={{
                                      borderColor: isLightTheme ? 'rgba(24, 24, 27, 0.14)' : 'rgba(255, 255, 255, 0.14)',
                                      backgroundColor: isLightTheme ? 'rgba(228, 228, 231, 0.45)' : 'rgba(63, 63, 70, 0.36)',
                                    }}
                                    className="mt-3 pt-2.5 px-3 pb-2.5 rounded-xl border border-dashed"
                                  >
                                    <div className="flex items-center justify-between gap-2 mb-1.5">
                                      <div
                                        className={`flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider ${
                                          isLightTheme ? 'text-indigo-600' : 'text-indigo-400'
                                        }`}
                                      >
                                        <Eye className="w-3.5 h-3.5 shrink-0" />
                                        <span>Petunjuk Visual</span>
                                      </div>
                                      <button
                                        type="button"
                                        data-testid={isHookSection ? 'kw-copy-hook-btn' : 'kw-copy-btn'}
                                        onPointerDown={(e) => e.stopPropagation()}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void handleCopyVisualText(visualCopyKey, visualCopyText);
                                        }}
                                        aria-label={
                                          isVisualCopied
                                            ? 'Petunjuk visual tersalin'
                                            : isHookSection
                                            ? 'Salin petunjuk visual bagian Hook'
                                            : `Salin petunjuk visual ${sec.sectionTitle}`
                                        }
                                        className={`no-tap-toggle inline-flex items-center justify-center gap-1 p-1.5 rounded-lg border cursor-pointer shrink-0 ${
                                          isVisualCopied
                                            ? isLightTheme
                                              ? 'bg-emerald-600 border-emerald-600/70 text-white'
                                              : 'bg-emerald-500/25 border-emerald-400/55 text-emerald-200'
                                            : isLightTheme
                                            ? 'bg-white/80 hover:bg-zinc-200/80 border-zinc-900/12 text-zinc-700'
                                            : 'bg-zinc-800/75 hover:bg-zinc-700 border-white/12 text-zinc-200'
                                        }`}
                                      >
                                        {isVisualCopied ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
                                      </button>
                                    </div>
                                    <ul
                                      style={{
                                        fontSize: `${visualCueSize}px`,
                                        lineHeight: '1.4',
                                      }}
                                      className={`space-y-1 font-medium select-text ${
                                        isLightTheme ? 'text-zinc-700' : 'text-zinc-300'
                                      }`}
                                    >
                                      {sec.visualCues.map((cue, cIdx) => (
                                        <li key={cIdx} className="flex items-start gap-2">
                                          <span
                                            className={`font-bold shrink-0 ${
                                              isLightTheme ? 'text-indigo-600' : 'text-indigo-400'
                                            }`}
                                          >
                                            -
                                          </span>
                                          <span>{cue}</span>
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div
                          data-testid="modal-lines-list"
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            rowGap: `${getTeleprompterBlockGapPx(lineHeight, fontSize, false)}px`,
                          }}
                        >
                          {concept.lines.map((line, lIdx) => {
                            const effectiveHighlight = isLightTheme
                              ? activePreset.lightHighlightColor
                              : activePreset.highlightColor;
                            const effectiveTextColor = isLightTheme
                              ? activePreset.lightTextColor
                              : activePreset.textColor;
                            const scaledFontSize = getScaledPresetFontSize(fontSize, activePreset);
                            const focusKey = `${concept.id}-line-${line.id || lIdx}`;
                            const isFocusActive =
                              activePreset.isFocusMode &&
                              (activeFocusKey === focusKey || (!activeFocusKey && cIdx === 0 && lIdx === 0));

                            let lineClass = 'transition-[opacity,background-color,border-color] duration-200 ';
                            const lineStyle: React.CSSProperties = {
                              fontFamily: activePreset.fontFamily,
                              fontSize: `${scaledFontSize}px`,
                              lineHeight: String(lineHeight),
                              letterSpacing: activePreset.letterSpacing,
                              color: effectiveTextColor,
                              textShadow: bodyShadow,
                              fontWeight: activePreset.fontWeight,
                            };

                            if (activePreset.isFocusMode) {
                              lineClass += isFocusActive
                                ? `px-4 py-3 rounded-xl border ${
                                    isLightTheme ? 'border-indigo-500/25 shadow-xs' : 'border-indigo-400/28 shadow-md'
                                  }`
                                : 'px-4 py-3 rounded-xl border border-transparent';
                              lineStyle.backgroundColor = isFocusActive
                                ? isLightTheme
                                  ? 'rgba(79, 70, 229, 0.08)'
                                  : 'rgba(99, 102, 241, 0.14)'
                                : 'transparent';
                              lineStyle.opacity = isFocusActive ? 1 : 0.38;
                            } else if (activePreset.isCardStyle) {
                              lineClass += `p-4 sm:p-5 rounded-2xl border shadow-xs ${
                                isLightTheme ? 'border-zinc-900/10' : 'border-white/10'
                              }`;
                              lineStyle.backgroundColor = effectiveSurface.cardBg;
                            }

                            return (
                              <div
                                key={focusKey}
                                ref={registerFocusItem(focusKey)}
                                data-focus-key={focusKey}
                                data-focus-active={isFocusActive ? 'true' : 'false'}
                                style={lineStyle}
                                className={lineClass}
                              >
                                {activePreset.isCardStyle && (
                                  <div
                                    style={{ color: effectiveHighlight }}
                                    className="text-[10px] font-mono font-bold tracking-wider uppercase mb-1.5 opacity-85 select-none"
                                  >
                                    Bagian {String(lIdx + 1).padStart(2, '0')}
                                  </div>
                                )}
                                {textFormat === 'original' ? (
                                  <span>{line.rawText}</span>
                                ) : (
                                  line.tokens.map((token, tIdx) => {
                                    if (token.type === 'emphasis' || token.type === 'promo' || token.type === 'cta') {
                                      return (
                                        <span
                                          key={tIdx}
                                          style={{
                                            color: effectiveHighlight,
                                            textShadow: highlightShadow,
                                          }}
                                          className="font-black tracking-wide"
                                        >
                                          {token.text}{' '}
                                        </span>
                                      );
                                    }
                                    if (token.type === 'pause-short') {
                                      return (
                                        <span
                                          key={tIdx}
                                          style={{ color: effectiveHighlight }}
                                          className="font-bold mx-1.5 opacity-80 select-none"
                                          title="Jeda Intonasi"
                                        >
                                          /{' '}
                                        </span>
                                      );
                                    }
                                    if (token.type === 'pause-long') {
                                      return (
                                        <span
                                          key={tIdx}
                                          style={{ color: effectiveHighlight }}
                                          className="font-black mx-1.5 opacity-90 select-none"
                                          title="Jeda Intonasi Panjang"
                                        >
                                          //{' '}
                                        </span>
                                      );
                                    }
                                    return <span key={tIdx}>{token.text} </span>;
                                  })
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  );
                })}

                {/* Buffer akhir agar baris terakhir mencapai garis fokus kamera */}
                <div
                  className={`pt-8 pb-6 flex flex-col items-center justify-center text-xs font-semibold gap-2 border-t ${
                    isLightTheme ? 'text-zinc-500 border-zinc-900/10' : 'text-zinc-500 border-white/10'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${isLightTheme ? 'bg-indigo-600' : 'bg-indigo-400'}`} />
                  <span>--- AKHIR SKRIP ---</span>
                  <button
                    type="button"
                    onClick={handleReset}
                    className={`mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs border cursor-pointer ${
                      isLightTheme
                        ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700 border-zinc-900/12'
                        : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-white/12'
                    }`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Kembali ke Atas</span>
                  </button>
                </div>
              </div>
            </div>
          </main>
        </div>

        {/* PANEL PENGATURAN KOMPAK 3 TAB (Bottom Sheet Semi-Transparan agar pratinjau teks tetap terlihat di atas) */}
        {isSettingsOpen && !isPlaying && (
          <div
            data-testid="modal-settings-drawer"
            className={`no-tap-toggle fixed left-1/2 -translate-x-1/2 bottom-[74px] z-50 w-[94vw] max-w-[460px] border rounded-2xl shadow-2xl text-xs max-h-[52dvh] flex flex-col overflow-hidden backdrop-blur-xl ${
              isLightTheme
                ? 'bg-white/94 border-zinc-900/12 text-zinc-800'
                : 'bg-zinc-900/94 border-white/14 text-zinc-200'
            }`}
          >
            {/* Header + 3 Tabs */}
            <div
              className={`px-3 pt-2.5 pb-2 border-b shrink-0 space-y-2 ${
                isLightTheme ? 'border-zinc-900/10 bg-zinc-50/80' : 'border-white/10 bg-zinc-950/70'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className={`font-bold text-xs flex items-center gap-1.5 ${isLightTheme ? 'text-indigo-600' : 'text-indigo-400'}`}>
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Pengaturan Teleprompter</span>
                </span>
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(false)}
                  aria-label="Tutup Pengaturan Teleprompter"
                  className={`p-1 rounded-lg cursor-pointer ${
                    isLightTheme ? 'text-zinc-500 hover:bg-zinc-200' : 'text-zinc-400 hover:bg-zinc-800'
                  }`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className={`grid grid-cols-3 gap-1 p-1 rounded-xl ${isLightTheme ? 'bg-zinc-200/70' : 'bg-zinc-800/80'}`}>
                {(
                  [
                    { id: 'text', label: 'Teks', Icon: Type },
                    { id: 'scroll', label: 'Gulir & Fokus', Icon: Gauge },
                    { id: 'display', label: 'Tampilan', Icon: Palette },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = settingsTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid={`modal-settings-tab-${id}`}
                      onClick={() => setSettingsTab(id)}
                      className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                        active
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : isLightTheme
                          ? 'text-zinc-700 hover:bg-white/60'
                          : 'text-zinc-300 hover:bg-zinc-700/60'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Body Scrollable per Tab */}
            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {/* TAB 1: TEKS */}
              {settingsTab === 'text' && (
                <>
                  {prompterConcepts.length > 1 && (
                    <section data-testid="modal-mobile-concept-switcher" className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold">
                        <span>Pilih Skrip Tampil</span>
                        <span className="opacity-70">
                          {selectedConceptIndex === -1 ? 'Semua' : `Skrip_${String(selectedConceptIndex + 1).padStart(2, '0')}`}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedConceptIndex(-1);
                            handleReset();
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                            selectedConceptIndex === -1
                              ? 'bg-indigo-600 text-white border-indigo-500'
                              : isLightTheme
                              ? 'bg-zinc-50 border-zinc-300 text-zinc-700'
                              : 'bg-zinc-800 border-white/10 text-zinc-300'
                          }`}
                        >
                          Semua
                        </button>
                        {prompterConcepts.slice(0, 6).map((c, idx) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setSelectedConceptIndex(idx);
                              handleReset();
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                              selectedConceptIndex === idx
                                ? 'bg-indigo-600 text-white border-indigo-500'
                                : isLightTheme
                                ? 'bg-zinc-50 border-zinc-300 text-zinc-700'
                                : 'bg-zinc-800 border-white/10 text-zinc-300'
                            }`}
                          >
                            {`Skrip_${String(idx + 1).padStart(2, '0')}`}
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Format Penulisan */}
                  <section className="space-y-1.5">
                    <span className="font-bold text-[11px] block">Format Penulisan Teks</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'original', label: 'Teks Asli' },
                          { id: 'intonation', label: 'Intonasi' },
                          { id: 'keywords', label: 'Kata Kunci' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            captureRatioBeforeLayoutChange();
                            setTextFormat(opt.id);
                          }}
                          className={`py-2 px-2 rounded-xl border text-[11px] font-bold cursor-pointer ${
                            textFormat === opt.id
                              ? 'bg-indigo-600 text-white border-indigo-500'
                              : isLightTheme
                              ? 'bg-zinc-50 border-zinc-200 text-zinc-700'
                              : 'bg-zinc-800/80 border-white/10 text-zinc-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {textFormat === 'keywords' && (
                      <div
                        data-testid="settings-visual-cues-panel"
                        className={`pt-2 mt-1 border-t space-y-2 ${isLightTheme ? 'border-zinc-200' : 'border-white/10'}`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold">Petunjuk Visual Demo</span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={showVisualCues}
                            data-testid="modal-visual-cues-toggle"
                            onClick={() => {
                              captureRatioBeforeLayoutChange();
                              setShowVisualCues((v) => !v);
                            }}
                            className={`relative inline-flex h-5 w-10 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                              showVisualCues ? 'bg-indigo-600' : isLightTheme ? 'bg-zinc-300' : 'bg-zinc-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                                showVisualCues ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                        {(hookVisualCueText || allVisualCuesText) && (
                          <div className="flex gap-1.5">
                            {hookVisualCueText && (
                              <button
                                type="button"
                                onClick={() => void handleCopyVisualText('settings-hook-visual', hookVisualCueText)}
                                className={`flex-1 py-1.5 px-2 rounded-lg text-[10px] font-bold border cursor-pointer ${
                                  isLightTheme ? 'bg-zinc-100 border-zinc-300 text-zinc-800' : 'bg-zinc-800 border-white/12 text-zinc-200'
                                }`}
                              >
                                {copiedVisualKey === 'settings-hook-visual' ? 'Visual Hook Tersalin' : 'Salin Visual Hook'}
                              </button>
                            )}
                            {allVisualCuesText && (
                              <button
                                type="button"
                                onClick={() => void handleCopyVisualText('settings-all-visual', allVisualCuesText)}
                                className={`flex-1 py-1.5 px-2 rounded-lg text-[10px] font-bold border cursor-pointer ${
                                  isLightTheme ? 'bg-zinc-100 border-zinc-300 text-zinc-800' : 'bg-zinc-800 border-white/12 text-zinc-200'
                                }`}
                              >
                                {copiedVisualKey === 'settings-all-visual' ? 'Semua Tersalin' : 'Salin Semua Visual'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </section>

                  {/* Font, Line Height, Reading Width */}
                  <section data-testid="modal-settings-text-style" className="space-y-2.5">
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="font-semibold">Ukuran Font</span>
                        <span className="font-mono font-bold text-indigo-500">{fontSize}px</span>
                      </div>
                      <input
                        type="range"
                        aria-label="Ukuran Font Teleprompter"
                        min="7"
                        max="64"
                        value={fontSize}
                        onChange={(e) => {
                          captureRatioBeforeLayoutChange();
                          setFontSize(Number(e.target.value));
                        }}
                        className="w-full h-1.5 rounded-lg cursor-pointer accent-indigo-600"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="font-semibold">Jarak Antar Baris</span>
                        <span data-testid="modal-line-height-value" className="font-mono font-bold text-indigo-500">
                          {lineHeight.toFixed(2)}x
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Jarak Antar Baris Teleprompter"
                        data-testid="modal-line-height-slider"
                        min={MIN_PROMPTER_LINE_HEIGHT}
                        max={MAX_PROMPTER_LINE_HEIGHT}
                        step="0.05"
                        value={lineHeight}
                        onChange={(e) => {
                          captureRatioBeforeLayoutChange();
                          setLineHeight(normalizePrompterLineHeight(e.target.value));
                        }}
                        className="w-full h-1.5 rounded-lg cursor-pointer accent-indigo-600"
                      />
                    </div>

                    <div className="space-y-1">
                      <span className="font-semibold text-[11px] block">Lebar Kolom Baca</span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'narrow', label: 'Sempit (28ch)' },
                            { id: 'medium', label: 'Sedang (38ch)' },
                            { id: 'wide', label: 'Lebar (52ch)' },
                          ] as const
                        ).map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() => {
                              captureRatioBeforeLayoutChange();
                              setReadingWidth(w.id);
                            }}
                            className={`py-1.5 px-2 rounded-lg border text-[10px] font-bold cursor-pointer ${
                              readingWidth === w.id
                                ? 'bg-indigo-600 text-white border-indigo-500'
                                : isLightTheme
                                ? 'bg-zinc-50 border-zinc-200 text-zinc-700'
                                : 'bg-zinc-800/80 border-white/10 text-zinc-300'
                            }`}
                          >
                            {w.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 4 Gaya Teks */}
                    <div className="space-y-1.5">
                      <span className="font-semibold text-[11px] block">Gaya Teks (4 Mode)</span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {SUBTITLE_PRESETS.map((preset) => {
                          const isSelected = preset.id === activePresetId;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              data-testid={`preset-option-${preset.id}`}
                              onClick={() => {
                                captureRatioBeforeLayoutChange();
                                setActivePresetId(preset.id);
                              }}
                              className={`p-2 rounded-xl border text-left cursor-pointer ${
                                isSelected
                                  ? 'bg-indigo-600/15 border-indigo-500'
                                  : isLightTheme
                                  ? 'bg-zinc-50 border-zinc-200'
                                  : 'bg-zinc-800/80 border-white/10'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[11px] font-bold truncate">{preset.shortLabel}</span>
                                {isSelected && <Check className="w-3.5 h-3.5 text-indigo-500 shrink-0" />}
                              </div>
                              <p className="text-[9.5px] opacity-70 truncate mt-0.5">{preset.badgeTag}</p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </section>
                </>
              )}

              {/* TAB 2: GULIR & FOKUS */}
              {settingsTab === 'scroll' && (
                <>
                  <section data-testid="modal-settings-speed" className="space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold">Kecepatan Gulir (Langkah 0.5x)</span>
                      <span data-testid="modal-speed-value" className="font-mono font-bold text-indigo-500">
                        {speed.toFixed(1)}x
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid="modal-speed-dec-btn"
                        onClick={() => setSpeed((prev) => normalizePrompterSpeed(prev - 0.5))}
                        disabled={speed <= 1}
                        aria-label="Perlambat Kecepatan"
                        className={`w-8 h-8 flex items-center justify-center rounded-lg border disabled:opacity-35 cursor-pointer ${
                          isLightTheme ? 'bg-zinc-50 border-zinc-300' : 'bg-zinc-800 border-white/12'
                        }`}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="range"
                        aria-label="Kecepatan Gulir Teleprompter"
                        data-testid="modal-speed-slider"
                        min="1"
                        max="10"
                        step="0.5"
                        value={speed}
                        onChange={(e) => setSpeed(normalizePrompterSpeed(e.target.value))}
                        className="flex-1 h-1.5 rounded-lg cursor-pointer accent-indigo-600"
                      />
                      <button
                        type="button"
                        data-testid="modal-speed-inc-btn"
                        onClick={() => setSpeed((prev) => normalizePrompterSpeed(prev + 0.5))}
                        disabled={speed >= 10}
                        aria-label="Percepat Kecepatan"
                        className={`w-8 h-8 flex items-center justify-center rounded-lg border disabled:opacity-35 cursor-pointer ${
                          isLightTheme ? 'bg-zinc-50 border-zinc-300' : 'bg-zinc-800 border-white/12'
                        }`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <div>
                        <span className="text-[11px] font-semibold block">Kalibrasi Laju Mengikuti Ukuran Font</span>
                        <span className="text-[10px] opacity-70">Ritme baca tetap konsisten saat huruf diperbesar</span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={wpmCalibrated}
                        onClick={() => setWpmCalibrated((v) => !v)}
                        className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                          wpmCalibrated ? 'bg-indigo-600' : isLightTheme ? 'bg-zinc-300' : 'bg-zinc-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                            wpmCalibrated ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </section>

                  <section data-testid="modal-settings-countdown" className={`pt-2 border-t space-y-2 ${isLightTheme ? 'border-zinc-200' : 'border-white/10'}`}>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold flex items-center gap-1.5">
                        <Timer className="w-3.5 h-3.5 text-indigo-500" />
                        Hitung Mundur Sebelum Mulai
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={countdownEnabled}
                        onClick={() => setCountdownEnabled((v) => !v)}
                        className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                          countdownEnabled ? 'bg-indigo-600' : isLightTheme ? 'bg-zinc-300' : 'bg-zinc-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                            countdownEnabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                    {countdownEnabled && (
                      <div className="grid grid-cols-3 gap-1.5">
                        {([3, 5, 10] as const).map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => setCountdownDuration(sec)}
                            className={`py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                              countdownDuration === sec
                                ? 'bg-indigo-600 text-white border-indigo-500'
                                : isLightTheme
                                ? 'bg-zinc-50 border-zinc-200 text-zinc-700'
                                : 'bg-zinc-800 border-white/10 text-zinc-300'
                            }`}
                          >
                            {sec} Detik
                          </button>
                        ))}
                      </div>
                    )}
                  </section>

                  <section data-testid="modal-settings-camera-guide" className={`pt-2 border-t space-y-2 ${isLightTheme ? 'border-zinc-200' : 'border-white/10'}`}>
                    <div data-testid="modal-camera-guide-section" className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold">Garis Panduan Mata ke Kamera</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={showFocusZone}
                          data-testid="modal-camera-guide-switch"
                          onClick={() => setShowFocusZone((z) => !z)}
                          className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                            showFocusZone ? 'bg-indigo-600' : isLightTheme ? 'bg-zinc-300' : 'bg-zinc-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                              showFocusZone ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                      <div className="flex justify-between text-[10px]">
                        <span className="opacity-75">Posisi Vertikal Garis Fokus</span>
                        <span className="font-mono font-bold text-indigo-500">{focusZonePosition}%</span>
                      </div>
                      <input
                        type="range"
                        aria-label="Posisi Garis Panduan Kamera"
                        data-testid="modal-camera-guide-slider"
                        min="5"
                        max="75"
                        value={focusZonePosition}
                        disabled={!showFocusZone}
                        onChange={(e) => setFocusZonePosition(Number(e.target.value))}
                        className="w-full h-1.5 rounded-lg cursor-pointer accent-indigo-600 disabled:opacity-40"
                      />
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] font-semibold flex items-center gap-1.5">
                        <FlipHorizontal className="w-3.5 h-3.5" />
                        Mirror Kaca Teleprompter
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isMirrored}
                        onClick={() => setIsMirrored((m) => !m)}
                        className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                          isMirrored ? 'bg-indigo-600' : isLightTheme ? 'bg-zinc-300' : 'bg-zinc-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                            isMirrored ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </section>
                </>
              )}

              {/* TAB 3: TAMPILAN & PROFIL */}
              {settingsTab === 'display' && (
                <>
                  {/* Tema Gelap / Terang */}
                  <section data-testid="modal-settings-theme" className="space-y-1.5">
                    <span className="text-[11px] font-bold block">Tema Layar</span>
                    <div className="grid grid-cols-2 gap-2">
                      {Object.values(TELEPROMPTER_THEMES).map((t) => {
                        const isSelected = activeTheme.id === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              const updated = saveStoredPrompterTheme(t.id);
                              setInternalTheme(updated);
                              if (onSelectTheme) onSelectTheme(t.id);
                            }}
                            className={`p-2 rounded-xl border text-left cursor-pointer flex items-center gap-2 ${
                              isSelected
                                ? 'bg-indigo-600/15 border-indigo-500'
                                : isLightTheme
                                ? 'bg-zinc-50 border-zinc-200'
                                : 'bg-zinc-800/80 border-white/10'
                            }`}
                          >
                            <span
                              style={{ backgroundColor: t.previewSwatch.bg, color: t.previewSwatch.text }}
                              className="w-6 h-6 rounded-full border border-white/15 flex items-center justify-center text-[10px] font-black shrink-0"
                            >
                              T
                            </span>
                            <span className="text-[11px] font-bold truncate">{t.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  {/* Transparansi & Toggle Tampilan */}
                  <section className="space-y-2">
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="font-semibold">Transparansi Latar</span>
                        <span className="font-mono font-bold text-indigo-500">{opacity}%</span>
                      </div>
                      <input
                        type="range"
                        min="10"
                        max="100"
                        value={opacity}
                        onChange={(e) => setOpacity(Number(e.target.value))}
                        className="w-full h-1.5 rounded-lg cursor-pointer accent-indigo-600"
                      />
                    </div>

                    {!isLightTheme && (
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-[11px] font-semibold block">Latar OLED Hitam Pekat (#000)</span>
                          <span className="text-[10px] opacity-70">Hemat baterai & ideal untuk rig kaca</span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={oledBlack}
                          onClick={() => setOledBlack((v) => !v)}
                          className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                            oledBlack ? 'bg-indigo-600' : 'bg-zinc-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                              oledBlack ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    )}

                    {!isLightTheme && (
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-[11px] font-semibold block flex items-center gap-1">
                            <Sparkles className="w-3 h-3 text-indigo-400" />
                            Efek Pijar Teks (Glow)
                          </span>
                          <span className="text-[10px] opacity-70">Matikan agar huruf jauh lebih tajam</span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={textGlowEnabled}
                          onClick={() => setTextGlowEnabled((v) => !v)}
                          className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                            textGlowEnabled ? 'bg-indigo-600' : 'bg-zinc-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                              textGlowEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    )}

                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-[11px] font-semibold block">Mode Fokus Otomatis (Zen HUD)</span>
                        <span className="text-[10px] opacity-70">Sembunyikan tombol saat teks berjalan</span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={zenAutoHide}
                        onClick={() => setZenAutoHide((v) => !v)}
                        className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                          zenAutoHide ? 'bg-indigo-600' : isLightTheme ? 'bg-zinc-300' : 'bg-zinc-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                            zenAutoHide ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold">Header Judul Skrip Ringkas</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={compactHeader}
                        onClick={() => setCompactHeader((v) => !v)}
                        className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                          compactHeader ? 'bg-indigo-600' : isLightTheme ? 'bg-zinc-300' : 'bg-zinc-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                            compactHeader ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </section>

                  {/* Profil Cepat & Simpan Profil */}
                  <section className={`pt-2 border-t space-y-2 ${isLightTheme ? 'border-zinc-200' : 'border-white/10'}`}>
                    <span className="text-[11px] font-bold flex items-center gap-1.5">
                      <Bookmark className="w-3.5 h-3.5 text-indigo-500" />
                      Profil Setelan Cepat
                    </span>
                    <div className="grid grid-cols-1 gap-1.5">
                      {allProfiles.map((prof) => (
                        <div key={prof.id} className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleApplyProfile(prof)}
                            className={`flex-1 p-2 rounded-xl border text-left cursor-pointer ${
                              isLightTheme ? 'bg-zinc-50 hover:bg-zinc-100 border-zinc-200' : 'bg-zinc-800/80 hover:bg-zinc-800 border-white/10'
                            }`}
                          >
                            <div className="text-[11px] font-bold">{prof.name}</div>
                            <div className="text-[9.5px] opacity-70 truncate">{prof.tagline}</div>
                          </button>
                          {!prof.isBuiltIn && (
                            <button
                              type="button"
                              onClick={() => setCustomProfiles(deleteCustomTeleprompterProfile(prof.id))}
                              aria-label={`Hapus profil ${prof.name}`}
                              className="p-2 rounded-xl border border-red-500/20 text-red-400 hover:bg-red-500/15 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5 pt-1">
                      <input
                        type="text"
                        value={newProfileName}
                        onChange={(e) => setNewProfileName(e.target.value)}
                        placeholder="Nama profil baru..."
                        className={`flex-1 px-2.5 py-1.5 rounded-lg border text-[11px] outline-none ${
                          isLightTheme ? 'bg-white border-zinc-300 text-zinc-900' : 'bg-zinc-950 border-white/12 text-white'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={handleSaveProfile}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-[11px] font-bold cursor-pointer shrink-0"
                      >
                        Simpan
                      </button>
                    </div>
                  </section>
                </>
              )}
            </div>
          </div>
        )}

        {/* KONTROL CEPAT ZONA JEMPOL (Kecepatan +/- 0.5x & Font +/-) */}
        <div
          className={`no-tap-toggle fixed left-1/2 -translate-x-1/2 bottom-[70px] z-30 flex items-center gap-2 px-2.5 py-1 rounded-full border backdrop-blur-md shadow-lg transition-opacity duration-300 ${
            isSettingsOpen || isChromeHidden ? 'opacity-0 pointer-events-none' : 'opacity-95'
          } ${
            isLightTheme
              ? 'bg-white/90 border-zinc-900/12 text-zinc-800'
              : 'bg-zinc-900/85 border-white/12 text-zinc-200'
          }`}
        >
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                wakeHud();
                setSpeed((p) => normalizePrompterSpeed(p - 0.5));
              }}
              aria-label="Kurangi Kecepatan"
              className="w-6 h-6 rounded-full flex items-center justify-center hover:bg-indigo-500/15 cursor-pointer"
            >
              <Minus className="w-3 h-3" />
            </button>
            <span className="text-[11px] font-mono font-bold min-w-[34px] text-center">{speed.toFixed(1)}x</span>
            <button
              type="button"
              onClick={() => {
                wakeHud();
                setSpeed((p) => normalizePrompterSpeed(p + 0.5));
              }}
              aria-label="Tambah Kecepatan"
              className="w-6 h-6 rounded-full flex items-center justify-center hover:bg-indigo-500/15 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
          <span className="w-px h-3.5 bg-current opacity-20" />
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                wakeHud();
                captureRatioBeforeLayoutChange();
                setFontSize((f) => Math.max(7, f - 2));
              }}
              aria-label="Perkecil Font"
              className="px-1.5 h-6 rounded-full text-[10px] font-bold hover:bg-indigo-500/15 cursor-pointer"
            >
              A-
            </button>
            <span className="text-[11px] font-mono font-semibold opacity-80">{fontSize}</span>
            <button
              type="button"
              onClick={() => {
                wakeHud();
                captureRatioBeforeLayoutChange();
                setFontSize((f) => Math.min(64, f + 2));
              }}
              aria-label="Perbesar Font"
              className="px-1.5 h-6 rounded-full text-[10px] font-bold hover:bg-indigo-500/15 cursor-pointer"
            >
              A+
            </button>
          </div>
        </div>

        {/* DOCK NAVIGASI BAWAH MONOKROM BERSIH (3 KELOMPOK: 3 + 3 + 2) */}
        <footer
          data-testid="modal-bottom-dock"
          style={{
            backgroundColor: effectiveSurface.dockBg,
            borderTopColor: activeTheme.dockBorder,
          }}
          className={`no-tap-toggle relative z-30 px-3 sm:px-6 py-2.5 border-t shrink-0 pb-[max(env(safe-area-inset-bottom),10px)] transition-opacity duration-300 ${
            isChromeHidden ? 'opacity-15 hover:opacity-100 focus-within:opacity-100' : 'opacity-100'
          }`}
        >
          <div className="max-w-5xl mx-auto flex items-center justify-between gap-6 sm:gap-16 md:gap-24 w-full">
            {/* KELOMPOK KIRI */}
            <div data-testid="modal-dock-left" className="flex items-center gap-[clamp(4px,1vw,8px)] shrink-0">
              <button
                type="button"
                data-testid="modal-dock-move-btn"
                onClick={() =>
                  setHorizontalAlignment((prev) => (prev === 'center' ? 'left' : prev === 'left' ? 'right' : 'center'))
                }
                aria-label={`Geser Perataan Teks (${horizontalAlignment})`}
                className={`w-[clamp(30px,8vw,40px)] h-[clamp(30px,8vw,40px)] flex items-center justify-center rounded-[10px] border cursor-pointer shrink-0 ${
                  isLightTheme
                    ? 'bg-white hover:bg-zinc-100 border-zinc-900/12 text-zinc-700'
                    : 'bg-zinc-900 hover:bg-zinc-800 border-white/12 text-zinc-200'
                }`}
                title="Geser Perataan Kolom Baca"
              >
                <Move className="w-[clamp(14px,3.6vw,18px)] h-[clamp(14px,3.6vw,18px)]" />
              </button>

              <button
                type="button"
                data-testid="modal-dock-rotate-btn"
                onClick={() => {
                  captureRatioBeforeLayoutChange();
                  setRotation((prev) => ((prev + 90) % 360) as 0 | 90 | 180 | 270);
                }}
                aria-label={`Ubah Rotasi Teleprompter (${rotation} derajat)`}
                className={`w-[clamp(30px,8vw,40px)] h-[clamp(30px,8vw,40px)] flex items-center justify-center rounded-[10px] border cursor-pointer relative shrink-0 ${
                  rotation !== 0
                    ? 'bg-indigo-600/15 border-indigo-400/40 text-indigo-400'
                    : isLightTheme
                    ? 'bg-white hover:bg-zinc-100 border-zinc-900/12 text-zinc-700'
                    : 'bg-zinc-900 hover:bg-zinc-800 border-white/12 text-zinc-200'
                }`}
                title={`Rotasi Teleprompter (${rotation}°)`}
              >
                <RotateCw className="w-[clamp(14px,3.6vw,18px)] h-[clamp(14px,3.6vw,18px)]" />
                {rotation !== 0 && (
                  <span className="absolute -top-1 -right-1 text-[8px] font-bold bg-indigo-600 text-white px-1 rounded-full leading-tight">
                    {rotation}°
                  </span>
                )}
              </button>

              <button
                type="button"
                data-testid="modal-dock-reset-btn"
                onClick={handleReset}
                aria-label="Mulai dari Awal"
                className={`w-[clamp(30px,8vw,40px)] h-[clamp(30px,8vw,40px)] flex items-center justify-center rounded-[10px] border cursor-pointer shrink-0 ${
                  isLightTheme
                    ? 'bg-white hover:bg-zinc-100 border-zinc-900/12 text-zinc-700'
                    : 'bg-zinc-900 hover:bg-zinc-800 border-white/12 text-zinc-200'
                }`}
                title="Mulai dari Awal (R)"
              >
                <RotateCcw className="w-[clamp(14px,3.6vw,18px)] h-[clamp(14px,3.6vw,18px)]" />
              </button>
            </div>

            {/* KELOMPOK TENGAH */}
            <div data-testid="modal-dock-center" className="flex items-center gap-[clamp(4px,1vw,8px)] justify-center shrink-0">
              <button
                type="button"
                onClick={() => setIsSettingsOpen((prev) => !prev)}
                aria-label="Menu Pengaturan Teleprompter"
                data-testid="modal-settings-toggle"
                className={`w-[clamp(30px,8vw,40px)] h-[clamp(30px,8vw,40px)] flex items-center justify-center rounded-[10px] border cursor-pointer shrink-0 ${
                  isSettingsOpen
                    ? 'bg-indigo-600/20 border-indigo-400/50 text-indigo-400'
                    : isLightTheme
                    ? 'bg-white hover:bg-zinc-100 border-zinc-900/12 text-zinc-700'
                    : 'bg-zinc-900 hover:bg-zinc-800 border-white/12 text-zinc-200'
                }`}
                title="Pengaturan"
              >
                <SlidersHorizontal className="w-[clamp(14px,3.6vw,18px)] h-[clamp(14px,3.6vw,18px)]" />
              </button>

              <button
                type="button"
                data-testid="modal-dock-play-btn"
                onClick={handleTogglePlay}
                aria-label={isPlaying ? 'Jeda Teks' : 'Mulai Teks'}
                className="w-[clamp(36px,9.5vw,48px)] h-[clamp(30px,8vw,40px)] flex items-center justify-center rounded-[10px] border border-indigo-400/30 font-extrabold bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/25 cursor-pointer active:opacity-85 shrink-0"
                title={isPlaying ? 'Jeda (Space)' : 'Mulai (Space)'}
              >
                {isPlaying ? (
                  <Pause className="w-[clamp(14px,3.8vw,19px)] h-[clamp(14px,3.8vw,19px)] fill-white" />
                ) : (
                  <Play className="w-[clamp(14px,3.8vw,19px)] h-[clamp(14px,3.8vw,19px)] fill-white ml-0.5" />
                )}
              </button>

              <button
                type="button"
                data-testid="modal-dock-mode-btn"
                onClick={handleActivateFloating}
                aria-label="Buka Mode Melayang"
                className={`w-[clamp(30px,8vw,40px)] h-[clamp(30px,8vw,40px)] flex items-center justify-center rounded-[10px] border cursor-pointer shrink-0 ${
                  isLightTheme
                    ? 'bg-white hover:bg-zinc-100 border-zinc-900/12 text-zinc-700'
                    : 'bg-zinc-900 hover:bg-zinc-800 border-white/12 text-zinc-200'
                }`}
                title="Buka Mode Melayang (PiP / Overlay)"
              >
                <PictureInPicture2 className="w-[clamp(14px,3.6vw,18px)] h-[clamp(14px,3.6vw,18px)]" />
              </button>
            </div>

            {/* KELOMPOK KANAN */}
            <div data-testid="modal-dock-right" className="flex items-center gap-[clamp(4px,1vw,8px)] shrink-0">
              <button
                type="button"
                data-testid="modal-dock-minimize-btn"
                onClick={handleMinimize}
                aria-label="Minimize Teleprompter"
                className={`w-[clamp(30px,8vw,40px)] h-[clamp(30px,8vw,40px)] flex items-center justify-center rounded-[10px] border cursor-pointer shrink-0 ${
                  isLightTheme
                    ? 'bg-white hover:bg-zinc-100 border-zinc-900/12 text-zinc-700'
                    : 'bg-zinc-900 hover:bg-zinc-800 border-white/12 text-zinc-200'
                }`}
                title="Minimize"
              >
                <Minus className="w-[clamp(14px,3.6vw,18px)] h-[clamp(14px,3.6vw,18px)]" />
              </button>

              <button
                type="button"
                data-testid="modal-dock-close-btn"
                onClick={handleCloseModal}
                aria-label="Tutup Teleprompter"
                className={`w-[clamp(30px,8vw,40px)] h-[clamp(30px,8vw,40px)] flex items-center justify-center rounded-[10px] border cursor-pointer shrink-0 ${
                  isLightTheme
                    ? 'bg-white hover:bg-red-600 text-zinc-700 hover:text-white border-zinc-900/12'
                    : 'bg-zinc-900 hover:bg-red-600 text-zinc-200 hover:text-white border-white/12'
                }`}
                title="Tutup Teleprompter (Esc)"
              >
                <X className="w-[clamp(14px,3.6vw,18px)] h-[clamp(14px,3.6vw,18px)] stroke-[2.5]" />
              </button>
            </div>
          </div>
        </footer>
      </div>
    </>
  );
};
