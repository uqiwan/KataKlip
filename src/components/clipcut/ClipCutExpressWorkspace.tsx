/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Captions,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Film,
  FolderOpen,
  Loader2,
  Mic,
  Settings2,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { formatConsistentScriptTitle } from '../../../shared/scriptNaming';
import { evaluatePanduanVisualPreflight } from '../../../shared/clipcutBlueprintSync';
import { clipcutApi } from '../../services/clipcutApi';
import { isLocalClipcutMode } from '../../services/clipcutLocalMode';
import { extractFilesFromDataTransfer } from '../../utils/dropFilesHelper';
import { BlueprintSyncPanel } from './BlueprintSyncPanel';
import type {
  AutoPairPlanItem,
  CampaignDetailResponse,
  EditStylePreset,
  FootageMode,
  ForcedFootageBucket,
  LedgerEntry,
  MediaRole,
  QueueState,
  RelatedOldClipItem,
  SmartCommitDecision,
  SmartImportJobSummary,
} from '../../types/clipcut';
import { useRegisterProcessOverlay } from '../../contexts/ProcessOverlayContext';
import {
  EDIT_STYLE_PRESETS,
  recommendEditStylePreset,
  type EditStylePresetUiDef,
} from '../../utils/clipcutPresets';
import { partitionVideoMp4MovFiles } from '../../utils/clipcutTimelineHelpers';
import type { BatchClipCutProgress } from '../../utils/gagaswaraClipCutBatch';
import { GLOBAL_THEME_SURFACES } from '../../utils/globalDesignTokens';
import { isMobileApp } from '../../utils/api';
import {
  notifyUploadBatchCompleted,
  setActiveUploadCount,
} from '../../utils/processNotificationBus';
import { unlockFocusAudioContext } from '../../utils/focusAudioProtocol';
import {
  DirBrowserModal,
  SectionCard,
  SwitchField,
  fmtDurasi,
} from './ClipCutUiPrimitives';

export interface ClipCutExpressSyncInfo {
  isSyncing?: boolean;
  syncedScriptsCount?: number;
  cachedVoCount?: number;
  hasStaleScripts?: boolean;
  onGenerateMissingVo?: () => void;
  batchProgress?: BatchClipCutProgress | null;
  onCancelBatch?: () => void;
}

interface ClipCutExpressWorkspaceProps {
  detail: CampaignDetailResponse;
  queue: QueueState;
  onRefresh: () => Promise<void> | void;
  onGoToResults: () => void;
  onOpenVideoEditor?: (videoId: string) => void;
  onBatchCreated?: () => void;
  defaultShowBankAdvanced?: boolean;
  patternResetToken?: number;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  syncInfo?: ClipCutExpressSyncInfo;
  modeAccent?: 'affiliate' | 'creator';
  studioQualityLabel?: string;
  onOpenCampaignSettings?: () => void;
  onOpenStudioSettings?: () => void;
}

// Video upload strict filter is provided by partitionVideoMp4MovFiles (.mp4 / .mov only)

type ExpressStage =
  | 'idle'
  | 'analyzing'
  | 'committing'
  | 'pairing'
  | 'enqueueing';

interface ExpressUploadTask {
  id: string;
  bucket: 'demo' | 'detail' | 'umum';
  filename: string;
  progress: number;
  status: 'queued' | 'uploading' | 'done' | 'error';
}

function getMaxConcurrentExpressUploads(): number {
  if (isMobileApp()) return 2;
  if (typeof navigator !== 'undefined' && /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || '')) {
    return 2;
  }
  return 3;
}

function describeStrategyLabel(item: AutoPairPlanItem): string {
  switch (item.pairing_strategy) {
    case 'balanced_demo_detail':
      return 'Demo + Detail Seimbang';
    case 'single_shot':
      return '1-Shot Lengkap';
    case 'shared_master_slice':
      if (
        item.segment_slice_index != null &&
        item.segment_slice_total &&
        item.segment_slice_total > 1
      ) {
        return `Bagian ${item.segment_slice_index + 1}/${item.segment_slice_total} Klip Master`;
      }
      return 'Klip Master Bersama';
    default:
      return 'Otomatis';
  }
}

export const ClipCutExpressWorkspace: React.FC<ClipCutExpressWorkspaceProps> = ({
  detail,
  queue: _queue,
  onRefresh,
  onGoToResults,
  onOpenVideoEditor: _onOpenVideoEditor,
  onBatchCreated,
  defaultShowBankAdvanced = false,
  patternResetToken,
  notify,
  syncInfo,
  modeAccent = 'affiliate',
  studioQualityLabel = '1080p Standar',
  onOpenCampaignSettings,
  onOpenStudioSettings,
}) => {
  const { campaign, ledger, videos, auto_pair_preview } = detail;

  const isCreator = modeAccent === 'creator';
  const accentTextClass = isCreator
    ? 'text-violet-600 dark:text-violet-400'
    : 'text-blue-600 dark:text-sky-400';
  const accentPrimaryBtnClass = isCreator
    ? 'bg-violet-600 hover:bg-violet-700 text-white'
    : 'bg-blue-600 hover:bg-blue-700 text-white';
  const accentModeSelectedClass = isCreator
    ? 'border-violet-600 dark:border-violet-400 bg-violet-50/75 dark:bg-violet-950/35'
    : 'border-blue-600 dark:border-sky-400 bg-blue-50/75 dark:bg-sky-950/35';

  const shootingMode: FootageMode = campaign.footage_mode || 'multi_demo_detail';

  const [optimisticStyleId, setOptimisticStyleId] = useState<EditStylePreset | null>(null);
  const [styleUpdating, setStyleUpdating] = useState(false);
  const [styleCardExpanded, setStyleCardExpanded] = useState(false);

  const effectiveStyleId: EditStylePreset =
    optimisticStyleId || campaign.gaya_edit || 'review_jujur';

  const activePresetDef = useMemo(
    () => EDIT_STYLE_PRESETS.find((p) => p.id === effectiveStyleId) || null,
    [effectiveStyleId]
  );

  const editStyleLabel = useMemo(() => {
    if (activePresetDef) return activePresetDef.nama;
    if (effectiveStyleId === 'custom') return 'Gaya Kustom';
    return 'Review Jujur';
  }, [activePresetDef, effectiveStyleId]);

  useEffect(() => {
    setOptimisticStyleId(null);
  }, [campaign.id, campaign.gaya_edit]);

  const [relatedProductClips, setRelatedProductClips] = useState<RelatedOldClipItem[]>([]);
  const [importingRelatedClips, setImportingRelatedClips] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setRelatedProductClips([]);
    clipcutApi
      .listRelatedOldClips(campaign.id)
      .then((res) => {
        if (cancelled) return;
        const fresh = (res?.clips || []).filter((c) => !c.already_in_campaign);
        setRelatedProductClips(fresh);
      })
      .catch(() => {
        // non-fatal: ignore when no related clips or offline
      });
    return () => {
      cancelled = true;
    };
  }, [campaign.id, ledger.entries.length]);

  const handleReuseAllProductFootage = async () => {
    if (importingRelatedClips || relatedProductClips.length === 0) return;
    setImportingRelatedClips(true);
    try {
      const res = await clipcutApi.importOldClipsToCampaign(
        campaign.id,
        relatedProductClips.map((c) => ({
          source_campaign_id: c.source_campaign_id,
          entry_id: c.entry_id,
          target_bucket: c.bucket,
        }))
      );
      const count =
        typeof res.imported_count === 'number'
          ? res.imported_count
          : 'imported' in res && Array.isArray(res.imported)
            ? res.imported.length
            : 0;
      setRelatedProductClips([]);
      await onRefresh();
      notify(
        count > 0
          ? `${count} footage dari batch sebelumnya siap dipakai tanpa upload ulang.`
          : 'Footage produk ini sudah ada di batch ini.',
        'success'
      );
    } catch (err: any) {
      notify(err?.message || 'Gagal mengambil footage dari batch sebelumnya.', 'error');
    } finally {
      setImportingRelatedClips(false);
    }
  };

  // Satu area unggah campuran sebagai bawaan; ember Demo/Detail di Lanjutan.
  const [showMixedAiUpload, setShowMixedAiUpload] = useState(true);
  const [showBucketAdvanced, setShowBucketAdvanced] = useState(false);
  const autoRender = true;
  const [useAiVision, setUseAiVision] = useState(true);
  const [modeUpdating, setModeUpdating] = useState(false);

  const [showVoList, setShowVoList] = useState(false);
  const [showClipRoles, setShowClipRoles] = useState(false);
  const [showPairDetails, setShowPairDetails] = useState(false);
  const [showBankAdvanced, setShowBankAdvanced] = useState(defaultShowBankAdvanced);
  const [showAdvancedFolderScan, setShowAdvancedFolderScan] = useState(false);

  const [stage, setStage] = useState<ExpressStage>('idle');
  const [stageMessage, setStageMessage] = useState('');
  const [stagePct, setStagePct] = useState(0);
  const [uploadTasks, setUploadTasks] = useState<ExpressUploadTask[]>([]);
  const [autoRunAfterUpload, setAutoRunAfterUpload] = useState(false);
  const [serverFolderPath, setServerFolderPath] = useState('');
  const [dirBrowserOpen, setDirBrowserOpen] = useState(false);
  const [dragHoverBucket, setDragHoverBucket] = useState<'umum' | 'demo' | 'detail' | null>(null);
  const dragDepthRef = useRef<Record<'umum' | 'demo' | 'detail', number>>({
    umum: 0,
    demo: 0,
    detail: 0,
  });

  useEffect(() => {
    if (defaultShowBankAdvanced) {
      setShowBankAdvanced(true);
    }
  }, [defaultShowBankAdvanced]);

  const singleFilesInputRef = useRef<HTMLInputElement | null>(null);
  const singleFolderInputRef = useRef<HTMLInputElement | null>(null);
  const demoFilesInputRef = useRef<HTMLInputElement | null>(null);
  const demoFolderInputRef = useRef<HTMLInputElement | null>(null);
  const detailFilesInputRef = useRef<HTMLInputElement | null>(null);
  const detailFolderInputRef = useRef<HTMLInputElement | null>(null);
  const mixedFilesInputRef = useRef<HTMLInputElement | null>(null);
  const mixedFolderInputRef = useRef<HTMLInputElement | null>(null);
  const uploadQueueRef = useRef<Array<{
    taskId: string;
    bucket: 'demo' | 'detail' | 'umum';
    file: File;
    mediaRole?: MediaRole;
  }>>([]);
  const activeWorkersRef = useRef(0);
  const uploadSuccessBatchCountRef = useRef(0);
  const pendingRefreshTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pendingRefreshTimerRef.current !== null) {
        window.clearTimeout(pendingRefreshTimerRef.current);
      }
    };
  }, []);

  const voItems = useMemo(() => ledger.filter((e) => e.bucket === 'vo'), [ledger]);
  const availableVoCount = useMemo(
    () => voItems.filter((e) => e.status === 'available').length,
    [voItems]
  );
  const waitingVideosCount = useMemo(
    () => videos.filter((v) => v.status === 'menunggu_bahan').length,
    [videos]
  );
  const renderableVideosCount = useMemo(
    () => videos.filter((v) => v.status !== 'menunggu_bahan').length,
    [videos]
  );
  const footageItems = useMemo(
    () =>
      ledger.filter(
        (e) => e.bucket === 'detail' || e.bucket === 'demo' || e.bucket === 'umum'
      ),
    [ledger]
  );
  const isEntryConsumed = (e: LedgerEntry) =>
    e.status === 'consumed' || Number(e.usage_render_count || 0) >= 1;
  const isEntryUnrenderedDraft = (e: LedgerEntry) =>
    e.status === 'reserved' && !isEntryConsumed(e);
  const isEntryVisibleInBucket = (e: LedgerEntry) =>
    e.status === 'available' || isEntryUnrenderedDraft(e);

  const availableFootage = useMemo(
    () => footageItems.filter((e) => e.status === 'available'),
    [footageItems]
  );
  const demoClips = useMemo(
    () => availableFootage.filter((e) => e.bucket === 'demo'),
    [availableFootage]
  );
  const detailClips = useMemo(
    () => availableFootage.filter((e) => e.bucket === 'detail'),
    [availableFootage]
  );
  const hybridClips = useMemo(
    () => availableFootage.filter((e) => e.bucket === 'umum'),
    [availableFootage]
  );
  const visibleDemoClips = useMemo(
    () => footageItems.filter((e) => e.bucket === 'demo' && isEntryVisibleInBucket(e)),
    [footageItems]
  );
  const visibleDetailClips = useMemo(
    () => footageItems.filter((e) => e.bucket === 'detail' && isEntryVisibleInBucket(e)),
    [footageItems]
  );
  const visibleHybridClips = useMemo(
    () => footageItems.filter((e) => e.bucket === 'umum' && isEntryVisibleInBucket(e)),
    [footageItems]
  );
  const consumedDemoClips = useMemo(
    () => footageItems.filter((e) => e.bucket === 'demo' && isEntryConsumed(e)),
    [footageItems]
  );
  const consumedDetailClips = useMemo(
    () => footageItems.filter((e) => e.bucket === 'detail' && isEntryConsumed(e)),
    [footageItems]
  );
  const consumedHybridClips = useMemo(
    () => footageItems.filter((e) => e.bucket === 'umum' && isEntryConsumed(e)),
    [footageItems]
  );
  const _patternResetToken = patternResetToken;

  const busy = stage !== 'idle';
  const activeUploadTasks = useMemo(
    () => uploadTasks.filter((t) => t.status === 'queued' || t.status === 'uploading'),
    [uploadTasks]
  );
  const isAnyBucketUploading = activeUploadTasks.length > 0;
  const bucketProgress = useMemo(() => {
    const summarize = (bucket: ExpressUploadTask['bucket']) => {
      const list = activeUploadTasks.filter((t) => t.bucket === bucket);
      if (list.length === 0) return null;
      const pct = Math.round(list.reduce((acc, t) => acc + t.progress, 0) / list.length);
      return { count: list.length, pct: Math.max(0, Math.min(100, pct)), activeName: list[0].filename };
    };
    return {
      demo: summarize('demo'),
      detail: summarize('detail'),
      umum: summarize('umum'),
    };
  }, [activeUploadTasks]);

  useRegisterProcessOverlay(
    `clipcut-express-work-${campaign.id}`,
    busy
      ? {
          mode: modeAccent,
          stage:
            stage === 'analyzing' || stage === 'committing'
              ? 'smart_import'
              : 'auto_pair',
          titleOverride:
            stage === 'committing'
              ? 'Menyimpan ke Bank Bahan'
              : stage === 'enqueueing'
                ? 'Menyiapkan Antrean Render'
                : undefined,
          contextSummary: campaign.title,
          sourceCount: footageItems.length || voItems.length || 3,
          scriptCount: availableVoCount || voItems.length || 2,
          externalPercent: stagePct > 0 ? stagePct : undefined,
          liveStepText: stageMessage || 'Memproses media studio...',
          priority: 45,
          cancellable: false,
        }
      : null
  );

  useRegisterProcessOverlay(
    `clipcut-express-sync-${campaign.id}`,
    Boolean(syncInfo?.isSyncing && !syncInfo?.batchProgress && !busy)
      ? {
          mode: modeAccent,
          stage: 'step5_sync',
          contextSummary: campaign.title,
          liveStepText: 'Menyinkronkan skrip & Voice Over ke Edit Video 9:16...',
          priority: 28,
          cancellable: false,
        }
      : null
  );

  const handleSelectShootingMode = async (nextMode: FootageMode) => {
    if (busy || modeUpdating || nextMode === shootingMode) return;
    setModeUpdating(true);
    try {
      await clipcutApi.updateCampaign(campaign.id, { footage_mode: nextMode });
      await onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Gagal mengubah pola video.', 'error');
    } finally {
      setModeUpdating(false);
    }
  };

  const recommendedStyle = useMemo(
    () =>
      recommendEditStylePreset({
        preset: campaign.preset,
        voDurasi: voItems[0]?.durasi ?? null,
        namaProduk: campaign.nama_produk || campaign.title,
      }),
    [campaign.preset, campaign.nama_produk, campaign.title, voItems]
  );

  const handleSelectQuickEditStyle = async (presetDef: EditStylePresetUiDef) => {
    if (busy || styleUpdating) return;
    if (effectiveStyleId === presetDef.id) return;
    setOptimisticStyleId(presetDef.id);
    setStyleUpdating(true);
    try {
      await clipcutApi.updateCampaign(campaign.id, {
        gaya_edit: presetDef.id,
        ritme_editing: presetDef.ritme_editing,
        pacing_speed_lift: presetDef.pacing_speed_lift,
        profil_warna: presetDef.profil_warna,
        transisi_gaya: presetDef.transisi_gaya,
        efek_vignette: presetDef.efek_vignette,
        hook_gaya_teks: presetDef.hook_gaya_teks,
        hook_animasi_mode: presetDef.hook_animasi_mode,
        hook_warna_tekanan: presetDef.hook_warna_tekanan,
        subtitle_ukuran: presetDef.subtitle_ukuran,
        font_gaya: presetDef.font_gaya,
        cta_gaya_visual: presetDef.cta_gaya_visual,
        cta_warna_tema: presetDef.cta_warna_tema,
        cta_animasi: presetDef.cta_animasi,
        cta_sfx_preset: presetDef.cta_sfx_preset,
        progress_bar_aktif: presetDef.progress_bar_aktif,
        proof_callout_aktif: presetDef.proof_callout_aktif,
        bgm_aktif: presetDef.bgm_aktif,
        bgm_volume: presetDef.bgm_volume,
        sfx_aktif: presetDef.sfx_aktif,
        vo_mastering: presetDef.vo_mastering,
      });
      await onRefresh();
    } catch (err: any) {
      setOptimisticStyleId(null);
      notify(err?.message || 'Gagal menerapkan gaya edit video.', 'error');
    } finally {
      setStyleUpdating(false);
    }
  };

  const scheduleUploadRefresh = () => {
    if (pendingRefreshTimerRef.current !== null) {
      window.clearTimeout(pendingRefreshTimerRef.current);
    }
    pendingRefreshTimerRef.current = window.setTimeout(() => {
      pendingRefreshTimerRef.current = null;
      void onRefresh();
    }, 220);
  };

  const syncExpressUploadStatus = () => {
    const remaining = activeWorkersRef.current + uploadQueueRef.current.length;
    setActiveUploadCount(
      remaining,
      remaining > 0 ? `Unggah ${remaining} klip (${campaign.title})` : undefined
    );
  };

  const pumpUploadQueue = () => {
    const maxConcurrent = getMaxConcurrentExpressUploads();
    syncExpressUploadStatus();
    while (
      activeWorkersRef.current < maxConcurrent &&
      uploadQueueRef.current.length > 0
    ) {
      const next = uploadQueueRef.current.shift()!;
      activeWorkersRef.current += 1;
      syncExpressUploadStatus();
      setUploadTasks((prev) =>
        prev.map((t) => (t.id === next.taskId ? { ...t, status: 'uploading', progress: 0 } : t))
      );

      void (async () => {
        try {
          const res = await clipcutApi.uploadBankAsset(
            campaign.id,
            next.bucket,
            next.file,
            true,
            (pct) => {
              setUploadTasks((prev) =>
                prev.map((t) =>
                  t.id === next.taskId
                    ? { ...t, status: 'uploading', progress: Math.max(0, Math.min(100, pct)) }
                    : t
                )
              );
            },
            next.mediaRole,
            true
          );
          setUploadTasks((prev) =>
            prev.map((t) => (t.id === next.taskId ? { ...t, status: 'done', progress: 100 } : t))
          );
          if (res.reused_existing) {
            uploadSuccessBatchCountRef.current += 1;
            const targetName =
              next.bucket === 'detail' ? 'Detail' : next.bucket === 'demo' ? 'Demo' : 'Utama';
            notify(`"${next.file.name}" dipulihkan & siap dipakai di ${targetName}.`, 'success');
          } else if (!res.skipped_duplicate) {
            uploadSuccessBatchCountRef.current += 1;
          } else if (res.can_reuse === false || res.duplicate_status === 'consumed') {
            notify(`"${next.file.name}" sudah pernah dirender di video final.`, 'info');
          } else {
            const locName =
              res.duplicate_bucket === 'detail'
                ? 'Detail'
                : res.duplicate_bucket === 'demo'
                  ? 'Demo'
                  : 'Bank Bahan';
            notify(`"${next.file.name}" sudah ada di ${locName}.`, 'info');
          }
          scheduleUploadRefresh();
        } catch (err: any) {
          setUploadTasks((prev) =>
            prev.map((t) => (t.id === next.taskId ? { ...t, status: 'error' } : t))
          );
          notify(err?.message || `Gagal mengunggah ${next.file.name}.`, 'error');
        } finally {
          activeWorkersRef.current -= 1;
          window.setTimeout(() => {
            setUploadTasks((prev) =>
              prev.filter(
                (t) =>
                  t.id !== next.taskId || (t.status !== 'done' && t.status !== 'error')
              )
            );
          }, 900);
          pumpUploadQueue();
          if (activeWorkersRef.current === 0 && uploadQueueRef.current.length === 0) {
            const doneCount = uploadSuccessBatchCountRef.current;
            uploadSuccessBatchCountRef.current = 0;
            if (doneCount > 0) {
              notifyUploadBatchCompleted(
                doneCount,
                `${doneCount} klip untuk "${campaign.title}" selesai diunggah`
              );
            } else {
              setActiveUploadCount(0);
            }
          }
        }
      })();
    }
  };

  const enqueueBucketFiles = (
    bucket: 'demo' | 'detail' | 'umum',
    files: File[],
    mediaRole?: MediaRole
  ) => {
    const newTasks: ExpressUploadTask[] = [];
    for (const file of files) {
      const taskId = `up_${bucket}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      newTasks.push({
        id: taskId,
        bucket,
        filename: file.name,
        progress: 0,
        status: 'queued',
      });
      uploadQueueRef.current.push({
        taskId,
        bucket,
        file,
        mediaRole,
      });
    }
    setUploadTasks((prev) => [
      ...prev.filter((t) => t.status === 'queued' || t.status === 'uploading'),
      ...newTasks,
    ]);
    pumpUploadQueue();
  };

  const handleDirectBucketUpload = (
    rawList: FileList | File[] | null,
    targetBucket: 'demo' | 'detail' | 'umum',
    mediaRole: MediaRole
  ) => {
    if (!rawList || rawList.length === 0 || busy) return;
    unlockFocusAudioContext();
    const { accepted: files, ignoredCount } = partitionVideoMp4MovFiles(rawList);
    if (files.length === 0) {
      notify(
        ignoredCount > 0
          ? `Tidak ditemukan video .mp4 atau .mov (${ignoredCount} file non-video diabaikan).`
          : 'Tidak ditemukan file video .mp4 atau .mov yang valid.',
        'error'
      );
      return;
    }
    if (ignoredCount > 0) {
      notify(
        `Ditemukan ${files.length} video MP4/MOV siap unggah (${ignoredCount} file non-video diabaikan).`,
        'info'
      );
    }
    enqueueBucketFiles(targetBucket, files, mediaRole);
  };

  const handleFileInputChange = (
    e: React.ChangeEvent<HTMLInputElement>,
    targetBucket: 'demo' | 'detail' | 'umum',
    mediaRole: MediaRole
  ) => {
    const picked = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (picked.length > 0) {
      handleDirectBucketUpload(picked, targetBucket, mediaRole);
    }
  };

  const openFilePicker = (inputRef: React.RefObject<HTMLInputElement | null>) => {
    try {
      const bridge = (window as unknown as {
        AndroidFloatingBridge?: { markNextFileChooserAsFolder?: (isFolder: boolean) => void };
      }).AndroidFloatingBridge;
      bridge?.markNextFileChooserAsFolder?.(false);
    } catch {
      // ignore bridge errors outside Android WebView
    }
    inputRef.current?.click();
    unlockFocusAudioContext();
  };

  const openFolderPicker = (inputRef: React.RefObject<HTMLInputElement | null>) => {
    try {
      const bridge = (window as unknown as {
        AndroidFloatingBridge?: { markNextFileChooserAsFolder?: (isFolder: boolean) => void };
      }).AndroidFloatingBridge;
      bridge?.markNextFileChooserAsFolder?.(true);
    } catch {
      // ignore bridge errors outside Android WebView
    }
    inputRef.current?.click();
    unlockFocusAudioContext();
  };

  const commitJobAndOptionallyPair = async (
    job: SmartImportJobSummary,
    shouldAutoPair: boolean
  ) => {
    setStage('committing');
    setStageMessage('Menyimpan hasil klasifikasi ke Bank Bahan...');
    setStagePct(shouldAutoPair ? 72 : 92);

    const decisions: SmartCommitDecision[] = job.items.map((item) => {
      if (item.duplicate_of || item.detected_bucket === 'ignore' || item.media_kind === 'unsupported') {
        return { item_id: item.item_id, final_bucket: 'ignore' };
      }
      return {
        item_id: item.item_id,
        final_bucket: item.detected_bucket,
        ...(item.media_role ? { media_role: item.media_role } : {}),
        paired_vo_item_id: item.paired_vo_item_id ?? null,
        paired_vo_existing_filename: item.paired_vo_existing_filename ?? null,
      };
    });

    const commitRes = await clipcutApi.commitSmartImport(campaign.id, {
      batch_id: job.batch_id,
      skip_duplicate: true,
      decisions,
    });

    let freshDetail: CampaignDetailResponse | null = null;
    try {
      freshDetail = await clipcutApi.getCampaignDetail(campaign.id);
    } catch {
      freshDetail = null;
    }
    const freshAvailableVoCount = freshDetail
      ? freshDetail.ledger.filter((e) => e.bucket === 'vo' && e.status === 'available').length
      : availableVoCount;
    const freshWaitingVideosCount = freshDetail
      ? freshDetail.videos.filter(
          (v) =>
            v.status === 'menunggu_bahan' &&
            v.has_vo &&
            !v.has_detail &&
            !v.has_demo &&
            v.umum_files.length === 0
        ).length
      : waitingVideosCount;
    const freshHybridCount = freshDetail
      ? freshDetail.ledger.filter(
          (e) => e.bucket === 'umum' && e.media_role === 'hybrid' && e.status === 'available'
        ).length
      : hybridClips.length;

    if (shouldAutoPair && (freshAvailableVoCount > 0 || freshWaitingVideosCount > 0)) {
      setStage('pairing');
      setStageMessage('Memasangkan VO + SRT dengan footage terbaik...');
      setStagePct(86);

      const pairRes = await clipcutApi.runAutoPair(campaign.id, {
        footage_mode: shootingMode,
        min_detail: campaign.autopair_min_detail ?? 0,
        min_demo: campaign.autopair_min_demo ?? 0,
        rasio_durasi_min: campaign.autopair_rasio_durasi ?? 1.0,
        wajib_detail_dan_demo:
          shootingMode === 'multi_demo_detail' && freshHybridCount === 0
            ? true
            : Boolean(campaign.autopair_wajib_detail_demo),
      });

      const newVideoIds = pairRes.created.map((v) => v.id);
      const missingVoCount = pairRes.preview?.sisa_vo_kurang?.length || 0;
      const totalTargetVos = newVideoIds.length + missingVoCount;
      const isStrictPolicy =
        campaign.pairing_policy === 'strict_unique' ||
        (campaign.pairing_policy === undefined && campaign.larang_pakai_ulang_ketat === true);
      if (isStrictPolicy && missingVoCount > 0) {
        const blockingReason =
          pairRes.preview?.preflight_gate?.blocking_issues?.[0] ||
          pairRes.preview?.sisa_vo_kurang?.[0]?.alasan ||
          'Jumlah footage belum mencukupi untuk semua skrip/VO.';
        notify(
          `Baru ${newVideoIds.length} dari ${totalTargetVos} skrip/VO yang bisa dipasangkan (${blockingReason}). Lengkapi footage agar semua ${totalTargetVos} video dirender sekaligus.`,
          'error'
        );
        await onRefresh();
        return;
      }

      if (newVideoIds.length > 0) {
        setStage('enqueueing');
        setStageMessage(
          autoRender
            ? `Memulai render otomatis ${newVideoIds.length} video dengan subtitle SRT...`
            : `Menyusun ${newVideoIds.length} draft timeline SRT otomatis...`
        );
        setStagePct(95);
        await clipcutApi.enqueueCampaign(
          campaign.id,
          autoRender ? 'full_auto' : 'auto_draft',
          newVideoIds,
          true
        );
        await onRefresh();
        onBatchCreated?.();
        return;
      }
    }

    if (commitRes.committed_count > 0) {
      notify(`${commitRes.committed_count} footage siap diproses`, 'success');
    } else {
      notify('Tidak ada footage baru yang ditambahkan.', 'info');
    }
    await onRefresh();
  };

  const handleSmartPickedFiles = async (
    rawList: FileList | File[] | null,
    forcedBucket: ForcedFootageBucket | null,
    shouldAutoPair: boolean
  ) => {
    if (!rawList || rawList.length === 0 || busy) return;
    const { accepted: files, ignoredCount } = partitionVideoMp4MovFiles(rawList);
    if (files.length === 0) {
      notify(
        ignoredCount > 0
          ? `Tidak ditemukan file video .mp4 atau .mov (${ignoredCount} file non-video diabaikan).`
          : 'Tidak ditemukan file video .mp4 atau .mov di pilihan tersebut.',
        'error'
      );
      return;
    }
    if (ignoredCount > 0) {
      notify(
        `Ditemukan ${files.length} video MP4/MOV siap unggah (${ignoredCount} file non-video diabaikan).`,
        'info'
      );
    }

    const batchId = `express_${Date.now().toString(36)}`;
    const effectiveAiVision = forcedBucket ? false : useAiVision;
    try {
      setStage('analyzing');
      setStagePct(5);
      // Unggah paralel maks 2 file: progres per file diagregasi ke persen
      // tahap yang sama; error pertama menghentikan pengambilan file baru
      // (file yang sedang berjalan dibiarkan selesai, lalu error dilempar).
      const progresPerFile = new Array<number>(files.length).fill(0);
      const namaAktif = new Set<string>();
      let selesaiCount = 0;
      let nextIdx = 0;
      let uploadError: any = null;
      const segarkanProgresUpload = () => {
        const totalPersen = progresPerFile.reduce((acc, p) => acc + p, 0);
        const overall = Math.round((totalPersen / 100 / files.length) * 55);
        setStagePct(Math.max(5, Math.min(58, overall)));
        const aktif = [...namaAktif].join(', ');
        setStageMessage(
          `Mengunggah video (${selesaiCount}/${files.length} selesai)` +
            (aktif ? `: ${aktif}` : '')
        );
      };
      segarkanProgresUpload();
      const workerUpload = async () => {
        while (!uploadError) {
          const i = nextIdx++;
          if (i >= files.length) break;
          const file = files[i];
          const rel = (file as any).webkitRelativePath || file.name;
          namaAktif.add(file.name);
          segarkanProgresUpload();
          try {
            await clipcutApi.uploadSmartFile(
              campaign.id,
              batchId,
              file,
              rel,
              true,
              effectiveAiVision,
              (filePct) => {
                progresPerFile[i] = Math.max(0, Math.min(100, filePct));
                segarkanProgresUpload();
              },
              forcedBucket,
              true
            );
            progresPerFile[i] = 100;
            selesaiCount++;
          } catch (err: any) {
            if (!uploadError) uploadError = err;
          } finally {
            namaAktif.delete(file.name);
            segarkanProgresUpload();
          }
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(2, files.length) }, () => workerUpload())
      );
      if (uploadError) throw uploadError;

      setStage('analyzing');
      setStageMessage(
        forcedBucket === 'hybrid'
          ? 'Menyiapkan klip 1-Shot Lengkap...'
          : 'Menganalisis isi klip video (Demo / Detail)...'
      );
      setStagePct(64);
      const job = await clipcutApi.finalizeSmartUpload(campaign.id, batchId, effectiveAiVision);
      await commitJobAndOptionallyPair(job, shouldAutoPair);
      if (files.length > 0) {
        notifyUploadBatchCompleted(
          files.length,
          `${files.length} klip untuk "${campaign.title}" selesai diunggah`
        );
      }
    } catch (err: any) {
      notify(err?.message || 'Proses unggah otomatis gagal.', 'error');
    } finally {
      setStage('idle');
      setStageMessage('');
      setStagePct(0);
    }
  };

  const handleServerFolderScan = async () => {
    const cleanPath = serverFolderPath.trim();
    if (!cleanPath || busy) return;
    const forcedBucket: ForcedFootageBucket | null =
      shootingMode === 'single_per_video' ? 'hybrid' : null;
    try {
      setStage('analyzing');
      setStageMessage('Memindai folder video (MP4/MOV) di server...');
      setStagePct(40);
      let job = await clipcutApi.startSmartLocalScan(campaign.id, {
        folder_path: cleanPath,
        skip_duplicate: true,
        use_ai_vision: forcedBucket ? false : useAiVision,
        forced_bucket: forcedBucket,
        video_only: true,
      });

      let polls = 0;
      while (job.status === 'scanning' && polls < 120) {
        await new Promise((r) => setTimeout(r, 750));
        job = await clipcutApi.getSmartJob(campaign.id, job.batch_id);
        polls++;
      }

      if (job.status === 'failed') {
        throw new Error(job.error || 'Gagal memindai folder footage.');
      }

      await commitJobAndOptionallyPair(job, false);
    } catch (err: any) {
      notify(err?.message || 'Gagal memproses folder server.', 'error');
    } finally {
      setStage('idle');
      setStageMessage('');
      setStagePct(0);
    }
  };

  const handleManualPairAndProcess = async () => {
    if (busy) return;
    unlockFocusAudioContext();
    if (quotaGateBlocked) {
      notify(quotaBlockingMessage || 'Lengkapi jumlah footage minimal sesuai jumlah skrip terlebih dahulu.', 'error');
      return;
    }
    try {
      setStage('pairing');
      setStageMessage('Menyusun pasangan VO + SRT & membagi jatah klip per skrip...');
      setStagePct(50);

      const pairRes = await clipcutApi.runAutoPair(campaign.id, {
        footage_mode: shootingMode,
        min_detail: campaign.autopair_min_detail ?? 0,
        min_demo: campaign.autopair_min_demo ?? 0,
        rasio_durasi_min: campaign.autopair_rasio_durasi ?? 1.0,
        wajib_detail_dan_demo:
          shootingMode === 'multi_demo_detail' && hybridClips.length === 0
            ? true
            : Boolean(campaign.autopair_wajib_detail_demo),
      });

      const createdIds = pairRes.created.map((v) => v.id);
      const missingVoCount = pairRes.preview?.sisa_vo_kurang?.length || 0;
      if (strictQuotaActive && missingVoCount > 0) {
        const totalExpected = createdIds.length + missingVoCount;
        const blockingReason =
          pairRes.preview?.preflight_gate?.blocking_issues?.[0] ||
          pairRes.preview?.sisa_vo_kurang?.[0]?.alasan ||
          'Jumlah footage belum cukup untuk semua skrip/VO.';
        notify(
          `Baru ${createdIds.length} dari ${totalExpected} skrip/VO yang terpasang (${blockingReason}). Lengkapi footage terlebih dahulu agar seluruh video dirender.`,
          'error'
        );
        await onRefresh();
        return;
      }
      const readyIds = videos
        .filter((v) => v.status === 'siap_proses' || v.status === 'draft_timeline')
        .map((v) => v.id);
      const targetIds = Array.from(new Set([...createdIds, ...readyIds]));

      if (targetIds.length === 0) {
        notify('Belum ada pasangan video baru yang siap diproses.', 'info');
        await onRefresh();
        return;
      }

      setStage('enqueueing');
      setStageMessage(`Memasukkan ${targetIds.length} video ke antrean proses...`);
      setStagePct(90);
      await clipcutApi.enqueueCampaign(
        campaign.id,
        autoRender ? 'full_auto' : 'auto_draft',
        targetIds,
        true
      );
      await onRefresh();
      onBatchCreated?.();
    } catch (err: any) {
      notify(err?.message || 'Gagal memproses batch video otomatis.', 'error');
    } finally {
      setStage('idle');
      setStageMessage('');
      setStagePct(0);
    }
  };

  const handleSwitchClipRole = async (entry: LedgerEntry, target: 'demo' | 'detail' | 'hybrid') => {
    if (busy || isEntryConsumed(entry)) return;
    const bucket = target === 'hybrid' ? 'umum' : target;
    try {
      await clipcutApi.moveBankAssetBucket(campaign.id, entry.id, bucket, target);
      await onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Gagal mengubah jenis klip.', 'error');
    }
  };

  const handleReleaseClip = async (entry: LedgerEntry) => {
    if (busy || isEntryConsumed(entry)) return;
    try {
      await clipcutApi.releaseBankAsset(campaign.id, entry.id);
      notify(`"${entry.filename}" dikembalikan ke stok siap pakai.`, 'success');
      await onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Gagal memulihkan klip dari draft.', 'error');
    }
  };

  const handleForceUsableClip = async (entry: LedgerEntry) => {
    if (busy) return;
    try {
      await clipcutApi.setBankAssetUsable(campaign.id, entry.id, true);
      notify(`"${entry.filename}" ditandai layak pakai.`, 'success');
      await onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Gagal menandai kelayakan klip.', 'error');
    }
  };

  const handleDeleteClip = async (entry: LedgerEntry) => {
    if (busy || isEntryConsumed(entry)) return;
    try {
      await clipcutApi.deleteBankAsset(campaign.id, entry.id, entry.bucket);
      notify(`"${entry.filename}" dihapus dari Bank Bahan.`, 'info');
      await onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Gagal menghapus klip.', 'error');
    }
  };

  const readyToPairCount = auto_pair_preview.ringkasan.akan_dibuat;
  const activeOrPendingVideos = videos.filter((v) => v.status === 'siap_proses').length;
  const unrenderedNonVariantVideos = useMemo(
    () => videos.filter((v) => !v.is_variant && !v.has_output),
    [videos]
  );
  const requiredScriptCount = Math.max(
    auto_pair_preview.ringkasan.required_scripts ?? 0,
    unrenderedNonVariantVideos.length + availableVoCount,
    voItems.filter((v) => v.status !== 'consumed').length
  );
  const hasPendingWorkForGate = requiredScriptCount > 0;
  const preflightBlocked =
    hasPendingWorkForGate && auto_pair_preview.preflight_gate?.status === 'blocked';
  const isStrictPolicyGlobal =
    campaign.pairing_policy === 'strict_unique' ||
    (campaign.pairing_policy === undefined && campaign.larang_pakai_ulang_ketat === true);
  const strictQuotaActive = isStrictPolicyGlobal && requiredScriptCount > 0;
  const demoStockCount =
    demoClips.length +
    unrenderedNonVariantVideos.reduce((acc, v) => acc + v.demo_files.length, 0);
  const detailStockCount =
    detailClips.length +
    unrenderedNonVariantVideos.reduce((acc, v) => acc + v.detail_files.length, 0);
  const singleStockCount =
    availableFootage.length +
    unrenderedNonVariantVideos.reduce(
      (acc, v) => acc + v.demo_files.length + v.detail_files.length + v.umum_files.length,
      0
    );
  const useMultiQuota = shootingMode === 'multi_demo_detail' && hybridClips.length === 0;
  const missingDemoCount = useMultiQuota ? Math.max(0, requiredScriptCount - demoStockCount) : 0;
  const missingDetailCount = useMultiQuota ? Math.max(0, requiredScriptCount - detailStockCount) : 0;
  const missingSingleCount = !useMultiQuota ? Math.max(0, requiredScriptCount - singleStockCount) : 0;
  const quotaDeficit = strictQuotaActive
    ? useMultiQuota
      ? missingDemoCount > 0 || missingDetailCount > 0
      : missingSingleCount > 0
    : false;
  const quotaGateBlocked = hasPendingWorkForGate && (preflightBlocked || quotaDeficit);
  const quotaBlockingMessage = useMemo(() => {
    if (!quotaGateBlocked) return null;
    if (auto_pair_preview.preflight_gate?.blocking_issues?.[0]) {
      return auto_pair_preview.preflight_gate.blocking_issues[0];
    }
    if (useMultiQuota) {
      if (missingDemoCount > 0 && missingDetailCount > 0) {
        return `Butuh minimal ${requiredScriptCount} Demo & ${requiredScriptCount} Detail (kurang ${missingDemoCount} Demo, ${missingDetailCount} Detail)`;
      }
      if (missingDemoCount > 0) {
        return `Kurang ${missingDemoCount} Klip Demo lagi (${demoStockCount}/${requiredScriptCount} skrip)`;
      }
      if (missingDetailCount > 0) {
        return `Kurang ${missingDetailCount} Klip Detail lagi (${detailStockCount}/${requiredScriptCount} skrip)`;
      }
    }
    return `Butuh minimal ${requiredScriptCount} footage untuk ${requiredScriptCount} skrip (tersedia ${singleStockCount}/${requiredScriptCount})`;
  }, [
    quotaGateBlocked,
    auto_pair_preview.preflight_gate?.blocking_issues,
    useMultiQuota,
    missingDemoCount,
    missingDetailCount,
    requiredScriptCount,
    demoStockCount,
    detailStockCount,
    singleStockCount,
  ]);

  const multiMissingBoth =
    quotaGateBlocked ||
    (useMultiQuota && hasPendingWorkForGate && (demoClips.length === 0 || detailClips.length === 0));
  const totalActionable = quotaGateBlocked
    ? 0
    : readyToPairCount > 0
      ? readyToPairCount
      : activeOrPendingVideos;
  const demoDurTotal = visibleDemoClips.reduce((acc, c) => acc + (c.durasi || 0), 0);
  const detailDurTotal = visibleDetailClips.reduce((acc, c) => acc + (c.durasi || 0), 0);
  const hybridDurTotal = visibleHybridClips.reduce((acc, c) => acc + (c.durasi || 0), 0);
  const consumedDemoDurTotal = consumedDemoClips.reduce((acc, c) => acc + (c.durasi || 0), 0);
  const consumedDetailDurTotal = consumedDetailClips.reduce((acc, c) => acc + (c.durasi || 0), 0);
  const consumedHybridDurTotal = consumedHybridClips.reduce((acc, c) => acc + (c.durasi || 0), 0);
  const uniqueVideosAvail =
    auto_pair_preview.ringkasan.unique_videos_available ?? availableFootage.length;
  const voNeededCount = requiredScriptCount || auto_pair_preview.ringkasan.vo_tersedia;
  const hasBatchReady = totalActionable > 0 && !quotaGateBlocked;

  useEffect(() => {
    if (!autoRunAfterUpload || isAnyBucketUploading || busy) return;
    if (!hasBatchReady) {
      setAutoRunAfterUpload(false);
      return;
    }
    setAutoRunAfterUpload(false);
    void handleManualPairAndProcess();
  }, [autoRunAfterUpload, busy, hasBatchReady, isAnyBucketUploading]);

  return (
    <div className="w-full max-w-3xl mx-auto flex-1 flex flex-col gap-4">
      <div className="space-y-4">
        {/* Hidden file inputs (pure upload only — execution is triggered via footer CTA) */}
      <input
        ref={singleFilesInputRef}
        type="file"
        multiple
        accept="video/*,.mp4,.mov,.m4v,.webm"
        className="hidden"
        onChange={(e) => handleFileInputChange(e, 'umum', 'hybrid')}
      />
      <input
        ref={singleFolderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as any)}
        className="hidden"
        onChange={(e) => handleFileInputChange(e, 'umum', 'hybrid')}
      />
      <input
        ref={demoFilesInputRef}
        type="file"
        multiple
        accept="video/*,.mp4,.mov,.m4v,.webm"
        className="hidden"
        onChange={(e) => handleFileInputChange(e, 'demo', 'demo')}
      />
      <input
        ref={demoFolderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as any)}
        className="hidden"
        onChange={(e) => handleFileInputChange(e, 'demo', 'demo')}
      />
      <input
        ref={detailFilesInputRef}
        type="file"
        multiple
        accept="video/*,.mp4,.mov,.m4v,.webm"
        className="hidden"
        onChange={(e) => handleFileInputChange(e, 'detail', 'detail')}
      />
      <input
        ref={detailFolderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as any)}
        className="hidden"
        onChange={(e) => handleFileInputChange(e, 'detail', 'detail')}
      />
      <input
        ref={mixedFilesInputRef}
        type="file"
        multiple
        accept="video/*,.mp4,.mov,.m4v,.webm"
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          if (picked.length > 0) {
            void handleSmartPickedFiles(picked, null, false);
          }
        }}
      />
      <input
        ref={mixedFolderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as any)}
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          if (picked.length > 0) {
            void handleSmartPickedFiles(picked, null, false);
          }
        }}
      />

      {/* Plain Typographic Project Header + VO/SRT Summary */}
      <div className="px-1 py-0.5 space-y-2">
        {syncInfo?.isSyncing && (
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-sky-300">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>Menyinkronkan skrip &amp; Voice Over dari halaman sebelumnya...</span>
          </div>
        )}

        {voItems.length === 0 ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0 flex items-center gap-2 text-xs">
              <Mic className={`w-4 h-4 shrink-0 ${accentTextClass}`} />
              <span className="font-extrabold text-[#0F1E45] dark:text-white truncate">
                VO &amp; .srt Belum Siap
              </span>
              {syncInfo?.syncedScriptsCount ? (
                <span className="text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums whitespace-nowrap">
                  · {syncInfo.syncedScriptsCount} skrip
                </span>
              ) : null}
            </div>
            {syncInfo?.onGenerateMissingVo && !syncInfo?.batchProgress && (
              <button
                type="button"
                data-testid="clipcut-express-generate-vo-btn"
                disabled={busy || syncInfo.isSyncing}
                onClick={syncInfo.onGenerateMissingVo}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 shadow-xs ${accentPrimaryBtnClass}`}
              >
                <Mic className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Buat VO + SRT
                  {syncInfo.syncedScriptsCount ? ` (${syncInfo.syncedScriptsCount})` : ''}
                </span>
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2.5 min-w-0">
              <div className="min-w-0 flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-300 tabular-nums truncate">
                <Mic className={`w-4 h-4 shrink-0 ${accentTextClass}`} />
                <span className="font-extrabold text-[#0F1E45] dark:text-white truncate">
                  {availableVoCount > 0
                    ? `${availableVoCount} Voice Over siap`
                    : `${voItems.length} Voice Over terpasang`}
                </span>
                {availableFootage.length > 0 && (
                  <span className="text-[11px] text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                    · {availableFootage.length} klip
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                {syncInfo?.onGenerateMissingVo &&
                  !syncInfo?.batchProgress &&
                  ((syncInfo.syncedScriptsCount ?? 0) > voItems.length ||
                    syncInfo.hasStaleScripts) && (
                    <button
                      type="button"
                      data-testid="clipcut-express-sync-missing-vo-btn"
                      disabled={busy || syncInfo.isSyncing}
                      onClick={syncInfo.onGenerateMissingVo}
                      className={`min-h-[34px] px-3 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50 ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                    >
                      <Mic className="w-3 h-3 shrink-0" />
                      <span>
                        {syncInfo.hasStaleScripts
                          ? 'Perbarui VO'
                          : `Buat VO (${voItems.length}/${syncInfo.syncedScriptsCount})`}
                      </span>
                    </button>
                  )}

                <button
                  type="button"
                  aria-label={showVoList ? 'Tutup daftar Voice Over' : 'Lihat daftar Voice Over'}
                  onClick={() => setShowVoList((v) => !v)}
                  className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${GLOBAL_THEME_SURFACES.mutedBtn}`}
                >
                  <span>{showVoList ? 'Tutup' : 'Lihat Daftar'}</span>
                  {showVoList ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {showVoList && (
              <div className="pt-2 border-t border-slate-200/70 dark:border-zinc-800 space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {voItems.map((vo, voIdx) => {
                  const hasSrt = Boolean(vo.script_file?.toLowerCase().endsWith('.srt'));
                  const cleanVoTitle = formatConsistentScriptTitle({
                    order: voIdx + 1,
                    rawTitle: vo.filename,
                  });
                  return (
                    <div
                      key={vo.id}
                      className={`${GLOBAL_THEME_SURFACES.neutralSubCard} px-3 py-2 flex items-center justify-between gap-2`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Mic className={`w-3.5 h-3.5 shrink-0 ${accentTextClass}`} />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#0F1E45] dark:text-white truncate">
                            {cleanVoTitle}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400 flex items-center gap-2.5 tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3 text-slate-400" />
                              <span>{fmtDurasi(vo.durasi)}</span>
                            </span>
                            {vo.script_file && (
                              <span
                                title={hasSrt ? 'Subtitle .srt akurat tersedia' : vo.script_file}
                                className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold"
                              >
                                <Captions className="w-3.5 h-3.5" />
                                <span>{hasSrt ? 'SRT' : vo.script_file}</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <span
                        className={`text-[11px] font-bold shrink-0 ${
                          vo.status === 'available'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : vo.status === 'reserved'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-400 dark:text-zinc-500'
                        }`}
                      >
                        {vo.status === 'available'
                          ? 'Siap'
                          : vo.status === 'reserved'
                            ? 'Diproses'
                            : 'Selesai'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Main Card: Pola Footage & Unggah Klip */}
      <SectionCard title="Unggah Footage Video">
        <div className="space-y-4">
          {/* Pola footage: keputusan lanjutan, bawaan sistem dipakai */}
          <details className="group" data-testid="clipcut-pattern-advanced">
            <summary className="cursor-pointer text-[11px] font-bold text-slate-500 dark:text-zinc-400 hover:text-[#0F1E45] dark:hover:text-white list-none">
              Lanjutan: pola footage ({shootingMode === 'single_per_video' ? '1 Klip / Video' : 'Demo + Detail'})
            </summary>
          <div className="space-y-1.5 mt-2" data-testid="clipcut-phase-pattern-select">
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800" role="radiogroup" aria-label="Pola Video Produk">
              <button
                type="button"
                role="radio"
                aria-checked={shootingMode === 'single_per_video'}
                data-testid="clipcut-mode-single"
                disabled={busy || modeUpdating}
                onClick={() => void handleSelectShootingMode('single_per_video')}
                className={`px-3 py-2.5 rounded-lg text-left transition-all cursor-pointer disabled:opacity-60 flex items-center justify-between gap-2 ${
                  shootingMode === 'single_per_video'
                    ? 'bg-white dark:bg-zinc-800 text-[#0F1E45] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-[#0F1E45] dark:hover:text-white'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-extrabold truncate">1 Klip / Video</div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                    1 video utuh
                  </div>
                </div>
                {shootingMode === 'single_per_video' && (
                  <Check className={`w-3.5 h-3.5 shrink-0 ${accentTextClass}`} />
                )}
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={shootingMode === 'multi_demo_detail'}
                data-testid="clipcut-mode-multi"
                disabled={busy || modeUpdating}
                onClick={() => void handleSelectShootingMode('multi_demo_detail')}
                className={`px-3 py-2.5 rounded-lg text-left transition-all cursor-pointer disabled:opacity-60 flex items-center justify-between gap-2 ${
                  shootingMode === 'multi_demo_detail'
                    ? 'bg-white dark:bg-zinc-800 text-[#0F1E45] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-[#0F1E45] dark:hover:text-white'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-extrabold truncate">Demo + Detail</div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                    Gabung 2+ klip
                  </div>
                </div>
                {shootingMode === 'multi_demo_detail' && (
                  <Check className={`w-3.5 h-3.5 shrink-0 ${accentTextClass}`} />
                )}
              </button>
            </div>
            {modeUpdating && (
              <div className={`inline-flex items-center gap-1 text-[11px] font-semibold ${accentTextClass}`}>
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Menyimpan pola...</span>
              </div>
            )}
          </div>
          </details>

          {/* Reuse Product Footage Banner (Batch 2+ without re-upload) */}
          {relatedProductClips.length > 0 && (
            <div
              data-testid="clipcut-reuse-product-footage-banner"
              className="rounded-xl border border-blue-200/90 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/35 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-extrabold text-[#0F1E45] dark:text-white flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400 shrink-0" />
                  <span>
                    {relatedProductClips.length} footage produk ini tersedia dari batch sebelumnya
                  </span>
                </p>
                <p className="text-[11px] text-slate-600 dark:text-zinc-300">
                  Pakai ulang langsung tanpa upload ulang — hasil edit dan hook tetap dibedakan otomatis.
                </p>
              </div>
              <button
                type="button"
                data-testid="clipcut-reuse-product-footage-btn"
                disabled={busy || importingRelatedClips}
                onClick={() => void handleReuseAllProductFootage()}
                className="interactive-btn min-h-[36px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-zinc-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {importingRelatedClips ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {importingRelatedClips
                    ? 'Mengambil footage...'
                    : `Pakai Ulang (${relatedProductClips.length})`}
                </span>
              </button>
            </div>
          )}

          {/* Direct Drag-and-Drop Dashed Upload Dropzones */}
          <div className="space-y-3" data-testid="clipcut-phase-upload">
            {(() => {
              const renderUniformBucketCard = (opts: {
                title: string;
                clips: LedgerEntry[];
                consumedClips: LedgerEntry[];
                totalDur: number;
                consumedDur: number;
                progress: { count: number; pct: number; activeName: string } | null;
                emptyLabel: string;
                hasClipsLabel: string;
                filesTestId: string;
                folderTestId: string;
                filesRef: React.RefObject<HTMLInputElement | null>;
                folderRef: React.RefObject<HTMLInputElement | null>;
                bucket: 'umum' | 'demo' | 'detail';
                mediaRole: MediaRole;
              }) => {
                const isOff = opts.clips.length > 0;
                const isCompletedOnly = !isOff && opts.consumedClips.length > 0;
                const isDragActive = dragHoverBucket === opts.bucket && !busy;
                const displayClips = isOff ? opts.clips : opts.consumedClips;
                const folderGlowCls = isCreator
                  ? 'text-violet-600 hover:text-violet-700 hover:bg-violet-500/10 dark:text-violet-400 dark:hover:text-violet-300'
                  : 'text-blue-600 hover:text-blue-700 hover:bg-blue-500/10 dark:text-sky-400 dark:hover:text-sky-300';

                return (
                  <div
                    onDragEnter={(e) => {
                      e.preventDefault();
                      if (busy) return;
                      dragDepthRef.current[opts.bucket] += 1;
                      setDragHoverBucket(opts.bucket);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (!busy && e.dataTransfer) {
                        e.dataTransfer.dropEffect = 'copy';
                      }
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      dragDepthRef.current[opts.bucket] = Math.max(
                        0,
                        dragDepthRef.current[opts.bucket] - 1
                      );
                      if (dragDepthRef.current[opts.bucket] === 0) {
                        setDragHoverBucket((prev) => (prev === opts.bucket ? null : prev));
                      }
                    }}
                    onDrop={async (e) => {
                      e.preventDefault();
                      dragDepthRef.current[opts.bucket] = 0;
                      setDragHoverBucket((prev) => (prev === opts.bucket ? null : prev));
                      if (busy) return;
                      const dropped = await extractFilesFromDataTransfer(e.dataTransfer);
                      if (dropped.length > 0) {
                        handleDirectBucketUpload(dropped, opts.bucket, opts.mediaRole);
                      }
                    }}
                    className={`rounded-xl border p-3.5 space-y-2.5 flex flex-col transition-colors ${
                      isDragActive
                        ? 'bg-emerald-50/75 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-600'
                        : 'bg-slate-50/90 dark:bg-zinc-900/55 border-slate-200/80 dark:border-zinc-800/80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 min-h-[20px]">
                      <span className="text-xs font-extrabold text-[#0F1E45] dark:text-white inline-flex items-center gap-1.5">
                        <span>{opts.title}</span>
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums whitespace-nowrap">
                        {requiredScriptCount > 0 ? (
                          <>
                            <span
                              className={
                                opts.clips.length >= requiredScriptCount
                                  ? 'font-bold text-emerald-600 dark:text-emerald-400'
                                  : 'font-bold text-amber-600 dark:text-amber-400'
                              }
                            >
                              {opts.clips.length}/{requiredScriptCount} Klip ·{' '}
                              {opts.clips.length >= requiredScriptCount
                                ? 'Siap'
                                : `kurang ${requiredScriptCount - opts.clips.length}`}
                            </span>{' '}
                            · {fmtDurasi(opts.totalDur)}
                          </>
                        ) : isCompletedOnly ? (
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">
                            {opts.consumedClips.length} Klip Selesai · {fmtDurasi(opts.consumedDur)}
                          </span>
                        ) : (
                          <>
                            <span>{opts.clips.length} Klip</span> · {fmtDurasi(opts.totalDur)}
                          </>
                        )}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <button
                        type="button"
                        data-testid={opts.filesTestId}
                        disabled={busy}
                        onClick={() => openFilePicker(opts.filesRef)}
                        className={`interactive-press group relative overflow-hidden w-full rounded-xl border-2 border-dashed px-4 transition-all disabled:opacity-50 cursor-pointer flex flex-col items-center justify-center text-center gap-1.5 ${
                          isOff || isCompletedOnly ? 'min-h-[84px] py-3' : 'min-h-[112px] py-4'
                        } ${
                          isDragActive
                            ? 'border-emerald-500 dark:border-emerald-400 bg-emerald-500/18 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 ring-2 ring-emerald-500/25'
                            : !isOff && !isCompletedOnly
                              ? 'border-emerald-400/80 dark:border-emerald-600/75 bg-emerald-500/8 hover:bg-emerald-500/15 hover:border-emerald-500 text-emerald-800 dark:text-emerald-200'
                              : 'border-slate-300/95 dark:border-zinc-700 bg-white/75 dark:bg-zinc-950/45 hover:border-emerald-500/75 hover:bg-emerald-500/8 text-slate-700 dark:text-zinc-200'
                        }`}
                      >
                        {opts.progress && (
                          <>
                            <span
                              aria-hidden="true"
                              className="absolute inset-y-0 left-0 bg-emerald-500/20 dark:bg-emerald-400/20 transition-all duration-150 pointer-events-none"
                              style={{ width: `${opts.progress.pct}%` }}
                            />
                            <span
                              aria-hidden="true"
                              className="absolute bottom-0 left-0 h-[3px] bg-emerald-600 dark:bg-emerald-400 transition-all duration-150 pointer-events-none"
                              style={{ width: `${opts.progress.pct}%` }}
                            />
                          </>
                        )}
                        <span
                          className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center transition-transform group-hover:scale-105 ${
                            isDragActive || (!isOff && !isCompletedOnly)
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'bg-slate-200/80 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                          }`}
                        >
                          {opts.progress ? (
                            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          ) : (
                            <Upload className="w-4 h-4 shrink-0" />
                          )}
                        </span>
                        <span className="relative z-10 text-xs font-extrabold leading-tight">
                          {opts.progress
                            ? `Mengunggah ${opts.progress.count} video · ${opts.progress.pct}%`
                            : isDragActive
                              ? 'Lepaskan file video di sini'
                              : isOff || isCompletedOnly
                                ? opts.hasClipsLabel
                                : opts.emptyLabel}
                        </span>
                        {!opts.progress && (
                          <span className="relative z-10 text-[11px] font-medium text-slate-500 dark:text-zinc-400 leading-snug max-w-[240px]">
                            {isDragActive
                              ? `Video langsung masuk ke kolom ${opts.title}`
                              : isCompletedOnly
                                ? 'Sudah dipakai render · Seret video ke sini atau klik untuk tambah'
                                : 'Seret file video (.mp4 / .mov) ke area ini atau klik untuk unggah'}
                          </span>
                        )}
                      </button>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] font-medium text-slate-400 dark:text-zinc-500">
                          Format: .mp4 / .mov
                        </span>
                        <button
                          type="button"
                          data-testid={opts.folderTestId}
                          disabled={busy}
                          onClick={() => openFolderPicker(opts.folderRef)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11.5px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${folderGlowCls}`}
                        >
                          <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                          <span>Pilih dari Folder</span>
                        </button>
                      </div>
                    </div>

                    {displayClips.length > 0 && (
                      <div className="max-h-44 overflow-y-auto divide-y divide-slate-200/65 dark:divide-zinc-800/75 rounded-xl bg-white/85 dark:bg-zinc-950/40 border border-slate-200/75 dark:border-zinc-800/75 px-3">
                        {displayClips.map((entry) => {
                          const isConsumed = isEntryConsumed(entry);
                          const isDraft = isEntryUnrenderedDraft(entry);
                          const isFlagged = entry.usable === false && !entry.manual_usable_override;
                          return (
                            <div
                              key={entry.id}
                              className="flex items-center justify-between gap-2 py-2 text-left text-[11.5px]"
                            >
                              <div className="min-w-0 flex items-center gap-1.5 flex-1">
                                <span
                                  title={isFlagged ? entry.unusable_reason || 'Klip perlu dicek' : entry.filename}
                                  className={`truncate font-semibold ${
                                    isFlagged
                                      ? 'text-amber-700 dark:text-amber-400'
                                      : isDraft
                                        ? 'text-sky-700 dark:text-sky-400'
                                        : isConsumed
                                          ? 'text-slate-600 dark:text-zinc-300'
                                          : 'text-emerald-700 dark:text-emerald-400'
                                  }`}
                                >
                                  {entry.filename}
                                </span>
                                {isConsumed ? (
                                  <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                                    Selesai
                                  </span>
                                ) : isDraft ? (
                                  <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-500/12 text-sky-700 dark:text-sky-300">
                                    Di Draft
                                  </span>
                                ) : isFlagged ? (
                                  <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/12 text-amber-700 dark:text-amber-300">
                                    Perlu Cek
                                  </span>
                                ) : (
                                  <CheckCircle2
                                    aria-label="Berhasil diunggah"
                                    className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                                  />
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {isDraft && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleReleaseClip(entry)}
                                    className="px-1.5 py-0.5 rounded bg-sky-500/10 hover:bg-sky-500/20 text-[10px] font-bold text-sky-700 dark:text-sky-300 cursor-pointer"
                                    title="Kembalikan klip ini dari draft ke stok siap pakai"
                                  >
                                    Pulihkan
                                  </button>
                                )}
                                {isFlagged && !isConsumed && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleForceUsableClip(entry)}
                                    className="px-1.5 py-0.5 rounded bg-amber-500/12 hover:bg-amber-500/22 text-[10px] font-bold text-amber-700 dark:text-amber-300 cursor-pointer"
                                    title="Tetap izinkan klip ini dipakai saat generate"
                                  >
                                    Tetap Pakai
                                  </button>
                                )}
                                <span className="text-[10.5px] text-slate-500 dark:text-zinc-400 tabular-nums">
                                  {fmtDurasi(entry.durasi)}
                                </span>
                                {!isConsumed && (
                                  <button
                                    type="button"
                                    aria-label={`Hapus ${entry.filename}`}
                                    disabled={busy}
                                    onClick={() => void handleDeleteClip(entry)}
                                    className="p-1 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-40 cursor-pointer transition-colors"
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
                );
              };

              if (shootingMode === 'single_per_video') {
                return renderUniformBucketCard({
                  title: 'Video Footage Utama',
                  clips: visibleHybridClips,
                  consumedClips: consumedHybridClips,
                  totalDur: hybridDurTotal,
                  consumedDur: consumedHybridDurTotal,
                  progress: bucketProgress.umum,
                  emptyLabel: 'Klik untuk Unggah Footage',
                  hasClipsLabel: '+ Tambah Video Footage',
                  filesTestId: 'clipcut-upload-single-files',
                  folderTestId: 'clipcut-upload-single-folder',
                  filesRef: singleFilesInputRef,
                  folderRef: singleFolderInputRef,
                  bucket: 'umum',
                  mediaRole: 'hybrid',
                });
              }

              return (
                <div className="space-y-3">
                  <div className="flex items-center justify-center">
                    <button
                      type="button"
                      data-testid="clipcut-toggle-mixed-ai-btn"
                      onClick={() => setShowMixedAiUpload((v) => !v)}
                      className={`text-[11px] font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer ${accentTextClass}`}
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>
                        {showMixedAiUpload
                          ? 'Tutup unggah campuran'
                          : 'Unggah campuran & pilah otomatis'}
                      </span>
                    </button>
                  </div>

                  {showMixedAiUpload && (
                    <div className="p-3 rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/40 space-y-2 animate-page-enter">
                      <button
                        type="button"
                        data-testid="clipcut-express-pick-files"
                        disabled={busy}
                        onClick={() => openFilePicker(mixedFilesInputRef)}
                        className={`interactive-press min-h-[42px] w-full px-3.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                      >
                        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                        <span>Pilih Video Campuran (.mp4 / .mov)</span>
                      </button>

                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <SwitchField
                          label="Analisis AI Visual Klip"
                          checked={useAiVision}
                          onChange={setUseAiVision}
                          disabled={busy}
                        />
                        <button
                          type="button"
                          data-testid="clipcut-express-pick-folder"
                          disabled={busy}
                          onClick={() => openFolderPicker(mixedFolderInputRef)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11.5px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                            isCreator
                              ? 'text-violet-600 hover:text-violet-700 hover:bg-violet-500/10 dark:text-violet-400'
                              : 'text-blue-600 hover:text-blue-700 hover:bg-blue-500/10 dark:text-sky-400'
                          }`}
                        >
                          <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                          <span>Pilih Folder Campuran</span>
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="flex items-center justify-center">
                    <button
                      type="button"
                      data-testid="clipcut-toggle-buckets-advanced"
                      aria-expanded={showBucketAdvanced}
                      onClick={() => setShowBucketAdvanced((v) => !v)}
                      className={`text-[11px] font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer ${accentTextClass}`}
                    >
                      <span>
                        {showBucketAdvanced
                          ? 'Tutup Lanjutan ember Demo/Detail'
                          : 'Lanjutan: ember Demo/Detail'}
                      </span>
                      {showBucketAdvanced ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>
                  </div>

                  {showBucketAdvanced && (
                    <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
                    {renderUniformBucketCard({
                      title: 'Klip Demo',
                      clips: visibleDemoClips,
                      consumedClips: consumedDemoClips,
                      totalDur: demoDurTotal,
                      consumedDur: consumedDemoDurTotal,
                      progress: bucketProgress.demo,
                      emptyLabel: 'Klik untuk Unggah Klip Demo',
                      hasClipsLabel: '+ Tambah Klip Demo',
                      filesTestId: 'clipcut-upload-demo-btn',
                      folderTestId: 'clipcut-upload-demo-folder',
                      filesRef: demoFilesInputRef,
                      folderRef: demoFolderInputRef,
                      bucket: 'demo',
                      mediaRole: 'demo',
                    })}
                    {renderUniformBucketCard({
                      title: 'Klip Detail',
                      clips: visibleDetailClips,
                      consumedClips: consumedDetailClips,
                      totalDur: detailDurTotal,
                      consumedDur: consumedDetailDurTotal,
                      progress: bucketProgress.detail,
                      emptyLabel: 'Klik untuk Unggah Klip Detail',
                      hasClipsLabel: '+ Tambah Klip Detail',
                      filesTestId: 'clipcut-upload-detail-btn',
                      folderTestId: 'clipcut-upload-detail-folder',
                      filesRef: detailFilesInputRef,
                      folderRef: detailFolderInputRef,
                      bucket: 'detail',
                      mediaRole: 'detail',
                    })}
                  </div>

                  {(availableFootage.length > 0 || Boolean(detail.stage4_blueprint_summary?.segments?.length)) && (
                    <BlueprintSyncPanel
                      title={
                        detail.stage4_blueprint_summary?.segments?.length
                          ? 'Sinkronisasi Panduan Visual Tahap 4 → 5'
                          : 'Cek Kesiapan 4 Bagian Panduan Visual'
                      }
                      compact
                      defaultExpanded={Boolean(detail.stage4_blueprint_summary?.segments?.length)}
                      stage4Summary={detail.stage4_blueprint_summary || null}
                      preflight={
                        availableFootage.length > 0
                          ? evaluatePanduanVisualPreflight({
                              clips: availableFootage.map((e) => ({
                                file: e.filename,
                                role: e.media_role || (e.bucket === 'detail' ? 'detail' : e.bucket === 'demo' ? 'demo' : 'umum'),
                                usable: e.usable !== false,
                                shot_type: e.bucket === 'detail' ? 'close-up' : null,
                                motion_score: e.motion_score ?? null,
                                macro_detail_quality: e.macro_detail_quality ?? null,
                              })),
                              blueprintSegments: detail.stage4_blueprint_summary?.segments?.map((s) => ({
                                name: s.name,
                                visual_direction: s.visual_direction,
                              })),
                            })
                          : null
                      }
                    />
                  )}

                    </>
                  )}

                </div>
              );
            })()}
          </div>

          {/* 1 Crisp Readiness Line + Simplified Clip List */}
          {(footageItems.length > 0 || hasBatchReady) && (
            <div className="pt-3.5 border-t border-slate-200/70 dark:border-zinc-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-slate-600 dark:text-zinc-300 flex items-center gap-2 flex-wrap tabular-nums">
                  <span className="font-extrabold text-[#0F1E45] dark:text-white">
                    {!quotaGateBlocked && readyToPairCount > 0
                      ? `Siap merakit ${readyToPairCount} video`
                      : !quotaGateBlocked && activeOrPendingVideos > 0
                        ? `${activeOrPendingVideos} video siap diproses`
                        : quotaBlockingMessage
                          ? quotaBlockingMessage
                          : renderableVideosCount > 0
                            ? `${renderableVideosCount} video sudah selesai dirender`
                            : 'Menunggu pasangan VO & footage'}
                  </span>
                  {voNeededCount > 0 && (
                    <span
                      data-testid="clipcut-unique-video-ratio"
                      className={`text-[11px] font-semibold ${
                        !quotaGateBlocked
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      ·{' '}
                      {useMultiQuota
                        ? `Demo ${demoStockCount}/${voNeededCount} · Detail ${detailStockCount}/${voNeededCount}`
                        : `${singleStockCount}/${voNeededCount} klip`}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap ml-auto">
                  {footageItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowClipRoles((v) => !v)}
                      className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${GLOBAL_THEME_SURFACES.mutedBtn}`}
                    >
                      <span className="tabular-nums">
                        {showClipRoles ? 'Tutup klip' : `Atur klip (${footageItems.length})`}
                      </span>
                      {showClipRoles ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}

                  {auto_pair_preview.siap_dibuat.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowPairDetails((v) => !v)}
                      className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${GLOBAL_THEME_SURFACES.mutedBtn}`}
                    >
                      <span>
                        {showPairDetails ? 'Tutup pasangan' : 'Lihat pasangan'}
                      </span>
                      {showPairDetails ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* Simplified Clip Role List with 1 Cyclic Role Pill */}
              {showClipRoles && footageItems.length > 0 && (
                <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                  {footageItems.map((entry) => {
                    const activeRole: 'demo' | 'detail' | 'hybrid' =
                      entry.bucket === 'demo'
                        ? 'demo'
                        : entry.bucket === 'detail'
                          ? 'detail'
                          : 'hybrid';
                    const nextRole: 'demo' | 'detail' | 'hybrid' =
                      activeRole === 'demo'
                        ? 'detail'
                        : activeRole === 'detail'
                          ? 'hybrid'
                          : 'demo';
                    const roleLabel =
                      activeRole === 'demo'
                        ? 'Demo'
                        : activeRole === 'detail'
                          ? 'Detail'
                          : '1-Shot';
                    return (
                      <div
                        key={entry.id}
                        className={`${GLOBAL_THEME_SURFACES.neutralSubCard} px-3 py-2 flex items-center justify-between gap-2.5`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <Film className={`w-3.5 h-3.5 shrink-0 ${accentTextClass}`} />
                          <span className="text-xs font-bold text-[#0F1E45] dark:text-white truncate">
                            {entry.filename}
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums shrink-0">
                            {fmtDurasi(entry.durasi)}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isEntryUnrenderedDraft(entry) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleReleaseClip(entry)}
                              className="min-h-[30px] px-2 rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300 text-[10.5px] font-bold cursor-pointer"
                            >
                              Pulihkan
                            </button>
                          )}
                          {entry.usable === false && !entry.manual_usable_override && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleForceUsableClip(entry)}
                              className="min-h-[30px] px-2 rounded-lg bg-amber-500/12 text-amber-700 dark:text-amber-300 text-[10.5px] font-bold cursor-pointer"
                            >
                              Tetap Pakai
                            </button>
                          )}
                          {!isEntryConsumed(entry) ? (
                            <button
                              type="button"
                              disabled={busy}
                              title="Klik untuk ganti peran klip (Demo → Detail → 1-Shot)"
                              onClick={() => void handleSwitchClipRole(entry, nextRole)}
                              className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                isCreator
                                  ? 'border-violet-300 dark:border-violet-700 bg-violet-500/10 text-violet-700 dark:text-violet-300'
                                  : 'border-blue-300 dark:border-sky-700 bg-blue-500/10 text-blue-700 dark:text-sky-300'
                              }`}
                            >
                              <span>{roleLabel}</span>
                              <ChevronDown className="w-3 h-3 opacity-70" />
                            </button>
                          ) : (
                            <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 px-2">
                              Selesai
                            </span>
                          )}

                          {!isEntryConsumed(entry) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeleteClip(entry)}
                              title="Hapus klip"
                              className="min-h-[32px] min-w-[32px] rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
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

                  {/* Collapsed Pairing Preview */}
                  {showPairDetails && auto_pair_preview.siap_dibuat.length > 0 && (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {auto_pair_preview.siap_dibuat.map((item, idx) => {
                        const clipNames = [
                          ...item.demo.map((d) => `Demo: ${d.filename}`),
                          ...item.detail.map((d) => `Detail: ${d.filename}`),
                          ...item.umum.map((u) => `1-Shot: ${u.filename}`),
                        ];
                        const cleanPairVo = formatConsistentScriptTitle({
                          order: idx + 1,
                          rawTitle: item.vo.filename,
                        });
                        return (
                          <div
                            key={item.vo.id}
                            className={`${GLOBAL_THEME_SURFACES.neutralSubCard} px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-[#0F1E45] dark:text-white truncate tabular-nums">
                                {cleanPairVo} ({fmtDurasi(item.vo.durasi)})
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                                {clipNames.join(' · ')}
                              </div>
                            </div>
                            <span className={`text-[11px] font-semibold whitespace-nowrap shrink-0 ${accentTextClass}`}>
                              {describeStrategyLabel(item)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Pre-Flight Gate & Dual-Footage Contract Notices */}
                  {(() => {
                    if (!hasPendingWorkForGate) return null;
                    const gate = auto_pair_preview.preflight_gate;
                    const blockingIssues =
                      gate?.blocking_issues && gate.blocking_issues.length > 0
                        ? gate.blocking_issues
                        : quotaBlockingMessage
                          ? [quotaBlockingMessage]
                          : [];
                    const warningList =
                      gate?.warnings && gate.warnings.length > 0
                        ? gate.warnings
                        : auto_pair_preview.dual_footage_warnings || [];
                    const actions = gate?.recommended_actions || [];
                    const isBlocked = gate?.status === 'blocked' || quotaGateBlocked;
                    const sharedReuseCount = auto_pair_preview.ringkasan.shared_reuse_count || 0;
                    const showSharePoolInfo =
                      !isBlocked &&
                      !isStrictPolicyGlobal &&
                      (sharedReuseCount > 0 ||
                        (requiredScriptCount > 1 &&
                          availableFootage.length > 0 &&
                          availableFootage.length < requiredScriptCount));
                    if (
                      blockingIssues.length === 0 &&
                      !(auto_pair_preview.dual_footage_valid === false && warningList.length > 0) &&
                      !showSharePoolInfo
                    ) {
                      return null;
                    }
                    if (
                      showSharePoolInfo &&
                      blockingIssues.length === 0 &&
                      !(auto_pair_preview.dual_footage_valid === false && warningList.length > 0)
                    ) {
                      return (
                        <div
                          data-testid="clipcut-share-pool-notice"
                          className="px-3.5 py-2.5 rounded-xl border border-sky-300/80 dark:border-sky-800/70 bg-sky-50/85 dark:bg-sky-950/30 text-sky-900 dark:text-sky-200 text-[11px] space-y-0.5"
                        >
                          <div className="font-extrabold">
                            Mode Pool Bersama Aktif · {requiredScriptCount} Video dari {availableFootage.length} Footage
                          </div>
                          <div>
                            Seluruh adegan dari Demo &amp; Detail digabung sebagai satu pustaka. Analisis cukup 1x dan setiap skrip otomatis dibedakan (terutama Hook &amp; potongan waktu).
                          </div>
                        </div>
                      );
                    }
                    return (
                      <div
                        data-testid="clipcut-dual-footage-warning"
                        className={`px-3.5 py-3 rounded-xl border text-[11px] space-y-2 ${
                          isBlocked
                            ? 'border-rose-300 dark:border-rose-800/80 bg-rose-50/90 dark:bg-rose-950/35 text-rose-900 dark:text-rose-200'
                            : 'border-amber-300 dark:border-amber-800/80 bg-amber-50/85 dark:bg-amber-950/35 text-amber-900 dark:text-amber-200'
                        }`}
                      >
                        <div className="font-extrabold">
                          {isBlocked
                            ? 'Syarat Minimal Footage Belum Terpenuhi'
                            : 'Peringatan Keseimbangan Kategori Demo + Detail'}
                        </div>
                        <div className="space-y-1">
                          {(isBlocked ? blockingIssues : warningList).map((msg, idx) => (
                            <div key={idx}>{msg}</div>
                          ))}
                        </div>
                        {actions.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            {actions.includes('upload_footage') && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => singleFilesInputRef.current?.click()}
                                className="h-7 px-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-current/25 font-bold hover:opacity-90 cursor-pointer"
                              >
                                Unggah Footage Utama
                              </button>
                            )}
                            {actions.includes('upload_demo') && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => demoFilesInputRef.current?.click()}
                                className="h-7 px-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-current/25 font-bold hover:opacity-90 cursor-pointer"
                              >
                                Unggah Klip Demo
                              </button>
                            )}
                            {actions.includes('upload_detail') && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => detailFilesInputRef.current?.click()}
                                className="h-7 px-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-current/25 font-bold hover:opacity-90 cursor-pointer"
                              >
                                Unggah Klip Detail
                              </button>
                            )}
                            {actions.includes('switch_single_per_video') && (
                              <button
                                type="button"
                                disabled={busy || modeUpdating}
                                onClick={() => void handleSelectShootingMode('single_per_video')}
                                className="h-7 px-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-current/25 font-bold hover:opacity-90 cursor-pointer"
                              >
                                Ubah ke 1 Klip / Video
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Shortage Notices if any */}
                  {auto_pair_preview.sisa_vo_kurang.length > 0 && (
                    <div className="space-y-1">
                      {auto_pair_preview.sisa_vo_kurang.map((miss, missIdx) => (
                        <div
                          key={miss.vo.id}
                          className="px-3 py-2 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2"
                        >
                          <span className="font-bold truncate">
                            {formatConsistentScriptTitle({
                              order: missIdx + 1,
                              rawTitle: miss.vo.filename,
                            })}
                          </span>
                          <span className="shrink-0">{miss.alasan}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
          </div>
      </SectionCard>

      {/* Gaya edit (Lanjutan): lipat bawaan, dibuka manual sebelum render */}
      {(() => {
        const showExpandedPresets = styleCardExpanded;
        return (
          <section
            data-testid="clipcut-quick-style-presets"
            aria-label="Pilih Gaya Edit Video"
            className={`${GLOBAL_THEME_SURFACES.card} overflow-hidden`}
          >
            <div className="px-4 py-3 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <Sliders className={`w-4 h-4 shrink-0 ${accentTextClass}`} />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-extrabold text-[#0F1E45] dark:text-white">
                      Gaya Edit Video
                    </span>
                    {!showExpandedPresets && (
                      <span className={`text-[11px] font-bold ${accentTextClass} truncate`}>
                        · {editStyleLabel}
                      </span>
                    )}
                    {styleUpdating && <Loader2 className={`w-3 h-3 animate-spin ${accentTextClass}`} />}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {showExpandedPresets && onOpenCampaignSettings && (
                  <button
                    type="button"
                    data-testid="clipcut-open-campaign-settings-btn"
                    onClick={onOpenCampaignSettings}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${GLOBAL_THEME_SURFACES.mutedBtn}`}
                  >
                    <span>Atur detail</span>
                  </button>
                )}
                {(
                  <button
                    type="button"
                    onClick={() => setStyleCardExpanded((v) => !v)}
                    className="text-xs font-bold text-slate-500 dark:text-zinc-400 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <span>{styleCardExpanded ? 'Tutup' : 'Pilih Gaya'}</span>
                    {styleCardExpanded ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                )}
              </div>
            </div>

            {showExpandedPresets && (
              <div className="px-3.5 pb-3.5 pt-1 border-t border-slate-200/70 dark:border-zinc-800 space-y-2 animate-page-enter">
                <div className="flex items-stretch gap-1.5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-0.5 sm:grid sm:grid-cols-5 sm:overflow-visible sm:pb-0">
                  {EDIT_STYLE_PRESETS.map((presetDef) => {
                    const isSelected = effectiveStyleId === presetDef.id;
                    const isRecommended = recommendedStyle.preset_id === presetDef.id;
                    return (
                      <button
                        key={presetDef.id}
                        type="button"
                        data-testid={`clipcut-style-preset-${presetDef.id}`}
                        disabled={busy || styleUpdating}
                        aria-pressed={isSelected}
                        onClick={() => void handleSelectQuickEditStyle(presetDef)}
                        className={`interactive-press min-w-[136px] shrink-0 snap-start sm:min-w-0 sm:shrink px-2.5 py-2 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-60 flex flex-col justify-between gap-0.5 ${
                          isSelected
                            ? isCreator
                              ? 'border-violet-600 dark:border-violet-400 bg-violet-50/90 dark:bg-violet-950/45 ring-1 ring-violet-500/20'
                              : 'border-blue-600 dark:border-sky-400 bg-blue-50/90 dark:bg-sky-950/45 ring-1 ring-blue-500/20'
                            : 'border-slate-200/90 dark:border-zinc-800 bg-slate-50/75 dark:bg-zinc-900/50 hover:border-slate-300 dark:hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 min-w-0">
                          <span className="text-[11.5px] font-extrabold text-[#0F1E45] dark:text-white truncate">
                            {presetDef.nama}
                          </span>
                          {isSelected && (
                            <Check className={`w-3.5 h-3.5 shrink-0 ${accentTextClass}`} />
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-1 text-[10px] leading-tight">
                          <span className="text-slate-500 dark:text-zinc-400 truncate">
                            {presetDef.badge}
                          </span>
                          {isRecommended && (
                            <span className={`font-bold shrink-0 ${accentTextClass}`}>
                              Saran
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <p className="text-[11px] text-slate-600 dark:text-zinc-300 leading-snug">
                  {activePresetDef
                    ? activePresetDef.deskripsi
                    : 'Pengaturan gaya edit kustom aktif untuk proyek ini.'}
                </p>
              </div>
            )}
          </section>
        );
      })()}

      {/* Single Collapsed Accordion for Setelan & Power-User Options */}
      <div className={`${GLOBAL_THEME_SURFACES.card} overflow-hidden`}>
        <button
          type="button"
          data-testid="clipcut-toggle-advanced-bank"
          onClick={() => setShowBankAdvanced((prev) => !prev)}
          className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 dark:hover:bg-zinc-900/50 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <SlidersHorizontal className={`w-4 h-4 shrink-0 ${accentTextClass}`} />
            <span className="text-xs font-extrabold text-[#0F1E45] dark:text-white truncate">
              Opsi Lanjutan
            </span>
          </div>
          <span className="text-xs font-bold text-slate-500 dark:text-zinc-400 inline-flex items-center gap-1 shrink-0 whitespace-nowrap">
            <span>{showBankAdvanced ? 'Tutup' : 'Buka'}</span>
            {showBankAdvanced ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </span>
        </button>

        {showBankAdvanced && (
          <div className="p-3.5 border-t border-slate-200/70 dark:border-zinc-800 space-y-3">
            {/* Compact Symmetric Icon-First Menu Grid (Sub-drawers closed by default) */}
            <div
              className={`grid gap-2 ${
                !isMobileApp() && !isLocalClipcutMode() ? 'grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {onOpenStudioSettings && (
                <button
                  type="button"
                  data-testid="clipcut-open-studio-settings-btn"
                  onClick={onOpenStudioSettings}
                  title={`Kualitas Render: ${studioQualityLabel}`}
                  className={`min-h-[54px] px-3 py-2 rounded-xl flex items-center gap-2 text-left cursor-pointer transition-colors ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                >
                  <Settings2 className={`w-4 h-4 shrink-0 ${accentTextClass}`} />
                  <span className="min-w-0">
                    <span className="block text-[11.5px] font-extrabold text-[#0F1E45] dark:text-white truncate">
                      Kualitas
                    </span>
                    <span className="block text-[10px] text-slate-500 dark:text-zinc-400 truncate">
                      {studioQualityLabel}
                    </span>
                  </span>
                </button>
              )}

              {!isMobileApp() && !isLocalClipcutMode() && (
                <button
                  type="button"
                  data-testid="clipcut-advanced-folder-toggle"
                  aria-expanded={showAdvancedFolderScan}
                  onClick={() => setShowAdvancedFolderScan((v) => !v)}
                  className={`min-h-[54px] px-3 py-2 rounded-xl flex items-center justify-between gap-1.5 text-left cursor-pointer transition-colors border ${
                    showAdvancedFolderScan
                      ? accentModeSelectedClass
                      : `${GLOBAL_THEME_SURFACES.secondaryBtn}`
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <FolderOpen className={`w-4 h-4 shrink-0 ${accentTextClass}`} />
                    <span className="min-w-0">
                      <span className="block text-[11.5px] font-extrabold text-[#0F1E45] dark:text-white truncate">
                        Scan Folder
                      </span>
                      <span className="block text-[10px] text-slate-500 dark:text-zinc-400 truncate">
                        Server / Lokal
                      </span>
                    </span>
                  </span>
                  {showAdvancedFolderScan ? (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                </button>
              )}
            </div>

            {/* Single-click automatic rendering is always enabled (no 2-step draft wait). */}

            {/* Collapsed Folder Scan Sub-Menu (Opens on click) */}
            {showAdvancedFolderScan && !isMobileApp() && !isLocalClipcutMode() && (
              <div className="pt-2.5 border-t border-slate-200/70 dark:border-zinc-800 flex flex-wrap items-center gap-2 animate-page-enter">
                <input
                  type="text"
                  value={serverFolderPath}
                  onChange={(e) => setServerFolderPath(e.target.value)}
                  placeholder="/path/ke/folder/footage"
                  className={`flex-1 min-w-[180px] h-10 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setDirBrowserOpen(true)}
                  className={`min-h-[40px] px-3 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Jelajahi</span>
                </button>
                <button
                  type="button"
                  disabled={busy || !serverFolderPath.trim()}
                  onClick={() => void handleServerFolderScan()}
                  className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold disabled:opacity-40 whitespace-nowrap cursor-pointer ${accentPrimaryBtnClass}`}
                >
                  Scan
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      </div>

      {/* Uniform Sticky Bottom Action Bar — Centralized Execution Trigger */}
      {(() => {
        const isCampaignRendering = _queue.jobs.some(
          (j) =>
            j.campaign_id === campaign.id &&
            (j.status === 'queued' || j.status === 'running')
        );
        const canGoToResults = renderableVideosCount > 0 || isCampaignRendering;
        let statusHint = 'Unggah minimal 1 footage untuk mulai';
        if (isAnyBucketUploading) {
          statusHint = `Mengunggah ${activeUploadTasks.length} berkas di latar belakang...`;
        } else if (quotaGateBlocked && quotaBlockingMessage) {
          statusHint = quotaBlockingMessage;
        } else if (hasBatchReady) {
          statusHint = `${readyToPairCount || activeOrPendingVideos} video siap dirakit`;
        } else if (footageItems.length === 0) {
          statusHint =
            shootingMode === 'multi_demo_detail'
              ? `Unggah minimal ${requiredScriptCount || 1} Demo & ${requiredScriptCount || 1} Detail`
              : `Unggah minimal ${requiredScriptCount || 1} footage`;
        } else if (renderableVideosCount > 0) {
          statusHint = `${renderableVideosCount} hasil siap`;
        } else {
          statusHint =
            auto_pair_preview.sisa_vo_kurang[0]?.alasan || 'Lengkapi footage untuk lanjut';
        }

        const primaryBatchLabel = isAnyBucketUploading
          ? autoRunAfterUpload
            ? `Antre Render (${activeUploadTasks.length} Berkas)...`
            : `Antrekan Render (${activeUploadTasks.length})`
          : !quotaGateBlocked && readyToPairCount > 0
            ? autoRender
              ? `Buat & Render ${readyToPairCount} Video`
              : `Susun Draft ${readyToPairCount} Video`
            : !quotaGateBlocked && activeOrPendingVideos > 0
              ? `Proses ${activeOrPendingVideos} Video Siap`
              : autoRender
                ? 'Buat & Render Video'
                : 'Susun Draft Video';

        return (
          <div
            data-testid="clipcut-express-sticky-bottom-bar"
            className={GLOBAL_THEME_SURFACES.stickyBottomBar}
          >
            <div className="min-w-0 flex items-center gap-2">
              <span
                data-testid="clipcut-forward-gate-hint"
                className="text-[11px] font-semibold text-slate-600 dark:text-zinc-300 truncate"
              >
                {isAnyBucketUploading && autoRunAfterUpload
                  ? 'Akan otomatis dirakit & dirender begitu unggahan selesai'
                  : statusHint}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0 ml-auto">
              {canGoToResults && (
                <button
                  type="button"
                  data-testid="clipcut-go-to-results-btn"
                  disabled={busy}
                  onClick={onGoToResults}
                  className={`interactive-press min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-40 ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                >
                  <span className="tabular-nums">
                    {renderableVideosCount > 0
                      ? `Hasil & Render (${renderableVideosCount})`
                      : 'Lihat Hasil & Render'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                data-testid="clipcut-run-batch-btn"
                disabled={busy || (!isAnyBucketUploading && !hasBatchReady)}
                onClick={() => {
                  if (isAnyBucketUploading) {
                    setAutoRunAfterUpload((v) => !v);
                    return;
                  }
                  void handleManualPairAndProcess();
                }}
                className={`interactive-press min-h-[40px] px-4 sm:px-5 rounded-xl text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer shadow-xs ${
                  isAnyBucketUploading && autoRunAfterUpload
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {busy || isAnyBucketUploading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Wand2 className="w-4 h-4" />
                )}
                <span>{primaryBatchLabel}</span>
              </button>
            </div>
          </div>
        );
      })()}

      <DirBrowserModal
        open={dirBrowserOpen}
        initialPath={serverFolderPath}
        onSelect={(p) => setServerFolderPath(p)}
        onClose={() => setDirBrowserOpen(false)}
      />
    </div>
  );
};
