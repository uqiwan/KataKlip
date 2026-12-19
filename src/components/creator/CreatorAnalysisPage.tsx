/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  FileText,
  Link2,
  Upload,
  Mic,
  Video,
  Image as ImageIcon,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  Camera,
  Square,
  Folder,
  ChevronRight,
  ChevronUp,
  FolderOpen,
  FilePlus2,
  Sparkles,
  ArrowRight,
  ClipboardPaste,
  History,
  Plus,
} from 'lucide-react';
import type {
  CreatorHistorySession,
  CreatorInputSource,
  CreatorInputType,
  CreatorProject,
  CreatorTextGoal,
  CreatorUrlRefType,
  CreatorVideoGoal,
} from '../../types/creator';
import {
  CREATOR_FILE_LIMITS,
  createCreatorId,
  createTextSourceFromDraft,
  formatFileSize,
  getIncompleteCreatorProjects,
  isValidAnalyzeableSource,
  mapCreatorPlatformToPlatformTarget,
  mapPlatformTargetToCreatorPlatform,
  sortCreatorSourcesNewestFirst,
  toggleCreatorAccordionSection,
  validateCreatorUrl,
  type CreatorScanAccordionSection,
} from '../../utils/creatorHelpers';
import { PageOneActiveProjectBar, PageOneProjectGateCard } from '../PageOneProjectGate';
import {
  countCreatorSourcesByType,
  detectCreatorUrlInfo,
  getCreatorScanReadiness,
} from '../../utils/creatorInputHelpers';
import { countWords } from '../../utils/wordCount';
import { formatAppError, isMobileApp } from '../../utils/api';
import {
  getMicrophonePermissionStatus,
  hasAndroidCameraBridge,
  hasAndroidMicBridge,
  openAndroidMicrophoneSettings,
  requestAndroidCameraPermission,
  requestAndroidMicrophonePermission,
} from '../../utils/androidMicrophonePermission';
import { optimizeImageForAi } from '../../utils/imageOptimizer';
import { extractVideoMetadataAndFrames, readFileAsBase64 } from '../../utils/creatorVideoExtractor';
import {
  analyzeCreatorImageApi,
  analyzeCreatorVideoApi,
  extractCreatorFileApi,
  extractCreatorUrlApi,
  transcribeCreatorAudioApi,
} from '../../services/creatorClientService';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { ColorfulSelectMenu } from './ColorfulSelectMenu';
import { CreatorSourcesPanel } from './CreatorSourcesPanel';
import { GLOBAL_THEME_SURFACES } from '../../utils/globalDesignTokens';
import { scrollElementBelowGlobalHeader } from '../../utils/accordionScroll';

interface CreatorAnalysisPageProps {
  project: CreatorProject;
  savedProjects: CreatorProject[];
  onUpdateProject: (updater: (prev: CreatorProject) => CreatorProject) => void;
  onNewProject: () => void;
  onOpenProject: (projectId: string) => void;
  onDeleteProject: (projectId: string) => void;
  onAnalyzeAll: (overrideSources?: CreatorInputSource[]) => void;
  onAnalysisReadyChange?: (canAnalyze: boolean, triggerAnalyze: () => void) => void;
  isAnalyzingBrief: boolean;
  apiKey?: string;
  hasApiKey: boolean;
  preferredModel?: string;
  onAiError: (err: any, fallbackMessage: string) => void;
  onRequireApiKey: () => void;
  onShowToast: (text: string, type?: 'success' | 'error' | 'info') => void;
  creatorHistory?: CreatorHistorySession[];
  onLoadCreatorHistory?: (session: CreatorHistorySession) => void;
  onDeleteCreatorHistory?: (id: string) => void;
  onDeleteCreatorHistories?: (ids: string[]) => void;
  onClearCreatorHistory?: () => void;
  pinnedCreatorHistoryIds?: string[];
  onTogglePinCreatorHistory?: (id: string) => void;
  onRenameCreatorHistory?: (id: string, newTitle: string) => void;
  onCopyCreatorHistory?: (session: CreatorHistorySession) => void;
  onDuplicateCreatorHistory?: (session: CreatorHistorySession) => void;
  historyJumpToken?: number;
  onOpenProjectHub?: () => void;
}

const TEXT_GOALS: CreatorTextGoal[] = [
  'Buat skrip dari ide',
  'Perbaiki skrip lama',
  'Tulis ulang skrip',
  'Ringkas menjadi narasi',
  'Kembangkan materi menjadi konten baru',
];

const URL_REF_TYPES: CreatorUrlRefType[] = [
  'Artikel atau blog',
  'Video YouTube',
  'Posting media sosial',
  'Konten kompetitor',
  'Konten inspirasi',
  'Halaman web lainnya',
];

const VIDEO_GOALS: CreatorVideoGoal[] = [
  'Buat narasi berdasarkan video',
  'Buat voice over berdasarkan adegan',
  'Analisis isi video',
  'Perbaiki narasi yang sudah ada',
];

function formatCreatorSourceError(err: any, fallbackMessage: string): string {
  return formatAppError(err, fallbackMessage);
}

export const CreatorAnalysisPage: React.FC<CreatorAnalysisPageProps> = ({
  project,
  savedProjects,
  onUpdateProject,
  onNewProject,
  onOpenProject,
  onDeleteProject,
  onAnalyzeAll,
  onAnalysisReadyChange,
  isAnalyzingBrief,
  apiKey,
  hasApiKey,
  preferredModel,
  onAiError,
  onRequireApiKey,
  onShowToast,
  creatorHistory = [],
  onLoadCreatorHistory,
  onDeleteCreatorHistory,
  onDeleteCreatorHistories,
  onClearCreatorHistory,
  pinnedCreatorHistoryIds,
  onTogglePinCreatorHistory,
  onRenameCreatorHistory,
  onCopyCreatorHistory,
  onDuplicateCreatorHistory,
  historyJumpToken,
  onOpenProjectHub,
}) => {
  const [activeTab, setActiveTab] = useState<CreatorInputType>('text');
  const [textDraft, setTextDraft] = useState('');
  const [textTitle, setTextTitle] = useState('');
  const [textGoal, setTextGoal] = useState<CreatorTextGoal>('Buat skrip dari ide');

  const [urlDraft, setUrlDraft] = useState('');
  const [urlRefType, setUrlRefType] = useState<CreatorUrlRefType>('Artikel atau blog');
  const [urlTypeManuallyPicked, setUrlTypeManuallyPicked] = useState(false);
  const [justPastedUrl, setJustPastedUrl] = useState(false);
  const [urlInlineError, setUrlInlineError] = useState<string | null>(null);
  const [isReadingUrl, setIsReadingUrl] = useState(false);

  const [videoGoal, setVideoGoal] = useState<CreatorVideoGoal>('Buat narasi berdasarkan video');
  const [isDraggingDoc, setIsDraggingDoc] = useState(false);

  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [editingTitleDraft, setEditingTitleDraft] = useState('');
  const [editingContentDraft, setEditingContentDraft] = useState('');
  const [copiedFieldKey, setCopiedFieldKey] = useState<string | null>(null);
  const [openAccordion, setOpenAccordion] = useState<CreatorScanAccordionSection>(null);
  const [deleteProjectConfirmId, setDeleteProjectConfirmId] = useState<string | null>(null);
  const topInputCardRef = useRef<HTMLDivElement>(null);
  const savedProjectsSectionRef = useRef<HTMLElement>(null);
  const prevAccordionRef = useRef<CreatorScanAccordionSection>(null);
  const onOpenProjectHubRef = useRef(onOpenProjectHub);
  onOpenProjectHubRef.current = onOpenProjectHub;

  useEffect(() => {
    if (prevAccordionRef.current === openAccordion) return;
    prevAccordionRef.current = openAccordion;
    if (openAccordion !== 'savedProjects') return;

    let rafId = 0;
    let timeoutId = 0;
    rafId = window.requestAnimationFrame(() => {
      timeoutId = window.setTimeout(() => {
        scrollElementBelowGlobalHeader(savedProjectsSectionRef.current, 10);
      }, 65);
    });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (timeoutId) window.clearTimeout(timeoutId);
    };
  }, [openAccordion]);

  useEffect(() => {
    if (!historyJumpToken || historyJumpToken <= 0) return;
    onOpenProjectHubRef.current?.();
  }, [historyJumpToken]);

  const handleCopySourceField = async (value: string, fieldKey: string, label: string) => {
    const text = (value || '').trim();
    if (!text) {
      onShowToast(`${label} masih kosong.`, 'info');
      return;
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedFieldKey(fieldKey);
      window.setTimeout(() => {
        setCopiedFieldKey((prev) => (prev === fieldKey ? null : prev));
      }, 1500);
      onShowToast(`${label} disalin!`, 'success');
    } catch {
      onShowToast(`Gagal menyalin ${label.toLowerCase()}.`, 'error');
    }
  };

  const handleUrlDraftChange = (nextUrl: string) => {
    setUrlDraft(nextUrl);
    if (urlInlineError) setUrlInlineError(null);
    if (!nextUrl.trim()) {
      setUrlTypeManuallyPicked(false);
      return;
    }
    if (!urlTypeManuallyPicked) {
      const detected = detectCreatorUrlInfo(nextUrl);
      if (detected) {
        setUrlRefType(detected.suggestedRefType);
      }
    }
  };

  const handlePasteTextFromClipboard = async () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
      onShowToast('Tempel otomatis tidak tersedia di perangkat ini. Ketuk kolom lalu pilih Tempel.', 'info');
      return;
    }
    try {
      const clipText = (await navigator.clipboard.readText()).trim();
      if (!clipText) {
        onShowToast('Clipboard masih kosong.', 'info');
        return;
      }
      setTextDraft((prev) => (prev.trim() ? `${prev.replace(/\s+$/, '')}\n\n${clipText}` : clipText));
      onShowToast('Teks ditempel dari clipboard.', 'success');
    } catch {
      onShowToast('Izin baca clipboard dibatasi. Tempel manual ke kolom teks.', 'info');
    }
  };

  const handlePasteUrlFromClipboard = async () => {
    setUrlInlineError(null);
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
      onShowToast('Tempel otomatis tidak tersedia di perangkat ini. Ketuk kolom lalu pilih Tempel.', 'info');
      return;
    }
    try {
      const clipText = (await navigator.clipboard.readText()).trim();
      if (!clipText) {
        onShowToast('Clipboard masih kosong. Salin tautan terlebih dahulu.', 'info');
        return;
      }
      handleUrlDraftChange(clipText);
      setJustPastedUrl(true);
      window.setTimeout(() => setJustPastedUrl(false), 1600);
    } catch {
      onShowToast('Izin baca clipboard dibatasi. Tempel tautan secara manual.', 'info');
    }
  };

  const handleStashTextDraftToSources = () => {
    const clean = textDraft.trim();
    if (!clean) return;
    if (!checkSourceLimit(1)) return;
    const draftSource = createTextSourceFromDraft({
      text: clean,
      title: textTitle,
      goal: textGoal,
    });
    addSource(draftSource);
    setTextDraft('');
    setTextTitle('');
    onShowToast('Draf teks ditambahkan ke Bahan Siap Pindai.', 'success');
  };

  // Live capture states (Audio mic, Desktop webcam Video, Desktop webcam Photo)
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [audioRecordSeconds, setAudioRecordSeconds] = useState(0);
  const audioRecorderRef = useRef<MediaRecorder | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioTimerRef = useRef<number | null>(null);
  const audioDiscardRef = useRef(false);

  const [isCameraVideoOpen, setIsCameraVideoOpen] = useState(false);
  const [isRecordingCameraVideo, setIsRecordingCameraVideo] = useState(false);
  const [videoRecordSeconds, setVideoRecordSeconds] = useState(0);
  const cameraVideoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const cameraVideoStreamRef = useRef<MediaStream | null>(null);
  const cameraVideoRecorderRef = useRef<MediaRecorder | null>(null);
  const cameraVideoChunksRef = useRef<Blob[]>([]);
  const cameraVideoTimerRef = useRef<number | null>(null);
  const cameraVideoDiscardRef = useRef(false);

  const [isCameraPhotoOpen, setIsCameraPhotoOpen] = useState(false);
  const cameraPhotoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const cameraPhotoStreamRef = useRef<MediaStream | null>(null);

  const docInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const videoCameraInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const imageCameraInputRef = useRef<HTMLInputElement>(null);

  const stopAudioCapture = (discard = true) => {
    audioDiscardRef.current = discard;
    if (audioTimerRef.current !== null) {
      window.clearInterval(audioTimerRef.current);
      audioTimerRef.current = null;
    }
    try {
      if (audioRecorderRef.current && audioRecorderRef.current.state !== 'inactive') {
        audioRecorderRef.current.stop();
      }
    } catch {}
    if (discard) {
      audioStreamRef.current?.getTracks().forEach((t) => t.stop());
      audioStreamRef.current = null;
      audioRecorderRef.current = null;
      setIsRecordingAudio(false);
      setAudioRecordSeconds(0);
    }
  };

  const stopVideoCapture = (discard = true) => {
    cameraVideoDiscardRef.current = discard;
    if (cameraVideoTimerRef.current !== null) {
      window.clearInterval(cameraVideoTimerRef.current);
      cameraVideoTimerRef.current = null;
    }
    try {
      if (cameraVideoRecorderRef.current && cameraVideoRecorderRef.current.state !== 'inactive') {
        cameraVideoRecorderRef.current.stop();
      }
    } catch {}
    if (discard) {
      cameraVideoStreamRef.current?.getTracks().forEach((t) => t.stop());
      cameraVideoStreamRef.current = null;
      cameraVideoRecorderRef.current = null;
      setIsRecordingCameraVideo(false);
      setIsCameraVideoOpen(false);
      setVideoRecordSeconds(0);
    }
  };

  const stopPhotoCapture = () => {
    cameraPhotoStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraPhotoStreamRef.current = null;
    setIsCameraPhotoOpen(false);
  };

  useEffect(() => {
    return () => {
      stopAudioCapture(true);
      stopVideoCapture(true);
      stopPhotoCapture();
    };
  }, []);

  useEffect(() => {
    if (isCameraVideoOpen && cameraVideoPreviewRef.current && cameraVideoStreamRef.current) {
      cameraVideoPreviewRef.current.srcObject = cameraVideoStreamRef.current;
    }
  }, [isCameraVideoOpen]);

  useEffect(() => {
    if (isCameraPhotoOpen && cameraPhotoPreviewRef.current && cameraPhotoStreamRef.current) {
      cameraPhotoPreviewRef.current.srcObject = cameraPhotoStreamRef.current;
    }
  }, [isCameraPhotoOpen]);

  const updateSourceById = (id: string, updater: (src: CreatorInputSource) => CreatorInputSource) => {
    onUpdateProject((prev) => ({
      ...prev,
      inputSources: prev.inputSources.map((s) => (s.id === id ? updater(s) : s)),
    }));
  };

  const addSource = (src: CreatorInputSource) => {
    onUpdateProject((prev) => ({
      ...prev,
      inputSources: [...prev.inputSources, src],
    }));
  };

  const removeSource = (id: string) => {
    onUpdateProject((prev) => ({
      ...prev,
      inputSources: prev.inputSources.filter((s) => s.id !== id),
    }));
    if (editingSourceId === id) {
      setEditingSourceId(null);
    }
  };

  const checkSourceLimit = (incomingCount = 1): boolean => {
    if (project.inputSources.length + incomingCount > CREATOR_FILE_LIMITS.maxFilesPerSession) {
      onShowToast(
        `Maksimal ${CREATOR_FILE_LIMITS.maxFilesPerSession} sumber per sesi analisis. Hapus sumber lama terlebih dahulu.`,
        'error'
      );
      return false;
    }
    return true;
  };

  // --- B. URL ---
  const runUrlExtraction = async (
    rawUrl: string,
    refType: CreatorUrlRefType,
    existingId?: string
  ): Promise<CreatorInputSource | null> => {
    const validated = validateCreatorUrl(rawUrl);
    if (!validated.valid || !validated.normalizedUrl) {
      setUrlInlineError(validated.error || 'Format URL tidak valid.');
      return null;
    }
    setUrlInlineError(null);

    const srcId = existingId || createCreatorId('url');
    const pending: CreatorInputSource = {
      id: srcId,
      type: 'url',
      sourceName: validated.normalizedUrl,
      extractedContent: '',
      status: 'processing',
      createdAt: Date.now(),
      metadata: {
        url: validated.normalizedUrl,
        urlRefType: refType,
        retryPayload: {
          rawUrl: validated.normalizedUrl,
          urlRefType: refType,
        },
      },
    };

    if (existingId) {
      updateSourceById(existingId, () => pending);
    } else {
      if (!checkSourceLimit(1)) return null;
      addSource(pending);
      setUrlDraft('');
    }

    setIsReadingUrl(true);
    try {
      const res = await extractCreatorUrlApi({
        url: validated.normalizedUrl,
        urlRefType: refType,
      });

      const resolvedSource: CreatorInputSource = {
        ...pending,
        sourceName: res.sourceName || validated.normalizedUrl!,
        extractedContent: res.extractedContent || '',
        status: res.status,
        errorMessage: res.errorMessage,
        metadata: {
          ...pending.metadata,
          url: validated.normalizedUrl,
          urlRefType: refType,
          urlPlatform: res.platform,
          extractionMethod: res.extractionMethod,
          limitations: res.limitations,
        },
      };

      updateSourceById(srcId, (prev) => ({
        ...prev,
        sourceName: resolvedSource.sourceName,
        extractedContent: resolvedSource.extractedContent,
        status: resolvedSource.status,
        errorMessage: resolvedSource.errorMessage,
        metadata: {
          ...prev.metadata,
          url: validated.normalizedUrl,
          urlRefType: refType,
          urlPlatform: res.platform,
          extractionMethod: res.extractionMethod,
          limitations: res.limitations,
        },
      }));

      if (res.status === 'success') {
        onShowToast('Konten URL berhasil dibaca.', 'success');
      } else if (res.status === 'attention') {
        onShowToast('Hanya metadata URL yang terbaca. Periksa catatan atau lengkapi dengan teks.', 'info');
      } else {
        onShowToast(res.errorMessage || 'URL tidak dapat diakses otomatis.', 'error');
      }
      return resolvedSource;
    } catch (err: any) {
      const failedSource: CreatorInputSource = {
        ...pending,
        status: 'error',
        errorMessage: formatCreatorSourceError(
          err,
          'URL belum berhasil dibaca. Coba salin teks artikelnya ke tab Teks.'
        ),
      };
      updateSourceById(srcId, (prev) => ({
        ...prev,
        status: 'error',
        errorMessage: failedSource.errorMessage,
      }));
      onShowToast('Gagal membaca tautan URL.', 'error');
      return failedSource;
    } finally {
      setIsReadingUrl(false);
    }
  };

  // --- C. DOCUMENT FILES ---
  const processDocumentFile = async (file: File, existingId?: string) => {
    const lowerName = file.name.toLowerCase();
    const ext = lowerName.includes('.') ? `.${lowerName.split('.').pop()}` : '';
    const isSupported = (CREATOR_FILE_LIMITS.supportedDocExtensions as readonly string[]).includes(ext);

    const srcId = existingId || createCreatorId('doc');
    if (!isSupported) {
      const errSrc: CreatorInputSource = {
        id: srcId,
        type: 'file',
        sourceName: file.name,
        extractedContent: '',
        status: 'error',
        errorMessage: `Format "${ext || 'tidak dikenal'}" tidak didukung. Gunakan PDF, DOCX, TXT, PPTX, CSV, XLS, atau XLSX.`,
        createdAt: Date.now(),
        metadata: { fileType: ext || file.type, fileSize: file.size },
      };
      if (existingId) updateSourceById(existingId, () => errSrc);
      else addSource(errSrc);
      return;
    }

    if (file.size > CREATOR_FILE_LIMITS.maxDocumentBytes) {
      const errSrc: CreatorInputSource = {
        id: srcId,
        type: 'file',
        sourceName: file.name,
        extractedContent: '',
        status: 'error',
        errorMessage: `Ukuran file (${formatFileSize(file.size)}) melebihi batas maksimal 15 MB.`,
        createdAt: Date.now(),
        metadata: { fileType: ext, fileSize: file.size },
      };
      if (existingId) updateSourceById(existingId, () => errSrc);
      else addSource(errSrc);
      return;
    }

    const base64Data = await readFileAsBase64(file);
    const pending: CreatorInputSource = {
      id: srcId,
      type: 'file',
      sourceName: file.name,
      extractedContent: '',
      status: 'processing',
      createdAt: Date.now(),
      metadata: {
        fileType: ext,
        fileSize: file.size,
        mimeType: file.type,
        retryPayload: { base64Data, mimeType: file.type, fileName: file.name, fileSize: file.size },
      },
    };
    if (existingId) updateSourceById(existingId, () => pending);
    else addSource(pending);

    try {
      const res = await extractCreatorFileApi({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        base64Data,
        apiKey,
        preferredModel,
      });

      updateSourceById(srcId, (prev) => ({
        ...prev,
        extractedContent: res.extractedContent || '',
        status: res.status,
        errorMessage: res.errorMessage,
        metadata: {
          ...prev.metadata,
          fileType: res.fileType || ext,
          extractionMethod: res.extractionMethod,
          limitations: res.limitations,
        },
      }));
    } catch (err: any) {
      updateSourceById(srcId, (prev) => ({
        ...prev,
        status: 'error',
        errorMessage: formatCreatorSourceError(
          err,
          'File ini belum berhasil dibaca. Coba gunakan format TXT atau salin teksnya langsung ke tab Teks.'
        ),
      }));
    }
  };

  const handleDocumentSelection = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const list = Array.from(files);
    if (!checkSourceLimit(list.length)) return;
    for (const file of list) {
      await processDocumentFile(file);
    }
  };

  // --- D. AUDIO ---
  const processAudioFile = async (file: File) => {
    if (!checkSourceLimit(1)) return;
    if (!hasApiKey) {
      onRequireApiKey();
      onShowToast('Atur API Key Google AI Studio terlebih dahulu untuk mentranskripsi audio.', 'info');
      return;
    }
    const lowerName = file.name.toLowerCase();
    const ext = lowerName.includes('.') ? `.${lowerName.split('.').pop()}` : '';
    const isSupported =
      file.type.startsWith('audio/') ||
      (CREATOR_FILE_LIMITS.supportedAudioExtensions as readonly string[]).includes(ext);

    const srcId = createCreatorId('aud');
    if (!isSupported) {
      addSource({
        id: srcId,
        type: 'audio',
        sourceName: file.name,
        extractedContent: '',
        status: 'error',
        errorMessage: 'Format audio tidak didukung. Gunakan MP3, WAV, M4A, OGG, WEBM, AAC, atau FLAC.',
        createdAt: Date.now(),
        metadata: { fileSize: file.size, fileType: ext },
      });
      return;
    }

    if (file.size > CREATOR_FILE_LIMITS.maxAudioBytes) {
      addSource({
        id: srcId,
        type: 'audio',
        sourceName: file.name,
        extractedContent: '',
        status: 'error',
        errorMessage: `Ukuran audio (${formatFileSize(file.size)}) melebihi batas maksimal 15 MB.`,
        createdAt: Date.now(),
        metadata: { fileSize: file.size, fileType: ext },
      });
      return;
    }

    const base64Data = await readFileAsBase64(file);
    const mimeType = file.type || 'audio/mp3';
    addSource({
      id: srcId,
      type: 'audio',
      sourceName: file.name,
      extractedContent: '',
      status: 'processing',
      createdAt: Date.now(),
      metadata: {
        fileSize: file.size,
        fileType: ext,
        mimeType,
        retryPayload: { base64Data, mimeType, fileName: file.name, fileSize: file.size },
      },
    });

    try {
      const res = await transcribeCreatorAudioApi({
        audioBase64: base64Data,
        mimeType,
        fileName: file.name,
        apiKey,
        preferredModel,
      });

      updateSourceById(srcId, (prev) => ({
        ...prev,
        extractedContent: res.transcript,
        status: 'success',
        metadata: {
          ...prev.metadata,
          transcript: res.transcript,
          extractionMethod: 'Transkripsi Audio Gemini',
          limitations: res.languageNote,
        },
      }));
      onShowToast(`Transkripsi audio "${file.name}" selesai!`, 'success');
    } catch (err: any) {
      updateSourceById(srcId, (prev) => ({
        ...prev,
        status: 'error',
        errorMessage: formatCreatorSourceError(
          err,
          'Audio gagal ditranskripsikan. Pastikan suara bicara jelas dan tidak hanya berisi musik/noise.'
        ),
      }));
      onAiError(err, 'Gagal mentranskripsi audio.');
    }
  };

  // --- E. VIDEO ---
  const processVideoFile = async (file: File) => {
    if (!checkSourceLimit(1)) return;
    if (!hasApiKey) {
      onRequireApiKey();
      onShowToast('Atur API Key Google AI Studio terlebih dahulu untuk menganalisis video.', 'info');
      return;
    }

    const lowerName = file.name.toLowerCase();
    const ext = lowerName.includes('.') ? `.${lowerName.split('.').pop()}` : '';
    const isSupported =
      file.type.startsWith('video/') ||
      (CREATOR_FILE_LIMITS.supportedVideoExtensions as readonly string[]).includes(ext);

    const srcId = createCreatorId('vid');
    if (!isSupported) {
      addSource({
        id: srcId,
        type: 'video',
        sourceName: file.name,
        extractedContent: '',
        status: 'error',
        errorMessage: 'Format video tidak didukung. Gunakan MP4, WEBM, MOV, atau M4V.',
        createdAt: Date.now(),
        metadata: { fileSize: file.size, fileType: ext },
      });
      return;
    }

    if (file.size > CREATOR_FILE_LIMITS.maxVideoBytes) {
      addSource({
        id: srcId,
        type: 'video',
        sourceName: file.name,
        extractedContent: '',
        status: 'error',
        errorMessage: `Ukuran video (${formatFileSize(file.size)}) melebihi batas maksimal 25 MB.`,
        createdAt: Date.now(),
        metadata: { fileSize: file.size, fileType: ext },
      });
      return;
    }

    addSource({
      id: srcId,
      type: 'video',
      sourceName: file.name,
      extractedContent: '',
      status: 'processing',
      createdAt: Date.now(),
      metadata: {
        fileSize: file.size,
        fileType: ext,
        videoGoal,
      },
    });

    try {
      const payload = await extractVideoMetadataAndFrames(file, 6);
      updateSourceById(srcId, (prev) => ({
        ...prev,
        metadata: {
          ...prev.metadata,
          durationSeconds: payload.durationSeconds,
          videoDimensions: payload.dimensions,
          retryPayload: {
            fileName: file.name,
            fileSize: file.size,
            videoGoal,
            durationSeconds: payload.durationSeconds,
            frames: payload.frames,
            base64Data: payload.videoBase64,
            mimeType: payload.videoMimeType,
          },
        },
      }));

      const res = await analyzeCreatorVideoApi({
        fileName: file.name,
        durationSeconds: payload.durationSeconds,
        dimensions: payload.dimensions,
        videoGoal,
        frames: payload.frames,
        videoBase64: payload.videoBase64,
        videoMimeType: payload.videoMimeType,
        apiKey,
        preferredModel,
      });

      const hasLimitations = Boolean(res.limitations && (!res.analyzedAudio || !res.analyzedVisual));
      updateSourceById(srcId, (prev) => ({
        ...prev,
        extractedContent: res.extractedContent,
        status: hasLimitations ? 'attention' : 'success',
        metadata: {
          ...prev.metadata,
          analyzedVisual: res.analyzedVisual,
          analyzedAudio: res.analyzedAudio,
          transcript: res.transcript,
          visualSummary: res.visualSummary,
          limitations: res.limitations,
          extractionMethod: res.analyzedAudio ? 'Visual + Audio Video' : 'Sampel Frame Visual',
        },
      }));
      onShowToast(`Analisis video "${file.name}" selesai!`, 'success');
    } catch (err: any) {
      updateSourceById(srcId, (prev) => ({
        ...prev,
        status: 'error',
        errorMessage: formatCreatorSourceError(
          err,
          'Video gagal diproses. Coba kompres video atau unggah audio/transkripnya.'
        ),
      }));
      onAiError(err, 'Gagal menganalisis video.');
    }
  };

  // --- F. IMAGE ---
  const processImageFile = async (file: File) => {
    if (!checkSourceLimit(1)) return;
    if (!hasApiKey) {
      onRequireApiKey();
      onShowToast('Atur API Key Google AI Studio terlebih dahulu untuk menganalisis gambar.', 'info');
      return;
    }

    if (file.size > CREATOR_FILE_LIMITS.maxImageBytes) {
      addSource({
        id: createCreatorId('img'),
        type: 'image',
        sourceName: file.name,
        extractedContent: '',
        status: 'error',
        errorMessage: `Ukuran gambar (${formatFileSize(file.size)}) melebihi batas maksimal 10 MB.`,
        createdAt: Date.now(),
        metadata: { fileSize: file.size },
      });
      return;
    }

    const srcId = createCreatorId('img');
    addSource({
      id: srcId,
      type: 'image',
      sourceName: file.name,
      extractedContent: '',
      status: 'processing',
      createdAt: Date.now(),
      metadata: { fileSize: file.size },
    });

    try {
      const optimized = await optimizeImageForAi(file);
      updateSourceById(srcId, (prev) => ({
        ...prev,
        metadata: {
          ...prev.metadata,
          mimeType: optimized.mimeType,
          previewUrl: optimized.previewUrl,
          retryPayload: {
            base64Data: optimized.base64Data,
            mimeType: optimized.mimeType,
            fileName: file.name,
            fileSize: optimized.size,
          },
        },
      }));

      const res = await analyzeCreatorImageApi({
        base64Data: optimized.base64Data,
        mimeType: optimized.mimeType,
        fileName: file.name,
        apiKey,
        preferredModel,
      });

      updateSourceById(srcId, (prev) => ({
        ...prev,
        extractedContent: res.extractedContent,
        status: 'success',
        metadata: {
          ...prev.metadata,
          extractionMethod: 'Vision & OCR Gemini',
        },
      }));
      onShowToast(`Gambar "${file.name}" berhasil dianalisis!`, 'success');
    } catch (err: any) {
      updateSourceById(srcId, (prev) => ({
        ...prev,
        status: 'error',
        errorMessage: formatCreatorSourceError(
          err,
          'Gambar gagal dianalisis. Coba unggah ulang dalam format JPG/PNG.'
        ),
      }));
      onAiError(err, 'Gagal menganalisis gambar.');
    }
  };

  // --- RETRY FAILED SOURCE ---
  const handleRetrySource = async (src: CreatorInputSource) => {
    const payload = src.metadata?.retryPayload;
    if (src.type === 'url' && (payload?.rawUrl || src.metadata?.url)) {
      await runUrlExtraction(
        payload?.rawUrl || src.metadata?.url || '',
        payload?.urlRefType || src.metadata?.urlRefType || 'Artikel atau blog',
        src.id
      );
      return;
    }
    if (src.type === 'file' && payload?.base64Data) {
      updateSourceById(src.id, (prev) => ({ ...prev, status: 'processing', errorMessage: undefined }));
      try {
        const res = await extractCreatorFileApi({
          fileName: payload.fileName || src.sourceName,
          mimeType: payload.mimeType || 'application/octet-stream',
          base64Data: payload.base64Data,
          apiKey,
          preferredModel,
        });
        updateSourceById(src.id, (prev) => ({
          ...prev,
          extractedContent: res.extractedContent || '',
          status: res.status,
          errorMessage: res.errorMessage,
          metadata: {
            ...prev.metadata,
            extractionMethod: res.extractionMethod,
            limitations: res.limitations,
          },
        }));
      } catch (err: any) {
        updateSourceById(src.id, (prev) => ({
          ...prev,
          status: 'error',
          errorMessage: formatCreatorSourceError(err, 'Ekstraksi ulang gagal.'),
        }));
      }
      return;
    }
    if (src.type === 'audio' && payload?.base64Data) {
      updateSourceById(src.id, (prev) => ({ ...prev, status: 'processing', errorMessage: undefined }));
      try {
        const res = await transcribeCreatorAudioApi({
          audioBase64: payload.base64Data,
          mimeType: payload.mimeType || 'audio/mp3',
          fileName: payload.fileName || src.sourceName,
          apiKey,
          preferredModel,
        });
        updateSourceById(src.id, (prev) => ({
          ...prev,
          extractedContent: res.transcript,
          status: 'success',
          metadata: { ...prev.metadata, transcript: res.transcript },
        }));
      } catch (err: any) {
        updateSourceById(src.id, (prev) => ({
          ...prev,
          status: 'error',
          errorMessage: formatCreatorSourceError(err, 'Transkripsi ulang gagal.'),
        }));
        onAiError(err, 'Gagal mengulang transkripsi audio.');
      }
      return;
    }
    if (src.type === 'image' && payload?.base64Data) {
      updateSourceById(src.id, (prev) => ({ ...prev, status: 'processing', errorMessage: undefined }));
      try {
        const res = await analyzeCreatorImageApi({
          base64Data: payload.base64Data,
          mimeType: payload.mimeType || 'image/jpeg',
          fileName: payload.fileName || src.sourceName,
          apiKey,
          preferredModel,
        });
        updateSourceById(src.id, (prev) => ({
          ...prev,
          extractedContent: res.extractedContent,
          status: 'success',
        }));
      } catch (err: any) {
        updateSourceById(src.id, (prev) => ({
          ...prev,
          status: 'error',
          errorMessage: formatCreatorSourceError(err, 'Analisis ulang gambar gagal.'),
        }));
        onAiError(err, 'Gagal menganalisis ulang gambar.');
      }
      return;
    }
    if (src.type === 'video' && payload && (payload.frames?.length || payload.base64Data)) {
      updateSourceById(src.id, (prev) => ({ ...prev, status: 'processing', errorMessage: undefined }));
      try {
        const res = await analyzeCreatorVideoApi({
          fileName: payload.fileName || src.sourceName,
          durationSeconds: payload.durationSeconds,
          videoGoal: payload.videoGoal || 'Analisis isi video',
          frames: payload.frames,
          videoBase64: payload.base64Data,
          videoMimeType: payload.mimeType,
          apiKey,
          preferredModel,
        });
        updateSourceById(src.id, (prev) => ({
          ...prev,
          extractedContent: res.extractedContent,
          status: res.limitations ? 'attention' : 'success',
          metadata: {
            ...prev.metadata,
            analyzedVisual: res.analyzedVisual,
            analyzedAudio: res.analyzedAudio,
            transcript: res.transcript,
            visualSummary: res.visualSummary,
            limitations: res.limitations,
          },
        }));
      } catch (err: any) {
        updateSourceById(src.id, (prev) => ({
          ...prev,
          status: 'error',
          errorMessage: formatCreatorSourceError(err, 'Analisis ulang video gagal.'),
        }));
        onAiError(err, 'Gagal menganalisis ulang video.');
      }
      return;
    }

    onShowToast('Silakan unggah ulang file sumber ini karena data mentah tidak tersimpan setelah muat ulang.', 'info');
  };

  // --- LIVE DEVICE RECORDING / CAMERA CAPTURE HANDLERS ---
  const isNativeOrMobile = () =>
    isMobileApp() ||
    (typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent));

  const handleStartAudioRecording = async () => {
    if (isRecordingAudio) return;
    if (!hasApiKey) {
      onRequireApiKey();
      onShowToast('Atur API Key terlebih dahulu untuk mentranskripsi audio.', 'info');
      return;
    }
    try {
      if (hasAndroidMicBridge()) {
        const status = await getMicrophonePermissionStatus();
        if (status !== 'granted') {
          const perm = await requestAndroidMicrophonePermission();
          if (!perm.granted) {
            if (perm.status === 'permanently_denied') {
              onShowToast('Izin mikrofon diblokir. Aktifkan di Pengaturan aplikasi.', 'error');
              openAndroidMicrophoneSettings();
            } else {
              onShowToast('Izin mikrofon diperlukan untuk merekam suara.', 'error');
            }
            return;
          }
        }
      }

      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        onShowToast('Perekam mikrofon langsung tidak didukung di perangkat ini. Gunakan Pilih dari Galeri.', 'info');
        audioInputRef.current?.click();
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      audioStreamRef.current = stream;
      audioRecorderRef.current = recorder;
      audioChunksRef.current = [];
      audioDiscardRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        audioStreamRef.current = null;
        audioRecorderRef.current = null;
        if (audioTimerRef.current !== null) {
          window.clearInterval(audioTimerRef.current);
          audioTimerRef.current = null;
        }
        setIsRecordingAudio(false);
        setAudioRecordSeconds(0);

        if (audioDiscardRef.current) {
          audioChunksRef.current = [];
          return;
        }

        const mime = recorder.mimeType || 'audio/webm';
        const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(audioChunksRef.current, { type: mime });
        audioChunksRef.current = [];
        if (blob.size > 0) {
          const recordedFile = new File([blob], `rekaman-suara-${Date.now()}.${ext}`, { type: mime });
          void processAudioFile(recordedFile);
        }
      };

      recorder.start(250);
      setIsRecordingAudio(true);
      setAudioRecordSeconds(0);
      audioTimerRef.current = window.setInterval(() => {
        setAudioRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      onShowToast('Gagal mengakses mikrofon. Periksa izin mikrofon perangkat Anda.', 'error');
    }
  };

  const handleTriggerVideoCamera = async () => {
    if (!hasApiKey) {
      onRequireApiKey();
      onShowToast('Atur API Key terlebih dahulu untuk menganalisis video.', 'info');
      return;
    }

    if (isNativeOrMobile()) {
      if (hasAndroidCameraBridge()) {
        const camOk = await requestAndroidCameraPermission();
        if (!camOk) {
          onShowToast('Izin kamera diperlukan untuk merekam video.', 'error');
          return;
        }
      }
      if (hasAndroidMicBridge()) {
        await requestAndroidMicrophonePermission();
      }
      videoCameraInputRef.current?.click();
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      videoCameraInputRef.current?.click();
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: true,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
      }
      cameraVideoStreamRef.current = stream;
      setIsCameraVideoOpen(true);
      setIsRecordingCameraVideo(false);
      setVideoRecordSeconds(0);
    } catch {
      onShowToast('Kamera tidak tersedia atau izin ditolak. Gunakan Pilih dari Galeri.', 'error');
    }
  };

  const handleStartWebcamVideoRecording = () => {
    const stream = cameraVideoStreamRef.current;
    if (!stream || isRecordingCameraVideo) return;
    try {
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
        ? 'video/webm;codecs=vp8,opus'
        : MediaRecorder.isTypeSupported('video/mp4')
        ? 'video/mp4'
        : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      cameraVideoRecorderRef.current = recorder;
      cameraVideoChunksRef.current = [];
      cameraVideoDiscardRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          cameraVideoChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        cameraVideoStreamRef.current = null;
        cameraVideoRecorderRef.current = null;
        if (cameraVideoTimerRef.current !== null) {
          window.clearInterval(cameraVideoTimerRef.current);
          cameraVideoTimerRef.current = null;
        }
        setIsRecordingCameraVideo(false);
        setIsCameraVideoOpen(false);
        setVideoRecordSeconds(0);

        if (cameraVideoDiscardRef.current) {
          cameraVideoChunksRef.current = [];
          return;
        }

        const outMime = recorder.mimeType || 'video/webm';
        const ext = outMime.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(cameraVideoChunksRef.current, { type: outMime });
        cameraVideoChunksRef.current = [];
        if (blob.size > 0) {
          const recordedFile = new File([blob], `rekam-kamera-${Date.now()}.${ext}`, { type: outMime });
          void processVideoFile(recordedFile);
        }
      };

      recorder.start(250);
      setIsRecordingCameraVideo(true);
      setVideoRecordSeconds(0);
      cameraVideoTimerRef.current = window.setInterval(() => {
        setVideoRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      onShowToast('Gagal memulai perekaman kamera.', 'error');
      stopVideoCapture(true);
    }
  };

  const handleTriggerImageCamera = async () => {
    if (!hasApiKey) {
      onRequireApiKey();
      onShowToast('Atur API Key terlebih dahulu untuk menganalisis gambar.', 'info');
      return;
    }

    if (isNativeOrMobile()) {
      if (hasAndroidCameraBridge()) {
        const camOk = await requestAndroidCameraPermission();
        if (!camOk) {
          onShowToast('Izin kamera diperlukan untuk mengambil foto.', 'error');
          return;
        }
      }
      imageCameraInputRef.current?.click();
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      imageCameraInputRef.current?.click();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      cameraPhotoStreamRef.current = stream;
      setIsCameraPhotoOpen(true);
    } catch {
      onShowToast('Kamera tidak tersedia atau izin ditolak. Gunakan Pilih dari Galeri.', 'error');
    }
  };

  const handleCapturePhotoSnapshot = () => {
    const videoEl = cameraPhotoPreviewRef.current;
    if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoEl.videoWidth;
    canvas.height = videoEl.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        stopPhotoCapture();
        if (blob && blob.size > 0) {
          const photoFile = new File([blob], `kamera-${Date.now()}.jpg`, { type: 'image/jpeg' });
          void processImageFile(photoFile);
        }
      },
      'image/jpeg',
      0.9
    );
  };

  // Trigger analyze (auto-saves unsaved text or URL draft into Daftar Bahan before analyzing)
  const handleTriggerAnalyze = async () => {
    let workingSources = [...project.inputSources];
    const cleanDraft = textDraft.trim();
    if (cleanDraft) {
      if (workingSources.length >= CREATOR_FILE_LIMITS.maxFilesPerSession) {
        onShowToast('Maksimal 10 sumber per sesi. Hapus 1 sumber sebelum menambah teks baru.', 'error');
        return;
      }
      const draftSource = createTextSourceFromDraft({
        text: cleanDraft,
        title: textTitle,
        goal: textGoal,
      });
      workingSources = [...workingSources, draftSource];
      onUpdateProject((prev) => ({
        ...prev,
        inputSources: [...prev.inputSources, draftSource],
      }));
      setTextDraft('');
      setTextTitle('');
    }

    const cleanUrl = urlDraft.trim();
    if (activeTab === 'url' && cleanUrl && validateCreatorUrl(cleanUrl).valid) {
      if (workingSources.length >= CREATOR_FILE_LIMITS.maxFilesPerSession) {
        onShowToast('Maksimal 10 sumber per sesi. Hapus 1 sumber sebelum menambah URL baru.', 'error');
        return;
      }
      const extractedUrlSource = await runUrlExtraction(cleanUrl, urlRefType);
      if (extractedUrlSource) {
        workingSources = [
          ...workingSources.filter((s) => s.id !== extractedUrlSource.id),
          extractedUrlSource,
        ];
      }
    }

    onAnalyzeAll(workingSources);
  };

  const validSources = project.inputSources.filter(isValidAnalyzeableSource);
  const failedSources = project.inputSources.filter((s) => s.status === 'error');
  const processingSources = project.inputSources.filter((s) => s.status === 'processing');
  const sortedInputSources = sortCreatorSourcesNewestFirst(project.inputSources);
  const sourceCountsByType = countCreatorSourcesByType(project.inputSources);
  const incompleteProjects = getIncompleteCreatorProjects(savedProjects);

  const isUrlDraftValid = Boolean(urlDraft.trim()) && validateCreatorUrl(urlDraft).valid;
  const detectedUrlInfo = urlDraft.trim() ? detectCreatorUrlInfo(urlDraft) : null;
  const scanReadiness = getCreatorScanReadiness({
    activeTab,
    sources: project.inputSources,
    textDraft,
    urlDraft,
    isUrlDraftValid,
    isReadingUrl,
  });
  const canProceedToBrief = scanReadiness.canScan;

  const analyzeTriggerRef = useRef(handleTriggerAnalyze);
  analyzeTriggerRef.current = handleTriggerAnalyze;

  useEffect(() => {
    onAnalysisReadyChange?.(canProceedToBrief, () => {
      void analyzeTriggerRef.current();
    });
  }, [canProceedToBrief, onAnalysisReadyChange]);

  const textWordCount = countWords(textDraft);
  const textCharCount = textDraft.trim().length;

  const tabs: Array<{
    id: CreatorInputType;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'text', label: 'Teks', Icon: FileText },
    { id: 'url', label: 'Link URL', Icon: Link2 },
    { id: 'file', label: 'Dokumen', Icon: Upload },
    { id: 'audio', label: 'Audio', Icon: Mic },
    { id: 'video', label: 'Video', Icon: Video },
    { id: 'image', label: 'Gambar', Icon: ImageIcon },
  ];

  const handleSaveEditedSource = (src: CreatorInputSource) => {
    const nextTitle = editingTitleDraft.trim() || src.sourceName;
    updateSourceById(src.id, (prev) => ({
      ...prev,
      sourceName: nextTitle,
      extractedContent: editingContentDraft,
      status: editingContentDraft.trim()
        ? prev.status === 'error'
          ? 'success'
          : prev.status
        : 'error',
    }));
    setEditingSourceId(null);
    onShowToast('Bahan berhasil diperbarui.', 'success');
  };

  const isProjectConfirmed =
    project.projectConfirmed ??
    (project.inputSources.length > 0 ||
      project.currentStep > 1 ||
      Boolean(project.analysisResult));

  const activePlatformTarget =
    project.platformTarget ||
    mapCreatorPlatformToPlatformTarget(project.scriptSettings?.foundation?.platform);

  if (!isProjectConfirmed) {
    return (
      <PageOneProjectGateCard
        mode="creator"
        initialName={project.projectName === 'Proyek Konten Baru' ? '' : project.projectName}
        initialPlatform={activePlatformTarget}
        onConfirmProject={(name, platform) => {
          onUpdateProject((prev) => ({
            ...prev,
            projectName: name,
            platformTarget: platform,
            projectConfirmed: true,
            brief: {
              ...prev.brief,
              topicAndCore: {
                ...prev.brief.topicAndCore,
                workingTitle: prev.brief.topicAndCore.workingTitle || name,
              },
            },
            scriptSettings: {
              ...prev.scriptSettings,
              foundation: {
                ...prev.scriptSettings.foundation,
                platform: mapPlatformTargetToCreatorPlatform(platform),
              },
            },
          }));
        }}
        existingProjects={incompleteProjects.map((p) => ({
          id: p.projectId,
          title: p.projectName,
          subtitle: `Tahap ${p.currentStep}/4 · ${p.inputSources.length} bahan`,
          onSelect: () => onOpenProject(p.projectId),
        }))}
        onOpenProjectHub={onOpenProjectHub}
        historyCount={creatorHistory.length}
      />
    );
  }

  return (
    <div className="flex-1 flex flex-col gap-3.5">
      <PageOneActiveProjectBar
        mode="creator"
        projectName={project.projectName}
        platform={activePlatformTarget}
        onChangeProject={() =>
          onUpdateProject((prev) => ({
            ...prev,
            projectConfirmed: false,
          }))
        }
      />
      <div className="space-y-3.5 sm:space-y-4">
        {processingSources.length > 0 && (
          <div className="flex justify-end">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 dark:text-violet-300 tabular-nums">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Memproses ({processingSources.length})</span>
            </span>
          </div>
        )}

      {/* Responsive Workspace Grid: Left Input Canvas + Right Live Readable Sources Panel */}
      {/* Page 5-Style Segmented Source Switcher */}
      <div
        role="tablist"
        aria-label="Pilih jenis sumber konten"
        className="grid grid-cols-3 md:grid-cols-6 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900/80 border border-slate-200/80 dark:border-zinc-800 select-none w-full"
      >
        {tabs.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          const count = sourceCountsByType[id];
          return (
            <button
              key={id}
              role="tab"
              aria-selected={active}
              type="button"
              data-testid={`creator-input-tab-${id}`}
              onClick={() => setActiveTab(id)}
              className={`interactive-btn min-h-[38px] px-1.5 sm:px-3 py-1.5 rounded-lg inline-flex items-center justify-center gap-1.5 min-w-0 cursor-pointer transition-all whitespace-nowrap text-[11px] sm:text-xs font-bold ${
                active
                  ? 'bg-white dark:bg-[#141A29] text-[#0F1E45] dark:text-white shadow-xs ring-1 ring-violet-300/80 dark:ring-violet-700/80'
                  : 'text-slate-700 dark:text-zinc-200 hover:bg-white/70 dark:hover:bg-zinc-800/70'
              }`}
            >
              <Icon
                className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
                  active ? 'text-violet-600 dark:text-violet-400' : 'text-slate-500 dark:text-zinc-400'
                }`}
              />
              <span className="leading-none tracking-tight truncate">
                {label}
              </span>
              {count > 0 && (
                <span className="text-[10.5px] font-bold text-violet-600 dark:text-violet-300 tabular-nums leading-none">
                  ({count})
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Main Input Collector Card */}
        <div
          ref={topInputCardRef}
          className={`lg:col-span-7 ${GLOBAL_THEME_SURFACES.card} p-4 sm:p-6 space-y-4`}
        >

          {/* TAB A: TEKS (Writing Area First, Config Below) */}
          {activeTab === 'text' && (
            <div className="space-y-3.5 animate-in fade-in duration-150">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="creator-text-input-area"
                    className="text-xs font-bold text-[#0F1E45] dark:text-white"
                  >
                    Ide, Topik, atau Draf Konten
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="creator-paste-text-btn"
                      onClick={() => void handlePasteTextFromClipboard()}
                      className={`interactive-btn h-7 px-2 rounded-lg text-[11px] font-semibold ${GLOBAL_THEME_SURFACES.mutedBtn} inline-flex items-center gap-1 cursor-pointer`}
                    >
                      <ClipboardPaste className="w-3 h-3" />
                      <span>Tempel</span>
                    </button>
                    {textCharCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setTextDraft('')}
                        className="text-[11px] font-semibold text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                      >
                        Bersihkan
                      </button>
                    )}
                  </div>
                </div>

                <AutoResizeTextarea
                  id="creator-text-input-area"
                  data-testid="creator-text-input"
                  minHeight={116}
                  value={textDraft}
                  onChange={(e) => setTextDraft(e.target.value)}
                  placeholder="Tulis topik bahasan, poin penting, atau tempel draf naskah lama Anda di sini..."
                  className="w-full p-3.5 rounded-xl text-[13px] sm:text-sm bg-white dark:bg-zinc-900/90 border border-slate-200/95 dark:border-zinc-700 text-[#0F1E45] dark:text-white placeholder:text-slate-400 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/15 focus:outline-none leading-relaxed transition-colors"
                />

                {textCharCount > 0 && (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums">
                    <span>
                      {textWordCount.toLocaleString('id-ID')} kata · {textCharCount.toLocaleString('id-ID')} karakter
                    </span>
                    <button
                      type="button"
                      data-testid="creator-add-text-source-btn"
                      onClick={handleStashTextDraftToSources}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 dark:text-violet-300 hover:underline cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah ke Bahan</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Clean 2-Col Goal & Optional Label Row Below Writing Area */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <ColorfulSelectMenu
                  label="Tujuan"
                  accentMode="creator"
                  testId="creator-select-text-goal"
                  columns={1}
                  value={textGoal}
                  options={TEXT_GOALS.map((g) => ({ value: g, label: g }))}
                  onChange={(val) => setTextGoal(val)}
                />

                <div>
                  <label
                    htmlFor="creator-text-label-input"
                    className="block text-[11px] sm:text-xs font-bold text-[#0F1E45] dark:text-zinc-200 mb-1 leading-snug"
                  >
                    Label (Opsional)
                  </label>
                  <input
                    id="creator-text-label-input"
                    type="text"
                    value={textTitle}
                    onChange={(e) => setTextTitle(e.target.value)}
                    placeholder="Contoh: Ide Konten Pagi..."
                    className="w-full min-h-9.5 px-3 rounded-xl text-xs bg-white dark:bg-zinc-900/90 border border-slate-200/90 dark:border-zinc-800 text-[#0F1E45] dark:text-white placeholder:text-slate-400 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/15 focus:outline-none transition-colors"
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB B: LINK URL (1-Tap Paste + Auto Platform Detection + Unambiguous Add/Scan) */}
          {activeTab === 'url' && (
            <div className="space-y-3 animate-in fade-in duration-150">
              <div className="space-y-2">
                <label
                  htmlFor="creator-url-input-field"
                  className="block text-xs font-bold text-[#0F1E45] dark:text-white"
                >
                  Tautan Artikel atau Video
                </label>

                <div className="relative flex items-center">
                  <input
                    id="creator-url-input-field"
                    type="url"
                    data-testid="creator-url-input"
                    value={urlDraft}
                    onChange={(e) => handleUrlDraftChange(e.target.value)}
                    placeholder="https://contoh.com/artikel atau link YouTube..."
                    className={`w-full h-11 pl-3.5 rounded-xl text-xs sm:text-sm bg-white dark:bg-zinc-900 border border-slate-200/95 dark:border-zinc-700 text-[#0F1E45] dark:text-white focus:border-violet-500 focus:ring-2 focus:ring-violet-500/15 focus:outline-none placeholder:text-slate-400 transition-colors ${
                      urlDraft.trim() ? 'pr-11' : 'pr-24'
                    }`}
                  />

                  {urlDraft.trim() ? (
                    <button
                      type="button"
                      onClick={() => handleUrlDraftChange('')}
                      aria-label="Hapus URL"
                      title="Hapus URL"
                      className="interactive-btn absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="creator-paste-url-btn"
                      onClick={() => void handlePasteUrlFromClipboard()}
                      className={`interactive-btn absolute right-2 top-1/2 -translate-y-1/2 h-8 px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.mutedBtn} text-violet-700 dark:text-violet-300 text-xs font-bold inline-flex items-center gap-1 cursor-pointer`}
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      <span>Tempel</span>
                    </button>
                  )}
                </div>

                {detectedUrlInfo && !urlInlineError && (
                  <p
                    className={`text-xs font-semibold flex items-center gap-1.5 ${
                      detectedUrlInfo.isRecognized
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-zinc-400'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {justPastedUrl ? 'Tautan ditempel · ' : ''}
                      {detectedUrlInfo.label}
                    </span>
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-7">
                  <ColorfulSelectMenu
                    label="Jenis Referensi"
                    accentMode="creator"
                    testId="creator-select-url-type"
                    value={urlRefType}
                    options={URL_REF_TYPES.map((t) => ({ value: t, label: t }))}
                    onChange={(val) => {
                      setUrlRefType(val);
                      setUrlTypeManuallyPicked(true);
                    }}
                  />
                </div>

                <div className="sm:col-span-5">
                  <button
                    type="button"
                    data-testid="creator-fetch-url-btn"
                    disabled={isReadingUrl || !urlDraft.trim()}
                    onClick={() => void runUrlExtraction(urlDraft, urlRefType)}
                    className={`interactive-btn w-full min-h-9.5 px-3.5 rounded-xl text-xs font-semibold ${GLOBAL_THEME_SURFACES.secondaryBtn} inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`}
                  >
                    {isReadingUrl ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-600" />
                    ) : (
                      <Plus className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                    )}
                    <span>{isReadingUrl ? 'Membaca URL...' : 'Tambah ke Bahan'}</span>
                  </button>
                </div>
              </div>

              {urlInlineError && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{urlInlineError}</span>
                </div>
              )}
            </div>
          )}

          {/* TAB C: DOKUMEN */}
          {activeTab === 'file' && (
            <div className="space-y-3 animate-in fade-in duration-150">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingDoc(true);
                }}
                onDragLeave={() => setIsDraggingDoc(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingDoc(false);
                  void handleDocumentSelection(e.dataTransfer.files);
                }}
                onClick={() => docInputRef.current?.click()}
                className={`border border-dashed rounded-xl px-4 py-6 sm:py-7 text-center cursor-pointer transition-all space-y-2.5 ${
                  isDraggingDoc
                    ? 'border-violet-500 bg-violet-50/70 dark:bg-violet-950/30 ring-2 ring-violet-500/20'
                    : 'border-slate-300 dark:border-zinc-700 hover:border-violet-400 bg-slate-50/60 dark:bg-zinc-900/40 hover:bg-violet-50/30 dark:hover:bg-violet-950/20'
                }`}
              >
                <div className="w-11 h-11 rounded-xl bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-violet-600 dark:text-violet-400 flex items-center justify-center mx-auto">
                  <Upload className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white">
                    {isDraggingDoc ? 'Lepaskan dokumen di sini' : 'Pilih atau seret file dokumen'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
                    PDF · DOCX · PPTX · TXT · CSV · XLSX (maks. 15 MB)
                  </p>
                </div>
                <input
                  ref={docInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.docx,.txt,.ppt,.pptx,.csv,.xls,.xlsx"
                  className="hidden"
                  onChange={(e) => {
                    void handleDocumentSelection(e.target.files);
                    e.target.value = '';
                  }}
                />
                <div onClick={(e) => e.stopPropagation()} className="pt-1">
                  <button
                    type="button"
                    data-testid="creator-upload-doc-btn"
                    onClick={() => docInputRef.current?.click()}
                    className={`interactive-btn inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg text-xs font-semibold ${GLOBAL_THEME_SURFACES.secondaryBtn} cursor-pointer`}
                  >
                    <Upload className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                    <span>Pilih Dokumen</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB D: AUDIO */}
          {activeTab === 'audio' && (
            <div className="space-y-3 animate-in fade-in duration-150">
              <div className="border border-dashed border-slate-300 dark:border-zinc-700 rounded-xl px-4 py-6 sm:py-7 text-center bg-slate-50/60 dark:bg-zinc-900/40 space-y-3">
                <div className="w-11 h-11 rounded-xl bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-violet-600 dark:text-violet-400 flex items-center justify-center mx-auto">
                  <Mic className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white">
                    Rekam suara atau unggah file audio
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
                    MP3 · WAV · M4A · OGG · WEBM · AAC
                  </p>
                </div>

                <input
                  ref={audioInputRef}
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm,.aac,.flac"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void processAudioFile(file);
                    e.target.value = '';
                  }}
                />

                {isRecordingAudio ? (
                  <div className="space-y-3 pt-1">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-bold tabular-nums">
                      <span className="w-2 h-2 rounded-full bg-rose-600 animate-ping" />
                      <span>Merekam {String(Math.floor(audioRecordSeconds / 60)).padStart(2, '0')}:{String(audioRecordSeconds % 60).padStart(2, '0')}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 max-w-sm mx-auto">
                      <button
                        type="button"
                        data-testid="creator-stop-audio-record-btn"
                        onClick={() => stopAudioCapture(false)}
                        className="interactive-btn h-10 px-3 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>Selesai</span>
                      </button>
                      <button
                        type="button"
                        data-testid="creator-cancel-audio-record-btn"
                        onClick={() => stopAudioCapture(true)}
                        className="interactive-btn h-10 px-3 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-rose-600 dark:text-rose-400 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Batal</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      data-testid="creator-record-audio-btn"
                      onClick={() => void handleStartAudioRecording()}
                      className={`interactive-btn h-9 px-3.5 rounded-lg text-xs font-semibold ${GLOBAL_THEME_SURFACES.secondaryBtn} inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer`}
                    >
                      <Mic className="w-3.5 h-3.5 shrink-0 text-violet-600 dark:text-violet-400" />
                      <span>Rekam Mikrofon</span>
                    </button>
                    <button
                      type="button"
                      data-testid="creator-upload-audio-btn"
                      onClick={() => audioInputRef.current?.click()}
                      className={`interactive-btn h-9 px-3.5 rounded-lg text-xs font-semibold ${GLOBAL_THEME_SURFACES.secondaryBtn} inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer`}
                    >
                      <Folder className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-zinc-400" />
                      <span>Pilih Galeri</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB E: VIDEO (Consistent Upload Zone First, Tujuan Video Below) */}
          {activeTab === 'video' && (
            <div className="space-y-3 animate-in fade-in duration-150">
              <div className="border border-dashed border-slate-300 dark:border-zinc-700 rounded-xl px-4 py-6 sm:py-7 text-center bg-slate-50/60 dark:bg-zinc-900/40 space-y-3">
                <div className="w-11 h-11 rounded-xl bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-violet-600 dark:text-violet-400 flex items-center justify-center mx-auto">
                  <Video className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white">
                    Rekam kamera atau unggah video
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
                    MP4 · WEBM · MOV · M4V (maks. 25 MB)
                  </p>
                </div>

                <input
                  ref={videoCameraInputRef}
                  type="file"
                  accept="video/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void processVideoFile(file);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/*,.mp4,.webm,.mov,.m4v"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void processVideoFile(file);
                    e.target.value = '';
                  }}
                />

                {isCameraVideoOpen ? (
                  <div className="space-y-2.5 text-left">
                    <div className="relative rounded-xl overflow-hidden bg-black aspect-video max-h-56 mx-auto">
                      <video
                        ref={cameraVideoPreviewRef}
                        autoPlay
                        muted
                        playsInline
                        className="w-full h-full object-cover"
                      />
                      {isRecordingCameraVideo && (
                        <div className="absolute top-2 left-2 px-2.5 py-0.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold tabular-nums">
                          REC {String(Math.floor(videoRecordSeconds / 60)).padStart(2, '0')}:{String(videoRecordSeconds % 60).padStart(2, '0')}
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 max-w-sm mx-auto">
                      {!isRecordingCameraVideo ? (
                        <button
                          type="button"
                          onClick={handleStartWebcamVideoRecording}
                          className="interactive-btn h-10 px-3 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Video className="w-3.5 h-3.5" />
                          <span>Mulai Rekam</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => stopVideoCapture(false)}
                          className="interactive-btn h-10 px-3 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Square className="w-3.5 h-3.5 fill-current" />
                          <span>Selesai</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => stopVideoCapture(true)}
                        className="interactive-btn h-10 px-3 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-rose-600 dark:text-rose-400 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Batal</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      data-testid="creator-camera-video-btn"
                      onClick={() => void handleTriggerVideoCamera()}
                      className={`interactive-btn h-9 px-3.5 rounded-lg text-xs font-semibold ${GLOBAL_THEME_SURFACES.secondaryBtn} inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer`}
                    >
                      <Camera className="w-3.5 h-3.5 shrink-0 text-violet-600 dark:text-violet-400" />
                      <span>Rekam Kamera</span>
                    </button>
                    <button
                      type="button"
                      data-testid="creator-upload-video-btn"
                      onClick={() => videoInputRef.current?.click()}
                      className={`interactive-btn h-9 px-3.5 rounded-lg text-xs font-semibold ${GLOBAL_THEME_SURFACES.secondaryBtn} inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer`}
                    >
                      <Folder className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-zinc-400" />
                      <span>Pilih Galeri</span>
                    </button>
                  </div>
                )}
              </div>

              <ColorfulSelectMenu
                label="Tujuan Analisis Video"
                accentMode="creator"
                testId="creator-select-video-goal"
                columns={1}
                value={videoGoal}
                options={VIDEO_GOALS.map((g) => ({ value: g, label: g }))}
                onChange={(val) => setVideoGoal(val)}
              />
            </div>
          )}

          {/* TAB F: GAMBAR */}
          {activeTab === 'image' && (
            <div className="space-y-3 animate-in fade-in duration-150">
              <div className="border border-dashed border-slate-300 dark:border-zinc-700 rounded-xl px-4 py-6 sm:py-7 text-center bg-slate-50/60 dark:bg-zinc-900/40 space-y-3">
                <div className="w-11 h-11 rounded-xl bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-violet-600 dark:text-violet-400 flex items-center justify-center mx-auto">
                  <ImageIcon className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white">
                    Ambil foto atau pilih gambar referensi
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
                    JPG · PNG · WEBP (maks. 10 MB)
                  </p>
                </div>

                <input
                  ref={imageCameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void processImageFile(file);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void processImageFile(file);
                    e.target.value = '';
                  }}
                />

                {isCameraPhotoOpen ? (
                  <div className="space-y-2.5 text-left">
                    <div className="rounded-xl overflow-hidden bg-black aspect-video max-h-56 mx-auto">
                      <video
                        ref={cameraPhotoPreviewRef}
                        autoPlay
                        muted
                        playsInline
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 max-w-sm mx-auto">
                      <button
                        type="button"
                        onClick={handleCapturePhotoSnapshot}
                        className="interactive-btn h-10 px-3 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>Ambil Foto</span>
                      </button>
                      <button
                        type="button"
                        onClick={stopPhotoCapture}
                        className="interactive-btn h-10 px-3 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-rose-600 dark:text-rose-400 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Batal</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      data-testid="creator-camera-image-btn"
                      onClick={() => void handleTriggerImageCamera()}
                      className={`interactive-btn h-9 px-3.5 rounded-lg text-xs font-semibold ${GLOBAL_THEME_SURFACES.secondaryBtn} inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer`}
                    >
                      <Camera className="w-3.5 h-3.5 shrink-0 text-violet-600 dark:text-violet-400" />
                      <span>Ambil Kamera</span>
                    </button>
                    <button
                      type="button"
                      data-testid="creator-upload-image-btn"
                      onClick={() => imageInputRef.current?.click()}
                      className={`interactive-btn h-9 px-3.5 rounded-lg text-xs font-semibold ${GLOBAL_THEME_SURFACES.secondaryBtn} inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer`}
                    >
                      <Folder className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-zinc-400" />
                      <span>Pilih Galeri</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

        </div>

        {/* Right Companion (Desktop Always / Mobile Automatically Visible When Sources Exist) */}
        <div className="lg:col-span-5">
          <CreatorSourcesPanel
            sources={sortedInputSources}
            validCount={validSources.length}
            failedCount={failedSources.length}
            processingCount={processingSources.length}
            isAnalyzingBrief={isAnalyzingBrief}
            editingSourceId={editingSourceId}
            editingTitleDraft={editingTitleDraft}
            editingContentDraft={editingContentDraft}
            copiedFieldKey={copiedFieldKey}
            onStartEdit={(src) => {
              if (editingSourceId === src.id) {
                setEditingSourceId(null);
              } else {
                setEditingSourceId(src.id);
                setEditingTitleDraft(src.sourceName);
                setEditingContentDraft(src.extractedContent || src.errorMessage || '');
              }
            }}
            onCancelEdit={() => setEditingSourceId(null)}
            onChangeEditingTitle={setEditingTitleDraft}
            onChangeEditingContent={setEditingContentDraft}
            onSaveEdit={handleSaveEditedSource}
            onCopyContent={(content, fieldKey) =>
              void handleCopySourceField(content, fieldKey, 'Isi bahan')
            }
            onDeleteSource={removeSource}
            onRetrySource={(src) => void handleRetrySource(src)}
            onAnalyzeReadySources={() => void handleTriggerAnalyze()}
          />
        </div>
      </div>

      {/* Menu 1: Project Belum Selesai (Default Tersembunyi, Smooth Auto-Scroll) */}
      <section
        ref={savedProjectsSectionRef}
        aria-label="Project Belum Selesai"
        data-testid="creator-saved-projects-section"
        className={`scroll-mt-[68px] rounded-2xl border overflow-hidden transition-all duration-200 ${
          openAccordion === 'savedProjects'
            ? 'bg-white dark:bg-[#141A29] border-violet-500 dark:border-violet-400 ring-1 ring-violet-500/20 shadow-sm'
            : 'bg-white dark:bg-[#141A29] border-slate-200/90 dark:border-zinc-800 shadow-xs'
        }`}
      >
        <div
          className={`flex items-center justify-between gap-2 px-3.5 sm:px-4 py-3 transition-colors ${
            openAccordion === 'savedProjects'
              ? 'bg-violet-50/70 dark:bg-violet-950/30 border-b border-slate-200/80 dark:border-zinc-800'
              : 'hover:bg-slate-50/70 dark:hover:bg-zinc-900/50'
          }`}
        >
          <button
            type="button"
            data-testid="creator-accordion-projects-btn"
            aria-expanded={openAccordion === 'savedProjects'}
            onClick={() =>
              setOpenAccordion((prev) => toggleCreatorAccordionSection(prev, 'savedProjects'))
            }
            className="flex-1 min-w-0 flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                  openAccordion === 'savedProjects'
                    ? 'bg-violet-600 text-white'
                    : 'bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400'
                }`}
              >
                <FolderOpen className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[13.5px] sm:text-sm font-bold tracking-tight truncate text-[#0F1E45] dark:text-white">
                  Project Belum Selesai
                </h3>
                <p className="text-[11.5px] truncate mt-0.5 text-slate-500 dark:text-zinc-400 tabular-nums">
                  {incompleteProjects.length} draf tersimpan · Lanjutkan pekerjaan sebelumnya
                </p>
              </div>
            </div>

            <span
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-200 ${
                openAccordion === 'savedProjects'
                  ? 'text-violet-600 dark:text-violet-300'
                  : 'text-slate-400 dark:text-zinc-500'
              }`}
            >
              {openAccordion === 'savedProjects' ? (
                <ChevronUp className="w-4 h-4 stroke-[2.25]" />
              ) : (
                <ChevronRight className="w-4 h-4 stroke-[2.25]" />
              )}
            </span>
          </button>

          {openAccordion === 'savedProjects' && (
            <button
              type="button"
              data-testid="creator-start-new-project-btn"
              onClick={onNewProject}
              title="Mulai Project Baru"
              aria-label="Mulai Project Baru"
              className={`interactive-btn inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-semibold ${GLOBAL_THEME_SURFACES.secondaryBtn} text-violet-700 dark:text-violet-300 cursor-pointer shrink-0`}
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>Baru</span>
            </button>
          )}
        </div>

        {openAccordion === 'savedProjects' && (
          <div className="p-3.5 sm:p-4 bg-white dark:bg-[#141A29] space-y-2.5 animate-in fade-in slide-in-from-top-1 duration-200">
            {incompleteProjects.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Belum ada project yang tertunda. Project yang sudah selesai otomatis masuk ke Daftar Riwayat.
              </p>
            ) : (
              <div data-testid="creator-incomplete-projects-list" className="divide-y divide-slate-100 dark:divide-zinc-800/90">
                {incompleteProjects.map((p) => {
                  const isActive = p.projectId === project.projectId;
                  return (
                    <div
                      key={p.projectId}
                      data-testid={`creator-saved-project-${p.projectId}`}
                      className="py-2.5 first:pt-0.5 last:pb-0.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-bold text-[#0F1E45] dark:text-white truncate">
                            {p.projectName}
                          </span>
                          {isActive && (
                            <span className="shrink-0 text-[11px] font-bold text-violet-600 dark:text-violet-400">
                              · Aktif
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums">
                          Tahap {p.currentStep}/4 · {p.inputSources.length} bahan
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isActive && (
                          <button
                            type="button"
                            data-testid={`creator-open-project-${p.projectId}`}
                            onClick={() => onOpenProject(p.projectId)}
                            className={`interactive-btn h-8 px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.secondaryBtn} text-violet-700 dark:text-violet-300 font-semibold cursor-pointer`}
                          >
                            Buka
                          </button>
                        )}

                        {deleteProjectConfirmId === p.projectId ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteProject(p.projectId);
                                setDeleteProjectConfirmId(null);
                              }}
                              className="interactive-btn h-8 px-2.5 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
                            >
                              Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteProjectConfirmId(null)}
                              className={`interactive-btn h-8 px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.mutedBtn} cursor-pointer`}
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            data-testid={`creator-delete-project-${p.projectId}`}
                            onClick={() => setDeleteProjectConfirmId(p.projectId)}
                            className="interactive-btn w-8 h-8 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center cursor-pointer"
                            title="Hapus project"
                            aria-label={`Hapus project ${p.projectName}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Akses Ringkas ke Pusat Proyek & Riwayat Terpadu */}
      {onOpenProjectHub && (
        <button
          type="button"
          data-testid="creator-open-project-hub-btn"
          onClick={onOpenProjectHub}
          className={`${GLOBAL_THEME_SURFACES.accordionCard} w-full min-w-0 px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50/80 dark:hover:bg-zinc-900/60 transition-colors cursor-pointer`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <History className="w-4 h-4 shrink-0 text-violet-600 dark:text-violet-400" />
            <span className="text-xs font-bold text-[#0F1E45] dark:text-white truncate">
              Pusat Proyek &amp; Riwayat
            </span>
            {creatorHistory.length > 0 && (
              <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 tabular-nums shrink-0">
                ({creatorHistory.length})
              </span>
            )}
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-violet-600 dark:text-violet-400 whitespace-nowrap shrink-0">
            <span>Buka Arsip</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </button>
      )}
      </div>

      {/* Uniform Sticky Bottom Action Bar */}
      <div className={GLOBAL_THEME_SURFACES.stickyBottomBar}>
        <div className="min-w-0 flex items-center gap-2 text-xs">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              canProceedToBrief ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-zinc-600'
            }`}
            aria-hidden="true"
          />
          <span className="font-semibold text-slate-600 dark:text-zinc-300 truncate tabular-nums">
            {processingSources.length > 0
              ? `Memproses ${processingSources.length} bahan...`
              : validSources.length > 0
                ? `${validSources.length} bahan siap`
                : textDraft.trim()
                  ? 'Draf teks siap'
                  : 'Tambahkan bahan'}
          </span>
        </div>

        <button
          type="button"
          data-testid="creator-step1-primary-btn"
          disabled={!canProceedToBrief || isAnalyzingBrief}
          onClick={() => void handleTriggerAnalyze()}
          className="interactive-press min-h-[42px] px-4 sm:px-6 rounded-xl bg-violet-600 hover:bg-violet-700 active:bg-violet-800 disabled:bg-slate-100 disabled:text-slate-400 disabled:border disabled:border-slate-200 dark:disabled:bg-zinc-800/90 dark:disabled:text-zinc-500 dark:disabled:border-zinc-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm shadow-violet-600/20 disabled:shadow-none cursor-pointer disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
        >
          {isAnalyzingBrief ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>Memindai...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>Scan &amp; Racik Brief</span>
              <ArrowRight className="w-4 h-4 shrink-0 hidden sm:inline" />
            </>
          )}
        </button>
      </div>
    </div>
  );
};
