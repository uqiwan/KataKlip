/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Plus,
  Minus,
  Maximize2,
  X,
  FlipHorizontal,
  Move,
  Eye,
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
  computeFloatingDockMetrics,
} from '../utils/teleprompterPresets';
import {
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

interface FloatingTeleprompterProps {
  isOpen: boolean;
  onClose: () => void;
  onExpandToFull: () => void;
  scripts: ScriptItem[];
  conceptIndex?: number;
  openToken?: number;
  productBrief?: ProductBrief;
  theme?: TeleprompterTheme;
  onSelectTheme?: (themeId: TeleprompterThemeId) => void;
  onEnsureTeleprompterFormat?: (targetScripts?: ScriptItem[]) => Promise<void>;
  isFormattingTeleprompter?: boolean;
}

type SettingsTab = 'text' | 'scroll' | 'display';

export const FloatingTeleprompter: React.FC<FloatingTeleprompterProps> = ({
  isOpen,
  onClose,
  onExpandToFull,
  scripts,
  conceptIndex = -1,
  openToken = 0,
  productBrief,
  theme: propTheme,
  onSelectTheme,
  onEnsureTeleprompterFormat,
  isFormattingTeleprompter = false,
}) => {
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

  const [position, setPosition] = useState<{ x: number; y: number }>({ x: 8, y: 32 });
  const [size, setSize] = useState<{ width: number; height: number }>(() => {
    if (typeof window !== 'undefined') {
      return {
        width: Math.min(440, Math.max(300, window.innerWidth - 16)),
        height: Math.min(460, Math.max(320, window.innerHeight - 120)),
      };
    }
    return { width: 432, height: 460 };
  });
  const [isMinimized, setIsMinimized] = useState<boolean>(false);
  const [opacity, setOpacity] = useState<number>(() => initialConfigRef.current.opacity ?? 85);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('text');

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
  const [fontSize, setFontSize] = useState<number>(() => Math.max(7, initialConfigRef.current.fontSize ?? 18));
  const [lineHeight, setLineHeight] = useState<number>(() =>
    normalizePrompterLineHeight(initialConfigRef.current.lineHeight)
  );
  const [isMirrored, setIsMirrored] = useState<boolean>(() => Boolean(initialConfigRef.current.isMirrored));
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(() => (initialConfigRef.current.rotation as any) ?? 0);
  const [selectedConceptIdx, setSelectedConceptIdx] = useState<number>(conceptIndex);
  const [textFormat, setTextFormat] = useState<PrompterTextFormat>(() =>
    normalizePrompterTextFormat(initialConfigRef.current.textFormat)
  );
  const [showVisualCues, setShowVisualCues] = useState<boolean>(
    () => initialConfigRef.current.showVisualCues !== false
  );
  const [activePresetId, setActivePresetId] = useState<SubtitlePresetId>(() =>
    normalizeSubtitlePresetId(initialConfigRef.current.presetId)
  );
  const [showFocusGuide, setShowFocusGuide] = useState<boolean>(() => initialConfigRef.current.showFocusGuide ?? true);
  const [focusGuidePosition, setFocusGuidePosition] = useState<number>(
    () => initialConfigRef.current.focusGuidePercent ?? 12
  );

  // Setelan seragam baru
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

  const savedScrollTopRef = useRef<number>(0);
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

  // Debounced auto-sync preferensi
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
      showFocusGuide,
      focusGuidePercent: focusGuidePosition,
      countdownSec: countdownEnabled ? countdownDuration : 0,
      windowWidth: size.width,
      windowHeight: size.height,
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
    showFocusGuide,
    focusGuidePosition,
    countdownEnabled,
    countdownDuration,
    size.width,
    size.height,
    readingWidth,
    textGlowEnabled,
    oledBlack,
    zenAutoHide,
    compactHeader,
    wpmCalibrated,
  ]);

  const isQuarterTurn = rotation === 90 || rotation === 270;
  const innerWidth = isQuarterTurn ? size.height : size.width;
  const innerHeight = isQuarterTurn ? size.width : size.height;

  const dockMetrics = computeFloatingDockMetrics(innerWidth, rotation);
  const dynamicBtnSize = dockMetrics.btnSize;
  const dynamicIconSize = dockMetrics.iconSize;
  const isCompactViewport = innerHeight < 240 || innerWidth < 260;

  const [tapFeedback, setTapFeedback] = useState<'play' | 'pause' | null>(null);
  const [copiedVisualKey, setCopiedVisualKey] = useState<string | null>(null);
  const [activeFocusKey, setActiveFocusKey] = useState<string | null>(null);
  const focusItemElementsRef = useRef<Map<string, HTMLElement>>(new Map());

  const registerFocusItem = useCallback((key: string) => (el: HTMLElement | null) => {
    if (el) {
      focusItemElementsRef.current.set(key, el);
    } else {
      focusItemElementsRef.current.delete(key);
    }
  }, []);

  const widgetRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollInnerWrapperRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef<boolean>(false);
  const isResizingRef = useRef<boolean>(false);
  const didDragMoveRef = useRef<boolean>(false);
  const pointerDownClientRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragStartOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const resizeStartRef = useRef<{ startX: number; startY: number; startW: number; startH: number }>({
    startX: 0,
    startY: 0,
    startW: 0,
    startH: 0,
  });

  const animationFrameRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number | null>(null);
  const playStartTimeRef = useRef<number | null>(null);
  const virtualScrollTopRef = useRef<number>(0);
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const maxScrollRef = useRef<number>(0);
  const cachedFocusItemsRef = useRef<FocusRectItem[]>([]);
  const lastFocusMeasureTsRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const preservedRatioRef = useRef<number | null>(null);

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

  useEffect(() => {
    setSelectedConceptIdx(conceptIndex);
  }, [conceptIndex]);

  const productKeywords = React.useMemo(() => {
    return extractProductKeywords(productBrief?.name);
  }, [productBrief?.name]);

  const prompterConcepts: PrompterConcept[] = React.useMemo(() => {
    return scripts.map((script, idx) => buildPrompterConcept(script, idx + 1, productKeywords));
  }, [scripts, productKeywords]);

  const activeConcepts = React.useMemo(() => {
    if (selectedConceptIdx >= 0 && selectedConceptIdx < prompterConcepts.length) {
      return [prompterConcepts[selectedConceptIdx]];
    }
    return prompterConcepts;
  }, [prompterConcepts, selectedConceptIdx]);

  const activePreset = React.useMemo(() => {
    return SUBTITLE_PRESETS.find((p) => p.id === activePresetId) || SUBTITLE_PRESETS[0];
  }, [activePresetId]);

  const scriptProgressKey = React.useMemo(
    () => buildScriptProgressKey(prompterConcepts),
    [prompterConcepts]
  );

  const persistCurrentProgress = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const ratio = computeScrollProgressRatio(
      virtualScrollTopRef.current || container.scrollTop,
      maxScrollRef.current || Math.max(0, container.scrollHeight - container.clientHeight)
    );
    savePrompterSessionProgress(scriptProgressKey, ratio, selectedConceptIdx);
  }, [scriptProgressKey, selectedConceptIdx]);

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

  useEffect(() => {
    if (isOpen) {
      clearTimers();
      const latest = loadAndroidPrompterConfig();
      setSpeed(normalizePrompterSpeed(latest.speed ?? 3));
      setFontSize(Math.max(7, latest.fontSize ?? 18));
      setLineHeight(normalizePrompterLineHeight(latest.lineHeight));
      setOpacity(latest.opacity ?? 85);
      setIsMirrored(Boolean(latest.isMirrored));
      setRotation((latest.rotation as any) ?? 0);
      setShowFocusGuide(latest.showFocusGuide ?? true);
      setFocusGuidePosition(latest.focusGuidePercent ?? 12);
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
      setIsPlaying(false);
      setIsCountingDown(false);
      setIsSettingsOpen(false);
      setIsHudVisible(true);
      virtualScrollTopRef.current = 0;
      savedScrollTopRef.current = 0;
      applySubPixelTransform(0);

      const savedSession = loadPrompterSessionProgress(scriptProgressKey);
      const shouldRestore =
        savedSession && savedSession.ratio > 0.01 && savedSession.conceptIndex === conceptIndex;
      preservedRatioRef.current = shouldRestore ? savedSession.ratio : null;

      if (scrollContainerRef.current && !shouldRestore) {
        scrollContainerRef.current.scrollTop = 0;
      }
    }
  }, [isOpen, conceptIndex, openToken, clearTimers, scriptProgressKey, applySubPixelTransform]);

  const handleMinimize = useCallback(() => {
    clearTimers();
    setIsPlaying(false);
    setIsCountingDown(false);
    if (scrollContainerRef.current) {
      savedScrollTopRef.current = scrollContainerRef.current.scrollTop;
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

  // Clamp floating window ke layar
  useEffect(() => {
    if (!isOpen) return;

    const clampToScreen = () => {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 360;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 640;

      const maxW = Math.max(200, vw - 16);
      const maxH = Math.max(160, vh - 16);

      setSize((prevSize) => ({
        width: Math.min(Math.max(200, prevSize.width), maxW),
        height: Math.min(Math.max(160, prevSize.height), maxH),
      }));

      setPosition((prevPos) => {
        const curW = isMinimized ? 160 : Math.min(340, maxW);
        const curH = isMinimized ? 50 : Math.min(440, maxH);
        const maxX = Math.max(8, vw - curW - 8);
        const maxY = Math.max(8, vh - curH - 8);
        return {
          x: Math.min(Math.max(8, prevPos.x), maxX),
          y: Math.min(Math.max(8, prevPos.y), maxY),
        };
      });
    };

    window.addEventListener('resize', clampToScreen);
    window.addEventListener('orientationchange', clampToScreen);
    clampToScreen();

    return () => {
      window.removeEventListener('resize', clampToScreen);
      window.removeEventListener('orientationchange', clampToScreen);
    };
  }, [isOpen, isMinimized]);

  useEffect(() => {
    if (!isOpen || !onEnsureTeleprompterFormat) return;
    if (textFormat !== 'intonation' && textFormat !== 'keywords') return;
    const targets =
      selectedConceptIdx >= 0 && selectedConceptIdx < scripts.length ? [scripts[selectedConceptIdx]] : scripts;
    if (targets.length > 0) {
      void onEnsureTeleprompterFormat(targets);
    }
  }, [isOpen, textFormat, selectedConceptIdx, scripts, onEnsureTeleprompterFormat]);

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
      focusGuidePosition
    );
    if (nextKey) {
      setActiveFocusKey((prev) => (prev === nextKey ? prev : nextKey));
    }
  }, [isOpen, activePreset.isFocusMode, focusGuidePosition]);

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
    selectedConceptIdx,
    activeConcepts.length,
    size.width,
    size.height,
    rotation,
    focusGuidePosition,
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
    selectedConceptIdx,
    activeConcepts.length,
    updateActiveFocusLine,
  ]);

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

  // Dragging logic
  const handlePointerDownDrag = (e: React.PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button, input, select')) return;
    isDraggingRef.current = true;
    didDragMoveRef.current = false;
    pointerDownClientRef.current = { x: e.clientX, y: e.clientY };
    dragStartOffsetRef.current = {
      x: e.clientX - position.x,
      y: e.clientY - position.y,
    };
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePointerDownMoveButton = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    isDraggingRef.current = true;
    didDragMoveRef.current = false;
    pointerDownClientRef.current = { x: e.clientX, y: e.clientY };
    dragStartOffsetRef.current = {
      x: e.clientX - position.x,
      y: e.clientY - position.y,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePointerMoveDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (!isDraggingRef.current) return;
    const moveDist = Math.hypot(
      e.clientX - pointerDownClientRef.current.x,
      e.clientY - pointerDownClientRef.current.y
    );
    if (moveDist > 5) {
      didDragMoveRef.current = true;
    }
    const curW = isMinimized ? 260 : size.width;
    const curH = isMinimized ? 44 : size.height;
    const maxX = Math.max(8, window.innerWidth - curW - 8);
    const maxY = Math.max(8, window.innerHeight - curH - 8);
    const newX = Math.min(Math.max(8, e.clientX - dragStartOffsetRef.current.x), maxX);
    const newY = Math.min(Math.max(8, e.clientY - dragStartOffsetRef.current.y), maxY);
    setPosition({ x: newX, y: newY });
  };

  const handlePointerUpDrag = (e: React.PointerEvent<HTMLElement>) => {
    isDraggingRef.current = false;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
  };

  const handleCyclePosition = () => {
    if (didDragMoveRef.current) {
      didDragMoveRef.current = false;
      return;
    }
    const maxX = Math.max(8, window.innerWidth - size.width - 8);
    const maxY = Math.max(8, window.innerHeight - size.height - 8);
    const presets = [
      { x: Math.max(8, Math.floor((window.innerWidth - size.width) / 2)), y: 24 },
      { x: Math.max(8, maxX), y: 64 },
      { x: 8, y: Math.max(16, Math.floor((window.innerHeight - size.height) / 2)) },
      { x: Math.max(8, Math.floor((window.innerWidth - size.width) / 2)), y: Math.max(24, maxY - 24) },
    ];
    setPosition((prev) => {
      const idx = presets.findIndex((p) => Math.abs(p.x - prev.x) < 40 && Math.abs(p.y - prev.y) < 40);
      const nextIdx = (idx + 1) % presets.length;
      return presets[nextIdx];
    });
  };

  const handlePointerDownResize = (e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    isResizingRef.current = true;
    resizeStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startW: size.width,
      startH: size.height,
    };
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePointerMoveResize = (e: React.PointerEvent<HTMLElement>) => {
    if (!isResizingRef.current) return;
    const dx = e.clientX - resizeStartRef.current.startX;
    const dy = e.clientY - resizeStartRef.current.startY;
    const maxAvailableW = Math.max(210, window.innerWidth - position.x - 8);
    const maxAvailableH = Math.max(180, window.innerHeight - position.y - 8);
    const newW = Math.min(Math.max(210, resizeStartRef.current.startW + dx), maxAvailableW);
    const newH = Math.min(Math.max(180, resizeStartRef.current.startH + dy), maxAvailableH);
    setSize({ width: newW, height: newH });
  };

  const handlePointerUpResize = (e: React.PointerEvent<HTMLElement>) => {
    isResizingRef.current = false;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
  };

  const triggerPlay = () => {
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
  };

  const handleScreenTap = (e: React.MouseEvent<HTMLDivElement>) => {
    wakeHud();
    if ((e.target as HTMLElement).closest('button, input, select, .no-tap-toggle')) {
      return;
    }
    const selectedText = typeof window !== 'undefined' ? window.getSelection()?.toString().trim() : '';
    if (selectedText) {
      return;
    }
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
  };

  const handleTouchStartReading = (e: React.TouchEvent<HTMLDivElement>) => {
    wakeHud();
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      pinchStartRef.current = { dist, fontSize };
    }
  };

  const handleTouchMoveReading = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartRef.current) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const nextFont = computePinchFontSize(pinchStartRef.current.fontSize, pinchStartRef.current.dist, dist, 7, 48);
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
    savePrompterSessionProgress(scriptProgressKey, 0, selectedConceptIdx);
    if (scrollContainerRef.current) {
      isProgrammaticScrollRef.current = true;
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [clearTimers, wakeHud, applySubPixelTransform, scriptProgressKey, selectedConceptIdx]);

  const handleCloseFloating = useCallback(() => {
    persistCurrentProgress();
    flushAndroidPrompterConfig();
    onClose();
  }, [persistCurrentProgress, onClose]);

  const handleExpandFull = useCallback(() => {
    persistCurrentProgress();
    flushAndroidPrompterConfig();
    onExpandToFull();
  }, [persistCurrentProgress, onExpandToFull]);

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
      if (e.key === 'Escape') {
        e.preventDefault();
        if (isSettingsOpen) {
          setIsSettingsOpen(false);
        } else if (isCountingDown) {
          clearTimers();
          setIsCountingDown(false);
        } else if (isMinimized) {
          setIsMinimized(false);
        } else {
          handleCloseFloating();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSettingsOpen, isCountingDown, isMinimized, clearTimers, handleCloseFloating]);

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

  const handleApplyProfile = useCallback(
    (profile: TeleprompterSavedProfile) => {
      captureRatioBeforeLayoutChange();
      const s = profile.settings;
      setFontSize(Math.min(48, s.fontSize));
      setLineHeight(normalizePrompterLineHeight(s.lineHeight));
      setSpeed(normalizePrompterSpeed(s.speed));
      setReadingWidth(normalizePrompterReadingWidth(s.readingWidth));
      setIsMirrored(s.isMirrored);
      setShowFocusGuide(s.showFocusGuide);
      setFocusGuidePosition(s.focusGuidePercent);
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
      showFocusGuide,
      focusGuidePercent: focusGuidePosition,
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
    showFocusGuide,
    focusGuidePosition,
    oledBlack,
    wpmCalibrated,
    textGlowEnabled,
    opacity,
    activePresetId,
  ]);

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
            left: `${position.x}px`,
            top: `${position.y}px`,
            touchAction: 'none',
            transform: rotation !== 0 ? `rotate(${rotation}deg)` : undefined,
            transformOrigin: 'center center',
          }}
          className={`fixed z-[9999] flex items-center gap-2 px-2.5 py-1.5 rounded-2xl border shadow-2xl backdrop-blur-md select-none ${
            isLightTheme ? 'bg-white/95 text-zinc-900 border-zinc-900/10' : 'bg-zinc-900/95 text-zinc-100 border-white/12'
          }`}
        >
          <button
            type="button"
            onPointerDown={handlePointerDownMoveButton}
            onPointerMove={handlePointerMoveDrag}
            onPointerUp={handlePointerUpDrag}
            className={`p-1.5 rounded-[10px] cursor-grab active:cursor-grabbing touch-none select-none flex items-center justify-center shrink-0 ${
              isLightTheme ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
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
            <span className={`w-2 h-2 rounded-full animate-pulse shrink-0 ${isLightTheme ? 'bg-indigo-600' : 'bg-indigo-400'}`} />
            <span className={`text-xs font-bold tracking-wide whitespace-nowrap ${isLightTheme ? 'text-indigo-700' : 'text-indigo-300'}`}>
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
              handleCloseFloating();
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

      {/* Main Widget Container */}
      <div
        ref={widgetRef}
        onMouseMove={wakeHud}
        onTouchStart={wakeHud}
        style={{
          display: isMinimized ? 'none' : 'block',
          left: `${position.x}px`,
          top: `${position.y}px`,
          width: `${size.width}px`,
          height: `${size.height}px`,
          backgroundColor: `rgba(${effectiveSurface.bgRgb}, ${opacity / 100})`,
          color: effectiveSurface.textColor,
          touchAction: 'none',
        }}
        className={`fixed z-[9999] rounded-2xl border shadow-2xl select-none overflow-hidden ${
          isLightTheme ? 'border-zinc-900/12' : 'border-white/12'
        }`}
      >
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: `${innerWidth}px`,
            height: `${innerHeight}px`,
            transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
            transformOrigin: 'center center',
          }}
          className="flex flex-col overflow-hidden"
        >
          {/* Strip Drag Atas */}
          <div
            onPointerDown={handlePointerDownDrag}
            onPointerMove={handlePointerMoveDrag}
            onPointerUp={handlePointerUpDrag}
            className={`w-full h-2.5 cursor-grab active:cursor-grabbing shrink-0 flex items-center justify-center group ${
              isLightTheme ? 'bg-zinc-100/80 hover:bg-indigo-500/15' : 'bg-zinc-900/60 hover:bg-indigo-500/20'
            }`}
            title="Pegang strip ini untuk menggeser posisi teleprompter di layar"
          >
            <div
              className={`w-8 h-1 rounded-full ${
                isLightTheme ? 'bg-zinc-300 group-hover:bg-indigo-600' : 'bg-zinc-700 group-hover:bg-indigo-400'
              }`}
            />
          </div>

          {/* AREA MEMBACA TELEPROMPTER UTAMA */}
          <div
            data-testid="floating-reading-area"
            onClick={handleScreenTap}
            onTouchStart={handleTouchStartReading}
            onTouchMove={handleTouchMoveReading}
            onTouchEnd={handleTouchEndReading}
            className="relative flex-1 min-h-0 overflow-hidden cursor-pointer"
          >
            {/* Masking Gradasi Atas & Bawah */}
            <div
              aria-hidden="true"
              style={{
                background: `linear-gradient(to bottom, rgba(${effectiveSurface.bgRgb}, 0.86) 0%, rgba(${effectiveSurface.bgRgb}, 0) 100%)`,
              }}
              className="pointer-events-none absolute top-0 left-0 right-0 h-6 z-10"
            />
            <div
              aria-hidden="true"
              style={{
                background: `linear-gradient(to top, rgba(${effectiveSurface.bgRgb}, 0.90) 0%, rgba(${effectiveSurface.bgRgb}, 0) 100%)`,
              }}
              className="pointer-events-none absolute bottom-0 left-0 right-0 h-10 z-10"
            />

            {/* Garis Panduan Tatap Mata */}
            {showFocusGuide && (
              <div
                style={{ top: `${focusGuidePosition}%` }}
                className="pointer-events-none absolute left-0 right-0 z-20 -translate-y-1/2 flex items-center justify-between px-2"
              >
                <div
                  style={{
                    background: `linear-gradient(90deg, transparent, ${activeTheme.focusLineColor}99 18%, ${activeTheme.focusLineColor} 50%, ${activeTheme.focusLineColor}99 82%, transparent)`,
                  }}
                  className="flex-1 h-[1.5px]"
                />
                {isSettingsOpen && (
                  <span
                    style={{
                      color: activeTheme.accentText,
                      borderColor: isLightTheme ? '#C7D2FE' : 'rgba(99, 102, 241, 0.45)',
                    }}
                    className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ml-1.5 ${
                      isLightTheme ? 'bg-white/90' : 'bg-zinc-950/85'
                    }`}
                  >
                    {focusGuidePosition}%
                  </span>
                )}
              </div>
            )}

            {/* Feedback animasi Tap Mulai / Jeda */}
            {tapFeedback && (
              <div className="absolute inset-0 z-30 pointer-events-none flex items-center justify-center animate-out fade-out zoom-out duration-300">
                <div
                  style={{
                    borderColor: isLightTheme ? '#A5B4FC' : 'rgba(99, 102, 241, 0.6)',
                    color: activeTheme.accentText,
                  }}
                  className={`p-3.5 rounded-full border shadow-xl ${isLightTheme ? 'bg-white/95' : 'bg-zinc-900/95'}`}
                >
                  {tapFeedback === 'play' ? <Play className="w-6 h-6 fill-current" /> : <Pause className="w-6 h-6 fill-current" />}
                </div>
              </div>
            )}

            {/* Hitung Mundur Overlay */}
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
                <div style={{ color: activeTheme.accentColor }} className="text-7xl font-black">
                  {countdownValue}
                </div>
                <p className={`mt-2 text-[11px] font-medium ${isLightTheme ? 'text-zinc-600' : 'text-zinc-300'}`}>
                  Ketuk untuk langsung mulai
                </p>
              </div>
            )}

            {/* Kontainer Teks Bergulir */}
            <div
              ref={scrollContainerRef}
              data-preset-id={activePreset.id}
              onScroll={handleReadingScroll}
              style={{
                scrollBehavior: 'auto',
                paddingTop: `max(6px, calc(${Math.max(4, focusGuidePosition - 5)}%))`,
                paddingBottom: '55%',
              }}
              className="w-full h-full overflow-y-auto px-3 scrollbar-none select-none"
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
                  className="mx-auto w-full"
                >
                  {activeConcepts.map((concept, cIdx) => {
                    const parts = formatConceptDisplayParts(concept.conceptNumber, concept.title, concept.angle);
                    return (
                      <div key={concept.id || cIdx} className={`space-y-3.5 mb-5 ${cIdx > 0 ? 'mt-5 pt-1' : ''}`}>
                        {cIdx > 0 && (
                          <>
                            <div className="w-full pt-5 flex items-center justify-center select-none">
                              <div className={`w-full border-t border-dashed ${isLightTheme ? 'border-zinc-900/12' : 'border-white/12'}`} />
                            </div>
                            <div className="w-full h-32 select-none pointer-events-none" />
                          </>
                        )}

                        {/* Header Konsep Ringkas / Penuh */}
                        {compactHeader ? (
                          <div
                            data-testid="floating-concept-divider"
                            style={{
                              backgroundColor: isLightTheme ? 'rgba(228, 228, 231, 0.45)' : 'rgba(63, 63, 70, 0.32)',
                              borderColor: isLightTheme ? 'rgba(24, 24, 27, 0.09)' : 'rgba(255, 255, 255, 0.09)',
                              color: activeTheme.cardTextColor,
                            }}
                            className="w-full my-1.5 px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 select-none"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span style={{ backgroundColor: activeTheme.accentColor }} className="w-2 h-2 rounded-full shrink-0" />
                              <span style={{ color: activeTheme.cardKickerColor }} className="text-[11px] font-black shrink-0">
                                {parts.line1}
                              </span>
                              <span className="text-[11px] font-semibold truncate opacity-85">· {parts.line2}</span>
                            </div>
                            <span
                              data-testid="floating-concept-meta"
                              style={{ color: activeTheme.secondaryTextColor }}
                              className="text-[10px] font-semibold shrink-0 tabular-nums"
                            >
                              ±{concept.estimatedDuration}s
                            </span>
                          </div>
                        ) : (
                          <div
                            data-testid="floating-concept-divider"
                            style={{
                              backgroundColor: isLightTheme ? 'rgba(228, 228, 231, 0.45)' : 'rgba(63, 63, 70, 0.36)',
                              borderColor: isLightTheme ? 'rgba(24, 24, 27, 0.10)' : 'rgba(255, 255, 255, 0.10)',
                              color: activeTheme.cardTextColor,
                            }}
                            className="w-full my-2.5 p-2.5 rounded-xl border flex flex-col gap-1 select-none"
                          >
                            <div className="flex items-center justify-between gap-2 w-full">
                              <div className="flex items-center gap-2 min-w-0">
                                <span style={{ backgroundColor: activeTheme.accentColor }} className="w-2 h-2 rounded-full shrink-0" />
                                <span style={{ color: activeTheme.cardKickerColor }} className="text-[11px] font-black truncate">
                                  {parts.line1}
                                </span>
                              </div>
                              <span
                                data-testid="floating-concept-meta"
                                style={{ color: activeTheme.secondaryTextColor }}
                                className="text-[10px] font-semibold shrink-0 tabular-nums"
                              >
                                ±{concept.estimatedDuration}s{concept.wordCount ? ` · ${concept.wordCount} kata` : ''}
                              </span>
                            </div>
                            <h2 style={{ color: activeTheme.cardTextColor }} className="w-full text-xs font-black leading-snug break-words">
                              {parts.line2}
                            </h2>
                          </div>
                        )}

                        {textFormat === 'keywords' ? (
                          <div
                            data-testid="floating-keywords-list"
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              rowGap: `${getTeleprompterBlockGapPx(lineHeight, fontSize, true)}px`,
                            }}
                          >
                            {isFormattingTeleprompter && (
                              <div className={`text-[10px] font-semibold flex items-center gap-1.5 ${isLightTheme ? 'text-indigo-600' : 'text-indigo-400'}`}>
                                <span className={`w-1.5 h-1.5 rounded-full animate-pulse ${isLightTheme ? 'bg-indigo-600' : 'bg-indigo-400'}`} />
                                <span>Menyusun kata kunci AI...</span>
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
                              const sectionHeadingSize = Math.max(10, Math.round(scaledFontSize * 0.72));
                              const visualCueSize = Math.max(10, Math.round(fontSize * 0.76));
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
                                  ? `rounded-xl p-2.5 border ${isLightTheme ? 'border-indigo-500/25 shadow-xs' : 'border-indigo-400/28 shadow-sm'}`
                                  : 'rounded-xl p-2.5 border border-transparent';
                                containerStyle.backgroundColor = isFocusActive
                                  ? isLightTheme
                                    ? 'rgba(79, 70, 229, 0.08)'
                                    : 'rgba(99, 102, 241, 0.14)'
                                  : 'transparent';
                                containerStyle.opacity = isFocusActive ? 1 : 0.38;
                              } else if (activePreset.isCardStyle) {
                                containerClass += `rounded-xl p-2.5 border shadow-xs ${isLightTheme ? 'border-zinc-900/10' : 'border-white/10'}`;
                                containerStyle.backgroundColor = effectiveSurface.cardBg;
                              } else if (activePreset.id === 'studio_bold') {
                                containerClass += `pb-3 border-b ${isLightTheme ? 'border-zinc-900/10' : 'border-white/10'}`;
                              } else {
                                containerClass +=
                                  sIdx > 0
                                    ? `pt-2 border-t ${isLightTheme ? 'border-zinc-900/8' : 'border-white/10'}`
                                    : 'pt-0.5';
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
                                    className="font-black uppercase tracking-wider mb-1.5"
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
                                      rowGap: `${Math.max(1, Math.round(getTeleprompterBlockGapPx(lineHeight, fontSize, true) * 0.45))}px`,
                                    }}
                                  >
                                    {sec.spokenTriggers.map((trigger, tIdx) => (
                                      <li key={tIdx} className="flex items-start gap-1.5">
                                        <span style={{ color: effectiveHighlight }} className="font-black shrink-0">
                                          -
                                        </span>
                                        <span>{trigger}</span>
                                      </li>
                                    ))}
                                  </ul>

                                  {showVisualCues && sec.visualCues && sec.visualCues.length > 0 && (
                                    <div
                                      data-testid="floating-kw-visual-box"
                                      style={{
                                        borderColor: isLightTheme ? 'rgba(24, 24, 27, 0.14)' : 'rgba(255, 255, 255, 0.14)',
                                        backgroundColor: isLightTheme ? 'rgba(228, 228, 231, 0.45)' : 'rgba(63, 63, 70, 0.36)',
                                      }}
                                      className="mt-2 pt-1.5 px-2 pb-1.5 rounded-lg border border-dashed"
                                    >
                                      <div className="flex items-center justify-between gap-2 mb-1">
                                        <div className={`flex items-center gap-1 text-[9.5px] font-extrabold uppercase tracking-wider ${isLightTheme ? 'text-indigo-600' : 'text-indigo-400'}`}>
                                          <Eye className="w-3 h-3 shrink-0" />
                                          <span>Petunjuk Visual</span>
                                        </div>
                                        <button
                                          type="button"
                                          data-testid={isHookSection ? 'floating-kw-copy-hook-btn' : 'floating-kw-copy-btn'}
                                          onPointerDown={(e) => e.stopPropagation()}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            void handleCopyVisualText(visualCopyKey, visualCopyText);
                                          }}
                                          aria-label={isVisualCopied ? 'Petunjuk visual tersalin' : 'Salin petunjuk visual'}
                                          className={`no-tap-toggle inline-flex items-center justify-center p-1 rounded-md border cursor-pointer shrink-0 ${
                                            isVisualCopied
                                              ? isLightTheme
                                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                                : 'bg-emerald-500/25 border-emerald-400/55 text-emerald-200'
                                              : isLightTheme
                                              ? 'bg-white/80 hover:bg-zinc-200 border-zinc-900/12 text-zinc-700'
                                              : 'bg-zinc-800/75 hover:bg-zinc-700 border-white/12 text-zinc-200'
                                          }`}
                                        >
                                          {isVisualCopied ? <Check className="w-3 h-3 shrink-0" /> : <Copy className="w-3 h-3 shrink-0" />}
                                        </button>
                                      </div>
                                      <ul
                                        style={{ fontSize: `${visualCueSize}px`, lineHeight: '1.35' }}
                                        className={`space-y-0.5 font-medium select-text ${isLightTheme ? 'text-zinc-700' : 'text-zinc-300'}`}
                                      >
                                        {sec.visualCues.map((cue, cIdx) => (
                                          <li key={cIdx} className="flex items-start gap-1.5">
                                            <span className={`font-bold shrink-0 ${isLightTheme ? 'text-indigo-600' : 'text-indigo-400'}`}>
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
                            data-testid="floating-lines-list"
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              rowGap: `${getTeleprompterBlockGapPx(lineHeight, fontSize, true)}px`,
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
                                  ? `px-3 py-2 rounded-xl border ${isLightTheme ? 'border-indigo-500/25 shadow-xs' : 'border-indigo-400/28 shadow-sm'}`
                                  : 'px-3 py-2 rounded-xl border border-transparent';
                                lineStyle.backgroundColor = isFocusActive
                                  ? isLightTheme
                                    ? 'rgba(79, 70, 229, 0.08)'
                                    : 'rgba(99, 102, 241, 0.14)'
                                  : 'transparent';
                                lineStyle.opacity = isFocusActive ? 1 : 0.38;
                              } else if (activePreset.isCardStyle) {
                                lineClass += `p-3 rounded-xl border shadow-xs ${isLightTheme ? 'border-zinc-900/10' : 'border-white/10'}`;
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
                                      className="text-[9px] font-mono font-bold tracking-wider uppercase mb-1 opacity-85 select-none"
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
                                            className="font-bold mx-1 opacity-80 select-none"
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
                      </div>
                    );
                  })}

                  <div className={`pt-4 pb-4 flex items-center justify-center text-[10px] font-medium ${isLightTheme ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    - Selesai Membaca -
                  </div>
                </div>
              </div>
            </div>

            {/* KONTROL CEPAT ZONA JEMPOL (Kecepatan +/- 0.5x & Font +/-; disembunyikan otomatis di jendela mini) */}
            {!isCompactViewport && !isSettingsOpen && (
              <div
                data-testid="floating-quick-hud"
                className={`no-tap-toggle absolute left-1/2 -translate-x-1/2 bottom-2 z-20 flex items-center gap-1.5 px-2 py-0.5 rounded-full border backdrop-blur-md shadow-md transition-opacity duration-300 whitespace-nowrap max-w-[calc(100%-16px)] ${
                  isChromeHidden ? 'opacity-0 pointer-events-none' : 'opacity-95'
                } ${
                  isLightTheme ? 'bg-white/90 border-zinc-900/12 text-zinc-800' : 'bg-zinc-900/85 border-white/12 text-zinc-200'
                }`}
              >
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      wakeHud();
                      setSpeed((p) => normalizePrompterSpeed(p - 0.5));
                    }}
                    aria-label="Kurangi Kecepatan"
                    className="w-5 h-5 rounded-full flex items-center justify-center hover:bg-indigo-500/15 cursor-pointer"
                  >
                    <Minus className="w-2.5 h-2.5" />
                  </button>
                  <span className="text-[10px] font-mono font-bold min-w-[28px] text-center tabular-nums">
                    {speed.toFixed(1)}x
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      wakeHud();
                      setSpeed((p) => normalizePrompterSpeed(p + 0.5));
                    }}
                    aria-label="Tambah Kecepatan"
                    className="w-5 h-5 rounded-full flex items-center justify-center hover:bg-indigo-500/15 cursor-pointer"
                  >
                    <Plus className="w-2.5 h-2.5" />
                  </button>
                </div>
                <span className="w-px h-3 bg-current opacity-20 shrink-0" aria-hidden="true" />
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    data-testid="floating-quick-font-dec"
                    onClick={(e) => {
                      e.stopPropagation();
                      wakeHud();
                      captureRatioBeforeLayoutChange();
                      setFontSize((f) => Math.max(7, f - 2));
                    }}
                    aria-label="Perkecil Font"
                    className="px-1 h-5 rounded-full text-[9.5px] font-bold hover:bg-indigo-500/15 cursor-pointer"
                  >
                    A-
                  </button>
                  <span
                    data-testid="floating-quick-font-val"
                    className="text-[10px] font-mono font-semibold opacity-80 min-w-[16px] text-center tabular-nums"
                  >
                    {fontSize}
                  </span>
                  <button
                    type="button"
                    data-testid="floating-quick-font-inc"
                    onClick={(e) => {
                      e.stopPropagation();
                      wakeHud();
                      captureRatioBeforeLayoutChange();
                      setFontSize((f) => Math.min(48, f + 2));
                    }}
                    aria-label="Perbesar Font"
                    className="px-1 h-5 rounded-full text-[9.5px] font-bold hover:bg-indigo-500/15 cursor-pointer"
                  >
                    A+
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* PANEL PENGATURAN KOMPAK 3 TAB */}
          {isSettingsOpen && !isPlaying && (
            <div
              data-testid="floating-settings-drawer"
              className={`no-tap-toggle absolute left-2 right-2 bottom-[52px] z-40 border rounded-2xl shadow-2xl text-xs max-h-[68%] flex flex-col overflow-hidden backdrop-blur-xl ${
                isLightTheme ? 'bg-white/95 border-zinc-900/12 text-zinc-800' : 'bg-zinc-900/95 border-white/14 text-zinc-200'
              }`}
            >
              <div
                className={`px-2.5 pt-2 pb-1.5 border-b shrink-0 space-y-1.5 ${
                  isLightTheme ? 'border-zinc-900/10 bg-zinc-50/80' : 'border-white/10 bg-zinc-950/70'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className={`font-bold text-[11px] flex items-center gap-1.5 ${isLightTheme ? 'text-indigo-600' : 'text-indigo-400'}`}>
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Pengaturan Teleprompter</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsSettingsOpen(false)}
                    aria-label="Tutup Pengaturan Teleprompter Melayang"
                    className={`p-1 rounded-lg cursor-pointer ${
                      isLightTheme ? 'text-zinc-500 hover:bg-zinc-200' : 'text-zinc-400 hover:bg-zinc-800'
                    }`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className={`grid grid-cols-3 gap-1 p-0.5 rounded-lg ${isLightTheme ? 'bg-zinc-200/70' : 'bg-zinc-800/80'}`}>
                  {(
                    [
                      { id: 'text', label: 'Teks', Icon: Type },
                      { id: 'scroll', label: 'Gulir', Icon: Gauge },
                      { id: 'display', label: 'Tampilan', Icon: Palette },
                    ] as const
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSettingsTab(id)}
                      className={`flex items-center justify-center gap-1 py-1 px-1.5 rounded-md text-[10px] font-bold cursor-pointer ${
                        settingsTab === id
                          ? 'bg-indigo-600 text-white'
                          : isLightTheme
                          ? 'text-zinc-700'
                          : 'text-zinc-300'
                      }`}
                    >
                      <Icon className="w-3 h-3" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5">
                {settingsTab === 'text' && (
                  <>
                    {prompterConcepts.length > 1 && (
                      <section data-testid="floating-concept-switcher" className="space-y-1">
                        <span className="text-[10px] font-bold block">Pilih Skrip</span>
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedConceptIdx(-1);
                              handleReset();
                            }}
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                              selectedConceptIdx === -1
                                ? 'bg-indigo-600 text-white border-indigo-500'
                                : isLightTheme
                                ? 'bg-zinc-50 border-zinc-300'
                                : 'bg-zinc-800 border-white/10'
                            }`}
                          >
                            Semua
                          </button>
                          {prompterConcepts.slice(0, 6).map((c, idx) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                setSelectedConceptIdx(idx);
                                handleReset();
                              }}
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                                selectedConceptIdx === idx
                                  ? 'bg-indigo-600 text-white border-indigo-500'
                                  : isLightTheme
                                  ? 'bg-zinc-50 border-zinc-300'
                                  : 'bg-zinc-800 border-white/10'
                              }`}
                            >
                              {`Skrip_${String(idx + 1).padStart(2, '0')}`}
                            </button>
                          ))}
                        </div>
                      </section>
                    )}

                    <section className="space-y-1">
                      <span className="text-[10px] font-bold block">Format Penulisan</span>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: 'original', label: 'Asli' },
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
                            className={`py-1.5 rounded-lg border text-[10px] font-bold cursor-pointer ${
                              textFormat === opt.id
                                ? 'bg-indigo-600 text-white border-indigo-500'
                                : isLightTheme
                                ? 'bg-zinc-50 border-zinc-200'
                                : 'bg-zinc-800 border-white/10'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      {textFormat === 'keywords' && (
                        <div data-testid="floating-settings-visual-cues-panel" className="pt-1.5 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-semibold">Petunjuk Visual</span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={showVisualCues}
                              data-testid="floating-visual-cues-toggle"
                              onClick={() => {
                                captureRatioBeforeLayoutChange();
                                setShowVisualCues((v) => !v);
                              }}
                              className={`relative inline-flex h-5 w-9 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                                showVisualCues ? 'bg-indigo-600' : isLightTheme ? 'bg-zinc-300' : 'bg-zinc-700'
                              }`}
                            >
                              <span
                                className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                                  showVisualCues ? 'translate-x-4' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>
                          {(hookVisualCueText || allVisualCuesText) && (
                            <div className="flex gap-1">
                              {hookVisualCueText && (
                                <button
                                  type="button"
                                  onClick={() => void handleCopyVisualText('settings-hook-visual', hookVisualCueText)}
                                  className={`flex-1 py-1 px-2 rounded text-[9.5px] font-bold border cursor-pointer ${
                                    isLightTheme ? 'bg-zinc-100 border-zinc-300' : 'bg-zinc-800 border-white/12'
                                  }`}
                                >
                                  {copiedVisualKey === 'settings-hook-visual' ? 'Tersalin' : 'Salin Visual Hook'}
                                </button>
                              )}
                              {allVisualCuesText && (
                                <button
                                  type="button"
                                  onClick={() => void handleCopyVisualText('settings-all-visual', allVisualCuesText)}
                                  className={`flex-1 py-1 px-2 rounded text-[9.5px] font-bold border cursor-pointer ${
                                    isLightTheme ? 'bg-zinc-100 border-zinc-300' : 'bg-zinc-800 border-white/12'
                                  }`}
                                >
                                  {copiedVisualKey === 'settings-all-visual' ? 'Tersalin' : 'Salin Semua'}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </section>

                    <section data-testid="floating-settings-text-style" className="space-y-2">
                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px]">
                          <span className="font-semibold">Ukuran Font</span>
                          <span className="font-mono font-bold text-indigo-500">{fontSize}px</span>
                        </div>
                        <input
                          type="range"
                          aria-label="Ukuran Font Teleprompter Melayang"
                          min="7"
                          max="48"
                          value={fontSize}
                          onChange={(e) => {
                            captureRatioBeforeLayoutChange();
                            setFontSize(Number(e.target.value));
                          }}
                          className="w-full h-1.5 rounded-lg cursor-pointer accent-indigo-600"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px]">
                          <span className="font-semibold">Jarak Baris</span>
                          <span data-testid="floating-line-height-value" className="font-mono font-bold text-indigo-500">
                            {lineHeight.toFixed(2)}x
                          </span>
                        </div>
                        <input
                          type="range"
                          aria-label="Jarak Antar Baris Teleprompter Melayang"
                          data-testid="floating-line-height-slider"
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
                        <span className="text-[10px] font-semibold block">Lebar Kolom</span>
                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              { id: 'narrow', label: 'Sempit' },
                              { id: 'medium', label: 'Sedang' },
                              { id: 'wide', label: 'Lebar' },
                            ] as const
                          ).map((w) => (
                            <button
                              key={w.id}
                              type="button"
                              onClick={() => {
                                captureRatioBeforeLayoutChange();
                                setReadingWidth(w.id);
                              }}
                              className={`py-1 rounded-lg border text-[10px] font-bold cursor-pointer ${
                                readingWidth === w.id
                                  ? 'bg-indigo-600 text-white border-indigo-500'
                                  : isLightTheme
                                  ? 'bg-zinc-50 border-zinc-200'
                                  : 'bg-zinc-800 border-white/10'
                              }`}
                            >
                              {w.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1">
                        {SUBTITLE_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            data-testid={`floating-preset-option-${preset.id}`}
                            onClick={() => {
                              captureRatioBeforeLayoutChange();
                              setActivePresetId(preset.id);
                            }}
                            className={`p-1.5 rounded-lg border text-left cursor-pointer ${
                              preset.id === activePresetId
                                ? 'bg-indigo-600/15 border-indigo-500'
                                : isLightTheme
                                ? 'bg-zinc-50 border-zinc-200'
                                : 'bg-zinc-800 border-white/10'
                            }`}
                          >
                            <div className="text-[10px] font-bold truncate">{preset.shortLabel}</div>
                          </button>
                        ))}
                      </div>
                    </section>
                  </>
                )}

                {settingsTab === 'scroll' && (
                  <>
                    <section data-testid="floating-settings-speed" className="space-y-2">
                      <div className="flex justify-between text-[10px]">
                        <span className="font-bold">Kecepatan (0.5x)</span>
                        <span data-testid="floating-speed-value" className="font-mono font-bold text-indigo-500">
                          {speed.toFixed(1)}x
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="floating-speed-dec-btn"
                          onClick={() => setSpeed((prev) => normalizePrompterSpeed(prev - 0.5))}
                          disabled={speed <= 1}
                          className={`w-7 h-7 flex items-center justify-center rounded-lg border disabled:opacity-35 cursor-pointer ${
                            isLightTheme ? 'bg-zinc-50 border-zinc-300' : 'bg-zinc-800 border-white/12'
                          }`}
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <input
                          type="range"
                          aria-label="Kecepatan Gulir Teleprompter Melayang"
                          data-testid="floating-speed-slider"
                          min="1"
                          max="10"
                          step="0.5"
                          value={speed}
                          onChange={(e) => setSpeed(normalizePrompterSpeed(e.target.value))}
                          className="flex-1 h-1.5 rounded-lg cursor-pointer accent-indigo-600"
                        />
                        <button
                          type="button"
                          data-testid="floating-speed-inc-btn"
                          onClick={() => setSpeed((prev) => normalizePrompterSpeed(prev + 0.5))}
                          disabled={speed >= 10}
                          className={`w-7 h-7 flex items-center justify-center rounded-lg border disabled:opacity-35 cursor-pointer ${
                            isLightTheme ? 'bg-zinc-50 border-zinc-300' : 'bg-zinc-800 border-white/12'
                          }`}
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[10px] font-semibold">Kalibrasi Font (WPM)</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={wpmCalibrated}
                          onClick={() => setWpmCalibrated((v) => !v)}
                          className={`relative inline-flex h-5 w-9 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                            wpmCalibrated ? 'bg-indigo-600' : isLightTheme ? 'bg-zinc-300' : 'bg-zinc-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                              wpmCalibrated ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </section>

                    <section data-testid="floating-settings-countdown" className="pt-1.5 border-t border-white/10 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold flex items-center gap-1">
                          <Timer className="w-3 h-3 text-indigo-500" />
                          Countdown
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={countdownEnabled}
                          onClick={() => setCountdownEnabled((v) => !v)}
                          className={`relative inline-flex h-5 w-9 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                            countdownEnabled ? 'bg-indigo-600' : isLightTheme ? 'bg-zinc-300' : 'bg-zinc-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                              countdownEnabled ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                      {countdownEnabled && (
                        <div className="grid grid-cols-3 gap-1">
                          {([3, 5, 10] as const).map((sec) => (
                            <button
                              key={sec}
                              type="button"
                              onClick={() => setCountdownDuration(sec)}
                              className={`py-1 rounded text-[10px] font-bold border cursor-pointer ${
                                countdownDuration === sec
                                  ? 'bg-indigo-600 text-white border-indigo-500'
                                  : isLightTheme
                                  ? 'bg-zinc-50 border-zinc-200'
                                  : 'bg-zinc-800 border-white/10'
                              }`}
                            >
                              {sec}s
                            </button>
                          ))}
                        </div>
                      )}
                    </section>

                    <section data-testid="floating-settings-camera-guide" className="pt-1.5 border-t border-white/10 space-y-1.5">
                      <div data-testid="floating-camera-guide-section" className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold">Garis Panduan ({focusGuidePosition}%)</span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={showFocusGuide}
                            data-testid="floating-camera-guide-switch"
                            onClick={() => setShowFocusGuide((g) => !g)}
                            className={`relative inline-flex h-5 w-9 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                              showFocusGuide ? 'bg-indigo-600' : isLightTheme ? 'bg-zinc-300' : 'bg-zinc-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                                showFocusGuide ? 'translate-x-4' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                        <input
                          type="range"
                          aria-label="Posisi Garis Panduan Kamera Melayang"
                          data-testid="floating-camera-guide-slider"
                          min="5"
                          max="75"
                          value={focusGuidePosition}
                          disabled={!showFocusGuide}
                          onChange={(e) => setFocusGuidePosition(Number(e.target.value))}
                          className="w-full h-1.5 rounded-lg cursor-pointer accent-indigo-600 disabled:opacity-40"
                        />
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-semibold flex items-center gap-1">
                          <FlipHorizontal className="w-3 h-3" />
                          Mirror Kaca
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isMirrored}
                          onClick={() => setIsMirrored((m) => !m)}
                          className={`relative inline-flex h-5 w-9 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                            isMirrored ? 'bg-indigo-600' : isLightTheme ? 'bg-zinc-300' : 'bg-zinc-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                              isMirrored ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </section>
                  </>
                )}

                {settingsTab === 'display' && (
                  <>
                    <section data-testid="floating-settings-theme" className="grid grid-cols-2 gap-1.5">
                      {Object.values(TELEPROMPTER_THEMES).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            const updated = saveStoredPrompterTheme(t.id);
                            setInternalTheme(updated);
                            if (onSelectTheme) onSelectTheme(t.id);
                          }}
                          className={`p-1.5 rounded-lg border text-left cursor-pointer flex items-center gap-1.5 ${
                            activeTheme.id === t.id
                              ? 'bg-indigo-600/15 border-indigo-500'
                              : isLightTheme
                              ? 'bg-zinc-50 border-zinc-200'
                              : 'bg-zinc-800 border-white/10'
                          }`}
                        >
                          <span
                            style={{ backgroundColor: t.previewSwatch.bg, color: t.previewSwatch.text }}
                            className="w-5 h-5 rounded-full border border-white/15 flex items-center justify-center text-[9px] font-black shrink-0"
                          >
                            T
                          </span>
                          <span className="text-[10px] font-bold truncate">{t.name}</span>
                        </button>
                      ))}
                    </section>

                    <section className="space-y-1.5">
                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px]">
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
                        <>
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-semibold">OLED Hitam Pekat (#000)</span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={oledBlack}
                              onClick={() => setOledBlack((v) => !v)}
                              className={`relative inline-flex h-5 w-9 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                                oledBlack ? 'bg-indigo-600' : 'bg-zinc-700'
                              }`}
                            >
                              <span
                                className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                                  oledBlack ? 'translate-x-4' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>

                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-semibold flex items-center gap-1">
                              <Sparkles className="w-3 h-3 text-indigo-400" />
                              Pijar Teks (Glow)
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={textGlowEnabled}
                              onClick={() => setTextGlowEnabled((v) => !v)}
                              className={`relative inline-flex h-5 w-9 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                                textGlowEnabled ? 'bg-indigo-600' : 'bg-zinc-700'
                              }`}
                            >
                              <span
                                className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                                  textGlowEnabled ? 'translate-x-4' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>
                        </>
                      )}

                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-semibold">Zen HUD (Auto-Hide)</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={zenAutoHide}
                          onClick={() => setZenAutoHide((v) => !v)}
                          className={`relative inline-flex h-5 w-9 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                            zenAutoHide ? 'bg-indigo-600' : isLightTheme ? 'bg-zinc-300' : 'bg-zinc-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                              zenAutoHide ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-semibold">Header Ringkas</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={compactHeader}
                          onClick={() => setCompactHeader((v) => !v)}
                          className={`relative inline-flex h-5 w-9 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                            compactHeader ? 'bg-indigo-600' : isLightTheme ? 'bg-zinc-300' : 'bg-zinc-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                              compactHeader ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </section>

                    <section className="pt-1.5 border-t border-white/10 space-y-1.5">
                      <span className="text-[10px] font-bold flex items-center gap-1">
                        <Bookmark className="w-3 h-3 text-indigo-500" />
                        Profil Cepat
                      </span>
                      <div className="space-y-1">
                        {allProfiles.map((prof) => (
                          <div key={prof.id} className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleApplyProfile(prof)}
                              className={`flex-1 px-2 py-1 rounded-lg border text-left cursor-pointer ${
                                isLightTheme ? 'bg-zinc-50 border-zinc-200' : 'bg-zinc-800 border-white/10'
                              }`}
                            >
                              <div className="text-[10px] font-bold">{prof.name}</div>
                            </button>
                            {!prof.isBuiltIn && (
                              <button
                                type="button"
                                onClick={() => setCustomProfiles(deleteCustomTeleprompterProfile(prof.id))}
                                className="p-1.5 rounded-lg border border-red-500/20 text-red-400 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                      <div className="flex gap-1">
                        <input
                          type="text"
                          value={newProfileName}
                          onChange={(e) => setNewProfileName(e.target.value)}
                          placeholder="Nama profil..."
                          className={`flex-1 px-2 py-1 rounded border text-[10px] outline-none ${
                            isLightTheme ? 'bg-white border-zinc-300' : 'bg-zinc-950 border-white/12'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={handleSaveProfile}
                          className="px-2 py-1 rounded bg-indigo-600 text-white text-[10px] font-bold cursor-pointer"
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

          {/* DOCK NAVIGASI BAWAH MONOKROM BERSIH (3 KELOMPOK: 3 + 3 + 2) */}
          <div
            data-testid="floating-bottom-dock"
            onPointerDown={handlePointerDownDrag}
            onPointerMove={handlePointerMoveDrag}
            onPointerUp={handlePointerUpDrag}
            style={{
              backgroundColor: effectiveSurface.dockBg,
              borderTopColor: activeTheme.dockBorder,
              color: effectiveSurface.textColor,
              paddingLeft: `${dockMetrics.paddingLeft}px`,
              paddingRight: `${dockMetrics.paddingRight}px`,
              height: `${dockMetrics.dockHeight}px`,
            }}
            className={`no-tap-toggle w-full flex items-center border-t shrink-0 transition-opacity duration-300 cursor-grab active:cursor-grabbing ${
              isChromeHidden ? 'opacity-15 hover:opacity-100' : 'opacity-100'
            }`}
          >
            <div style={{ gap: `${dockMetrics.groupGap}px` }} className="flex items-center justify-between w-full overflow-hidden">
              {/* KELOMPOK KIRI */}
              <div data-testid="floating-dock-left" style={{ gap: `${dockMetrics.innerGap}px` }} className="flex items-center shrink-0">
                <button
                  type="button"
                  data-testid="floating-dock-move-btn"
                  onPointerDown={handlePointerDownMoveButton}
                  onPointerMove={handlePointerMoveDrag}
                  onPointerUp={handlePointerUpDrag}
                  onClick={handleCyclePosition}
                  style={{
                    width: `${dynamicBtnSize}px`,
                    height: `${dynamicBtnSize}px`,
                    borderRadius: `${dockMetrics.borderRadius}px`,
                  }}
                  className={`flex items-center justify-center border cursor-grab active:cursor-grabbing shrink-0 ${
                    isLightTheme ? 'bg-white hover:bg-zinc-100 border-zinc-900/12 text-zinc-700' : 'bg-zinc-900 hover:bg-zinc-800 border-white/12 text-zinc-200'
                  }`}
                  aria-label="Geser Posisi Teleprompter"
                >
                  <Move style={{ width: `${dynamicIconSize}px`, height: `${dynamicIconSize}px` }} />
                </button>

                <button
                  type="button"
                  data-testid="floating-dock-rotate-btn"
                  onClick={() => {
                    captureRatioBeforeLayoutChange();
                    setRotation((prev) => ((prev + 90) % 360) as 0 | 90 | 180 | 270);
                  }}
                  style={{
                    width: `${dynamicBtnSize}px`,
                    height: `${dynamicBtnSize}px`,
                    borderRadius: `${dockMetrics.borderRadius}px`,
                  }}
                  className={`flex items-center justify-center border cursor-pointer shrink-0 relative ${
                    rotation !== 0
                      ? 'bg-indigo-600/15 border-indigo-400/40 text-indigo-400'
                      : isLightTheme
                      ? 'bg-white hover:bg-zinc-100 border-zinc-900/12 text-zinc-700'
                      : 'bg-zinc-900 hover:bg-zinc-800 border-white/12 text-zinc-200'
                  }`}
                  aria-label="Rotasi Teleprompter"
                >
                  <RotateCw style={{ width: `${dynamicIconSize}px`, height: `${dynamicIconSize}px` }} />
                  {rotation !== 0 && (
                    <span className="absolute -top-1 -right-1 text-[7px] font-bold bg-indigo-600 text-white px-1 rounded-full leading-tight">
                      {rotation}°
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  data-testid="floating-dock-reset-btn"
                  onClick={handleReset}
                  style={{
                    width: `${dynamicBtnSize}px`,
                    height: `${dynamicBtnSize}px`,
                    borderRadius: `${dockMetrics.borderRadius}px`,
                  }}
                  className={`flex items-center justify-center border cursor-pointer shrink-0 ${
                    isLightTheme ? 'bg-white hover:bg-zinc-100 border-zinc-900/12 text-zinc-700' : 'bg-zinc-900 hover:bg-zinc-800 border-white/12 text-zinc-200'
                  }`}
                  aria-label="Mulai dari Awal"
                >
                  <RotateCcw style={{ width: `${dynamicIconSize}px`, height: `${dynamicIconSize}px` }} />
                </button>
              </div>

              {/* KELOMPOK TENGAH */}
              <div data-testid="floating-dock-center" style={{ gap: `${dockMetrics.innerGap}px` }} className="flex items-center shrink-0 justify-center">
                <button
                  type="button"
                  data-testid="floating-settings-toggle"
                  onClick={() => setIsSettingsOpen((prev) => !prev)}
                  style={{
                    width: `${dynamicBtnSize}px`,
                    height: `${dynamicBtnSize}px`,
                    borderRadius: `${dockMetrics.borderRadius}px`,
                  }}
                  className={`flex items-center justify-center border cursor-pointer shrink-0 ${
                    isSettingsOpen
                      ? 'bg-indigo-600/20 border-indigo-400/50 text-indigo-400'
                      : isLightTheme
                      ? 'bg-white hover:bg-zinc-100 border-zinc-900/12 text-zinc-700'
                      : 'bg-zinc-900 hover:bg-zinc-800 border-white/12 text-zinc-200'
                  }`}
                  aria-label="Pengaturan Teleprompter Melayang"
                >
                  <SlidersHorizontal style={{ width: `${dynamicIconSize}px`, height: `${dynamicIconSize}px` }} />
                </button>

                <button
                  type="button"
                  data-testid="floating-dock-play-btn"
                  onClick={() => {
                    wakeHud();
                    if (isPlaying) {
                      setIsPlaying(false);
                    } else {
                      triggerPlay();
                    }
                  }}
                  style={{
                    width: `${dockMetrics.heroPlayWidth}px`,
                    height: `${dynamicBtnSize}px`,
                    borderRadius: `${dockMetrics.borderRadius}px`,
                  }}
                  className="flex items-center justify-center bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold border border-indigo-400/30 shadow-md shadow-indigo-600/25 cursor-pointer active:opacity-85 shrink-0"
                  aria-label={isPlaying ? 'Jeda Teleprompter' : 'Mulai Teleprompter'}
                >
                  {isPlaying ? (
                    <Pause style={{ width: `${dynamicIconSize}px`, height: `${dynamicIconSize}px` }} className="fill-white" />
                  ) : (
                    <Play style={{ width: `${dynamicIconSize}px`, height: `${dynamicIconSize}px` }} className="fill-white ml-0.5" />
                  )}
                </button>

                <button
                  type="button"
                  data-testid="floating-dock-mode-btn"
                  onClick={handleExpandFull}
                  style={{
                    width: `${dynamicBtnSize}px`,
                    height: `${dynamicBtnSize}px`,
                    borderRadius: `${dockMetrics.borderRadius}px`,
                  }}
                  className={`flex items-center justify-center border cursor-pointer shrink-0 ${
                    isLightTheme ? 'bg-white hover:bg-zinc-100 border-zinc-900/12 text-zinc-700' : 'bg-zinc-900 hover:bg-zinc-800 border-white/12 text-zinc-200'
                  }`}
                  aria-label="Buka Teleprompter Layar Penuh"
                >
                  <Maximize2 style={{ width: `${dynamicIconSize}px`, height: `${dynamicIconSize}px` }} />
                </button>
              </div>

              {/* KELOMPOK KANAN */}
              <div data-testid="floating-dock-right" style={{ gap: `${dockMetrics.innerGap}px` }} className="flex items-center shrink-0">
                <button
                  type="button"
                  data-testid="floating-dock-minimize-btn"
                  onClick={handleMinimize}
                  style={{
                    width: `${dynamicBtnSize}px`,
                    height: `${dynamicBtnSize}px`,
                    borderRadius: `${dockMetrics.borderRadius}px`,
                  }}
                  className={`flex items-center justify-center border cursor-pointer shrink-0 ${
                    isLightTheme ? 'bg-white hover:bg-zinc-100 border-zinc-900/12 text-zinc-700' : 'bg-zinc-900 hover:bg-zinc-800 border-white/12 text-zinc-200'
                  }`}
                  aria-label="Minimize Teleprompter Melayang"
                >
                  <Minus style={{ width: `${dynamicIconSize}px`, height: `${dynamicIconSize}px` }} />
                </button>

                <button
                  type="button"
                  data-testid="floating-dock-close-btn"
                  onClick={handleCloseFloating}
                  style={{
                    width: `${dynamicBtnSize}px`,
                    height: `${dynamicBtnSize}px`,
                    borderRadius: `${dockMetrics.borderRadius}px`,
                  }}
                  className={`flex items-center justify-center border cursor-pointer shrink-0 ${
                    isLightTheme
                      ? 'bg-white hover:bg-red-600 text-zinc-700 hover:text-white border-zinc-900/12'
                      : 'bg-zinc-900 hover:bg-red-600 text-zinc-200 hover:text-white border-white/12'
                  }`}
                  aria-label="Tutup Teleprompter Melayang"
                >
                  <X style={{ width: `${dynamicIconSize}px`, height: `${dynamicIconSize}px` }} className="stroke-[2.5]" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Handle Resize di Sudut Kanan Bawah */}
        <div
          onPointerDown={handlePointerDownResize}
          onPointerMove={handlePointerMoveResize}
          onPointerUp={handlePointerUpResize}
          className={`absolute bottom-0 right-0 w-6 h-6 cursor-nwse-resize z-50 flex items-end justify-end p-1 touch-none ${
            isLightTheme ? 'text-zinc-400 hover:text-indigo-600' : 'text-zinc-500 hover:text-indigo-400'
          }`}
          title="Geser sudut ini untuk memperbesar / memperkecil ukuran jendela"
        >
          <svg viewBox="0 0 6 6" className="w-3.5 h-3.5 fill-current">
            <circle cx="5" cy="5" r="0.8" />
            <circle cx="3" cy="5" r="0.8" />
            <circle cx="5" cy="3" r="0.8" />
            <circle cx="1" cy="5" r="0.8" />
            <circle cx="3" cy="3" r="0.8" />
            <circle cx="5" cy="1" r="0.8" />
          </svg>
        </div>
      </div>
    </>
  );
};
