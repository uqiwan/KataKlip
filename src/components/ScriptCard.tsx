/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Copy,
  RotateCcw,
  Sparkles,
  Check,
  PictureInPicture2,
  Feather,
  Scissors,
  Target,
  RefreshCw,
  Pencil,
  Clock,
  Wand2,
  Volume2,
  Loader2,
  Play,
  Pause,
  Download,
  AlertCircle,
  CalendarClock,
  SlidersHorizontal,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileAudio,
  FileText,
  MoreHorizontal,
  AlertTriangle,
} from 'lucide-react';
import { ScriptItem, ScriptSegment } from '../types';
import type {
  PersonalVoiceProfile,
  PresetVoiceId,
  VoiceOverSettings,
} from '../types/voiceOver';
import { countWords, evaluateDurationStatus } from '../utils/wordCount';
import { formatDurationLabel, isAbortError } from '../utils/creatorHelpers';
import { sanitizeCrossPlatformText } from '../utils/scriptHelpers';
import {
  buildScriptReadingBlocks,
  buildUpdatedScriptFromSegmentEdits,
  formatCompactTimeRange,
  toPureIndonesianTitle,
} from '../utils/affiliateResultHelpers';
import {
  DEFAULT_VOICE_OVER_SETTINGS,
  getPresetVoiceById,
  getVoiceAccentById,
  getVoicePaceById,
  getVoiceStyleById,
} from '../utils/voiceOverConfig';
import {
  buildVoiceOverCacheKey,
  buildVoiceOverSettingsSignature,
  type CachedSrtMethod,
  estimateWavBlobDurationSeconds,
  hashVoiceOverText,
  loadCachedVoiceOver,
  saveCachedVoiceOver,
  shouldUseCachedSrt,
  shouldUseCachedVoiceOver,
} from '../utils/voiceOverCache';
import { generateVoiceOver } from '../services/voiceOverService';
import {
  buildVoiceOverFileBaseName,
  cleanConceptVideoTitle,
  resolveUniqueDownloadFilename,
  triggerFileDownload,
} from '../utils/voiceOverVideo';
import { convertAndSaveCreatorVoiceOverMp3 } from '../utils/voiceOverAudioMp3';
import {
  claimActiveInlineVoPlayer,
  classifyVoiceOverError,
  computeInlineVoProgressPercent,
  computeVoDurationDisplay,
  evaluateInlineVoSyncStatus,
  formatVoSecondsLabel,
  getVoGenerationStageLabel,
  releaseActiveInlineVoPlayer,
  shouldShowInlineVoControls,
} from '../utils/inlineVoiceOverHelpers';
import { extractCanonicalNarrationText } from '../utils/clipcutAdapter';
import {
  generateSrtForSingleScript,
  type BatchClipCutProgress,
} from '../utils/gagaswaraClipCutBatch';
import { cleanConceptTitle } from '../../shared/scriptNaming';
import { GLOBAL_THEME_SURFACES } from '../utils/globalDesignTokens';
import { useRegisterProcessOverlay } from '../contexts/ProcessOverlayContext';
import { variationTabs } from '../utils/simpleFlowUi';

export type InlineEditMode = 'segments' | 'full';

export function getConceptDisplayTitle(index: number, script?: ScriptItem): string {
  return toPureIndonesianTitle(
    cleanConceptTitle(script?.title || '') || script?.angle,
    `Konsep Skrip ${index + 1}`
  );
}

interface ScriptCardProps {
  script: ScriptItem;
  index: number;
  productName?: string;
  showVisualDetails?: boolean;
  onToggleVisualDetails?: () => void;
  isVoiceoverOnly?: boolean;
  onToggleVoiceoverOnly?: () => void;
  onCopyText: (text: string, label: string) => void;
  onRegenerate?: (script: ScriptItem) => void;
  onRefine: (script: ScriptItem, refinementType: any, customInstruction?: string) => void;
  isRefining: boolean;
  onOpenPrompter?: (script: ScriptItem, index: number) => void;
  onOpenFloatingPrompter?: (script: ScriptItem, index: number) => void;
  onOpenVoiceOver?: (script: ScriptItem, index: number, narrationText: string) => void;
  onOpenVoiceOverSettings?: () => void;
  voiceOverSettings?: VoiceOverSettings;
  personalVoiceProfiles?: PersonalVoiceProfile[];
  apiKey?: string;
  hasApiKey?: boolean;
  onQuotaExhausted?: () => void;
  onRequireApiKey?: () => void;
  onShowToast?: (text: string, type?: 'success' | 'error' | 'info') => void;
  onGenerateExtra?: (
    script: ScriptItem,
    extraType: 'overlay' | 'caption',
    forceRefresh?: boolean
  ) => Promise<string | null>;
  onUpdateScript?: (updatedScript: ScriptItem) => void;
  onDownloadScript?: (script: ScriptItem) => void;
  isCreatorMode?: boolean;
  creatorLabel?: string;
  creatorWordTargets?: {
    targetDurationSeconds: number;
    wpm: number;
    estimatedWords: number;
    minWords: number;
    maxWords: number;
  };
  externalEditToken?: number;
  onScheduleFocus?: (script: ScriptItem, index: number) => void;
  isScheduledForFocus?: boolean;
  /** 'split' activates a 2-column desktop studio layout with sticky video execution panel */
  layoutVariant?: 'single' | 'split';
  totalScriptCount?: number;
  scriptTitles?: string[];
  onSelectScriptIndex?: (nextIndex: number) => void;
  onSendToClipCut?: (script: ScriptItem, audioBlob?: Blob | null) => void;
  onSendAllToClipCut?: () => void;
  isSendingToClipCut?: boolean;
  clipCutProgress?: BatchClipCutProgress | null;
  onCancelClipCut?: () => void;
  voCacheRefreshToken?: number;
  batchVoReadiness?: { readyCount: number; total: number; failedCount: number } | null;
  onGenerateAllVoStage4?: (options?: { forceRegenerate?: boolean }) => void;
  isGeneratingAllStage4?: boolean;
  onDownloadAllStage4?: () => void;
  isDownloadingAllStage4?: boolean;
  stage4DownloadProgress?: string | null;
  stage4ReadyCount?: number;
  stage4SrtReadyCount?: number;
}

function cleanDialogueText(text: string): string {
  let cleaned = text.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith('“') && cleaned.endsWith('”'))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

const ScriptCardComponent: React.FC<ScriptCardProps> = ({
  script,
  index,
  productName,
  showVisualDetails: _showVisualDetails,
  onToggleVisualDetails: _onToggleVisualDetails,
  isVoiceoverOnly: _isVoiceoverOnly,
  onToggleVoiceoverOnly: _onToggleVoiceoverOnly,
  onCopyText,
  onRegenerate: _onRegenerate,
  onRefine,
  isRefining,
  onOpenPrompter,
  onOpenFloatingPrompter,
  onOpenVoiceOver: _onOpenVoiceOver,
  onOpenVoiceOverSettings,
  voiceOverSettings = DEFAULT_VOICE_OVER_SETTINGS,
  personalVoiceProfiles = [],
  apiKey,
  hasApiKey = false,
  onQuotaExhausted,
  onRequireApiKey,
  onShowToast,
  onGenerateExtra: _onGenerateExtra,
  onUpdateScript,
  onDownloadScript,
  isCreatorMode = false,
  creatorLabel,
  creatorWordTargets,
  externalEditToken,
  onScheduleFocus,
  isScheduledForFocus: _isScheduledForFocus = false,
  layoutVariant: _layoutVariant = 'single',
  totalScriptCount = 1,
  scriptTitles,
  onSelectScriptIndex,
  onSendToClipCut,
  onSendAllToClipCut,
  isSendingToClipCut = false,
  clipCutProgress = null,
  onCancelClipCut,
  voCacheRefreshToken = 0,
  batchVoReadiness = null,
  onGenerateAllVoStage4,
  isGeneratingAllStage4 = false,
  onDownloadAllStage4,
  isDownloadingAllStage4 = false,
  stage4DownloadProgress = null,
  stage4ReadyCount,
  stage4SrtReadyCount,
}) => {
  const displayBadgeTitle = creatorLabel || getConceptDisplayTitle(index, script);

  const [showManagePanel, setShowManagePanel] = useState<boolean>(false);
  const [showRefinePanel, setShowRefinePanel] = useState<boolean>(false);
  const [showVoPanel, setShowVoPanel] = useState<boolean>(false);
  const [showMorePanel, setShowMorePanel] = useState<boolean>(false);
  const [showVariationDropdown, setShowVariationDropdown] = useState<boolean>(false);

  const [copiedNarration, setCopiedNarration] = useState<boolean>(false);
  const [selectedRefinement, setSelectedRefinement] = useState<string | null>(null);
  const [customRefineText, setCustomRefineText] = useState<string>('');

  // Manual In-Place Edit State
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [inlineEditMode, setInlineEditMode] = useState<InlineEditMode>('segments');
  const [editTitle, setEditTitle] = useState<string>(script.title);
  const [editPersona, setEditPersona] = useState<string>(script.persona || '');
  const [editVoiceover, setEditVoiceover] = useState<string>('');
  const [editSegments, setEditSegments] = useState<ScriptSegment[]>([]);
  const [editSegmentDialogues, setEditSegmentDialogues] = useState<string[]>([]);

  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const editAreaRef = React.useRef<HTMLDivElement | null>(null);
  const refineAreaRef = React.useRef<HTMLDivElement | null>(null);
  const voPanelRef = React.useRef<HTMLDivElement | null>(null);
  const variationDropdownRef = React.useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showVariationDropdown) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        variationDropdownRef.current &&
        !variationDropdownRef.current.contains(e.target as Node)
      ) {
        setShowVariationDropdown(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowVariationDropdown(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showVariationDropdown]);

  const readingBlocks = useMemo(() => buildScriptReadingBlocks(script), [script]);

  // Sync edit buffers when script changes or edit mode opens
  useEffect(() => {
    setEditTitle(script.title);
    setEditPersona(script.persona || '');

    const initialSegments: ScriptSegment[] =
      script.segments && script.segments.length > 0
        ? script.segments.map((s) => ({ ...s }))
        : readingBlocks.map((blk) => ({
            timeRange: blk.timeRange || '0–30 dtk',
            segmentName: blk.roleLabel.toUpperCase(),
            visualDirection: blk.visualDirection || 'Tatap kamera santai memegang produk',
            spokenDialogue: blk.dialogue,
            overlayText: blk.overlayText || '',
            strategyNote: blk.strategyNote || '',
          }));

    const dialogues = initialSegments
      .map((s) => cleanDialogueText(s.spokenDialogue || ''))
      .filter(Boolean);

    const initialVo =
      dialogues.length > 0
        ? dialogues.join('\n\n')
        : (script.voiceoverOnly || '')
            .split(/\n+/)
            .map((p) => cleanDialogueText(p))
            .filter(Boolean)
            .join('\n\n');

    setEditSegments(initialSegments);
    setEditSegmentDialogues(dialogues.length > 0 ? dialogues : initialVo ? [initialVo] : ['']);
    setEditVoiceover(initialVo);
    setInlineEditMode(dialogues.length > 1 ? 'segments' : 'full');
  }, [script, isEditing, readingBlocks]);

  useEffect(() => {
    if (isEditing && inlineEditMode === 'full' && textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(
        360,
        Math.max(160, textareaRef.current.scrollHeight)
      )}px`;
    }
  }, [isEditing, inlineEditMode, editVoiceover]);

  useEffect(() => {
    setShowManagePanel(false);
    setShowRefinePanel(false);
    setShowVoPanel(false);
    setIsEditing(false);
  }, [script.id]);

  useEffect(() => {
    if (externalEditToken && externalEditToken > 0) {
      setShowManagePanel(false);
      setShowRefinePanel(false);
      setShowVoPanel(false);
      setIsEditing(true);
    }
  }, [externalEditToken]);

  useEffect(() => {
    if (!showManagePanel && !showRefinePanel && !showVoPanel && !isEditing) return;
    const targetEl = isEditing
      ? editAreaRef.current
      : showVoPanel
        ? voPanelRef.current
        : refineAreaRef.current;
    if (!targetEl) return;
    const rafId = window.requestAnimationFrame(() => {
      targetEl.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [showRefinePanel, showVoPanel, isEditing]);

  // Inline Voice Over State (per-Skrip)
  const [inlineVoAudio, setInlineVoAudio] = useState<{
    url: string;
    blob: Blob;
    voiceUsed: PresetVoiceId;
    modelUsed: string;
    replicationMode: 'preset' | 'audio_analysis_voice_design';
    settingsSignature?: string;
    sourceTextHash?: string;
    isManualUnique?: boolean;
  } | null>(null);
  const [cachedSrtInfo, setCachedSrtInfo] = useState<{
    srtText: string;
    cueSegmentMap?: number[];
    method?: CachedSrtMethod;
    sourceTextHash?: string;
    settingsSignature?: string;
  } | null>(null);
  const [isGeneratingInlineVo, setIsGeneratingInlineVo] = useState<boolean>(false);
  const [inlineVoGenProgress, setInlineVoGenProgress] = useState<number>(0);
  const [isPlayingInlineVo, setIsPlayingInlineVo] = useState<boolean>(false);
  const [inlineVoCurrentTime, setInlineVoCurrentTime] = useState<number>(0);
  const [inlineVoDuration, setInlineVoDuration] = useState<number>(0);
  const [inlineVoError, setInlineVoError] = useState<string | null>(null);
  const [isExportingMp3, setIsExportingMp3] = useState<boolean>(false);
  const [inlineVoMp3, setInlineVoMp3] = useState<{ blob: Blob; ext: 'mp3' } | null>(null);
  const [hasStaleCachedTextAudio, setHasStaleCachedTextAudio] = useState<boolean>(false);
  const [inlinePlaybackRate, setInlinePlaybackRate] = useState<1 | 1.25 | 1.5>(1);

  const inlineVoAudioRef = useRef<HTMLAudioElement | null>(null);
  const inlineVoUrlRef = useRef<string | null>(null);
  const inlineVoGenTimerRef = useRef<number | null>(null);
  const inlineVoAbortRef = useRef<AbortController | null>(null);
  const inlinePlaybackRateRef = useRef<1 | 1.25 | 1.5>(1);
  inlinePlaybackRateRef.current = inlinePlaybackRate;
  const isMountedRef = useRef<boolean>(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (inlineVoAbortRef.current) {
        inlineVoAbortRef.current.abort();
        inlineVoAbortRef.current = null;
      }
      if (inlineVoGenTimerRef.current !== null) {
        window.clearInterval(inlineVoGenTimerRef.current);
        inlineVoGenTimerRef.current = null;
      }
      if (inlineVoAudioRef.current) {
        inlineVoAudioRef.current.pause();
        inlineVoAudioRef.current = null;
      }
      if (inlineVoUrlRef.current) {
        URL.revokeObjectURL(inlineVoUrlRef.current);
        inlineVoUrlRef.current = null;
      }
    };
  }, []);

  const stopInlineVoProgressTimer = useCallback(() => {
    if (inlineVoGenTimerRef.current !== null) {
      window.clearInterval(inlineVoGenTimerRef.current);
      inlineVoGenTimerRef.current = null;
    }
  }, []);

  const pauseThisInlinePlayer = useCallback(() => {
    const audioEl = inlineVoAudioRef.current;
    if (audioEl && !audioEl.paused) {
      audioEl.pause();
    }
    setIsPlayingInlineVo(false);
  }, []);

  useEffect(() => {
    return () => {
      releaseActiveInlineVoPlayer(pauseThisInlinePlayer);
    };
  }, [pauseThisInlinePlayer]);

  const attachInlineAudioElement = useCallback(
    (url: string, options?: { autoPlay?: boolean; fallbackDuration?: number }) => {
      if (inlineVoAudioRef.current) {
        inlineVoAudioRef.current.pause();
        inlineVoAudioRef.current = null;
      }
      const audio = new Audio(url);
      audio.playbackRate = inlinePlaybackRateRef.current;
      inlineVoAudioRef.current = audio;
      setInlineVoCurrentTime(0);
      setInlineVoDuration(
        options?.fallbackDuration && options.fallbackDuration > 0 ? options.fallbackDuration : 0
      );
      setIsPlayingInlineVo(false);

      audio.onloadedmetadata = () => {
        if (isFinite(audio.duration) && audio.duration > 0) {
          setInlineVoDuration(audio.duration);
        }
      };
      let lastTimeUpdateAt = 0;
      audio.ontimeupdate = () => {
        const now = performance.now();
        if (now - lastTimeUpdateAt >= 200) {
          lastTimeUpdateAt = now;
          setInlineVoCurrentTime(audio.currentTime || 0);
        }
      };
      audio.onpause = () => {
        lastTimeUpdateAt = 0;
        setInlineVoCurrentTime(audio.currentTime || 0);
      };
      audio.onseeked = () => {
        lastTimeUpdateAt = performance.now();
        setInlineVoCurrentTime(audio.currentTime || 0);
      };
      audio.onended = () => {
        lastTimeUpdateAt = 0;
        setIsPlayingInlineVo(false);
        setInlineVoCurrentTime(0);
        releaseActiveInlineVoPlayer(pauseThisInlinePlayer);
      };
      audio.onerror = () => {
        setIsPlayingInlineVo(false);
        releaseActiveInlineVoPlayer(pauseThisInlinePlayer);
      };

      if (options?.autoPlay) {
        claimActiveInlineVoPlayer(pauseThisInlinePlayer);
        audio
          .play()
          .then(() => {
            if (isMountedRef.current) {
              setIsPlayingInlineVo(true);
            }
          })
          .catch(() => {
            if (isMountedRef.current) {
              setIsPlayingInlineVo(false);
            }
            releaseActiveInlineVoPlayer(pauseThisInlinePlayer);
          });
      }
    },
    [pauseThisInlinePlayer]
  );

  const copyTimersRef = React.useRef<number[]>([]);
  useEffect(() => {
    return () => {
      copyTimersRef.current.forEach((id) => window.clearTimeout(id));
      copyTimersRef.current = [];
    };
  }, []);

  const activeEditedNarrationText = useMemo(() => {
    if (inlineEditMode === 'segments') {
      return editSegmentDialogues
        .map((d) => d.trim())
        .filter(Boolean)
        .join('\n\n');
    }
    return editVoiceover;
  }, [inlineEditMode, editSegmentDialogues, editVoiceover]);

  // Live word count and duration feedback during manual editing
  const currentEditWords = useMemo(() => {
    return countWords(activeEditedNarrationText);
  }, [activeEditedNarrationText]);

  const liveDurationStatus = useMemo(() => {
    if (creatorWordTargets) {
      const estSec = Math.max(
        5,
        Math.round((currentEditWords / Math.max(1, creatorWordTargets.wpm)) * 60)
      );
      if (currentEditWords < creatorWordTargets.minWords) {
        return {
          status: 'short' as const,
          targetMin: creatorWordTargets.minWords,
          targetMax: creatorWordTargets.maxWords,
          message: `Di Bawah Target (${currentEditWords}/${creatorWordTargets.estimatedWords} kata · ~${formatDurationLabel(estSec)})`,
        };
      }
      if (currentEditWords > creatorWordTargets.maxWords) {
        return {
          status: 'long' as const,
          targetMin: creatorWordTargets.minWords,
          targetMax: creatorWordTargets.maxWords,
          message: `Melebihi Target (${currentEditWords}/${creatorWordTargets.estimatedWords} kata · ~${formatDurationLabel(estSec)})`,
        };
      }
      return {
        status: 'ok' as const,
        targetMin: creatorWordTargets.minWords,
        targetMax: creatorWordTargets.maxWords,
        message: `Sesuai Target (${currentEditWords}/${creatorWordTargets.estimatedWords} kata · ~${formatDurationLabel(estSec)})`,
      };
    }
    const durSec = (script.estimatedDurationSeconds || 30) as any;
    return evaluateDurationStatus(currentEditWords, durSec);
  }, [currentEditWords, script.estimatedDurationSeconds, creatorWordTargets]);

  const scriptParagraphs: string[] = useMemo(() => {
    if (readingBlocks.length > 0) {
      return readingBlocks.map((b) => b.dialogue);
    }
    if (script.voiceoverOnly && script.voiceoverOnly.trim()) {
      return [cleanDialogueText(script.voiceoverOnly)];
    }
    return [];
  }, [readingBlocks, script.voiceoverOnly]);

  const inlineNarrationText = useMemo(() => {
    const canonical = extractCanonicalNarrationText(script);
    if (canonical) return canonical;
    return scriptParagraphs.join('\n\n').trim();
  }, [script, scriptParagraphs]);

  const inlineVoCacheKey = useMemo(
    () =>
      buildVoiceOverCacheKey({
        scriptId: script.id,
        scriptNumber: index + 1,
        productName,
        sourceText: inlineNarrationText,
      }),
    [script.id, index, productName, inlineNarrationText]
  );

  const selectedPersonalProfile = useMemo(() => {
    if (!personalVoiceProfiles.length) return null;
    return (
      personalVoiceProfiles.find((p) => p.id === voiceOverSettings.selectedPersonalProfileId) ||
      personalVoiceProfiles[0]
    );
  }, [personalVoiceProfiles, voiceOverSettings.selectedPersonalProfileId]);

  const inlineConceptTitle = useMemo(() => {
    if (isCreatorMode) {
      return (
        (script.title || '').replace(/\s+/g, ' ').trim() ||
        cleanConceptVideoTitle(script.title, script.angle) ||
        'Skrip Final'
      );
    }
    return cleanConceptVideoTitle(script.title, script.angle) || `Konsep ${index + 1}`;
  }, [isCreatorMode, script.title, script.angle, index]);

  const inlineDownloadBaseName = useMemo(
    () =>
      buildVoiceOverFileBaseName({
        scriptNumber: index + 1,
        conceptTitle: inlineConceptTitle,
        productName,
        fallbackTitle: script.angle,
        isCreatorMode,
      }),
    [index, inlineConceptTitle, productName, script.angle, isCreatorMode]
  );

  useEffect(() => {
    setInlineVoMp3(null);
  }, [inlineConceptTitle, isCreatorMode]);

  useEffect(() => {
    let cancelled = false;
    if (inlineVoAbortRef.current) {
      inlineVoAbortRef.current.abort();
      inlineVoAbortRef.current = null;
    }
    stopInlineVoProgressTimer();
    setIsGeneratingInlineVo(false);
    setInlineVoGenProgress(0);
    setInlineVoError(null);
    setInlineVoMp3(null);
    setHasStaleCachedTextAudio(false);
    pauseThisInlinePlayer();

    if (inlineVoUrlRef.current) {
      URL.revokeObjectURL(inlineVoUrlRef.current);
      inlineVoUrlRef.current = null;
    }
    setInlineVoAudio(null);
    setCachedSrtInfo(null);
    setInlineVoCurrentTime(0);
    setInlineVoDuration(0);

    if (!inlineNarrationText || !inlineVoCacheKey) {
      return;
    }

    void (async () => {
      const cached = await loadCachedVoiceOver(inlineVoCacheKey);
      if (cancelled || !isMountedRef.current) return;
      if (cached && shouldUseCachedVoiceOver(cached, inlineNarrationText)) {
        const wavDur = await estimateWavBlobDurationSeconds(cached.audioBlob);
        if (cancelled || !isMountedRef.current) return;
        if (inlineVoUrlRef.current) {
          URL.revokeObjectURL(inlineVoUrlRef.current);
          inlineVoUrlRef.current = null;
        }
        const objectUrl = URL.createObjectURL(cached.audioBlob);
        inlineVoUrlRef.current = objectUrl;
        setHasStaleCachedTextAudio(false);
        setInlineVoAudio({
          url: objectUrl,
          blob: cached.audioBlob,
          voiceUsed: cached.voiceUsed,
          modelUsed: cached.modelUsed,
          replicationMode: cached.replicationMode,
          settingsSignature: cached.settingsSignature,
          sourceTextHash: cached.sourceTextHash,
          isManualUnique: Boolean(cached.isManualUnique),
        });
        if (
          shouldUseCachedSrt(cached, inlineNarrationText, undefined, {
            allowClientFallback: true,
          }) &&
          cached.srtText
        ) {
          setCachedSrtInfo({
            srtText: cached.srtText,
            cueSegmentMap: cached.cueSegmentMap,
            method: cached.srtMethod,
            sourceTextHash: cached.srtSourceTextHash || cached.sourceTextHash,
            settingsSignature: cached.srtSettingsSignature || cached.settingsSignature,
          });
        } else {
          setCachedSrtInfo(null);
        }
        attachInlineAudioElement(objectUrl, {
          autoPlay: false,
          fallbackDuration: wavDur,
        });
      } else if (cached && cached.audioBlob && cached.audioBlob.size > 0) {
        setHasStaleCachedTextAudio(true);
        setCachedSrtInfo(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    inlineVoCacheKey,
    inlineNarrationText,
    voCacheRefreshToken,
    attachInlineAudioElement,
    pauseThisInlinePlayer,
    stopInlineVoProgressTimer,
  ]);

  const handleCancelInlineVoGeneration = useCallback(() => {
    if (inlineVoAbortRef.current) {
      inlineVoAbortRef.current.abort();
      inlineVoAbortRef.current = null;
    }
    stopInlineVoProgressTimer();
    setIsGeneratingInlineVo(false);
    setInlineVoGenProgress(0);
    setInlineVoError(null);
    onShowToast?.('Pembuatan Voice Over dibatalkan.', 'info');
  }, [onShowToast, stopInlineVoProgressTimer]);

  const runInlineVoiceOverGeneration = async (isManualRegenerate = false) => {
    if (isGeneratingInlineVo) return;
    if (!hasApiKey) {
      const msg =
        'API Key Google AI Studio belum diatur. Silakan atur API Key terlebih dahulu untuk membuat Voice Over.';
      setInlineVoError(msg);
      onShowToast?.(msg, 'error');
      onRequireApiKey?.();
      return;
    }
    if (!inlineNarrationText) {
      const msg = 'Teks narasi skrip masih kosong.';
      setInlineVoError(msg);
      onShowToast?.(msg, 'error');
      return;
    }

    const usePersonal =
      voiceOverSettings.voiceMode === 'personal' && Boolean(selectedPersonalProfile);

    if (inlineVoAbortRef.current) {
      inlineVoAbortRef.current.abort();
    }
    const abortController = new AbortController();
    inlineVoAbortRef.current = abortController;

    pauseThisInlinePlayer();
    releaseActiveInlineVoPlayer(pauseThisInlinePlayer);
    stopInlineVoProgressTimer();
    setInlineVoError(null);
    setIsGeneratingInlineVo(true);
    setInlineVoGenProgress(6);

    inlineVoGenTimerRef.current = window.setInterval(() => {
      setInlineVoGenProgress((prev) => {
        if (prev >= 94) return 94;
        const step = Math.max(0.8, (94 - prev) * 0.085);
        return Math.min(94, prev + step);
      });
    }, 65);

    try {
      const result = await generateVoiceOver({
        text: inlineNarrationText,
        voiceMode: usePersonal ? 'personal' : 'preset',
        presetVoice: voiceOverSettings.selectedPresetVoice,
        personalProfile: usePersonal ? selectedPersonalProfile : null,
        style: voiceOverSettings.style,
        pace: voiceOverSettings.pace,
        accent: voiceOverSettings.accent,
        pronunciationRules: voiceOverSettings.pronunciationRules,
        apiKey,
        signal: abortController.signal,
      });

      if (abortController.signal.aborted) {
        URL.revokeObjectURL(result.audioUrl);
        return;
      }

      stopInlineVoProgressTimer();
      setInlineVoGenProgress(100);

      const textHash = hashVoiceOverText(inlineNarrationText);
      const settingsSig = buildVoiceOverSettingsSignature(voiceOverSettings);
      const wavDur = await estimateWavBlobDurationSeconds(result.audioBlob);
      const now = Date.now();
      await saveCachedVoiceOver({
        cacheKey: inlineVoCacheKey,
        sourceTextHash: textHash,
        settingsSignature: settingsSig,
        voText: inlineNarrationText,
        audioBlob: result.audioBlob,
        voiceUsed: result.voiceUsed,
        modelUsed: result.modelUsed,
        replicationMode: result.replicationMode,
        createdAt: now,
        updatedAt: now,
        isManualUnique: true,
      });

      await new Promise((resolve) => window.setTimeout(resolve, 180));
      if (!isMountedRef.current || abortController.signal.aborted) {
        URL.revokeObjectURL(result.audioUrl);
        return;
      }

      if (inlineVoAbortRef.current === abortController) {
        inlineVoAbortRef.current = null;
      }
      if (inlineVoUrlRef.current) {
        URL.revokeObjectURL(inlineVoUrlRef.current);
      }
      inlineVoUrlRef.current = result.audioUrl;
      setHasStaleCachedTextAudio(false);
      setInlineVoAudio({
        url: result.audioUrl,
        blob: result.audioBlob,
        voiceUsed: result.voiceUsed,
        modelUsed: result.modelUsed,
        replicationMode: result.replicationMode,
        settingsSignature: settingsSig,
        sourceTextHash: textHash,
        isManualUnique: true,
      });
      setCachedSrtInfo(null);
      setInlineVoMp3(null);
        setIsGeneratingInlineVo(false);
      attachInlineAudioElement(result.audioUrl, {
        autoPlay: true,
        fallbackDuration: wavDur,
      });

      // Automatically align & persist .srt in background so reopening later skips VO & SRT regeneration
      const activeCacheKey = inlineVoCacheKey;
      const activeTextForSrt = inlineNarrationText;
      const activeSegmentsForSrt = script.segments?.map((s) => ({
        spokenDialogue: s.spokenDialogue,
        roleLabel: s.segmentName,
        visualDirection: s.visualDirection,
        overlayText: s.overlayText,
        timeRange: s.timeRange,
      }));
      void generateSrtForSingleScript({
        audioBlob: result.audioBlob,
        audioExt: 'wav',
        scriptText: activeTextForSrt,
        segments: activeSegmentsForSrt,
        cacheKey: activeCacheKey,
        settingsSignature: settingsSig,
        cacheSourceText: activeTextForSrt,
        forceRealign: true,
      })
        .then((aligned) => {
          if (!isMountedRef.current || !aligned.srtText) return;
          setCachedSrtInfo({
            srtText: aligned.srtText,
            cueSegmentMap: aligned.cueSegmentMap,
            method: aligned.method,
            sourceTextHash: textHash,
            settingsSignature: settingsSig,
          });
        })
        .catch(() => {});

      onShowToast?.(
        isManualRegenerate
          ? `Voice Over ${displayBadgeTitle} berhasil dibuat ulang!`
          : `Voice Over ${displayBadgeTitle} siap diputar!`,
        'success'
      );
    } catch (err: any) {
      stopInlineVoProgressTimer();
      if (inlineVoAbortRef.current === abortController) {
        inlineVoAbortRef.current = null;
      }
      if (!isMountedRef.current) return;
      if (isAbortError(err) || abortController.signal.aborted) {
        setIsGeneratingInlineVo(false);
        setInlineVoGenProgress(0);
        return;
      }
      setIsGeneratingInlineVo(false);
      setInlineVoGenProgress(0);
      const classified = classifyVoiceOverError(err);
      setInlineVoError(classified.message);
      onShowToast?.(classified.message, 'error');
      if (classified.kind === 'quota') {
        onQuotaExhausted?.();
      } else if (classified.kind === 'missing_key') {
        onRequireApiKey?.();
      }
    }
  };

  const handleTogglePlayInlineVo = () => {
    const audioEl = inlineVoAudioRef.current;
    if (!audioEl) return;
    if (isPlayingInlineVo) {
      audioEl.pause();
      setIsPlayingInlineVo(false);
      releaseActiveInlineVoPlayer(pauseThisInlinePlayer);
    } else {
      claimActiveInlineVoPlayer(pauseThisInlinePlayer);
      audioEl
        .play()
        .then(() => {
          if (isMountedRef.current) {
            setIsPlayingInlineVo(true);
          }
        })
        .catch(() => {
          if (isMountedRef.current) {
            setIsPlayingInlineVo(false);
            setInlineVoError('Gagal memutar audio Voice Over.');
          }
          releaseActiveInlineVoPlayer(pauseThisInlinePlayer);
        });
    }
  };

  const handleClickLeftVoButton = () => {
    if (isGeneratingInlineVo) return;
    if (inlineVoAudio) {
      handleTogglePlayInlineVo();
      return;
    }
    void runInlineVoiceOverGeneration(false);
  };

  const handleSeekInlineVo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    if (inlineVoAudioRef.current && isFinite(val)) {
      inlineVoAudioRef.current.currentTime = val;
      setInlineVoCurrentTime(val);
    }
  };

  const handleCycleInlinePlaybackRate = () => {
    const nextRate: 1 | 1.25 | 1.5 =
      inlinePlaybackRate === 1 ? 1.25 : inlinePlaybackRate === 1.25 ? 1.5 : 1;
    setInlinePlaybackRate(nextRate);
    inlinePlaybackRateRef.current = nextRate;
    if (inlineVoAudioRef.current) {
      inlineVoAudioRef.current.playbackRate = nextRate;
    }
  };

  const handleDownloadInlineVoMp3 = async () => {
    if (!inlineVoAudio || isGeneratingInlineVo || isExportingMp3) return;
    setInlineVoError(null);

    if (inlineVoMp3) {
      const targetFilename = resolveUniqueDownloadFilename(
        inlineDownloadBaseName,
        inlineVoMp3.ext
      );
      const savedExisting = await triggerFileDownload(inlineVoMp3.blob, targetFilename);
      if (savedExisting) {
        onShowToast?.(`Audio "${targetFilename}" berhasil disimpan!`, 'success');
      } else {
        const msg =
          'Gagal menyimpan file audio MP3 ke perangkat. Periksa izin penyimpanan aplikasi lalu coba lagi.';
        setInlineVoError(msg);
        onShowToast?.(msg, 'error');
      }
      return;
    }

    setIsExportingMp3(true);
    try {
      const result = await convertAndSaveCreatorVoiceOverMp3({
        audioBlob: inlineVoAudio.blob,
        filenameBase: inlineDownloadBaseName,
      });
      if (isMountedRef.current && result.audio) {
        setInlineVoMp3(result.audio);
      }
      if (result.saved) {
        onShowToast?.(`Audio "${result.filename}" berhasil disimpan!`, 'success');
      } else {
        const msg =
          'Gagal menyimpan file audio MP3 ke perangkat. Periksa izin penyimpanan aplikasi lalu coba lagi.';
        if (isMountedRef.current) setInlineVoError(msg);
        onShowToast?.(msg, 'error');
      }
    } catch (err: any) {
      const msg = err?.message || 'Gagal menyiapkan file audio MP3.';
      if (isMountedRef.current) setInlineVoError(msg);
      onShowToast?.(msg, 'error');
    } finally {
      if (isMountedRef.current) {
        setIsExportingMp3(false);
      }
    }
  };

  const handleDownloadInlineSrt = async () => {
    if (!cachedSrtInfo?.srtText) return;
    const targetFilename = resolveUniqueDownloadFilename(inlineDownloadBaseName, 'srt');
    const blob = new Blob([cachedSrtInfo.srtText], { type: 'application/x-subrip;charset=utf-8' });
    const saved = await triggerFileDownload(blob, targetFilename);
    if (saved) {
      onShowToast?.(`Subtitle "${targetFilename}" berhasil disimpan!`, 'success');
    } else {
      onShowToast?.('Gagal menyimpan file subtitle .srt ke perangkat.', 'error');
    }
  };

  const showInlineVoControls = shouldShowInlineVoControls({
    hasAudio: Boolean(inlineVoAudio),
    isGenerating: isGeneratingInlineVo,
  });

  const inlineProgressPct = computeInlineVoProgressPercent({
    isGenerating: isGeneratingInlineVo,
    generationProgress: inlineVoGenProgress,
    currentTime: inlineVoCurrentTime,
    duration: inlineVoDuration,
  });

  const handleCopyVoiceover = () => {
    const textToCopy = scriptParagraphs.join('\n\n');
    onCopyText(textToCopy, `Narasi ${displayBadgeTitle}`);
    setCopiedNarration(true);
    const timerId = window.setTimeout(() => setCopiedNarration(false), 1600);
    copyTimersRef.current.push(timerId);
  };

  const handleFallbackDownloadTxt = () => {
    if (onDownloadScript) {
      onDownloadScript(script);
      return;
    }
    const body = `${script.title || displayBadgeTitle}\n\n${scriptParagraphs.join('\n\n')}`;
    const blob = new Blob([body], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${inlineDownloadBaseName}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onShowToast?.('Naskah .txt berhasil diunduh!', 'success');
  };

  const handleApplyRefine = () => {
    if (!selectedRefinement && !customRefineText.trim()) return;
    const refType = selectedRefinement || 'custom';
    onRefine(script, refType, customRefineText.trim() || undefined);
    setSelectedRefinement(null);
    setCustomRefineText('');
    setShowRefinePanel(false);
  };

  const canApplyRefine = Boolean(selectedRefinement || customRefineText.trim());

  const handleSwitchInlineEditMode = (targetMode: InlineEditMode) => {
    if (targetMode === inlineEditMode) return;
    if (targetMode === 'full') {
      const combined = editSegmentDialogues
        .map((d) => d.trim())
        .filter(Boolean)
        .join('\n\n');
      setEditVoiceover(combined);
    } else {
      const splitParagraphs = editVoiceover
        .split(/\n\s*\n+/)
        .map((p) => p.trim())
        .filter(Boolean);
      const nextDialogues =
        splitParagraphs.length > 0
          ? splitParagraphs
          : editSegmentDialogues.length > 0
            ? editSegmentDialogues
            : [''];
      setEditSegmentDialogues(nextDialogues);
    }
    setInlineEditMode(targetMode);
  };

  const handleSaveEdit = () => {
    let updatedScript: ScriptItem;

    if (inlineEditMode === 'segments') {
      updatedScript = buildUpdatedScriptFromSegmentEdits({
        originalScript: script,
        editedTitle: editTitle,
        editedPersona: editPersona,
        editedSegmentDialogues: editSegmentDialogues,
        existingSegments: editSegments,
        creatorWordTargets,
      });
    } else {
      const paragraphs = editVoiceover
        .split(/\n\s*\n+/)
        .map((p) => p.trim())
        .filter(Boolean);
      updatedScript = buildUpdatedScriptFromSegmentEdits({
        originalScript: script,
        editedTitle: editTitle,
        editedPersona: editPersona,
        editedSegmentDialogues: paragraphs.length > 0 ? paragraphs : [editVoiceover],
        existingSegments: editSegments,
        creatorWordTargets,
      });
    }

    if (onUpdateScript) {
      onUpdateScript(updatedScript);
    }
    setIsEditing(false);
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
  };

  const handleSanitizeEditCta = () => {
    if (inlineEditMode === 'segments') {
      setEditSegmentDialogues((prev) => prev.map((line) => sanitizeCrossPlatformText(line)));
    } else {
      setEditVoiceover((prev) => sanitizeCrossPlatformText(prev));
    }
  };

  // Mode-aware calm accent helpers
  const accentTextCls = isCreatorMode
    ? 'text-violet-700 dark:text-violet-300'
    : 'text-blue-700 dark:text-sky-300';

  const primaryBtnCls = isCreatorMode
    ? 'bg-violet-600 hover:bg-violet-700 text-white'
    : 'bg-blue-600 hover:bg-blue-700 text-white';

  const activeDurationSec = script.estimatedDurationSeconds || 30;

  // Voice Over active metadata computed cleanly once
  const activePresetMeta = getPresetVoiceById(voiceOverSettings.selectedPresetVoice);
  const activeStyleMeta = getVoiceStyleById(voiceOverSettings.style);
  const activePaceMeta = getVoicePaceById(voiceOverSettings.pace);
  const activeAccentMeta = getVoiceAccentById(voiceOverSettings.accent);
  const isPersonalVoice =
    voiceOverSettings.voiceMode === 'personal' && Boolean(selectedPersonalProfile);
  const activeVoiceDisplayName = isPersonalVoice
    ? `${selectedPersonalProfile!.name} (Personal)`
    : activePresetMeta.label;

  const currentSettingsSig = buildVoiceOverSettingsSignature(voiceOverSettings);
  const currentTextHash = hashVoiceOverText(inlineNarrationText);
  const rawVoSync = evaluateInlineVoSyncStatus({
    hasAudio: Boolean(inlineVoAudio),
    audioSettingsSignature: inlineVoAudio?.settingsSignature,
    currentSettingsSignature: currentSettingsSig,
    audioSourceTextHash: inlineVoAudio?.sourceTextHash,
    currentSourceTextHash: currentTextHash,
    hasDifferentTextCached: hasStaleCachedTextAudio,
  });
  const voSync =
    inlineVoAudio?.isManualUnique && rawVoSync.status === 'settings_changed'
      ? { status: 'synced' as const, noticeMessage: null }
      : rawVoSync;

  const audioVoiceDisplayName = useMemo(() => {
    if (!inlineVoAudio) return activeVoiceDisplayName;
    if (inlineVoAudio.replicationMode === 'audio_analysis_voice_design') {
      return selectedPersonalProfile?.name
        ? `${selectedPersonalProfile.name} (Personal)`
        : 'Suara Personal';
    }
    return getPresetVoiceById(inlineVoAudio.voiceUsed).label;
  }, [inlineVoAudio, activeVoiceDisplayName, selectedPersonalProfile]);

  const fallbackEstSec = Math.max(1, Math.round(activeDurationSec));
  const durationDisplay = computeVoDurationDisplay(
    inlineVoCurrentTime,
    inlineVoDuration > 0 ? inlineVoDuration : fallbackEstSec
  );
  const leftTimeLabel = isGeneratingInlineVo ? '00:00' : durationDisplay.currentLabel;
  const rightTimeLabel =
    isGeneratingInlineVo || inlineVoDuration <= 0
      ? formatVoSecondsLabel(fallbackEstSec)
      : durationDisplay.totalLabel;

  const triggerFloatingPrompter = () => {
    if (onOpenFloatingPrompter) {
      onOpenFloatingPrompter(script, index);
    } else if (onOpenPrompter) {
      onOpenPrompter(script, index);
    }
  };

  const hasMultiScripts = totalScriptCount > 1 && Boolean(onSendAllToClipCut);

  const handleRunAutoEditVideo = () => {
    if (isSendingToClipCut || Boolean(clipCutProgress)) return;
    if (onSendAllToClipCut) {
      onSendAllToClipCut();
      return;
    }
    if (onSendToClipCut) {
      const isTextMatch =
        !inlineVoAudio?.sourceTextHash ||
        !currentTextHash ||
        inlineVoAudio.sourceTextHash === currentTextHash;
      const syncedBlob =
        inlineVoAudio && isTextMatch && (voSync.status === 'synced' || inlineVoAudio.isManualUnique)
          ? inlineVoAudio.blob
          : null;
      onSendToClipCut(script, syncedBlob);
    }
  };

  const taskIdBase = `script-card-${script.id || index}`;

  useRegisterProcessOverlay(
    `${taskIdBase}-vo`,
    isGeneratingInlineVo || isExportingMp3
      ? {
          mode: isCreatorMode ? 'creator' : 'affiliate',
          stage: 'vo_single',
          titleOverride: isExportingMp3 ? 'Mengekspor Audio MP3' : undefined,
          subtitleOverride: isExportingMp3 ? 'Ekspor Audio' : undefined,
          contextSummary: `${displayBadgeTitle} · ${toPureIndonesianTitle(cleanConceptTitle(script.title), displayBadgeTitle)}`,
          durationSeconds: fallbackEstSec,
          externalPercent: isExportingMp3 ? 62 : Math.round(inlineVoGenProgress),
          liveStepText: isExportingMp3
            ? 'Mengonversi audio Voice Over ke format .mp3...'
            : getVoGenerationStageLabel(inlineProgressPct),
          priority: 36,
          cancellable: isGeneratingInlineVo,
          onCancel: isGeneratingInlineVo ? handleCancelInlineVoGeneration : undefined,
        }
      : null
  );

  const hasPrompter = Boolean(onOpenFloatingPrompter || onOpenPrompter);
  const hasAutoEdit = Boolean(onSendToClipCut || onSendAllToClipCut);
  const hasStage4Standalone = Boolean(onGenerateAllVoStage4);
  const isBusyAutoEdit = isSendingToClipCut || isGeneratingAllStage4 || Boolean(clipCutProgress);
  const isTextMatchForVo =
    !inlineVoAudio?.sourceTextHash ||
    !currentTextHash ||
    inlineVoAudio.sourceTextHash === currentTextHash;
  const isVoReadyForCard = Boolean(
    inlineVoAudio && isTextMatchForVo && (voSync.status === 'synced' || inlineVoAudio.isManualUnique)
  );
  const isSrtReadyForCard = Boolean(
    isVoReadyForCard &&
      cachedSrtInfo?.srtText &&
      (!cachedSrtInfo.sourceTextHash || cachedSrtInfo.sourceTextHash === currentTextHash) &&
      (inlineVoAudio?.isManualUnique ||
        !cachedSrtInfo.settingsSignature ||
        cachedSrtInfo.settingsSignature === currentSettingsSig)
  );
  const effectiveStage4ReadyCount =
    typeof stage4ReadyCount === 'number'
      ? stage4ReadyCount
      : batchVoReadiness
        ? batchVoReadiness.readyCount
        : isVoReadyForCard
          ? 1
          : 0;
  const cleanIndonesianHeaderTitle = toPureIndonesianTitle(
    cleanConceptTitle(script.title || ''),
    displayBadgeTitle
  );
  const headerDisplayTitle =
    totalScriptCount > 1
      ? `Skrip ${String(index + 1).padStart(2, '0')} · ${cleanIndonesianHeaderTitle}`
      : cleanIndonesianHeaderTitle;

  return (
    <div className="flex-1 flex flex-col gap-2.5 sm:gap-3.5">
      {/* 1. Pemilih variasi minimalis (dropdown + navigasi cepat) agar atas tetap tenang.
          Satu skrip saja: cukup judulnya dengan tampilan datar & bersih. */}
      {totalScriptCount > 1 && onSelectScriptIndex ? (() => {
        const tabs = variationTabs(totalScriptCount, index, scriptTitles);
        const activeTab = tabs.find((t) => t.active) || tabs[0];
        const canPrev = index > 0;
        const canNext = index < totalScriptCount - 1;
        return (
          <div
            ref={variationDropdownRef}
            data-testid="script-variation-tabs"
            className="relative flex items-center gap-1.5"
          >
            <button
              type="button"
              aria-label="Pilih variasi skrip"
              aria-haspopup="listbox"
              aria-expanded={showVariationDropdown}
              data-testid="script-variation-dropdown-trigger"
              onClick={() => setShowVariationDropdown((prev) => !prev)}
              className="flex-1 min-w-0 min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200/85 dark:border-zinc-800 bg-white/80 dark:bg-[#141A29]/80 hover:bg-white dark:hover:bg-[#141A29] text-[#0F1E45] dark:text-white inline-flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <span className="min-w-0 flex items-center gap-1.5 text-xs">
                <span className="font-bold whitespace-nowrap shrink-0">
                  {activeTab?.label || `Variasi ${index + 1}`}
                </span>
                {activeTab?.title && (
                  <span className="text-slate-500 dark:text-zinc-400 font-medium truncate">
                    · {activeTab.title}
                  </span>
                )}
              </span>
              <span className="flex items-center gap-1.5 shrink-0 text-[11px] font-medium text-slate-400 dark:text-zinc-500 tabular-nums">
                <span>
                  {index + 1}/{totalScriptCount}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-150 ${
                    showVariationDropdown ? 'rotate-180' : ''
                  }`}
                />
              </span>
            </button>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                aria-label="Variasi sebelumnya"
                disabled={!canPrev}
                onClick={() => onSelectScriptIndex(index - 1)}
                className="w-[40px] h-[40px] rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-white/60 dark:bg-[#141A29]/60 hover:bg-white dark:hover:bg-[#141A29] text-slate-600 dark:text-zinc-300 inline-flex items-center justify-center cursor-pointer transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Variasi berikutnya"
                disabled={!canNext}
                onClick={() => onSelectScriptIndex(index + 1)}
                className="w-[40px] h-[40px] rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-white/60 dark:bg-[#141A29]/60 hover:bg-white dark:hover:bg-[#141A29] text-slate-600 dark:text-zinc-300 inline-flex items-center justify-center cursor-pointer transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {showVariationDropdown && (
              <div
                role="listbox"
                aria-label="Daftar variasi skrip"
                data-testid="script-variation-dropdown-menu"
                className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 p-1.5 rounded-xl border border-slate-200 dark:border-zinc-700/80 bg-white dark:bg-[#141A29] shadow-[0_12px_32px_-12px_rgba(15,30,69,0.22)] max-h-[260px] overflow-y-auto space-y-0.5"
              >
                {tabs.map((tab) => (
                  <button
                    key={tab.index}
                    type="button"
                    role="option"
                    aria-selected={tab.active}
                    data-testid={`script-variation-tab-${tab.index + 1}`}
                    onClick={() => {
                      onSelectScriptIndex(tab.index);
                      setShowVariationDropdown(false);
                    }}
                    className={`w-full min-h-[38px] px-3 py-2 rounded-lg text-xs flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                      tab.active
                        ? isCreatorMode
                          ? 'bg-violet-500/10 text-violet-700 dark:bg-violet-400/15 dark:text-violet-200 font-bold'
                          : 'bg-blue-500/10 text-blue-700 dark:bg-sky-400/15 dark:text-sky-200 font-bold'
                        : 'text-slate-700 dark:text-zinc-200 hover:bg-slate-100/80 dark:hover:bg-zinc-800/70 font-medium'
                    }`}
                  >
                    <span className="min-w-0 truncate">
                      <span>{tab.label}</span>
                      {tab.title && (
                        <span className="text-slate-500 dark:text-zinc-400 font-normal">
                          {' '}· {tab.title}
                        </span>
                      )}
                    </span>
                    {tab.active && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })() : (
        <div
          data-testid="script-card-header-bar"
          className="px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-[#141A29]/80 border border-slate-200/80 dark:border-zinc-800 flex items-center"
        >
          <h4
            data-testid={isCreatorMode ? 'creator-prompter-script-title' : 'affiliate-card-title'}
            className="min-w-0 flex-1 text-xs sm:text-sm font-bold tracking-tight text-[#0F1E45] dark:text-white leading-snug line-clamp-2"
          >
            {headerDisplayTitle}
          </h4>
        </div>
      )}

      {/* 2. SEPARATE WHITE SCRIPT CONTENT CARD BELOW */}
      <div
        data-testid="studio-script-card"
        className={`bg-white dark:bg-[#141A29] rounded-2xl border transition-colors overflow-hidden shadow-xs ${
          isEditing
            ? isCreatorMode
              ? 'border-violet-500 ring-1 ring-violet-500/20'
              : 'border-blue-500 ring-1 ring-blue-500/20'
            : 'border-slate-200/90 dark:border-zinc-800'
        }`}
      >
        {/* NASKAH CONTENT AREA (Direct Reading + In-Place Edit + Bottom Action Strip) */}
        <div className="p-4 sm:p-5">
          <div>
              {isEditing ? (
                /* IN-PLACE MANUAL EDITOR (Replaces reading view cleanly) */
                <div
                  ref={editAreaRef}
                  data-testid="script-edit-panel"
                  className="space-y-3.5 animate-in fade-in duration-150"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-zinc-800">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-[#0F1E45] dark:text-white">
                        Edit Naskah
                      </span>
                      <span className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                        {liveDurationStatus.message}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {editSegmentDialogues.length > 1 && (
                        <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 text-[11px] font-semibold">
                          <button
                            type="button"
                            onClick={() => handleSwitchInlineEditMode('segments')}
                            className={`px-2 py-1 rounded-md cursor-pointer whitespace-nowrap transition-colors ${
                              inlineEditMode === 'segments'
                                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-white shadow-2xs'
                                : 'text-slate-600 dark:text-zinc-400'
                            }`}
                          >
                            Per Bagian
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSwitchInlineEditMode('full')}
                            className={`px-2 py-1 rounded-md cursor-pointer whitespace-nowrap transition-colors ${
                              inlineEditMode === 'full'
                                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-white shadow-2xs'
                                : 'text-slate-600 dark:text-zinc-400'
                            }`}
                          >
                            Teks Utuh
                          </button>
                        </div>
                      )}

                      {!isCreatorMode && (
                        <button
                          type="button"
                          onClick={handleSanitizeEditCta}
                          className={`text-[11px] font-bold hover:underline flex items-center gap-1 whitespace-nowrap cursor-pointer ${accentTextCls}`}
                        >
                          <Wand2 className="w-3 h-3" />
                          <span>Netralkan CTA</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Optional Quick Title Edit */}
                  <div className="space-y-1">
                    <label
                      htmlFor={`edit-title-${script.id || index}`}
                      className="block text-[11px] font-semibold text-slate-500 dark:text-zinc-400"
                    >
                      Judul Konsep
                    </label>
                    <input
                      id={`edit-title-${script.id || index}`}
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50/70 dark:bg-zinc-900 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                    />
                  </div>

                  {inlineEditMode === 'segments' ? (
                    <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                      {editSegmentDialogues.map((segText, sIdx) => {
                        const segMeta = readingBlocks[sIdx];
                        const roleText =
                          segMeta?.roleLabel ||
                          (sIdx === 0
                            ? 'Hook'
                            : sIdx === editSegmentDialogues.length - 1
                              ? 'CTA'
                              : `Bagian ${sIdx + 1}`);
                        const timeText = segMeta?.timeRange
                          ? formatCompactTimeRange(segMeta.timeRange)
                          : '';

                        return (
                          <div key={sIdx} className="py-3 first:pt-1 last:pb-1 space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-500 dark:text-zinc-400 tabular-nums">
                              <span className={sIdx === 0 || sIdx === editSegmentDialogues.length - 1 ? accentTextCls : ''}>
                                {String(sIdx + 1).padStart(2, '0')} · {roleText}
                              </span>
                              {timeText && <span>{timeText}</span>}
                            </div>
                            <textarea
                              rows={2}
                              value={segText}
                              onChange={(e) => {
                                const val = e.target.value;
                                setEditSegmentDialogues((prev) =>
                                  prev.map((item, idx) => (idx === sIdx ? val : item))
                                );
                              }}
                              className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50/70 dark:bg-zinc-900/70 text-slate-800 dark:text-zinc-100 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500/20 resize-y"
                            />
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <textarea
                      ref={textareaRef}
                      value={editVoiceover}
                      onChange={(e) => setEditVoiceover(e.target.value)}
                      placeholder="Tuliskan dialog narasi yang diucapkan langsung ke kamera..."
                      className="w-full p-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50/70 dark:bg-zinc-900/70 text-slate-800 dark:text-zinc-100 text-sm sm:text-[15px] leading-relaxed font-normal focus:outline-none focus:ring-2 focus:ring-blue-500/20 resize-y overflow-y-auto"
                    />
                  )}

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={handleCancelEdit}
                      className="min-h-[40px] px-4 rounded-xl text-xs font-semibold text-slate-600 dark:text-zinc-300 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveEdit}
                      className={`min-h-[40px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${primaryBtnCls}`}
                    >
                      <Check className="w-4 h-4 stroke-[2.5]" />
                      <span>Simpan Perubahan</span>
                    </button>
                  </div>
                </div>
              ) : (
                /* READING VIEW: CLEAN PROSE ONLY + 4 COMPACT LEFT-ALIGNED ICON ACTIONS */
                <div className="space-y-3">
                  {scriptParagraphs.length > 0 ? (
                    <div className="space-y-4 pt-1">
                      {scriptParagraphs.map((paragraph, pIdx) => (
                        <p
                          key={pIdx}
                          className="text-slate-800 dark:text-zinc-100 text-[15px] sm:text-[16px] leading-relaxed sm:leading-loose font-normal selection:bg-blue-100 dark:selection:bg-blue-950"
                        >
                          {paragraph}
                        </p>
                      ))}
                    </div>
                  ) : (
                    <p className="text-slate-400 dark:text-zinc-500 italic text-sm">
                      Skrip belum berisi dialog. Ketuk tombol Edit di bawah untuk menulis manual.
                    </p>
                  )}

                  {/* Jalur utama Tahap 4: bila mode batch aktif, tombol VO tunggal
                      digantikan tombol batch di bilah bawah + panel Unduh File rapi. */}
                  <div
                    data-testid="script-reading-actions-bar"
                    className="mt-4 pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-3"
                  >
                    <div className="grid grid-cols-[1fr_auto] gap-2">
                      {hasStage4Standalone && !isVoReadyForCard && !isGeneratingInlineVo ? (
                        <button
                          type="button"
                          data-testid="script-manage-toggle-btn"
                          onClick={() => {
                            setShowVoPanel(false);
                            setShowMorePanel(false);
                            const nextOpen = !(showManagePanel || showRefinePanel);
                            setShowManagePanel(nextOpen);
                            setShowRefinePanel(nextOpen);
                          }}
                          aria-expanded={showManagePanel || showRefinePanel}
                          title="Edit manual, poles AI, atau salin naskah"
                          className={`interactive-btn min-h-[42px] w-full px-3 rounded-xl border inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors text-xs sm:text-sm font-bold ${
                            showManagePanel || showRefinePanel
                              ? isCreatorMode
                                ? 'bg-violet-600/15 border-violet-500/45 text-violet-700 dark:text-violet-300'
                                : 'bg-blue-600/15 border-blue-500/45 text-blue-700 dark:text-sky-300'
                              : GLOBAL_THEME_SURFACES.secondaryBtn
                          }`}
                        >
                          <Pencil className="w-4 h-4 shrink-0" />
                          <span className="whitespace-nowrap truncate">Edit &amp; Poles Naskah</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid="script-vo-toggle-btn"
                          onClick={() => {
                            setIsEditing(false);
                            setShowManagePanel(false);
                            setShowRefinePanel(false);
                            setShowMorePanel(false);
                            setShowVoPanel((prev) => !prev);
                          }}
                          aria-expanded={showVoPanel}
                          title={
                            isVoReadyForCard
                              ? `Suara siap (${audioVoiceDisplayName}) — putar atau buat ulang Voice Over`
                              : 'Buat / putar Voice Over untuk skrip ini'
                          }
                          className={`interactive-btn relative min-h-[42px] w-full px-3 rounded-xl border inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors text-xs sm:text-sm font-semibold ${
                            isVoReadyForCard
                              ? 'bg-emerald-500/10 hover:bg-emerald-500/18 dark:bg-emerald-400/12 dark:hover:bg-emerald-400/20 border-emerald-500/25 dark:border-emerald-400/25 text-emerald-700 dark:text-emerald-300'
                              : isCreatorMode
                                ? 'bg-violet-500/10 hover:bg-violet-500/18 dark:bg-violet-400/12 dark:hover:bg-violet-400/20 border-violet-500/25 dark:border-violet-400/25 text-violet-700 dark:text-violet-300'
                                : 'bg-blue-500/10 hover:bg-blue-500/18 dark:bg-sky-400/12 dark:hover:bg-sky-400/20 border-blue-500/25 dark:border-sky-400/25 text-blue-700 dark:text-sky-300'
                          }`}
                        >
                          {isGeneratingInlineVo ? (
                            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          ) : (
                            <Volume2 className="w-4 h-4 shrink-0" />
                          )}
                          <span className="whitespace-nowrap truncate">
                            {isGeneratingInlineVo
                              ? 'Membuat suara...'
                              : isVoReadyForCard
                                ? 'Putar Voice Over'
                                : 'Suara · Buat Voice Over'}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        data-testid="script-more-toggle-btn"
                        onClick={() => setShowMorePanel((prev) => !prev)}
                        aria-expanded={showMorePanel}
                        aria-haspopup="true"
                        title="Aksi lain: edit, poles, salin, teleprompter, jadwalkan, unduhan"
                        className={`interactive-btn min-h-[42px] px-3.5 rounded-xl border inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                          showMorePanel
                            ? isCreatorMode
                              ? 'bg-violet-600/15 border-violet-500/45 text-violet-700 dark:text-violet-300'
                              : 'bg-blue-600/15 border-blue-500/45 text-blue-700 dark:text-sky-300'
                            : GLOBAL_THEME_SURFACES.secondaryBtn
                        }`}
                      >
                        <MoreHorizontal className="w-4 h-4 shrink-0" />
                        <span className="text-xs font-bold whitespace-nowrap">Lainnya</span>
                        <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${showMorePanel ? 'rotate-180' : ''}`} />
                      </button>
                    </div>

                    {showMorePanel && (
                      <div
                        data-testid="script-more-panel"
                        className="p-3 rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/75 dark:bg-zinc-900/50 space-y-2.5 animate-in fade-in slide-in-from-top-1 duration-150"
                      >
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          <button
                            type="button"
                            data-testid={hasStage4Standalone && !isVoReadyForCard ? 'script-more-manage-btn' : 'script-manage-toggle-btn'}
                            onClick={() => {
                              setShowVoPanel(false);
                              const nextOpen = !(showManagePanel || showRefinePanel);
                              setShowManagePanel(nextOpen);
                              setShowRefinePanel(nextOpen);
                            }}
                            aria-expanded={showManagePanel || showRefinePanel}
                            title="Edit manual, poles AI, atau salin naskah"
                            className={`interactive-btn min-h-[38px] px-2.5 rounded-xl border inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                              showManagePanel || showRefinePanel
                                ? isCreatorMode
                                  ? 'bg-violet-600/15 border-violet-500/45 text-violet-700 dark:text-violet-300'
                                  : 'bg-blue-600/15 border-blue-500/45 text-blue-700 dark:text-sky-300'
                                : GLOBAL_THEME_SURFACES.secondaryBtn
                            }`}
                          >
                            <Pencil className="w-3.5 h-3.5 shrink-0" />
                            <span className="text-xs font-bold whitespace-nowrap truncate">Edit &amp; Poles</span>
                          </button>

                          {hasPrompter && (
                            <button
                              type="button"
                              data-testid="script-floating-prompter-btn"
                              onClick={triggerFloatingPrompter}
                              title="Teleprompter Mode Melayang"
                              aria-label="Buka Teleprompter Mode Melayang"
                              className={`interactive-btn min-h-[38px] px-2.5 rounded-xl border inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                            >
                              <PictureInPicture2 className="w-3.5 h-3.5 shrink-0" />
                              <span className="text-xs font-bold whitespace-nowrap truncate">Teleprompter</span>
                            </button>
                          )}

                          {onScheduleFocus && (
                            <button
                              type="button"
                              data-testid="script-schedule-focus-btn"
                              onClick={() => onScheduleFocus(script, index)}
                              title={_isScheduledForFocus ? 'Buka di menu Produktivitas (FocusFlow)' : 'Jadwalkan di menu Produktivitas (FocusFlow)'}
                              aria-label={_isScheduledForFocus ? 'Buka di FocusFlow' : 'Jadwalkan Fokus'}
                              className={`interactive-btn min-h-[38px] px-2.5 rounded-xl border inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors text-xs font-bold whitespace-nowrap ${
                                _isScheduledForFocus
                                  ? isCreatorMode
                                    ? 'bg-violet-600/15 border-violet-500/45 text-violet-700 dark:text-violet-300'
                                    : 'bg-blue-600/15 border-blue-500/45 text-blue-700 dark:text-sky-300'
                                  : GLOBAL_THEME_SURFACES.secondaryBtn
                              }`}
                            >
                              <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                              <span>{_isScheduledForFocus ? 'Terjadwal' : 'Jadwalkan'}</span>
                            </button>
                          )}
                        </div>

                        <div className="pt-2 border-t border-slate-200/70 dark:border-zinc-800 space-y-2">
                          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                            <span>Unduh File Skrip Ini</span>
                            {!isVoReadyForCard && <span>Buat VO untuk unduh MP3 &amp; SRT</span>}
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <button
                              type="button"
                              data-testid="script-download-txt-btn"
                              onClick={handleFallbackDownloadTxt}
                              className={`min-h-[38px] px-2 rounded-xl ${GLOBAL_THEME_SURFACES.secondaryBtn} text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer`}
                            >
                              <FileText className="w-3.5 h-3.5 shrink-0" />
                              <span>Teks (.TXT)</span>
                            </button>
                            <button
                              type="button"
                              data-testid="inline-srt-download-btn"
                              onClick={() => void handleDownloadInlineSrt()}
                              disabled={isGeneratingInlineVo || !isSrtReadyForCard}
                              title={isSrtReadyForCard ? 'Unduh file subtitle tersimpan (.srt)' : 'Buat VO terlebih dahulu untuk menyiapkan .srt'}
                              className={`min-h-[38px] px-2 rounded-xl ${GLOBAL_THEME_SURFACES.secondaryBtn} text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed`}
                            >
                              <Download className="w-3.5 h-3.5 shrink-0" />
                              <span>Subtitle (.SRT)</span>
                            </button>
                            <button
                              type="button"
                              data-testid="inline-vo-download-btn"
                              data-download-format="mp3"
                              onClick={() => void handleDownloadInlineVoMp3()}
                              disabled={isGeneratingInlineVo || isExportingMp3 || !inlineVoAudio}
                              title={isExportingMp3 ? 'Menyiapkan audio MP3...' : 'Unduh Audio Voice Over (.mp3)'}
                              className={`min-h-[38px] px-2 rounded-xl ${GLOBAL_THEME_SURFACES.secondaryBtn} text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed`}
                            >
                              {isExportingMp3 ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                              ) : (
                                <FileAudio className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>{isExportingMp3 ? 'Menyiapkan...' : 'Audio (.MP3)'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Panel Terpadu Edit Manual, Poles AI & Salin Naskah */}
                    {(showManagePanel || showRefinePanel) && (
                      <div
                        ref={refineAreaRef}
                        data-testid="script-refine-panel"
                        className="p-3.5 rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/75 dark:bg-zinc-900/50 space-y-3 animate-in fade-in slide-in-from-top-1 duration-150"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/70 dark:border-zinc-800">
                          <div className="grid grid-cols-2 gap-1.5 flex-1 min-w-[210px]">
                            <button
                              type="button"
                              data-testid="script-inline-edit-btn"
                              onClick={() => {
                                setShowManagePanel(false);
                                setShowRefinePanel(false);
                                setShowVoPanel(false);
                                setIsEditing(true);
                              }}
                              className={`min-h-[36px] px-3 rounded-lg ${GLOBAL_THEME_SURFACES.secondaryBtn} text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap`}
                            >
                              <Pencil className="w-3.5 h-3.5 shrink-0" />
                              <span>Edit Manual</span>
                            </button>

                            <button
                              type="button"
                              data-testid="script-copy-narration-btn"
                              onClick={handleCopyVoiceover}
                              className={`min-h-[36px] px-3 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                                copiedNarration
                                  ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                                  : GLOBAL_THEME_SURFACES.secondaryBtn
                              }`}
                            >
                              {copiedNarration ? (
                                <Check className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <Copy className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>{copiedNarration ? 'Tersalin!' : 'Salin Naskah'}</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setShowManagePanel(false);
                              setShowRefinePanel(false);
                            }}
                            className="text-[11px] font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer px-1"
                          >
                            Tutup
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400" />
                            <span>Poles Naskah dengan AI</span>
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {[
                            { id: 'hook_stronger', label: 'Hook Lebih Kuat', icon: Clock },
                            { id: 'more_natural', label: 'Lebih Natural', icon: Feather },
                            { id: 'softer_selling', label: 'Lebih Soft Selling', icon: Sparkles },
                            { id: 'more_concise', label: 'Lebih Ringkas', icon: Scissors },
                            { id: 'clearer_cta', label: 'CTA Lebih Jelas', icon: Target },
                            { id: 'change_angle', label: 'Ganti Angle', icon: RefreshCw },
                          ].map((opt) => {
                            const isSelected = selectedRefinement === opt.id;
                            const IconComp = opt.icon;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                disabled={isRefining}
                                onClick={() => setSelectedRefinement(isSelected ? null : opt.id)}
                                className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer border whitespace-nowrap ${
                                  isSelected
                                    ? `${primaryBtnCls} border-transparent`
                                    : 'bg-white dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-700 border-slate-200 dark:border-zinc-700'
                                }`}
                              >
                                <IconComp className="w-3 h-3 shrink-0" />
                                <span>{opt.label}</span>
                                {isSelected && <Check className="w-3 h-3 ml-0.5 shrink-0" />}
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={customRefineText}
                            onChange={(e) => setCustomRefineText(e.target.value)}
                            placeholder="Instruksi khusus (misal: buat lebih santai)..."
                            disabled={isRefining}
                            className="flex-1 min-h-[38px] px-3 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                          />
                          <button
                            type="button"
                            disabled={isRefining || !canApplyRefine}
                            onClick={handleApplyRefine}
                            className={`min-h-[38px] px-4 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 whitespace-nowrap ${
                              isRefining || !canApplyRefine
                                ? 'bg-slate-200 dark:bg-zinc-800 text-slate-400 dark:text-zinc-600 cursor-not-allowed'
                                : `${primaryBtnCls} cursor-pointer`
                            }`}
                          >
                            {isRefining ? 'Memproses...' : 'Terapkan'}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Panel Suara resmi: satu-satunya jalur VO di kartu skrip (unduhan di menu Lainnya) */}
                    {showVoPanel && (
                      <div
                        ref={voPanelRef}
                        data-testid="script-vo-panel"
                        className="p-3.5 rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/75 dark:bg-zinc-900/50 space-y-3 animate-in fade-in slide-in-from-top-1 duration-150"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span className="w-8 h-8 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200/80 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 flex items-center justify-center shrink-0">
                              <Volume2 className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {isVoReadyForCard && inlineVoAudio
                                  ? `VO Siap · ${audioVoiceDisplayName}`
                                  : activeVoiceDisplayName}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                                {activeStyleMeta.label} · {activePaceMeta.label}
                                {activeAccentMeta.id !== 'netral_indonesia'
                                  ? ` · ${activeAccentMeta.label}`
                                  : ''}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {onOpenVoiceOverSettings && (
                              <button
                                type="button"
                                data-testid="vo-change-voice-btn"
                                onClick={onOpenVoiceOverSettings}
                                disabled={isGeneratingInlineVo}
                                className={`min-h-[34px] px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.secondaryBtn} text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50`}
                              >
                                <SlidersHorizontal className="w-3 h-3 text-slate-500 dark:text-zinc-400" />
                                <span>Ganti Suara</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setShowVoPanel(false)}
                              className="text-[11px] font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer px-1"
                            >
                              Tutup
                            </button>
                          </div>
                        </div>

                        {voSync.noticeMessage && (
                          <div
                            data-testid="vo-sync-warning"
                            className="flex items-start gap-2 text-[11px] text-amber-700 dark:text-amber-300 leading-snug"
                          >
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{voSync.noticeMessage}</span>
                          </div>
                        )}

                        {!inlineVoAudio && !isGeneratingInlineVo && (
                          <button
                            type="button"
                            data-testid="script-vo-btn"
                            onClick={handleClickLeftVoButton}
                            disabled={!inlineNarrationText || isGeneratingInlineVo}
                            className={`interactive-btn w-full min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50 ${primaryBtnCls}`}
                          >
                            <Volume2 className="w-4 h-4 shrink-0" />
                            <span>Buat VO skrip ini</span>
                          </button>
                        )}

                        {isGeneratingInlineVo && (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-slate-700 dark:text-zinc-200 flex items-center gap-1.5">
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                <span>{getVoGenerationStageLabel(inlineProgressPct)}</span>
                              </span>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-[11px] font-bold tabular-nums text-slate-500 dark:text-zinc-400">
                                  {Math.round(inlineProgressPct)}%
                                </span>
                                <button
                                  type="button"
                                  onClick={handleCancelInlineVoGeneration}
                                  className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                                >
                                  Batal
                                </button>
                              </div>
                            </div>
                            <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden">
                              <div
                                style={{ width: `${inlineProgressPct}%` }}
                                className={`h-full rounded-full transition-[width] duration-150 ${
                                  isCreatorMode ? 'bg-violet-600' : 'bg-blue-600'
                                }`}
                              />
                            </div>
                          </div>
                        )}

                        {showInlineVoControls && !isGeneratingInlineVo && inlineVoAudio && (
                          <div data-testid="script-inline-vo-bar" className="space-y-3">
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                data-testid="script-vo-btn"
                                onClick={handleClickLeftVoButton}
                                aria-label={
                                  isPlayingInlineVo
                                    ? 'Jeda audio Voice Over'
                                    : 'Putar audio Voice Over'
                                }
                                className={`interactive-btn w-10 h-10 rounded-full border flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
                                  isPlayingInlineVo
                                    ? 'bg-emerald-500/15 hover:bg-emerald-500/22 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                                    : isCreatorMode
                                      ? 'bg-violet-500/12 hover:bg-violet-500/20 border-violet-500/25 text-violet-700 dark:text-violet-300'
                                      : 'bg-blue-500/12 hover:bg-blue-500/20 border-blue-500/25 text-blue-700 dark:text-sky-300'
                                }`}
                              >
                                {isPlayingInlineVo ? (
                                  <Pause className="w-4 h-4 fill-current" />
                                ) : (
                                  <Play className="w-4 h-4 fill-current translate-x-0.5" />
                                )}
                              </button>

                              <div className="flex-1 min-w-0 space-y-1">
                                <div
                                  role="progressbar"
                                  aria-valuemin={0}
                                  aria-valuemax={100}
                                  aria-valuenow={Math.round(inlineProgressPct)}
                                  className="relative w-full h-5 flex items-center"
                                >
                                  <div className="relative h-2 w-full rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden">
                                    <div
                                      style={{ width: `${inlineProgressPct}%` }}
                                      className={`h-full rounded-full transition-[width] duration-100 ${
                                        isPlayingInlineVo
                                          ? 'bg-emerald-600'
                                          : isCreatorMode
                                            ? 'bg-violet-600'
                                            : 'bg-blue-600'
                                      }`}
                                    />
                                  </div>
                                  {inlineVoDuration > 0 && (
                                    <input
                                      type="range"
                                      min={0}
                                      max={inlineVoDuration}
                                      step={0.1}
                                      value={Math.min(inlineVoCurrentTime, inlineVoDuration)}
                                      onChange={handleSeekInlineVo}
                                      aria-label="Geser posisi audio Voice Over"
                                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                    />
                                  )}
                                </div>

                                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                                  <span data-testid="inline-vo-current-time">{leftTimeLabel}</span>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      data-testid="inline-vo-speed-btn"
                                      onClick={handleCycleInlinePlaybackRate}
                                      title="Ubah kecepatan putar audio"
                                      className={`min-h-6 px-1.5 rounded-md ${GLOBAL_THEME_SURFACES.mutedBtn} font-mono font-bold tabular-nums cursor-pointer`}
                                    >
                                      {inlinePlaybackRate}x
                                    </button>
                                    <span data-testid="inline-vo-total-time">{rightTimeLabel}</span>
                                  </div>
                                </div>
                              </div>

                              <button
                                type="button"
                                data-testid="inline-vo-regenerate-btn"
                                onClick={() => void runInlineVoiceOverGeneration(true)}
                                disabled={isGeneratingInlineVo || isExportingMp3}
                                className={`min-h-[36px] px-2.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-45 shrink-0 ${
                                  voSync.status === 'text_changed'
                                    ? 'bg-amber-500/12 dark:bg-amber-500/15 border-amber-400/50 text-amber-800 dark:text-amber-200 hover:bg-amber-500/20'
                                    : GLOBAL_THEME_SURFACES.secondaryBtn
                                }`}
                                title="Buat Ulang Voice Over dengan pengaturan suara aktif"
                              >
                                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                                <span className="hidden sm:inline">Buat Ulang</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {inlineVoError && (
                          <div
                            role="alert"
                            className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900/60 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-700 dark:text-rose-300"
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <AlertCircle className="w-4 h-4 shrink-0" />
                              <span className="leading-snug">{inlineVoError}</span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {inlineNarrationText && (
                                <button
                                  type="button"
                                  data-testid="inline-vo-retry-btn"
                                  onClick={() =>
                                    void runInlineVoiceOverGeneration(Boolean(inlineVoAudio))
                                  }
                                  className="min-h-9 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer transition-colors"
                                >
                                  Coba Lagi
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setInlineVoError(null)}
                                className="min-h-9 text-[11px] font-bold px-2.5 rounded-lg bg-rose-100 dark:bg-rose-900/50 cursor-pointer"
                              >
                                Tutup
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
          </div>
        </div>
      </div>

      {/* UNIFORM STICKY BOTTOM ACTION BAR: VO Status & Ganti Suara + Pilihan Tahap 4 / Lanjut Tahap 5 */}
      {(hasAutoEdit || hasStage4Standalone) && (
        <div
          data-testid="script-sticky-bottom-bar"
          className={`${GLOBAL_THEME_SURFACES.stickyBottomBar} flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5`}
        >
          <div className="min-w-0 flex-1 w-full sm:w-auto flex items-center justify-between sm:block gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F1E45] dark:text-white truncate">
              {totalScriptCount > 1 && (hasStage4Standalone || (batchVoReadiness && batchVoReadiness.total > 1)) ? (
                <span
                  data-testid="script-vo-batch-readiness"
                  className={`inline-flex items-center gap-1 truncate ${
                    batchVoReadiness && batchVoReadiness.failedCount > 0
                      ? 'text-amber-700 dark:text-amber-400'
                      : effectiveStage4ReadyCount >= totalScriptCount
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-[#0F1E45] dark:text-white'
                  }`}
                >
                  {batchVoReadiness && batchVoReadiness.failedCount > 0 ? (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {effectiveStage4ReadyCount > 0 || batchVoReadiness
                      ? `${effectiveStage4ReadyCount} dari ${totalScriptCount} voice over siap`
                      : `${activeVoiceDisplayName} · ${totalScriptCount} skrip`}
                  </span>
                </span>
              ) : isVoReadyForCard ? (
                <span
                  data-testid="script-vo-ready-status"
                  className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 truncate"
                >
                  <Volume2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {isSrtReadyForCard
                      ? `VO & .srt siap (${audioVoiceDisplayName})`
                      : `VO siap (${audioVoiceDisplayName})`}
                  </span>
                </span>
              ) : (
                <span className="truncate">{activeVoiceDisplayName}</span>
              )}
            </div>

            {onOpenVoiceOverSettings && (
              <button
                type="button"
                data-testid="script-change-voice-btn"
                onClick={onOpenVoiceOverSettings}
                disabled={isBusyAutoEdit}
                className={`sm:mt-0.5 text-[11px] font-semibold ${accentTextCls} hover:underline inline-flex items-center gap-0.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:underline`}
              >
                <span>Ganti suara</span>
                <ChevronRight className="w-3 h-3 shrink-0" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="w-full sm:w-auto shrink-0 sm:ml-auto flex items-center gap-2">
            {hasStage4Standalone && (
              <div className="flex items-center gap-1.5 flex-1 sm:flex-none min-w-0">
                <button
                  type="button"
                  data-testid="stage4-generate-vo-btn"
                  onClick={() => {
                    if (effectiveStage4ReadyCount >= totalScriptCount) {
                      if (onDownloadAllStage4) {
                        onDownloadAllStage4();
                        return;
                      }
                      void handleDownloadInlineVoMp3();
                      return;
                    }
                    onGenerateAllVoStage4?.();
                  }}
                  disabled={
                    isBusyAutoEdit ||
                    isDownloadingAllStage4 ||
                    (!hasMultiScripts && !inlineNarrationText)
                  }
                  className={`interactive-btn flex-1 sm:flex-none min-w-0 min-h-[42px] px-3.5 sm:px-5 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-50 border ${
                    effectiveStage4ReadyCount >= totalScriptCount
                      ? 'bg-emerald-600 hover:bg-emerald-700 border-emerald-600 text-white shadow-xs'
                      : `${primaryBtnCls} border-transparent`
                  }`}
                >
                  {isGeneratingAllStage4 || isDownloadingAllStage4 ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : effectiveStage4ReadyCount >= totalScriptCount ? (
                    <Download className="w-4 h-4 shrink-0" />
                  ) : (
                    <Volume2 className="w-4 h-4 shrink-0" />
                  )}
                  <span className="truncate">
                    {isGeneratingAllStage4
                      ? 'Membuat VO...'
                      : isDownloadingAllStage4
                        ? stage4DownloadProgress || 'Mengemas...'
                        : effectiveStage4ReadyCount >= totalScriptCount
                          ? 'Unduh ZIP'
                          : totalScriptCount > 1
                            ? `Generate Voice Over (${totalScriptCount})`
                            : 'Generate Voice Over'}
                  </span>
                </button>

                {effectiveStage4ReadyCount > 0 && !isBusyAutoEdit && (
                  <button
                    type="button"
                    data-testid="stage4-regenerate-all-btn"
                    onClick={() => onGenerateAllVoStage4?.({ forceRegenerate: true })}
                    disabled={isDownloadingAllStage4}
                    aria-label={
                      totalScriptCount > 1
                        ? `Generate ulang semua ${totalScriptCount} Voice Over`
                        : 'Generate ulang Voice Over'
                    }
                    title={
                      totalScriptCount > 1
                        ? `Generate ulang semua ${totalScriptCount} Voice Over`
                        : 'Generate ulang Voice Over'
                    }
                    className={`interactive-btn w-[42px] h-[42px] rounded-xl border inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors disabled:opacity-45 ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                  </button>
                )}
              </div>
            )}

            {hasAutoEdit && (
              <button
                type="button"
                data-testid="script-auto-edit-btn"
                onClick={handleRunAutoEditVideo}
                disabled={isBusyAutoEdit || (!hasMultiScripts && !inlineNarrationText)}
                className={`interactive-btn min-h-[42px] px-3 sm:px-4 rounded-xl text-xs inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-50 ${
                  hasStage4Standalone
                    ? `${GLOBAL_THEME_SURFACES.secondaryBtn} font-semibold`
                    : `${primaryBtnCls} font-extrabold shadow-xs`
                }`}
              >
                {isSendingToClipCut && !isGeneratingAllStage4 ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <ChevronRight className="w-4 h-4 shrink-0" />
                )}
                <span className="truncate">
                  {isSendingToClipCut && !isGeneratingAllStage4
                    ? 'Menyiapkan...'
                    : hasStage4Standalone
                      ? (
                        <>
                          <span className="hidden sm:inline">Lanjut ke </span>
                          <span>Tahap 5</span>
                        </>
                      )
                      : hasMultiScripts
                        ? `Buat VO & Lanjut ke Visual (${totalScriptCount})`
                        : 'Buat VO & Lanjut ke Visual'}
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const ScriptCard = React.memo(ScriptCardComponent);
