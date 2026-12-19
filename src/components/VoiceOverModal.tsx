/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  X,
  Mic,
  Square,
  Play,
  Pause,
  RotateCcw,
  Save,
  Trash2,
  Volume2,
  Download,
  Sparkles,
  Check,
  AlertCircle,
  Loader2,
  UserCheck,
  Sliders,
  Info,
  Gauge,
  Globe,
  FileText,
  Film,
  ExternalLink,
  ShieldAlert,
  BookOpen,
  Plus,
} from 'lucide-react';
import type {
  PersonalVoiceProfile,
  PresetVoiceId,
  VoiceOverSettings,
  VoicePronunciationRule,
} from '../types/voiceOver';
import {
  PRESET_VOICES,
  VOICE_ACCENTS,
  VOICE_PACES,
  VOICE_PRONUNCIATION_QUICK_SUGGESTIONS,
  VOICE_REFERENCE_SAMPLE_TEXT,
  VOICE_STYLES,
  VOICE_TEST_SAMPLE_TEXT,
  getPresetVoiceById,
  getVoiceAccentById,
  getVoicePaceById,
  getVoiceStyleById,
} from '../utils/voiceOverConfig';
import {
  MAX_PRONUNCIATION_RULES,
  countMatchedPronunciationTerms,
  normalizeVoiceOverPronunciationRules,
} from '../utils/voiceOverPrompts';
import {
  analyzeRecordedVoice,
  blobToDataUrl,
  downloadAudioBlob,
  fetchPresetVoicePreviewUrl,
  generateVoiceOver,
} from '../services/voiceOverService';
import {
  buildVoiceOverFileBaseName,
  cleanConceptVideoTitle,
  renderAndSaveConceptVideo,
  resolveUniqueDownloadFilename,
  triggerFileDownload,
} from '../utils/voiceOverVideo';
import {
  getMicrophonePermissionStatus,
  hasAndroidMicBridge,
  openAndroidMicrophoneSettings,
  requestAndroidMicrophonePermission,
  type MicPermissionStatus,
} from '../utils/androidMicrophonePermission';
import { countWords } from '../utils/wordCount';
import {
  buildVoiceOverCacheKey,
  buildVoiceOverSettingsSignature,
  estimateWavBlobDurationSeconds,
  hashVoiceOverText,
  loadCachedVoiceOver,
  saveCachedVoiceOver,
  shouldUseCachedVoiceOver,
} from '../utils/voiceOverCache';
import {
  claimActiveInlineVoPlayer,
  computeVoDurationDisplay,
  releaseActiveInlineVoPlayer,
} from '../utils/inlineVoiceOverHelpers';
import { classifyAiActionError, formatAppError } from '../utils/api';
import { isAbortError } from '../utils/creatorHelpers';
import { useRegisterProcessOverlay } from '../contexts/ProcessOverlayContext';

interface VoiceOverModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialText?: string;
  scriptId?: string;
  scriptTitle?: string;
  scriptNumber?: number;
  productName?: string;
  openFromAccountMenu?: boolean;
  settings: VoiceOverSettings;
  onUpdateSettings: (next: VoiceOverSettings) => void;
  personalProfiles: PersonalVoiceProfile[];
  onSavePersonalProfile: (profile: PersonalVoiceProfile) => void;
  onDeletePersonalProfile: (id: string) => void;
  apiKey?: string;
  hasApiKey?: boolean;
  onQuotaExhausted?: () => void;
  onRequireApiKey?: () => void;
  onShowToast?: (text: string, type?: 'success' | 'error' | 'info') => void;
  onSendToClipCut?: (payload: {
    text: string;
    title?: string;
    productName?: string;
    audioBlob?: Blob | null;
  }) => void;
  isSendingToClipCut?: boolean;
}

function formatSeconds(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '00:00';
  const whole = Math.floor(sec);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getPreferredRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

export const VoiceOverModal: React.FC<VoiceOverModalProps> = ({
  isOpen,
  onClose,
  initialText = '',
  scriptId,
  scriptTitle,
  scriptNumber,
  productName,
  openFromAccountMenu = false,
  settings,
  onUpdateSettings,
  personalProfiles,
  onSavePersonalProfile,
  onDeletePersonalProfile,
  apiKey,
  hasApiKey = true,
  onQuotaExhausted,
  onRequireApiKey,
  onShowToast,
  onSendToClipCut,
  isSendingToClipCut = false,
}) => {
  // Quick direct mode (when clicked from Menu Skrip) vs Full Settings mode (from Account Menu)
  const [showFullSettings, setShowFullSettings] = useState<boolean>(openFromAccountMenu);
  const [settingsTab, setSettingsTab] = useState<'voice' | 'delivery' | 'test'>('voice');
  const [draftSettings, setDraftSettings] = useState<VoiceOverSettings>(settings);

  // Use draftSettings in Settings mode (committed via "Simpan Pengaturan VO"), and saved settings in Quick Script VO mode
  const activeSettings = openFromAccountMenu ? draftSettings : settings;
  const updateActiveSettings = (next: VoiceOverSettings) => {
    if (openFromAccountMenu) {
      setDraftSettings(next);
    } else {
      onUpdateSettings(next);
    }
  };

  // Kolom Teks Voice Over (atau teks contoh tes pada Pengaturan VO)
  const [voText, setVoText] = useState<string>(
    openFromAccountMenu ? VOICE_TEST_SAMPLE_TEXT : initialText || ''
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Preview preset voice state
  const [previewingVoiceId, setPreviewingVoiceId] = useState<PresetVoiceId | null>(null);
  const [playingPreviewId, setPlayingPreviewId] = useState<PresetVoiceId | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  // Personal voice recorder state
  const [showRecorderPanel, setShowRecorderPanel] = useState<boolean>(false);
  const [profileNameInput, setProfileNameInput] = useState<string>('Suara Saya');
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordSeconds, setRecordSeconds] = useState<number>(0);
  const [micLevel, setMicLevel] = useState<number>(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [isPlayingSample, setIsPlayingSample] = useState<boolean>(false);
  const [isAnalyzingVoice, setIsAnalyzingVoice] = useState<boolean>(false);
  const [playingSavedProfileId, setPlayingSavedProfileId] = useState<string | null>(null);
  const [micPermissionStatus, setMicPermissionStatus] = useState<MicPermissionStatus>('prompt');
  const prevMicStatusRef = useRef<MicPermissionStatus>('prompt');
  const [showMicPermissionGuide, setShowMicPermissionGuide] = useState<boolean>(false);
  const [isRequestingMicPermission, setIsRequestingMicPermission] = useState<boolean>(false);
  const isAndroidMicSupported = hasAndroidMicBridge();

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const levelRafRef = useRef<number | null>(null);
  const sampleAudioRef = useRef<HTMLAudioElement | null>(null);
  const savedProfileAudioRef = useRef<HTMLAudioElement | null>(null);

  // Generate & Audio/Video Player state
  const [isGeneratingAudio, setIsGeneratingAudio] = useState<boolean>(false);
  const [showProgressBar, setShowProgressBar] = useState<boolean>(false);
  const [generationProgress, setGenerationProgress] = useState<number>(0);
  const [isCheckingSavedAudio, setIsCheckingSavedAudio] = useState<boolean>(false);
  const [isRenderingVideo, setIsRenderingVideo] = useState<boolean>(false);
  const [generatedAudio, setGeneratedAudio] = useState<{
    url: string;
    blob: Blob;
    voiceUsed: PresetVoiceId;
    modelUsed: string;
    replicationMode: 'preset' | 'audio_analysis_voice_design';
    isSaved?: boolean;
    fromCache?: boolean;
  } | null>(null);
  const [generatedVideo, setGeneratedVideo] = useState<{
    blob: Blob;
    ext: 'mp4' | 'webm';
  } | null>(null);
  const [isPlayingGenerated, setIsPlayingGenerated] = useState<boolean>(false);
  const [audioCurrentTime, setAudioCurrentTime] = useState<number>(0);
  const [audioDuration, setAudioDuration] = useState<number>(0);
  const [modalPlaybackRate, setModalPlaybackRate] = useState<1 | 1.25 | 1.5>(1);
  const [pronTermInput, setPronTermInput] = useState<string>('');
  const [pronSpokenInput, setPronSpokenInput] = useState<string>('');
  const generatedAudioRef = useRef<HTMLAudioElement | null>(null);
  const modalPlaybackRateRef = useRef<1 | 1.25 | 1.5>(1);
  modalPlaybackRateRef.current = modalPlaybackRate;
  const autoTriggeredKeyRef = useRef<string | null>(null);
  const generationTimerRef = useRef<number | null>(null);
  const voGenAbortRef = useRef<AbortController | null>(null);
  const voiceAnalysisAbortRef = useRef<AbortController | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);
  const lastAudioTimeSyncRef = useRef<number>(0);
  const recordedUrlRef = useRef<string | null>(null);
  const generatedAudioUrlRef = useRef<string | null>(null);
  const isModalOpenRef = useRef<boolean>(isOpen);
  isModalOpenRef.current = isOpen;
  recordedUrlRef.current = recordedUrl;
  generatedAudioUrlRef.current = generatedAudio?.url || null;

  const pauseAllModalAudioPlayers = useCallback(() => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
    }
    if (sampleAudioRef.current) {
      sampleAudioRef.current.pause();
      sampleAudioRef.current = null;
    }
    if (savedProfileAudioRef.current) {
      savedProfileAudioRef.current.pause();
      savedProfileAudioRef.current = null;
    }
    if (generatedAudioRef.current && !generatedAudioRef.current.paused) {
      generatedAudioRef.current.pause();
    }
    setPlayingPreviewId(null);
    setIsPlayingSample(false);
    setPlayingSavedProfileId(null);
    setIsPlayingGenerated(false);
  }, []);

  const stopGenerationProgressTimer = () => {
    if (generationTimerRef.current !== null) {
      window.clearInterval(generationTimerRef.current);
      generationTimerRef.current = null;
    }
  };

  const abortPendingVoiceOverRequests = () => {
    if (voGenAbortRef.current) {
      voGenAbortRef.current.abort();
      voGenAbortRef.current = null;
    }
    if (voiceAnalysisAbortRef.current) {
      voiceAnalysisAbortRef.current.abort();
      voiceAnalysisAbortRef.current = null;
    }
    if (previewAbortRef.current) {
      previewAbortRef.current.abort();
      previewAbortRef.current = null;
    }
  };

  const effectiveCacheKey = useMemo(() => {
    if (openFromAccountMenu && !scriptId) return null;
    const cleanSource = (initialText || '').trim();
    if (!scriptId && !cleanSource) return null;
    return buildVoiceOverCacheKey({
      scriptId,
      scriptNumber,
      productName,
      sourceText: cleanSource,
    });
  }, [openFromAccountMenu, scriptId, scriptNumber, productName, initialText]);

  const attachGeneratedAudioElement = (
    audioUrl: string,
    options?: { autoPlay?: boolean; fallbackDuration?: number }
  ) => {
    if (generatedAudioRef.current) {
      generatedAudioRef.current.pause();
      generatedAudioRef.current = null;
    }
    if (options?.fallbackDuration && options.fallbackDuration > 0) {
      setAudioDuration(options.fallbackDuration);
    }
    const audioEl = new Audio(audioUrl);
    audioEl.playbackRate = modalPlaybackRateRef.current;
    generatedAudioRef.current = audioEl;
    audioEl.onloadedmetadata = () => {
      if (isFinite(audioEl.duration) && audioEl.duration > 0) {
        setAudioDuration(audioEl.duration);
      }
    };
    audioEl.onplay = () => {
      lastAudioTimeSyncRef.current = 0;
      setIsPlayingGenerated(true);
    };
    audioEl.onpause = () => {
      setIsPlayingGenerated(false);
      setAudioCurrentTime(audioEl.currentTime || 0);
    };
    audioEl.onseeked = () => {
      setAudioCurrentTime(audioEl.currentTime || 0);
    };
    audioEl.ontimeupdate = () => {
      const now = performance.now();
      if (now - lastAudioTimeSyncRef.current < 180) return;
      lastAudioTimeSyncRef.current = now;
      setAudioCurrentTime(audioEl.currentTime || 0);
    };
    audioEl.onended = () => {
      setIsPlayingGenerated(false);
      setAudioCurrentTime(0);
      releaseActiveInlineVoPlayer(pauseAllModalAudioPlayers);
    };
    if (options?.autoPlay) {
      claimActiveInlineVoPlayer(pauseAllModalAudioPlayers);
      audioEl
        .play()
        .then(() => {
          if (isModalOpenRef.current) {
            setIsPlayingGenerated(true);
          } else {
            audioEl.pause();
            releaseActiveInlineVoPlayer(pauseAllModalAudioPlayers);
          }
        })
        .catch(() => {
          setIsPlayingGenerated(false);
          releaseActiveInlineVoPlayer(pauseAllModalAudioPlayers);
        });
    }
  };

  // Sync text, mode & restore saved VO audio (if available) when modal opens
  const loadedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpen) {
      autoTriggeredKeyRef.current = null;
      loadedKeyRef.current = null;
      stopGenerationProgressTimer();
      setShowProgressBar(false);
      setGenerationProgress(0);
      setIsCheckingSavedAudio(false);
      return;
    }

    let cancelled = false;
    const cleanInitial = (initialText || '').trim();
    const triggerKey = `${effectiveCacheKey || 'none'}::${cleanInitial}`;

    if (openFromAccountMenu) {
      setErrorMsg(null);
      setShowFullSettings(true);
      setSettingsTab('voice');
      setDraftSettings({
        ...settings,
        pronunciationRules: normalizeVoiceOverPronunciationRules(settings.pronunciationRules),
      });
      setPronTermInput('');
      setPronSpokenInput('');
      setVoText(cleanInitial || VOICE_TEST_SAMPLE_TEXT);
      if (generatedAudioRef.current) {
        generatedAudioRef.current.pause();
        generatedAudioRef.current = null;
      }
      setGeneratedAudio((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return null;
      });
      setGeneratedVideo(null);
      setIsPlayingGenerated(false);
      setAudioCurrentTime(0);
      setAudioDuration(0);
      if (settings.voiceMode === 'personal' && personalProfiles.length === 0) {
        setShowRecorderPanel(true);
      } else {
        setShowRecorderPanel(false);
      }
      setIsCheckingSavedAudio(false);
      return;
    }

    // If already initialized for this open modal + script, only trigger auto-gen if API key just became ready and no audio exists yet
    if (loadedKeyRef.current === triggerKey) {
      if (
        cleanInitial &&
        hasApiKey &&
        !generatedAudio &&
        !isGeneratingAudio &&
        !isCheckingSavedAudio &&
        autoTriggeredKeyRef.current !== triggerKey
      ) {
        autoTriggeredKeyRef.current = triggerKey;
        void runVoiceOverGeneration(cleanInitial, { isManualRegenerate: false });
      }
      return;
    }

    loadedKeyRef.current = triggerKey;
    setErrorMsg(null);
    setShowFullSettings(false);
    if (cleanInitial) {
      setVoText(cleanInitial);
    }
    if (settings.voiceMode === 'personal' && personalProfiles.length === 0) {
      setShowRecorderPanel(true);
    }

    // Reset current playback state when opening quick VO for a script
    if (generatedAudioRef.current) {
      generatedAudioRef.current.pause();
      generatedAudioRef.current = null;
    }
    setGeneratedAudio((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return null;
    });
    setGeneratedVideo(null);
    setIsPlayingGenerated(false);
    setAudioCurrentTime(0);
    setAudioDuration(0);

    if (!effectiveCacheKey) {
      setIsCheckingSavedAudio(false);
      return;
    }

    setIsCheckingSavedAudio(true);
    void (async () => {
      const cached = await loadCachedVoiceOver(effectiveCacheKey);
      if (cancelled) return;

      const currentSettingsSig = buildVoiceOverSettingsSignature(settings);
      if (cached && shouldUseCachedVoiceOver(cached, cleanInitial, currentSettingsSig)) {
        if (cached.voText?.trim()) {
          setVoText(cached.voText);
        }
        const wavDur = await estimateWavBlobDurationSeconds(cached.audioBlob);
        if (cancelled) return;

        const objectUrl = URL.createObjectURL(cached.audioBlob);
        setGeneratedAudio((prev) => {
          if (prev?.url && prev.url !== objectUrl) {
            URL.revokeObjectURL(prev.url);
          }
          return {
            url: objectUrl,
            blob: cached.audioBlob,
            voiceUsed: cached.voiceUsed,
            modelUsed: cached.modelUsed,
            replicationMode: cached.replicationMode,
            isSaved: true,
            fromCache: true,
          };
        });
        autoTriggeredKeyRef.current = triggerKey;
        setIsCheckingSavedAudio(false);
        attachGeneratedAudioElement(objectUrl, {
          autoPlay: true,
          fallbackDuration: wavDur,
        });
        return;
      }

      setIsCheckingSavedAudio(false);
      if (cleanInitial && hasApiKey && autoTriggeredKeyRef.current !== triggerKey) {
        autoTriggeredKeyRef.current = triggerKey;
        void runVoiceOverGeneration(cleanInitial, { isManualRegenerate: false });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, initialText, openFromAccountMenu, scriptId, scriptNumber, effectiveCacheKey, hasApiKey]);

  useEffect(() => {
    setGeneratedVideo(null);
  }, [scriptId, scriptNumber, scriptTitle, productName]);

  // Cleanup media & object URLs on close or unmount
  const stopAllMedia = () => {
    stopGenerationProgressTimer();
    abortPendingVoiceOverRequests();
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {}
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (levelRafRef.current) {
      cancelAnimationFrame(levelRafRef.current);
      levelRafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
    }
    if (sampleAudioRef.current) {
      sampleAudioRef.current.pause();
      sampleAudioRef.current = null;
    }
    if (savedProfileAudioRef.current) {
      savedProfileAudioRef.current.pause();
      savedProfileAudioRef.current = null;
    }
    if (generatedAudioRef.current) {
      generatedAudioRef.current.pause();
    }
    setIsRecording(false);
    setPlayingPreviewId(null);
    setIsPlayingSample(false);
    setPlayingSavedProfileId(null);
    setIsPlayingGenerated(false);
    releaseActiveInlineVoPlayer(pauseAllModalAudioPlayers);
  };

  useEffect(() => {
    if (!isOpen) {
      stopAllMedia();
    }
  }, [isOpen]);

  useEffect(() => {
    prevMicStatusRef.current = micPermissionStatus;
  }, [micPermissionStatus]);

  // Monitor & refresh microphone permission status when recorder is active or user returns from Android Settings
  useEffect(() => {
    const recorderVisible =
      isOpen &&
      showFullSettings &&
      settingsTab === 'voice' &&
      (showRecorderPanel || (activeSettings.voiceMode === 'personal' && personalProfiles.length === 0));
    if (!recorderVisible) return;

    let cancelled = false;
    const refreshMicStatus = async (notifyIfNewlyGranted = false) => {
      const nextStatus = await getMicrophonePermissionStatus();
      if (cancelled) return;
      const wasGranted = prevMicStatusRef.current === 'granted';
      prevMicStatusRef.current = nextStatus;
      setMicPermissionStatus(nextStatus);
      if (nextStatus === 'granted') {
        setShowMicPermissionGuide(false);
        if (notifyIfNewlyGranted && !wasGranted) {
          setErrorMsg(null);
          onShowToast?.('Izin mikrofon aktif! Anda siap merekam suara.', 'success');
        }
      }
    };

    void refreshMicStatus(false);

    const handleReturnFromSettings = () => {
      if (document.visibilityState === 'visible') {
        void refreshMicStatus(true);
      }
    };
    const handleWindowFocus = () => {
      void refreshMicStatus(true);
    };

    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('visibilitychange', handleReturnFromSettings);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('visibilitychange', handleReturnFromSettings);
    };
  }, [isOpen, showFullSettings, showRecorderPanel, activeSettings.voiceMode, personalProfiles.length]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (showMicPermissionGuide) {
          setShowMicPermissionGuide(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, showMicPermissionGuide, onClose]);

  useEffect(() => {
    return () => {
      stopAllMedia();
      if (recordedUrlRef.current) URL.revokeObjectURL(recordedUrlRef.current);
      if (generatedAudioUrlRef.current) URL.revokeObjectURL(generatedAudioUrlRef.current);
    };
  }, []);

  const wordCount = useMemo(() => countWords(voText), [voText]);
  const estimatedDuration = useMemo(() => {
    const wps =
      activeSettings.pace === 'rapid_fire'
        ? 3.1
        : activeSettings.pace === 'cepat_dinamis'
        ? 2.7
        : activeSettings.pace === 'santai_mengalir'
        ? 2.0
        : 2.4;
    return Math.max(1, Math.round(wordCount / wps));
  }, [wordCount, activeSettings.pace]);

  const selectedPersonalProfile = useMemo(() => {
    if (personalProfiles.length === 0) return null;
    return (
      personalProfiles.find((p) => p.id === activeSettings.selectedPersonalProfileId) ||
      personalProfiles[0]
    );
  }, [personalProfiles, activeSettings.selectedPersonalProfileId]);

  const conceptTitle = useMemo(
    () => cleanConceptVideoTitle(scriptTitle),
    [scriptTitle]
  );

  const downloadBaseName = useMemo(
    () =>
      buildVoiceOverFileBaseName({
        scriptNumber,
        conceptTitle,
        productName,
        fallbackTitle: scriptTitle,
      }),
    [scriptNumber, conceptTitle, productName, scriptTitle]
  );

  if (!isOpen) return null;

  const handleApiError = (err: any, fallback: string) => {
    const kind = classifyAiActionError(err);
    if (kind === 'quota') {
      setErrorMsg('Kuota API Key Google habis. Silakan ganti API Key di menu Akun.');
      onQuotaExhausted?.();
      return;
    }
    const msg = String(err?.message || '');
    if (
      kind === 'missing_key' ||
      msg.includes('belum diatur') ||
      (msg.includes('API Key') && !msg.includes('PROXY_GENERATION_DISABLED'))
    ) {
      setErrorMsg(formatAppError(err, 'API Key Google AI Studio belum diatur.'));
      onRequireApiKey?.();
      return;
    }
    setErrorMsg(formatAppError(err, fallback));
  };

  // --- Preset Voice Preview ---
  const handlePreviewPresetVoice = async (voiceId: PresetVoiceId, e: React.MouseEvent) => {
    e.stopPropagation();
    setErrorMsg(null);

    if (!hasApiKey) {
      setErrorMsg('API Key Google AI Studio belum diatur. Silakan atur API Key terlebih dahulu untuk memutar preview dan membuat Voice Over.');
      onRequireApiKey?.();
      return;
    }

    if (playingPreviewId === voiceId && previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
      setPlayingPreviewId(null);
      return;
    }

    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
      setPlayingPreviewId(null);
    }

    if (previewAbortRef.current) {
      previewAbortRef.current.abort();
    }
    const controller = new AbortController();
    previewAbortRef.current = controller;

    setPreviewingVoiceId(voiceId);
    try {
      const objectUrl = await fetchPresetVoicePreviewUrl({
        voiceId,
        apiKey,
        signal: controller.signal,
      });
      if (controller.signal.aborted || !isModalOpenRef.current) return;
      claimActiveInlineVoPlayer(pauseAllModalAudioPlayers);
      const audio = new Audio(objectUrl);
      previewAudioRef.current = audio;
      audio.onended = () => {
        setPlayingPreviewId(null);
        previewAudioRef.current = null;
        releaseActiveInlineVoPlayer(pauseAllModalAudioPlayers);
      };
      audio.onerror = () => {
        setPlayingPreviewId(null);
        previewAudioRef.current = null;
        releaseActiveInlineVoPlayer(pauseAllModalAudioPlayers);
        setErrorMsg('Gagal memutar contoh suara.');
      };
      setPlayingPreviewId(voiceId);
      await audio.play();
    } catch (err: any) {
      if (controller.signal.aborted || isAbortError(err)) return;
      handleApiError(err, `Gagal memuat preview suara ${voiceId}.`);
    } finally {
      if (previewAbortRef.current === controller) {
        previewAbortRef.current = null;
      }
      setPreviewingVoiceId(null);
    }
  };

  // --- Personal Voice Recorder ---
  const handleOpenMicSettings = () => {
    const opened = openAndroidMicrophoneSettings();
    if (!opened) {
      setShowMicPermissionGuide(true);
      onShowToast?.(
        'Buka Pengaturan Browser/Perangkat -> Izin Situs/Aplikasi -> Mikrofon -> Izinkan.',
        'info'
      );
    }
  };

  const handleRequestMicPermissionOnly = async () => {
    setErrorMsg(null);
    if (hasAndroidMicBridge()) {
      const currentStatus = await getMicrophonePermissionStatus();
      setMicPermissionStatus(currentStatus);
      if (currentStatus === 'permanently_denied') {
        setShowMicPermissionGuide(true);
        handleOpenMicSettings();
        return;
      }
      setIsRequestingMicPermission(true);
      try {
        const result = await requestAndroidMicrophonePermission();
        setMicPermissionStatus(result.status);
        if (result.granted) {
          setShowMicPermissionGuide(false);
          onShowToast?.('Izin mikrofon diaktifkan! Ketuk Mulai Rekam untuk merekam.', 'success');
        } else {
          setShowMicPermissionGuide(true);
        }
      } finally {
        setIsRequestingMicPermission(false);
      }
      return;
    }
    await handleStartRecording();
  };

  const handleStartRecording = async () => {
    setErrorMsg(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Perangkat atau browser ini tidak mendukung perekaman mikrofon.');
      return;
    }

    // Pada APK Android: pastikan izin runtime RECORD_AUDIO diminta terlebih dahulu sebelum getUserMedia
    if (hasAndroidMicBridge()) {
      const currentStatus = await getMicrophonePermissionStatus();
      setMicPermissionStatus(currentStatus);

      if (currentStatus === 'permanently_denied') {
        setShowMicPermissionGuide(true);
        setErrorMsg(
          'Izin mikrofon sebelumnya dinonaktifkan. Ketuk tombol "Buka Pengaturan Mikrofon" di bawah untuk mengizinkannya dengan cepat.'
        );
        return;
      }

      if (currentStatus !== 'granted') {
        setIsRequestingMicPermission(true);
        try {
          const permResult = await requestAndroidMicrophonePermission();
          setMicPermissionStatus(permResult.status);
          if (!permResult.granted) {
            setShowMicPermissionGuide(true);
            setErrorMsg(
              permResult.status === 'permanently_denied'
                ? 'Izin mikrofon belum aktif dan diblokir permanen oleh sistem. Ketuk "Buka Pengaturan Mikrofon" di bawah untuk mengaktifkannya.'
                : 'Izin mikrofon diperlukan untuk merekam suara. Ketuk "Minta Izin Lagi" atau "Buka Pengaturan Mikrofon" di bawah.'
            );
            return;
          }
          setShowMicPermissionGuide(false);
        } finally {
          setIsRequestingMicPermission(false);
        }
      }
    }

    try {
      if (recordedUrl) {
        URL.revokeObjectURL(recordedUrl);
        setRecordedUrl(null);
      }
      setRecordedBlob(null);
      setRecordSeconds(0);

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;
      setMicPermissionStatus('granted');
      setShowMicPermissionGuide(false);

      // Setup live mic meter
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const dataArr = new Uint8Array(analyser.frequencyBinCount);
          const updateMeter = () => {
            if (!audioCtxRef.current) return;
            analyser.getByteFrequencyData(dataArr);
            const avg = dataArr.reduce((acc, v) => acc + v, 0) / dataArr.length;
            setMicLevel(Math.min(100, Math.round((avg / 128) * 100)));
            levelRafRef.current = requestAnimationFrame(updateMeter);
          };
          levelRafRef.current = requestAnimationFrame(updateMeter);
        }
      } catch {}

      const mimeType = getPreferredRecorderMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 48000 })
        : new MediaRecorder(stream);

      recordChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const finalType = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(recordChunksRef.current, { type: finalType });
        if (blob.size > 0) {
          const url = URL.createObjectURL(blob);
          setRecordedBlob(blob);
          setRecordedUrl(url);
        }
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;
        }
        if (levelRafRef.current) {
          cancelAnimationFrame(levelRafRef.current);
          levelRafRef.current = null;
        }
        if (audioCtxRef.current) {
          audioCtxRef.current.close().catch(() => {});
          audioCtxRef.current = null;
        }
        setMicLevel(0);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);

      const startedAt = Date.now();
      recordTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        setRecordSeconds(elapsed);
        // Auto-stop at 45s to keep payload light & fast
        if (elapsed >= 45) {
          handleStopRecording();
        }
      }, 250);
    } catch (err: any) {
      if (
        err?.name === 'NotAllowedError' ||
        err?.name === 'PermissionDeniedError' ||
        String(err?.message || '').toLowerCase().includes('permission')
      ) {
        const latestStatus = await getMicrophonePermissionStatus();
        setMicPermissionStatus(latestStatus === 'granted' ? 'denied' : latestStatus);
        setShowMicPermissionGuide(true);
        setErrorMsg(
          hasAndroidMicBridge()
            ? 'Akses mikrofon ditolak atau belum diizinkan di perangkat. Ikuti arahan di bawah untuk langsung membuka Pengaturan Izin Mikrofon.'
            : 'Izin mikrofon ditolak. Ikuti panduan di bawah untuk mengizinkan mikrofon di browser Anda.'
        );
      } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
        setErrorMsg('Mikrofon tidak terdeteksi di perangkat ini. Pastikan mikrofon atau headset terhubung.');
      } else {
        setErrorMsg(err?.message || 'Tidak dapat mengakses mikrofon.');
      }
    }
  };

  const handleStopRecording = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {}
    setIsRecording(false);
  };

  const handleTogglePlayRecordedSample = () => {
    if (!recordedUrl) return;
    if (isPlayingSample && sampleAudioRef.current) {
      sampleAudioRef.current.pause();
      setIsPlayingSample(false);
      releaseActiveInlineVoPlayer(pauseAllModalAudioPlayers);
      return;
    }
    pauseAllModalAudioPlayers();
    claimActiveInlineVoPlayer(pauseAllModalAudioPlayers);
    const audio = new Audio(recordedUrl);
    sampleAudioRef.current = audio;
    audio.onended = () => {
      setIsPlayingSample(false);
      releaseActiveInlineVoPlayer(pauseAllModalAudioPlayers);
    };
    audio.onerror = () => {
      setIsPlayingSample(false);
      releaseActiveInlineVoPlayer(pauseAllModalAudioPlayers);
    };
    setIsPlayingSample(true);
    audio.play().catch(() => {
      setIsPlayingSample(false);
      releaseActiveInlineVoPlayer(pauseAllModalAudioPlayers);
    });
  };

  const handleResetRecordedSample = () => {
    if (sampleAudioRef.current) {
      sampleAudioRef.current.pause();
      sampleAudioRef.current = null;
    }
    setIsPlayingSample(false);
    if (recordedUrl) {
      URL.revokeObjectURL(recordedUrl);
      setRecordedUrl(null);
    }
    setRecordedBlob(null);
    setRecordSeconds(0);
  };

  const handleSavePersonalVoice = async () => {
    if (!recordedBlob || recordedBlob.size === 0) {
      setErrorMsg('Harap rekam suara Anda terlebih dahulu.');
      return;
    }
    if (recordSeconds < 2 && recordedBlob.size < 2000) {
      setErrorMsg('Rekaman terlalu singkat. Rekam minimal 3 detik agar karakter suara dapat dianalisis.');
      return;
    }

    setErrorMsg(null);
    setIsAnalyzingVoice(true);
    if (voiceAnalysisAbortRef.current) {
      voiceAnalysisAbortRef.current.abort();
    }
    const controller = new AbortController();
    voiceAnalysisAbortRef.current = controller;
    try {
      const cleanName = profileNameInput.trim() || 'Suara Saya';
      const [{ profile }, sampleDataUrl] = await Promise.all([
        analyzeRecordedVoice({
          audioBlob: recordedBlob,
          profileName: cleanName,
          durationSeconds: Math.max(2, recordSeconds),
          apiKey,
          signal: controller.signal,
        }),
        blobToDataUrl(recordedBlob).catch(() => undefined),
      ]);

      if (controller.signal.aborted || !isModalOpenRef.current) return;

      const finalProfile: PersonalVoiceProfile = {
        ...profile,
        id: editingProfileId || profile.id,
        name: cleanName,
        sampleAudioDataUrl: sampleDataUrl,
      };

      onSavePersonalProfile(finalProfile);
      updateActiveSettings({
        ...activeSettings,
        voiceMode: 'personal',
        selectedPersonalProfileId: finalProfile.id,
        style: 'personal_signature',
      });

      setShowRecorderPanel(false);
      setEditingProfileId(null);
      handleResetRecordedSample();
      onShowToast?.(
        `Profil suara "${finalProfile.name}" disimpan & dipilih sebagai gaya suara personal!`,
        'success'
      );
    } catch (err: any) {
      if (controller.signal.aborted || isAbortError(err)) return;
      handleApiError(err, 'Gagal menganalisis dan menyimpan profil suara.');
    } finally {
      if (voiceAnalysisAbortRef.current === controller) {
        voiceAnalysisAbortRef.current = null;
      }
      setIsAnalyzingVoice(false);
    }
  };

  const handlePlaySavedProfileSample = (profile: PersonalVoiceProfile, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!profile.sampleAudioDataUrl) return;
    if (playingSavedProfileId === profile.id && savedProfileAudioRef.current) {
      savedProfileAudioRef.current.pause();
      setPlayingSavedProfileId(null);
      releaseActiveInlineVoPlayer(pauseAllModalAudioPlayers);
      return;
    }
    pauseAllModalAudioPlayers();
    claimActiveInlineVoPlayer(pauseAllModalAudioPlayers);
    const audio = new Audio(profile.sampleAudioDataUrl);
    savedProfileAudioRef.current = audio;
    audio.onended = () => {
      setPlayingSavedProfileId(null);
      releaseActiveInlineVoPlayer(pauseAllModalAudioPlayers);
    };
    audio.onerror = () => {
      setPlayingSavedProfileId(null);
      releaseActiveInlineVoPlayer(pauseAllModalAudioPlayers);
    };
    setPlayingSavedProfileId(profile.id);
    audio.play().catch(() => {
      setPlayingSavedProfileId(null);
      releaseActiveInlineVoPlayer(pauseAllModalAudioPlayers);
    });
  };

  // --- Generate Voice Over ---
  const runVoiceOverGeneration = async (
    textOverride?: string,
    options?: { isManualRegenerate?: boolean }
  ) => {
    if (!hasApiKey) {
      setErrorMsg('API Key Google AI Studio belum diatur. Silakan atur API Key terlebih dahulu untuk membuat audio Voice Over.');
      onRequireApiKey?.();
      return;
    }
    const clean = (textOverride !== undefined ? textOverride : voText).trim();
    if (!clean) {
      setErrorMsg('Teks Voice Over tidak boleh kosong.');
      return;
    }

    const usePersonal = activeSettings.voiceMode === 'personal' && Boolean(selectedPersonalProfile);

    if (generatedAudioRef.current) {
      generatedAudioRef.current.pause();
      setIsPlayingGenerated(false);
    }
    stopGenerationProgressTimer();
    setErrorMsg(null);
    setShowProgressBar(true);
    setGenerationProgress(0);
    setIsGeneratingAudio(true);
    setGeneratedVideo(null);

    if (voGenAbortRef.current) {
      voGenAbortRef.current.abort();
    }
    const controller = new AbortController();
    voGenAbortRef.current = controller;

    generationTimerRef.current = window.setInterval(() => {
      setGenerationProgress((prev) => {
        if (prev >= 94) return 94;
        const step = Math.max(0.7, (94 - prev) * 0.08);
        return Math.min(94, prev + step);
      });
    }, 65);

    try {
      const result = await generateVoiceOver({
        text: clean,
        voiceMode: usePersonal ? 'personal' : 'preset',
        presetVoice: activeSettings.selectedPresetVoice,
        personalProfile: usePersonal ? selectedPersonalProfile : null,
        style: activeSettings.style,
        pace: activeSettings.pace,
        accent: activeSettings.accent,
        pronunciationRules: activeSettings.pronunciationRules,
        apiKey,
        signal: controller.signal,
      });

      if (controller.signal.aborted || !isModalOpenRef.current) {
        URL.revokeObjectURL(result.audioUrl);
        return;
      }

      stopGenerationProgressTimer();
      setGenerationProgress(100);

      if (generatedAudio?.url) {
        URL.revokeObjectURL(generatedAudio.url);
      }

      const wavDur = await estimateWavBlobDurationSeconds(result.audioBlob);

      const willSave = Boolean(effectiveCacheKey);
      if (effectiveCacheKey) {
        const now = Date.now();
        const sourceForHash = (initialText || clean).trim();
        await saveCachedVoiceOver({
          cacheKey: effectiveCacheKey,
          sourceTextHash: hashVoiceOverText(sourceForHash),
          settingsSignature: buildVoiceOverSettingsSignature(activeSettings),
          voText: clean,
          audioBlob: result.audioBlob,
          voiceUsed: result.voiceUsed,
          modelUsed: result.modelUsed,
          replicationMode: result.replicationMode,
          createdAt: now,
          updatedAt: now,
          isManualUnique: true,
        });
      }

      // Brief beat at 100% so user sees completion before audio starts
      await new Promise((resolve) => window.setTimeout(resolve, 240));
      if (controller.signal.aborted || !isModalOpenRef.current) {
        URL.revokeObjectURL(result.audioUrl);
        return;
      }

      setGeneratedAudio({
        url: result.audioUrl,
        blob: result.audioBlob,
        voiceUsed: result.voiceUsed,
        modelUsed: result.modelUsed,
        replicationMode: result.replicationMode,
        isSaved: willSave,
        fromCache: false,
      });
      setIsPlayingGenerated(false);
      setAudioCurrentTime(0);
      setAudioDuration(wavDur > 0 ? wavDur : 0);

      attachGeneratedAudioElement(result.audioUrl, {
        autoPlay: true,
        fallbackDuration: wavDur,
      });

      onShowToast?.(
        openFromAccountMenu
          ? 'Audio tes Voice Over siap diputar!'
          : options?.isManualRegenerate
          ? 'Voice Over berhasil dibuat ulang & tersimpan!'
          : willSave
          ? 'Voice Over berhasil dibuat & tersimpan!'
          : 'Voice Over berhasil dibuat!',
        'success'
      );
    } catch (err: any) {
      stopGenerationProgressTimer();
      setGenerationProgress(0);
      if (controller.signal.aborted || isAbortError(err)) {
        return;
      }
      handleApiError(err, 'Gagal membuat audio Voice Over.');
    } finally {
      if (voGenAbortRef.current === controller) {
        voGenAbortRef.current = null;
      }
      setShowProgressBar(false);
      setIsGeneratingAudio(false);
    }
  };

  const handleCancelTestGeneration = () => {
    if (voGenAbortRef.current) {
      voGenAbortRef.current.abort();
      voGenAbortRef.current = null;
    }
    stopGenerationProgressTimer();
    setShowProgressBar(false);
    setGenerationProgress(0);
    setIsGeneratingAudio(false);
    onShowToast?.('Pengujian suara dibatalkan.', 'info');
  };

  const handleGenerateVoiceOver = () => {
    if (activeSettings.voiceMode === 'personal' && !selectedPersonalProfile) {
      setErrorMsg('Pilih atau rekam Profil Suara Personal terlebih dahulu, atau beralih ke Suara Bawaan.');
      setSettingsTab('voice');
      return;
    }
    if (openFromAccountMenu) {
      setSettingsTab('test');
    }
    void runVoiceOverGeneration(undefined, {
      isManualRegenerate: Boolean(generatedAudio),
    });
  };

  const handleSaveVoiceOverSettings = () => {
    if (draftSettings.voiceMode === 'personal' && !selectedPersonalProfile) {
      setErrorMsg('Pilih atau rekam Profil Suara Personal terlebih dahulu, atau beralih ke Suara Bawaan.');
      return;
    }
    const sanitizedSettings: VoiceOverSettings = {
      ...draftSettings,
      pronunciationRules: normalizeVoiceOverPronunciationRules(draftSettings.pronunciationRules),
    };
    onUpdateSettings(sanitizedSettings);
    onShowToast?.(
      'Pengaturan Voice Over disimpan & siap digunakan pada tombol VO di halaman Skrip!',
      'success'
    );
    onClose();
  };

  const handleTogglePlayGenerated = () => {
    const audioEl = generatedAudioRef.current;
    if (!audioEl) return;

    if (isPlayingGenerated) {
      audioEl.pause();
      setIsPlayingGenerated(false);
      releaseActiveInlineVoPlayer(pauseAllModalAudioPlayers);
    } else {
      pauseAllModalAudioPlayers();
      claimActiveInlineVoPlayer(pauseAllModalAudioPlayers);
      audioEl.playbackRate = modalPlaybackRateRef.current;
      audioEl
        .play()
        .then(() => setIsPlayingGenerated(true))
        .catch(() => {
          releaseActiveInlineVoPlayer(pauseAllModalAudioPlayers);
          setErrorMsg('Gagal memutar audio Voice Over.');
        });
    }
  };

  const handleCycleModalPlaybackRate = () => {
    const nextRate: 1 | 1.25 | 1.5 =
      modalPlaybackRate === 1 ? 1.25 : modalPlaybackRate === 1.25 ? 1.5 : 1;
    setModalPlaybackRate(nextRate);
    modalPlaybackRateRef.current = nextRate;
    if (generatedAudioRef.current) {
      generatedAudioRef.current.playbackRate = nextRate;
    }
  };

  const currentPronunciationRules: VoicePronunciationRule[] = useMemo(
    () => normalizeVoiceOverPronunciationRules(activeSettings.pronunciationRules),
    [activeSettings.pronunciationRules]
  );

  const matchedTestPronunciationCount = useMemo(
    () => countMatchedPronunciationTerms(voText, currentPronunciationRules),
    [voText, currentPronunciationRules]
  );

  const handleAddPronunciationPair = (rawTerm: string, rawSpokenAs: string) => {
    const cleanTerm = rawTerm.replace(/\s+/g, ' ').trim().slice(0, 48);
    const cleanSpoken = rawSpokenAs.replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!cleanTerm || !cleanSpoken) {
      setErrorMsg('Isi kata/istilah dan cara pelafalan terlebih dahulu.');
      return;
    }
    const existing = currentPronunciationRules;
    if (
      existing.length >= MAX_PRONUNCIATION_RULES &&
      !existing.some((r) => r.term.toLowerCase() === cleanTerm.toLowerCase())
    ) {
      setErrorMsg(`Maksimal ${MAX_PRONUNCIATION_RULES} aturan pelafalan yang dapat disimpan.`);
      return;
    }
    const filtered = existing.filter(
      (r) => r.term.toLowerCase() !== cleanTerm.toLowerCase()
    );
    const nextRule: VoicePronunciationRule = {
      id: `pron-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      term: cleanTerm,
      spokenAs: cleanSpoken,
    };
    setErrorMsg(null);
    updateActiveSettings({
      ...activeSettings,
      pronunciationRules: [...filtered, nextRule],
    });
    setPronTermInput('');
    setPronSpokenInput('');
  };

  const handleRemovePronunciationRule = (ruleId: string) => {
    updateActiveSettings({
      ...activeSettings,
      pronunciationRules: currentPronunciationRules.filter((r) => r.id !== ruleId),
    });
  };

  const handleSettingsTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const order: Array<'voice' | 'delivery' | 'test'> = ['voice', 'delivery', 'test'];
    const idx = order.indexOf(settingsTab);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSettingsTab(order[(idx + 1) % order.length]);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSettingsTab(order[(idx - 1 + order.length) % order.length]);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setSettingsTab(order[0]);
    } else if (e.key === 'End') {
      e.preventDefault();
      setSettingsTab(order[order.length - 1]);
    }
  };

  const handleSeekGenerated = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    if (generatedAudioRef.current && isFinite(val)) {
      generatedAudioRef.current.currentTime = val;
      setAudioCurrentTime(val);
    }
  };

  const handleDownloadGenerated = async () => {
    if (!generatedAudio) return;
    setErrorMsg(null);
    const uniqueAudioName = resolveUniqueDownloadFilename(downloadBaseName, 'wav');
    const saved = await downloadAudioBlob(generatedAudio.blob, uniqueAudioName);
    if (saved) {
      onShowToast?.(`File audio "${uniqueAudioName}" tersimpan!`, 'success');
    } else {
      setErrorMsg(
        'Gagal menyimpan file audio ke perangkat. Periksa izin penyimpanan aplikasi lalu coba lagi.'
      );
    }
  };

  const handleDownloadVideo = async () => {
    if (!generatedAudio || isRenderingVideo) return;
    setErrorMsg(null);
    if (generatedVideo) {
      const uniqueVideoName = resolveUniqueDownloadFilename(
        downloadBaseName,
        generatedVideo.ext
      );
      const savedExisting = await triggerFileDownload(generatedVideo.blob, uniqueVideoName);
      if (savedExisting) {
        onShowToast?.(
          `Video "${uniqueVideoName}" tersimpan ke Galeri / Movies/KataKlip!`,
          'success'
        );
      } else {
        setErrorMsg(
          'Gagal menyimpan file video ke Galeri atau penyimpanan perangkat. Periksa izin penyimpanan lalu coba lagi.'
        );
      }
      return;
    }
    setIsRenderingVideo(true);
    try {
      const nativeCacheKey = `${effectiveCacheKey || downloadBaseName}::${hashVoiceOverText(voText)}::${generatedAudio.blob.size}`;
      const result = await renderAndSaveConceptVideo({
        audioBlob: generatedAudio.blob,
        conceptTitle,
        productName: productName || undefined,
        scriptNumber,
        filenameBase: downloadBaseName,
        nativeCacheKey,
      });
      if (result.video) {
        setGeneratedVideo(result.video);
      }
      if (result.saved) {
        onShowToast?.(
          `Video "${result.filename}" berhasil disimpan ke Galeri / Movies/KataKlip!`,
          'success'
        );
      } else {
        setErrorMsg(
          'Gagal menyimpan file video ke Galeri atau penyimpanan perangkat. Periksa izin penyimpanan lalu coba lagi.'
        );
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal menyiapkan file video MP4.');
    } finally {
      setIsRenderingVideo(false);
    }
  };

  const activeStyleObj = getVoiceStyleById(activeSettings.style);
  const activeStyleLabel =
    activeSettings.style === 'personal_signature' && selectedPersonalProfile
      ? `Suara Personal: ${selectedPersonalProfile.name}`
      : activeStyleObj.label;
  const activePaceObj = getVoicePaceById(activeSettings.pace);
  const activeAccentObj = getVoiceAccentById(activeSettings.accent);
  const activePresetObj = getPresetVoiceById(activeSettings.selectedPresetVoice);

  const activeVoiceSummaryName =
    activeSettings.voiceMode === 'personal' && selectedPersonalProfile
      ? `${selectedPersonalProfile.name} (Personal)`
      : activePresetObj.label;

  useRegisterProcessOverlay(
    'vo-modal-clone',
    isOpen && isAnalyzingVoice
      ? {
          mode: 'affiliate',
          stage: 'voice_clone',
          contextSummary: profileNameInput.trim() || 'Profil Suara Personal',
          priority: 46,
          cancellable: true,
          onCancel: () => {
            voiceAnalysisAbortRef.current?.abort();
            setIsAnalyzingVoice(false);
          },
        }
      : null
  );

  useRegisterProcessOverlay(
    'vo-modal-generate',
    isOpen && (isGeneratingAudio || isCheckingSavedAudio)
      ? {
          mode: 'affiliate',
          stage: 'vo_single',
          contextSummary: conceptTitle || activeVoiceSummaryName,
          externalPercent:
            isCheckingSavedAudio && !isGeneratingAudio ? 15 : Math.round(generationProgress),
          liveStepText:
            isCheckingSavedAudio && !isGeneratingAudio
              ? 'Membuka audio tersimpan dari memori studio...'
              : 'Menyelaraskan intonasi, jeda nafas & subtitle .srt...',
          priority: 45,
          cancellable: isGeneratingAudio,
          onCancel: isGeneratingAudio ? handleCancelTestGeneration : undefined,
        }
      : null
  );

  useRegisterProcessOverlay(
    'vo-modal-render',
    isOpen && isRenderingVideo
      ? {
          mode: 'editor',
          stage: 'render_final',
          contextSummary: conceptTitle,
          liveStepText: 'Merender video konsep Voice Over...',
          priority: 48,
          cancellable: false,
        }
      : null
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={showFullSettings ? 'Pengaturan Voice Over' : 'Voice Over Generator'}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isGeneratingAudio && !isAnalyzingVoice && !isRenderingVideo) {
          onClose();
        }
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`bg-white dark:bg-[#141A29] w-full ${
          showFullSettings ? 'sm:max-w-2xl' : 'sm:max-w-md'
        } rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200/90 dark:border-zinc-800 overflow-hidden flex flex-col max-h-[92vh] sm:max-h-[88vh]`}
      >
        {/* Pegangan Bottom Sheet Mobile */}
        <div
          aria-hidden="true"
          className="sm:hidden w-10 h-1.5 rounded-full bg-slate-300 dark:bg-zinc-700 mx-auto mt-2.5 shrink-0"
        />

        {/* Header Minimalis Studio */}
        <div className="px-4 sm:px-5 pt-3 sm:pt-3.5 pb-3 border-b border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-[#141A29] shrink-0 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-200/80 dark:border-blue-800/70 flex items-center justify-center shrink-0">
                <Volume2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                    {showFullSettings ? 'Pengaturan Voice Over' : 'Voice Over'}
                  </h3>
                  {scriptNumber && (
                    <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums shrink-0">
                      #{scriptNumber}
                    </span>
                  )}
                </div>
                {showFullSettings && (
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                    {activeVoiceSummaryName} · {activeStyleLabel} · {activePaceObj.label}
                    {activeAccentObj.id !== 'netral_indonesia' ? ` · ${activeAccentObj.label}` : ''}
                    {currentPronunciationRules.length > 0
                      ? ` · ${currentPronunciationRules.length} aturan pelafalan`
                      : ''}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer shrink-0"
              aria-label="Tutup"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Segmented 3-Tab Bar Khusus Pengaturan Voice Over */}
          {showFullSettings && (
            <div
              role="tablist"
              aria-label="Bagian Pengaturan Voice Over"
              data-testid="vo-settings-tabs"
              onKeyDown={handleSettingsTabKeyDown}
              className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800"
            >
              <button
                type="button"
                role="tab"
                id="vo-tab-btn-voice"
                aria-controls="vo-tabpanel-voice"
                data-testid="vo-tab-voice"
                aria-selected={settingsTab === 'voice'}
                onClick={() => setSettingsTab('voice')}
                className={`min-h-10 px-2.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  settingsTab === 'voice'
                    ? 'bg-white dark:bg-zinc-800 text-blue-700 dark:text-blue-300 shadow-2xs border border-slate-200/80 dark:border-zinc-700'
                    : 'border border-transparent text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Mic className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
                <span>Pilih Suara</span>
              </button>

              <button
                type="button"
                role="tab"
                id="vo-tab-btn-delivery"
                aria-controls="vo-tabpanel-delivery"
                data-testid="vo-tab-delivery"
                aria-selected={settingsTab === 'delivery'}
                onClick={() => setSettingsTab('delivery')}
                className={`min-h-10 px-2.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  settingsTab === 'delivery'
                    ? 'bg-white dark:bg-zinc-800 text-blue-700 dark:text-blue-300 shadow-2xs border border-slate-200/80 dark:border-zinc-700'
                    : 'border border-transparent text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Sliders className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
                <span>Gaya &amp; Tempo</span>
              </button>

              <button
                type="button"
                role="tab"
                id="vo-tab-btn-test"
                aria-controls="vo-tabpanel-test"
                data-testid="vo-tab-test"
                aria-selected={settingsTab === 'test'}
                onClick={() => setSettingsTab('test')}
                className={`min-h-10 px-2.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  settingsTab === 'test'
                    ? 'bg-white dark:bg-zinc-800 text-blue-700 dark:text-blue-300 shadow-2xs border border-slate-200/80 dark:border-zinc-700'
                    : 'border border-transparent text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Play className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
                <span>Uji Suara</span>
              </button>
            </div>
          )}
        </div>

        {/* Body */}
        <div
          className={`overflow-y-auto text-xs flex-1 ${
            showFullSettings ? 'p-3.5 sm:p-4 space-y-3' : 'p-4 sm:p-5 space-y-4'
          }`}
        >
          {/* Missing API Key Prompt */}
          {!hasApiKey && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  API Key Google AI Studio belum aktif. Atur API Key terlebih dahulu untuk menghasilkan Voice Over.
                </span>
              </div>
              {onRequireApiKey && (
                <button
                  type="button"
                  onClick={onRequireApiKey}
                  className="min-h-10 px-3 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-600 text-black shadow-xs transition-all cursor-pointer shrink-0"
                >
                  Atur API Key
                </button>
              )}
            </div>
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 flex flex-wrap items-center justify-between gap-2.5"
            >
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!isGeneratingAudio &&
                  hasApiKey &&
                  voText.trim() &&
                  (!showFullSettings || settingsTab === 'test') && (
                    <button
                      type="button"
                      data-testid="vo-modal-retry-btn"
                      onClick={handleGenerateVoiceOver}
                      className="min-h-9 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer transition-colors"
                    >
                      Coba Lagi
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  className="min-h-9 px-2.5 rounded-lg bg-rose-100 dark:bg-rose-900/50 text-[11px] font-bold cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* MODE CEPAT (MINIMALIST PROGRESS BAR & AUDIO PLAYER)       */}
          {/* ========================================================= */}
          {!showFullSettings ? (
            <div className="space-y-4">
              {!isCheckingSavedAudio && !isGeneratingAudio && !showProgressBar && !generatedAudio && (
                <div className="flex items-center justify-center py-3">
                  <button
                    type="button"
                    onClick={() => void runVoiceOverGeneration(undefined, { isManualRegenerate: false })}
                    disabled={!voText.trim()}
                    className="interactive-btn w-12 h-12 rounded-2xl bg-blue-500/15 dark:bg-blue-500/20 hover:bg-blue-500/25 text-blue-600 dark:text-blue-400 border-[1.5px] border-blue-400/35 dark:border-blue-400/30 flex items-center justify-center cursor-pointer disabled:opacity-40"
                    aria-label="Generate voice over"
                    title="Generate voice over"
                  >
                    <Sparkles className="w-5 h-5" />
                  </button>
                </div>
              )}

              {!isCheckingSavedAudio && !isGeneratingAudio && !showProgressBar && generatedAudio && (() => {
                const safeDuration = audioDuration > 0 ? audioDuration : 0;
                const progressPct =
                  safeDuration > 0
                    ? Math.min(100, Math.max(0, (audioCurrentTime / safeDuration) * 100))
                    : 0;
                const durationDisplay = computeVoDurationDisplay(audioCurrentTime, safeDuration);

                return (
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/80 dark:border-zinc-800 space-y-4 animate-in fade-in duration-150">
                    <div className="space-y-1">
                      <div className="relative w-full flex items-center h-6">
                        <div className="relative h-2 w-full rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden">
                          <div
                            className="absolute inset-y-0 left-0 rounded-full bg-blue-600 dark:bg-blue-500 transition-[width] duration-75"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-blue-600 dark:bg-blue-400 ring-2 ring-white dark:ring-[#141A29] shadow-xs"
                          style={{ left: `${progressPct}%` }}
                        />
                        <input
                          type="range"
                          min={0}
                          max={safeDuration || 0.01}
                          step={0.05}
                          value={Math.min(audioCurrentTime, safeDuration || 0.01)}
                          onChange={handleSeekGenerated}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                          aria-label="Audio progress"
                        />
                      </div>

                      <div className="flex items-center justify-between leading-none">
                        <span
                          data-testid="vo-modal-current-time"
                          className="text-[11px] font-mono font-bold text-slate-700 dark:text-zinc-200 tabular-nums whitespace-nowrap"
                        >
                          {durationDisplay.currentLabel}
                        </span>
                        <button
                          type="button"
                          data-testid="vo-quick-speed-btn"
                          onClick={handleCycleModalPlaybackRate}
                          title="Ubah kecepatan putar audio"
                          className="min-h-7 px-2 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 text-[11px] font-mono font-bold tabular-nums cursor-pointer transition-colors"
                        >
                          {modalPlaybackRate}x
                        </button>
                        <span
                          data-testid="vo-modal-total-time"
                          className="text-[11px] font-mono font-semibold text-slate-500 dark:text-zinc-400 tabular-nums whitespace-nowrap"
                        >
                          {durationDisplay.totalLabel}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-center gap-5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => void runVoiceOverGeneration(undefined, { isManualRegenerate: true })}
                        disabled={isGeneratingAudio || isRenderingVideo || !voText.trim()}
                        className="interactive-btn w-11 h-11 rounded-xl bg-blue-500/15 dark:bg-blue-500/20 hover:bg-blue-500/25 text-blue-600 dark:text-blue-400 border-[1.5px] border-blue-400/35 dark:border-blue-400/30 flex items-center justify-center cursor-pointer disabled:opacity-40"
                        aria-label="Generate ulang"
                        title="Generate ulang"
                      >
                        <RotateCcw className="w-5 h-5" />
                      </button>

                      <button
                        type="button"
                        onClick={handleTogglePlayGenerated}
                        className="interactive-btn w-13 h-13 rounded-2xl bg-blue-500/18 dark:bg-blue-500/25 hover:bg-blue-500/28 text-blue-600 dark:text-blue-300 border-[1.5px] border-blue-400/45 dark:border-blue-400/35 shadow-xs flex items-center justify-center cursor-pointer"
                        aria-label={isPlayingGenerated ? 'Pause' : 'Play'}
                        title={isPlayingGenerated ? 'Pause' : 'Play'}
                      >
                        {isPlayingGenerated ? (
                          <Pause className="w-6 h-6 fill-current" />
                        ) : (
                          <Play className="w-6 h-6 fill-current ml-0.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadVideo}
                        disabled={isRenderingVideo}
                        className="interactive-btn w-11 h-11 rounded-xl bg-blue-500/15 dark:bg-blue-500/20 hover:bg-blue-500/25 text-blue-600 dark:text-blue-400 border-[1.5px] border-blue-400/35 dark:border-blue-400/30 flex items-center justify-center cursor-pointer disabled:opacity-50"
                        aria-label="Download MP4"
                        title="Download MP4"
                      >
                        {isRenderingVideo ? (
                          <Loader2 className="w-5 h-5 animate-spin" />
                        ) : (
                          <Download className="w-5 h-5" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : (
            <>
              {/* ========================================================= */}
              {/* TAB 1: PILIH SUARA (Bawaan & Suara Personal Terpadu)      */}
              {/* ========================================================= */}
              {settingsTab === 'voice' && (
                <div
                  id="vo-tabpanel-voice"
                  role="tabpanel"
                  aria-labelledby="vo-tab-btn-voice"
                  data-testid="vo-panel-voice"
                  className="space-y-3"
                >
                  {/* Switch Suara Bawaan vs Suara Personal */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800">
                      <button
                        type="button"
                        data-testid="vo-mode-preset-btn"
                        onClick={() => updateActiveSettings({ ...activeSettings, voiceMode: 'preset' })}
                        className={`min-h-9 px-3 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                          activeSettings.voiceMode === 'preset'
                            ? 'bg-white dark:bg-zinc-800 text-blue-700 dark:text-blue-300 border border-slate-200/80 dark:border-zinc-700 shadow-2xs'
                            : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white border border-transparent'
                        }`}
                      >
                        Suara Bawaan (8)
                      </button>
                      <button
                        type="button"
                        data-testid="vo-mode-personal-btn"
                        onClick={() => updateActiveSettings({ ...activeSettings, voiceMode: 'personal' })}
                        className={`min-h-9 px-3 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 transition-colors ${
                          activeSettings.voiceMode === 'personal'
                            ? 'bg-white dark:bg-zinc-800 text-blue-700 dark:text-blue-300 border border-slate-200/80 dark:border-zinc-700 shadow-2xs'
                            : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white border border-transparent'
                        }`}
                      >
                        <Mic className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {personalProfiles.length > 0
                            ? `Suara Personal (${personalProfiles.length})`
                            : 'Suara Personal'}
                        </span>
                      </button>
                    </div>

                    {activeSettings.voiceMode === 'personal' && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowRecorderPanel((prev) => !prev);
                          setEditingProfileId(null);
                          setProfileNameInput('Suara Saya');
                        }}
                        className="min-h-9 px-3 rounded-xl text-xs font-semibold border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Mic className="w-3.5 h-3.5 text-rose-500" />
                        <span>{showRecorderPanel ? 'Tutup Perekam' : 'Rekam Suara Baru'}</span>
                      </button>
                    )}
                  </div>

                  {/* Mode A: Daftar Suara Bawaan (8 Preset Voices dikelompokkan Pria di atas & Wanita di bawah) */}
                  {activeSettings.voiceMode === 'preset' && (
                    <div className="space-y-3" data-testid="vo-preset-groups">
                      {(['Pria', 'Wanita'] as const).map((genderGroup) => {
                        const groupedVoices = PRESET_VOICES.filter((v) => v.gender === genderGroup);
                        return (
                          <section
                            key={genderGroup}
                            data-testid={`vo-preset-group-${genderGroup.toLowerCase()}`}
                            className="space-y-1.5"
                          >
                            <div className="flex items-center justify-between px-0.5">
                              <h3 className="text-[11px] font-bold tracking-wide uppercase text-slate-500 dark:text-zinc-400">
                                Suara {genderGroup} · {groupedVoices.length}
                              </h3>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {groupedVoices.map((voice) => {
                                const isSelected = activeSettings.selectedPresetVoice === voice.id;
                                const isPreviewLoading = previewingVoiceId === voice.id;
                                const isPreviewPlaying = playingPreviewId === voice.id;

                                return (
                                  <div
                                    key={voice.id}
                                    role="button"
                                    tabIndex={0}
                                    title={voice.description}
                                    onClick={() =>
                                      updateActiveSettings({
                                        ...activeSettings,
                                        voiceMode: 'preset',
                                        selectedPresetVoice: voice.id,
                                        hasExplicitPresetSelection: true,
                                      })
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        updateActiveSettings({
                                          ...activeSettings,
                                          voiceMode: 'preset',
                                          selectedPresetVoice: voice.id,
                                          hasExplicitPresetSelection: true,
                                        });
                                      }
                                    }}
                                    className={`min-h-11 px-3 py-2 rounded-xl border cursor-pointer flex items-center justify-between gap-2 transition-colors ${
                                      isSelected
                                        ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-600 ring-1 ring-blue-600/20'
                                        : 'bg-white dark:bg-zinc-900/55 border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
                                    }`}
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="font-bold text-slate-900 dark:text-white text-xs leading-tight truncate">
                                        {voice.label}
                                      </div>
                                      <div className="text-[11px] text-slate-500 dark:text-zinc-400 leading-tight truncate mt-0.5">
                                        {voice.characterTag}
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={(e) => handlePreviewPresetVoice(voice.id, e)}
                                        disabled={isPreviewLoading}
                                        className={`min-h-8 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                                          isPreviewPlaying
                                            ? 'bg-emerald-600 text-white'
                                            : 'bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200'
                                        }`}
                                      >
                                        {isPreviewLoading ? (
                                          <>
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                            <span>Memuat</span>
                                          </>
                                        ) : isPreviewPlaying ? (
                                          <>
                                            <Square className="w-3 h-3 fill-current" />
                                            <span>Stop</span>
                                          </>
                                        ) : (
                                          <>
                                            <Play className="w-3 h-3 fill-current" />
                                            <span>Preview</span>
                                          </>
                                        )}
                                      </button>
                                      {isSelected && (
                                        <span className="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
                                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </section>
                        );
                      })}
                    </div>
                  )}

                  {/* Mode B: Suara Personal (Profil Tersimpan + Studio Perekam Terpadu) */}
                  {activeSettings.voiceMode === 'personal' && (
                    <div className="space-y-3">
                      {personalProfiles.length === 0 && !showRecorderPanel && (
                        <div className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-900/60 border border-dashed border-slate-300 dark:border-zinc-700 flex flex-wrap items-center justify-between gap-3">
                          <div className="space-y-0.5 flex-1 min-w-[200px]">
                            <div className="font-bold text-slate-900 dark:text-white text-xs">
                              Belum ada profil suara personal
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                              Rekam sampel suara Anda sebagai referensi intonasi, warna vokal, dan ritme penyampaian.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setShowRecorderPanel(true);
                              setEditingProfileId(null);
                              setProfileNameInput('Suara Saya');
                            }}
                            className="min-h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer shrink-0"
                          >
                            <Mic className="w-3.5 h-3.5" />
                            <span>Rekam Suara</span>
                          </button>
                        </div>
                      )}

                      {personalProfiles.length > 0 && (
                        <div className="space-y-1.5">
                          {personalProfiles.map((profile) => {
                            const isSelected = selectedPersonalProfile?.id === profile.id;
                            const isPlayingThis = playingSavedProfileId === profile.id;

                            return (
                              <div
                                key={profile.id}
                                role="button"
                                tabIndex={0}
                                onClick={() =>
                                  updateActiveSettings({
                                    ...activeSettings,
                                    voiceMode: 'personal',
                                    selectedPersonalProfileId: profile.id,
                                  })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    updateActiveSettings({
                                      ...activeSettings,
                                      voiceMode: 'personal',
                                      selectedPersonalProfileId: profile.id,
                                    });
                                  }
                                }}
                                className={`px-3 py-2 rounded-xl border transition-colors cursor-pointer space-y-1.5 ${
                                  isSelected
                                    ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-600 ring-1 ring-blue-600/20'
                                    : 'bg-white dark:bg-zinc-900/55 border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0 flex-1">
                                    <div className="w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                                      <UserCheck className="w-3.5 h-3.5" />
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <span className="font-bold text-slate-900 dark:text-white text-xs truncate">
                                          {profile.name}
                                        </span>
                                        {isSelected && (
                                          <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                        )}
                                      </div>
                                      <div className="text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums truncate">
                                        Sampel {profile.durationSeconds}d · {profile.analysis.deliveryCharacter}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    {profile.sampleAudioDataUrl && (
                                      <button
                                        type="button"
                                        onClick={(e) => handlePlaySavedProfileSample(profile, e)}
                                        className={`min-h-8 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                          isPlayingThis
                                            ? 'bg-emerald-600 text-white'
                                            : 'bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200'
                                        }`}
                                      >
                                        {isPlayingThis ? (
                                          <>
                                            <Square className="w-3 h-3 fill-current" />
                                            <span>Stop</span>
                                          </>
                                        ) : (
                                          <>
                                            <Play className="w-3 h-3 fill-current" />
                                            <span>Putar</span>
                                          </>
                                        )}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setEditingProfileId(profile.id);
                                        setProfileNameInput(profile.name);
                                        handleResetRecordedSample();
                                        setShowRecorderPanel(true);
                                      }}
                                      className="min-h-8 px-2.5 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                                      title="Rekam ulang profil ini"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                      <span>Ulang</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onDeletePersonalProfile(profile.id);
                                      }}
                                      className="w-8 h-8 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center cursor-pointer"
                                      title="Hapus profil suara"
                                      aria-label="Hapus profil suara"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>

                                <div className="text-[11px] text-slate-500 dark:text-zinc-400 pt-1.5 border-t border-slate-100 dark:border-zinc-800/90 leading-snug truncate">
                                  Nada {profile.analysis.pitchRegister} · Warna {profile.analysis.timbre} · Ritme {profile.analysis.rhythm}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Studio Rekaman Suara Personal */}
                      {(showRecorderPanel || personalProfiles.length === 0) && (
                        <div className="p-4 rounded-xl bg-slate-50/85 dark:bg-zinc-900/65 border border-slate-200 dark:border-zinc-800 space-y-3.5">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              {editingProfileId ? 'Rekam Ulang Profil Suara' : 'Buat Profil Suara Personal'}
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] text-slate-500 dark:text-zinc-400">Nama:</span>
                              <input
                                type="text"
                                value={profileNameInput}
                                onChange={(e) => setProfileNameInput(e.target.value)}
                                placeholder="Suara Saya"
                                maxLength={40}
                                className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600/25 w-44"
                              />
                            </div>
                          </div>

                          <div className="p-3 rounded-xl bg-white dark:bg-[#141A29] border border-slate-200/80 dark:border-zinc-800 space-y-1">
                            <div className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                              Bacakan kalimat referensi ini dengan gaya alami Anda:
                            </div>
                            <p className="text-xs text-slate-800 dark:text-zinc-200 leading-relaxed">
                              "{VOICE_REFERENCE_SAMPLE_TEXT}"
                            </p>
                          </div>

                          {(showMicPermissionGuide ||
                            micPermissionStatus === 'denied' ||
                            micPermissionStatus === 'permanently_denied') && (
                            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700/70 space-y-2.5 text-amber-950 dark:text-amber-100">
                              <div className="flex items-start gap-2.5">
                                <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                <div className="space-y-1 flex-1 min-w-0">
                                  <div className="text-xs font-bold">
                                    Izin Mikrofon Diperlukan untuk Merekam Suara
                                  </div>
                                  <p className="text-[11px] text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                                    {isAndroidMicSupported
                                      ? 'Aktifkan izin Mikrofon di pengaturan aplikasi dengan 3 langkah mudah:'
                                      : 'Browser belum mengizinkan akses mikrofon untuk merekam sampel suara Anda:'}
                                  </p>
                                </div>
                              </div>

                              {isAndroidMicSupported ? (
                                <ol className="list-decimal list-inside space-y-1 text-[11px] text-amber-900 dark:text-amber-200 pl-1">
                                  <li>Ketuk <strong>"Buka Pengaturan Mikrofon"</strong> di bawah ini.</li>
                                  <li>Pilih menu <strong>Izin (Permissions)</strong> → <strong>Mikrofon</strong>.</li>
                                  <li>Pilih <strong>"Izinkan saat aplikasi digunakan"</strong>, lalu kembali ke sini.</li>
                                </ol>
                              ) : (
                                <ol className="list-decimal list-inside space-y-1 text-[11px] text-amber-900 dark:text-amber-200 pl-1">
                                  <li>Ketuk ikon gembok / pengaturan di bilah alamat browser.</li>
                                  <li>Aktifkan izin <strong>Mikrofon</strong>, lalu ketuk <strong>Coba Rekam Lagi</strong>.</li>
                                </ol>
                              )}

                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                {isAndroidMicSupported && (
                                  <button
                                    type="button"
                                    onClick={handleOpenMicSettings}
                                    className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg text-[11px] font-bold bg-amber-600 hover:bg-amber-700 text-white cursor-pointer"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>Buka Pengaturan Mikrofon</span>
                                  </button>
                                )}

                                {micPermissionStatus !== 'permanently_denied' && (
                                  <button
                                    type="button"
                                    onClick={handleRequestMicPermissionOnly}
                                    disabled={isRequestingMicPermission}
                                    className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg text-[11px] font-bold bg-white dark:bg-zinc-800 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-100 cursor-pointer disabled:opacity-50"
                                  >
                                    <Mic className="w-3.5 h-3.5" />
                                    <span>{isRequestingMicPermission ? 'Meminta Izin...' : 'Minta Izin Lagi'}</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={handleStartRecording}
                                  disabled={isRequestingMicPermission || isAnalyzingVoice}
                                  className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg text-[11px] font-semibold bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-800 dark:text-zinc-200 cursor-pointer disabled:opacity-50"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Coba Rekam Lagi</span>
                                </button>
                              </div>
                            </div>
                          )}

                          {isAndroidMicSupported &&
                            micPermissionStatus === 'prompt' &&
                            !showMicPermissionGuide &&
                            !isRecording && (
                              <div className="p-3 rounded-xl bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-blue-900 dark:text-blue-200">
                                <span className="flex-1 min-w-[200px]">
                                  Aktifkan izin mikrofon terlebih dahulu agar proses rekaman berjalan lancar.
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={handleRequestMicPermissionOnly}
                                    disabled={isRequestingMicPermission}
                                    className="min-h-8 px-2.5 rounded-lg font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50"
                                  >
                                    {isRequestingMicPermission ? 'Meminta...' : 'Izinkan Mikrofon'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={handleOpenMicSettings}
                                    className="min-h-8 px-2.5 rounded-lg font-semibold bg-white dark:bg-zinc-800 border border-blue-200 dark:border-blue-700 text-blue-800 dark:text-blue-200 cursor-pointer"
                                  >
                                    Pengaturan
                                  </button>
                                </div>
                              </div>
                            )}

                          {isRecording && (
                            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 space-y-2">
                              <div className="flex items-center justify-between text-xs font-bold text-rose-700 dark:text-rose-300">
                                <span>Merekam suara dari mikrofon...</span>
                                <span className="font-mono tabular-nums">
                                  {formatSeconds(recordSeconds)} / 00:45
                                </span>
                              </div>
                              <div className="h-2 w-full bg-rose-200/70 dark:bg-rose-900/50 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-rose-600 transition-all duration-75"
                                  style={{ width: `${Math.max(8, micLevel)}%` }}
                                />
                              </div>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-2">
                            {!isRecording ? (
                              <button
                                type="button"
                                onClick={handleStartRecording}
                                disabled={isAnalyzingVoice || isRequestingMicPermission}
                                className="inline-flex items-center gap-1.5 min-h-10 px-4 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer disabled:opacity-50"
                              >
                                <Mic className="w-3.5 h-3.5" />
                                <span>{isRequestingMicPermission ? 'Meminta Izin...' : 'Mulai Rekam'}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={handleStopRecording}
                                className="inline-flex items-center gap-1.5 min-h-10 px-4 rounded-xl text-xs font-bold bg-slate-900 dark:bg-white text-white dark:text-slate-900 cursor-pointer"
                              >
                                <Square className="w-3.5 h-3.5 fill-current" />
                                <span>Stop ({formatSeconds(recordSeconds)})</span>
                              </button>
                            )}

                            {recordedUrl && !isRecording && (
                              <>
                                <button
                                  type="button"
                                  onClick={handleTogglePlayRecordedSample}
                                  disabled={isAnalyzingVoice}
                                  className="inline-flex items-center gap-1.5 min-h-10 px-3 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-800 dark:text-zinc-200 hover:bg-slate-100 cursor-pointer"
                                >
                                  {isPlayingSample ? (
                                    <>
                                      <Pause className="w-3.5 h-3.5" />
                                      <span>Jeda</span>
                                    </>
                                  ) : (
                                    <>
                                      <Play className="w-3.5 h-3.5 fill-current" />
                                      <span>Putar ({formatSeconds(recordSeconds)})</span>
                                    </>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={handleResetRecordedSample}
                                  disabled={isAnalyzingVoice}
                                  className="inline-flex items-center gap-1.5 min-h-10 px-3 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>Ulang</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={handleSavePersonalVoice}
                                  disabled={isAnalyzingVoice}
                                  className="inline-flex items-center gap-1.5 min-h-10 px-4 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer ml-auto disabled:opacity-60"
                                >
                                  {isAnalyzingVoice ? (
                                    <>
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      <span>Menganalisis...</span>
                                    </>
                                  ) : (
                                    <>
                                      <Save className="w-3.5 h-3.5" />
                                      <span>Simpan Profil</span>
                                    </>
                                  )}
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ========================================================= */}
              {/* TAB 2: GAYA & TEMPO (Style, Pace, Aksen — Bersih & Rapi)  */}
              {/* ========================================================= */}
              {settingsTab === 'delivery' && (
                <div
                  id="vo-tabpanel-delivery"
                  role="tabpanel"
                  aria-labelledby="vo-tab-btn-delivery"
                  data-testid="vo-panel-delivery"
                  className="space-y-3.5"
                >
                  {/* Bagian A: Gaya Penyampaian */}
                  <section className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                      <Sliders className="w-3.5 h-3.5 text-slate-500" />
                      <span>Gaya Penyampaian</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {VOICE_STYLES.filter(
                        (st) => st.id !== 'personal_signature' || personalProfiles.length > 0
                      ).map((st) => {
                        const selected = activeSettings.style === st.id;
                        const isPersonalStyle = st.id === 'personal_signature';
                        const displayLabel =
                          isPersonalStyle && selectedPersonalProfile
                            ? `Suara Personal: ${selectedPersonalProfile.name}`
                            : st.label;
                        const displayDesc =
                          isPersonalStyle && selectedPersonalProfile
                            ? `Mengikuti nada ${selectedPersonalProfile.analysis.pitchRegister} dan ritme ${selectedPersonalProfile.analysis.rhythm}.`
                            : st.description;

                        return (
                          <button
                            key={st.id}
                            type="button"
                            title={displayDesc}
                            onClick={() =>
                              updateActiveSettings({
                                ...activeSettings,
                                style: st.id,
                                ...(isPersonalStyle && selectedPersonalProfile
                                  ? {
                                      voiceMode: 'personal',
                                      selectedPersonalProfileId: selectedPersonalProfile.id,
                                    }
                                  : {}),
                              })
                            }
                            className={`min-h-11 px-3 py-2 rounded-xl border text-left cursor-pointer flex items-center justify-between gap-2.5 transition-colors ${
                              selected
                                ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-600 ring-1 ring-blue-600/20'
                                : 'bg-white dark:bg-zinc-900/55 border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-bold text-slate-900 dark:text-white text-xs leading-tight truncate">
                                {displayLabel}
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 leading-snug truncate">
                                {displayDesc}
                              </p>
                            </div>
                            {selected && (
                              <span className="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
                                <Check className="w-2.5 h-2.5 stroke-[3]" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <div className="border-t border-slate-100 dark:border-zinc-800" />

                  {/* Bagian B: Kecepatan Bicara (Pace — Lebar Penuh) */}
                  <section className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                      <Gauge className="w-3.5 h-3.5 text-slate-500" />
                      <span>Kecepatan Bicara</span>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5">
                      {VOICE_PACES.map((pace) => {
                        const selected = activeSettings.pace === pace.id;
                        return (
                          <button
                            key={pace.id}
                            type="button"
                            onClick={() => updateActiveSettings({ ...activeSettings, pace: pace.id })}
                            className={`w-full min-h-11 px-3 py-2 rounded-xl border text-left cursor-pointer flex items-center justify-between gap-3 transition-colors ${
                              selected
                                ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-600 ring-1 ring-blue-600/20'
                                : 'bg-white dark:bg-zinc-900/55 border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
                            }`}
                          >
                            <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center sm:gap-2">
                              <span className="font-bold text-slate-900 dark:text-white text-xs leading-tight shrink-0">
                                {pace.label}
                              </span>
                              <span className="hidden sm:inline text-slate-300 dark:text-zinc-700" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-[11px] text-slate-500 dark:text-zinc-400 leading-snug truncate">
                                {pace.shortDesc}
                              </span>
                            </div>
                            {selected && (
                              <span className="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
                                <Check className="w-2.5 h-2.5 stroke-[3]" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <div className="border-t border-slate-100 dark:border-zinc-800" />

                  {/* Bagian C: Aksen / Logat (Lebar Penuh) */}
                  <section className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                        <Globe className="w-3.5 h-3.5 text-slate-500" />
                        <span>Aksen / Logat</span>
                      </div>
                      <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                        Nuansa pelafalan vokal AI
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5">
                      {VOICE_ACCENTS.map((acc) => {
                        const selected = activeSettings.accent === acc.id;
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => updateActiveSettings({ ...activeSettings, accent: acc.id })}
                            className={`w-full min-h-11 px-3 py-2 rounded-xl border text-left cursor-pointer flex items-center justify-between gap-3 transition-colors ${
                              selected
                                ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-600 ring-1 ring-blue-600/20'
                                : 'bg-white dark:bg-zinc-900/55 border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
                            }`}
                          >
                            <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center sm:gap-2">
                              <span className="font-bold text-slate-900 dark:text-white text-xs leading-tight shrink-0">
                                {acc.label}
                              </span>
                              <span className="hidden sm:inline text-slate-300 dark:text-zinc-700" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-[11px] text-slate-500 dark:text-zinc-400 leading-snug truncate">
                                {acc.shortDesc}
                              </span>
                            </div>
                            {selected && (
                              <span className="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
                                <Check className="w-2.5 h-2.5 stroke-[3]" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <div className="border-t border-slate-100 dark:border-zinc-800" />

                  {/* Bagian D: Kamus Pelafalan Khusus (Opsional) */}
                  <section data-testid="vo-pronunciation-section" className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                        <BookOpen className="w-3.5 h-3.5 text-slate-500" />
                        <span>Kamus Pelafalan Khusus</span>
                      </div>
                      <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                        Cara baca istilah brand atau kata asing
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-1.5">
                      <input
                        type="text"
                        data-testid="vo-pron-term-input"
                        value={pronTermInput}
                        onChange={(e) => setPronTermInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddPronunciationPair(pronTermInput, pronSpokenInput);
                          }
                        }}
                        placeholder="Kata di skrip (mis. Skincare)"
                        maxLength={48}
                        className="min-h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                      <input
                        type="text"
                        data-testid="vo-pron-spoken-input"
                        value={pronSpokenInput}
                        onChange={(e) => setPronSpokenInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddPronunciationPair(pronTermInput, pronSpokenInput);
                          }
                        }}
                        placeholder="Dilafalkan AI (mis. skinker)"
                        maxLength={80}
                        className="min-h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                      <button
                        type="button"
                        data-testid="vo-pron-add-btn"
                        onClick={() => handleAddPronunciationPair(pronTermInput, pronSpokenInput)}
                        disabled={!pronTermInput.trim() || !pronSpokenInput.trim()}
                        className="min-h-9 px-3.5 rounded-xl text-xs font-bold bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-100 text-white dark:text-slate-900 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Tambah</span>
                      </button>
                    </div>

                    {/* Saran Cepat 1-Klik */}
                    {VOICE_PRONUNCIATION_QUICK_SUGGESTIONS.some(
                      (sug) =>
                        !currentPronunciationRules.some(
                          (r) => r.term.toLowerCase() === sug.term.toLowerCase()
                        )
                    ) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[11px] text-slate-500 dark:text-zinc-400 mr-1">
                          Tambah cepat:
                        </span>
                        {VOICE_PRONUNCIATION_QUICK_SUGGESTIONS.filter(
                          (sug) =>
                            !currentPronunciationRules.some(
                              (r) => r.term.toLowerCase() === sug.term.toLowerCase()
                            )
                        ).map((sug) => (
                          <button
                            key={sug.term}
                            type="button"
                            onClick={() => handleAddPronunciationPair(sug.term, sug.spokenAs)}
                            className="min-h-8 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 text-[11px] font-medium text-slate-700 dark:text-zinc-200 cursor-pointer transition-colors"
                          >
                            + {sug.term} → {sug.spokenAs}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Daftar Aturan Pelafalan Aktif */}
                    {currentPronunciationRules.length > 0 && (
                      <div className="divide-y divide-slate-100 dark:divide-zinc-800 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/55 overflow-hidden">
                        {currentPronunciationRules.map((rule) => (
                          <div
                            key={rule.id}
                            data-testid="vo-pron-rule-row"
                            className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-bold text-slate-900 dark:text-white truncate">
                                {rule.term}
                              </span>
                              <span aria-hidden="true" className="text-slate-400">
                                →
                              </span>
                              <span className="text-slate-600 dark:text-zinc-300 truncate">
                                {rule.spokenAs}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemovePronunciationRule(rule.id)}
                              className="w-9 h-9 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center shrink-0 cursor-pointer"
                              aria-label={`Hapus pelafalan ${rule.term}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              )}

              {/* ========================================================= */}
              {/* TAB 3: UJI SUARA (Teks Tes + Progres/Batal + Player)      */}
              {/* ========================================================= */}
              {settingsTab === 'test' && (
                <div
                  id="vo-tabpanel-test"
                  role="tabpanel"
                  aria-labelledby="vo-tab-btn-test"
                  data-testid="vo-panel-test"
                  className="space-y-4"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-slate-500" />
                        <span>Teks Pengujian Suara</span>
                      </span>
                      <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-zinc-400">
                        <span className="tabular-nums">
                          {wordCount} kata · ~{estimatedDuration} detik
                        </span>
                        {openFromAccountMenu && voText.trim() !== VOICE_TEST_SAMPLE_TEXT.trim() && (
                          <button
                            type="button"
                            onClick={() => setVoText(VOICE_TEST_SAMPLE_TEXT)}
                            className="font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Reset</span>
                          </button>
                        )}
                        {!openFromAccountMenu && initialText && initialText.trim() !== voText.trim() && (
                          <button
                            type="button"
                            onClick={() => setVoText(initialText.trim())}
                            className="font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Reset</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <textarea
                      rows={4}
                      value={voText}
                      onChange={(e) => setVoText(e.target.value)}
                      placeholder={
                        openFromAccountMenu
                          ? 'Tulis contoh kalimat singkat untuk menguji karakter suara pilihan Anda...'
                          : 'Edit atau tempel naskah narasi Voice Over...'
                      }
                      className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-900 dark:text-white text-xs sm:text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 resize-y"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
                      <span>
                        {openFromAccountMenu
                          ? 'Teks ini dipakai untuk uji dengar pengaturan suara sebelum disimpan.'
                          : 'Gunakan koma, titik, atau baris baru untuk jeda napas natural.'}
                      </span>
                      {matchedTestPronunciationCount > 0 && (
                        <span className="tabular-nums text-blue-600 dark:text-blue-400 font-medium">
                          {matchedTestPronunciationCount} pelafalan khusus aktif
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Aksi Tes / Generate (Progres tampil di Overlay Melayang Global) */}
                  <button
                    type="button"
                    data-testid="vo-test-generate-btn"
                    onClick={handleGenerateVoiceOver}
                    disabled={isGeneratingAudio || !voText.trim()}
                    className="w-full min-h-11 px-4 rounded-xl font-bold text-xs sm:text-sm text-white bg-blue-600 hover:bg-blue-700 flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
                  >
                    {isGeneratingAudio ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Menyiapkan Contoh Suara...</span>
                      </>
                    ) : generatedAudio ? (
                      <>
                        <RotateCcw className="w-4 h-4" />
                        <span>Tes Ulang Suara</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-current" />
                        <span>Putar Uji Suara</span>
                      </>
                    )}
                  </button>

                  {/* Audio Player Hasil Uji Suara */}
                  {generatedAudio && !isGeneratingAudio && (() => {
                    const safeDur = audioDuration > 0 ? audioDuration : 0;
                    const pct = safeDur > 0 ? Math.min(100, Math.max(0, (audioCurrentTime / safeDur) * 100)) : 0;
                    const durationDisplay = computeVoDurationDisplay(audioCurrentTime, safeDur);

                    return (
                      <section
                        data-testid="vo-test-player"
                        className="p-4 rounded-xl bg-slate-50/90 dark:bg-zinc-900/75 border border-slate-200 dark:border-zinc-800 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 dark:text-white">
                              {openFromAccountMenu ? 'Hasil Uji Suara' : 'Hasil Voice Over'}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                              {activeVoiceSummaryName} · {activeStyleLabel} · {activePaceObj.label}
                            </div>
                          </div>

                          {!openFromAccountMenu && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {onSendToClipCut && (
                                <button
                                  type="button"
                                  data-testid="vo-send-to-clipcut-btn"
                                  onClick={() =>
                                    onSendToClipCut({
                                      text: voText,
                                      title: scriptTitle,
                                      productName,
                                      audioBlob: generatedAudio?.blob || null,
                                    })
                                  }
                                  disabled={isRenderingVideo || isSendingToClipCut}
                                  className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer disabled:opacity-60"
                                >
                                  {isSendingToClipCut ? (
                                    <>
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      <span>Mengirim...</span>
                                    </>
                                  ) : (
                                    <>
                                      <Film className="w-3.5 h-3.5" />
                                      <span>Edit Video 9:16</span>
                                    </>
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={handleDownloadVideo}
                                disabled={isRenderingVideo}
                                className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-60"
                              >
                                {isRenderingVideo ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>Menyiapkan...</span>
                                  </>
                                ) : (
                                  <>
                                    <Film className="w-3.5 h-3.5" />
                                    <span>Video (.MP4)</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={handleDownloadGenerated}
                                disabled={isRenderingVideo}
                                className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-60"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Audio (.WAV)</span>
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={handleTogglePlayGenerated}
                            className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                              isPlayingGenerated
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                : 'bg-blue-600 hover:bg-blue-700 text-white'
                            }`}
                            aria-label={isPlayingGenerated ? 'Pause Audio' : 'Play Audio'}
                          >
                            {isPlayingGenerated ? (
                              <Pause className="w-4 h-4 fill-current" />
                            ) : (
                              <Play className="w-4 h-4 fill-current ml-0.5" />
                            )}
                          </button>

                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="relative w-full flex items-center h-6">
                              <div className="relative h-2 w-full rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden">
                                <div
                                  className="absolute inset-y-0 left-0 rounded-full bg-blue-600 transition-[width] duration-75"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <input
                                type="range"
                                min={0}
                                max={safeDur || 0.01}
                                step={0.05}
                                value={Math.min(audioCurrentTime, safeDur || 0.01)}
                                onChange={handleSeekGenerated}
                                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                aria-label="Audio progress"
                              />
                            </div>
                            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                              <span>{durationDisplay.currentLabel}</span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  data-testid="vo-test-speed-btn"
                                  onClick={handleCycleModalPlaybackRate}
                                  title="Ubah kecepatan putar audio"
                                  className="min-h-7 px-2 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 font-mono font-bold tabular-nums cursor-pointer transition-colors"
                                >
                                  {modalPlaybackRate}x
                                </button>
                                <span>{durationDisplay.totalLabel}</span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </section>
                    );
                  })()}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Khusus Pengaturan Voice Over */}
        {openFromAccountMenu && showFullSettings && (
          <div className="px-4 sm:px-5 py-3 border-t border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-[#141A29] shrink-0">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="vo-settings-test-btn"
                onClick={handleGenerateVoiceOver}
                disabled={isGeneratingAudio || !voText.trim()}
                className="min-h-11 px-4 rounded-xl font-semibold text-xs sm:text-sm bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-800 dark:text-zinc-100 border border-slate-200 dark:border-zinc-700 flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50 transition-colors"
              >
                {isGeneratingAudio ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Mengetes ({Math.round(generationProgress)}%)...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    <span>Tes VO</span>
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="vo-settings-save-btn"
                onClick={handleSaveVoiceOverSettings}
                disabled={isGeneratingAudio || isAnalyzingVoice}
                className="min-h-11 px-4 rounded-xl font-bold text-xs sm:text-sm text-white bg-blue-600 hover:bg-blue-700 flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50 transition-colors"
              >
                <Save className="w-4 h-4" />
                <span>Simpan Pengaturan</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
