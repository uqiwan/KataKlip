/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  History,
  Layers,
  Loader2,
  Mic,
  Music,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import { formatConsistentScriptTitle } from '../../../shared/scriptNaming';
import { clipcutApi } from '../../services/clipcutApi';
import type {
  AssetBucket,
  AutoPairPreview,
  BgmMood,
  CampaignDetailResponse,
  RelatedOldClipItem,
  SmartImportJobSummary,
  VideoUnitSummary,
} from '../../types/clipcut';
import { useRegisterProcessOverlay } from '../../contexts/ProcessOverlayContext';
import { GLOBAL_THEME_SURFACES } from '../../utils/globalDesignTokens';
import { isMobileApp } from '../../utils/api';
import { isLocalClipcutMode } from '../../services/clipcutLocalMode';
import { partitionVideoMp4MovFiles } from '../../utils/clipcutTimelineHelpers';
import {
  notifyUploadBatchCompleted,
  setActiveUploadCount,
} from '../../utils/processNotificationBus';
import { unlockFocusAudioContext } from '../../utils/focusAudioProtocol';
import { ClipCutSmartImportModal } from './ClipCutSmartImportModal';
import { DirBrowserModal, fmtBytes, fmtDurasi } from './ClipCutUiPrimitives';

interface ClipCutBankBahanTabProps {
  detail: CampaignDetailResponse;
  onRefresh: () => void;
  onGoToVideos: () => void;
  onVideoCreated?: (video: VideoUnitSummary) => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const BUCKET_META: Array<{
  id: AssetBucket;
  title: string;
  hint: string;
  accept: string;
}> = [
  {
    id: 'vo',
    title: 'Rekaman Suara (VO) & Skrip',
    hint: 'MP3/WAV/M4A atau .txt skrip (otomatis dipasangkan jika nama mirip)',
    accept: '.mp3,.wav,.m4a,.aac,.ogg,.txt',
  },
  {
    id: 'detail',
    title: 'Klip Detail Produk',
    hint: 'Video MP4/MOV close-up produk, tekstur, kemasan, atau fitur unggulan',
    accept: '.mp4,.mov,video/mp4,video/quicktime',
  },
  {
    id: 'demo',
    title: 'Klip Demo Pemakaian',
    hint: 'Video MP4/MOV pemakaian langsung, before-after, atau hasil nyata',
    accept: '.mp4,.mov,video/mp4,video/quicktime',
  },
  {
    id: 'umum',
    title: 'Klip 1-Shot / B-Roll Umum',
    hint: 'Video MP4/MOV 1-Shot Lengkap (demo + detail sekaligus) atau B-Roll pendukung',
    accept: '.mp4,.mov,video/mp4,video/quicktime',
  },
  {
    id: 'bgm',
    title: 'Musik Latar (BGM)',
    hint: 'Otomatis mengecil (ducking) saat suara narator masuk',
    accept: 'audio/*',
  },
];

export const ClipCutBankBahanTab: React.FC<ClipCutBankBahanTabProps> = ({
  detail,
  onRefresh,
  onGoToVideos,
  onVideoCreated,
  notify,
}) => {
  const { campaign, ledger, auto_pair_preview, bgm_items } = detail;

  interface BankUploadTask {
    id: string;
    bucket: AssetBucket;
    filename: string;
    progress: number;
    status: 'queued' | 'uploading' | 'done' | 'error';
  }
  const [uploadTasks, setUploadTasks] = useState<BankUploadTask[]>([]);
  const uploadQueueRef = useRef<Array<{ id: string; bucket: AssetBucket; file: File }>>([]);
  const activeWorkersRef = useRef(0);
  const bankUploadSuccessCountRef = useRef(0);
  const refreshTimerRef = useRef<number | null>(null);
  const [skipDup, setSkipDup] = useState(true);

  const [smartBusy, setSmartBusy] = useState(false);
  const [smartJob, setSmartJob] = useState<SmartImportJobSummary | null>(null);
  const [smartOpen, setSmartOpen] = useState(false);
  const [useAiVision, setUseAiVision] = useState(true);
  const [localFolderPath, setLocalFolderPath] = useState('');
  const [dirBrowserOpen, setDirBrowserOpen] = useState(false);

  const [apLoading, setApLoading] = useState(false);
  const [previewOverride, setPreviewOverride] = useState<AutoPairPreview | null>(null);

  const [manualOpen, setManualOpen] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualVoId, setManualVoId] = useState('');
  const [manualVideoIds, setManualVideoIds] = useState<string[]>([]);
  const [creatingManual, setCreatingManual] = useState(false);
  const [openSmartIntake, setOpenSmartIntake] = useState(false);
  const [openBuckets, setOpenBuckets] = useState<Record<string, boolean>>({});

  const [oldClipsOpen, setOldClipsOpen] = useState(false);
  const [oldClipsLoading, setOldClipsLoading] = useState(false);
  const [oldClipsImporting, setOldClipsImporting] = useState(false);
  const [oldClipsList, setOldClipsList] = useState<RelatedOldClipItem[]>([]);
  const [oldClipsProductLabel, setOldClipsProductLabel] = useState('');
  const [selectedOldClipKeys, setSelectedOldClipKeys] = useState<Record<string, 'detail' | 'demo' | 'umum'>>({});

  const smartFileInputRef = useRef<HTMLInputElement | null>(null);
  const smartFolderInputRef = useRef<HTMLInputElement | null>(null);

  const activePreview = previewOverride || auto_pair_preview;

  useRegisterProcessOverlay(
    `clipcut-bank-bahan-${campaign.id}`,
    smartBusy || apLoading || creatingManual
      ? {
          mode: 'editor',
          stage: smartBusy ? 'smart_import' : 'auto_pair',
          titleOverride: creatingManual ? 'Menyusun Video Manual' : undefined,
          contextSummary: campaign.title,
          liveStepText: smartBusy
            ? 'Memindai & memilah berkas dengan Smart Auto-Intake...'
            : creatingManual
              ? 'Menyiapkan unit video manual & blueprint timeline...'
              : 'Memasangkan VO dengan footage terbaik di Bank Bahan...',
          priority: 46,
          cancellable: false,
        }
      : null
  );

  const bucketProgressMap = React.useMemo(() => {
    const out: Partial<Record<AssetBucket, { activeCount: number; pct: number }>> = {};
    const active = uploadTasks.filter((t) => t.status === 'queued' || t.status === 'uploading');
    for (const bucket of ['vo', 'detail', 'demo', 'umum', 'bgm'] as AssetBucket[]) {
      const list = active.filter((t) => t.bucket === bucket);
      if (list.length > 0) {
        const avg = Math.round(list.reduce((sum, t) => sum + t.progress, 0) / list.length);
        out[bucket] = { activeCount: list.length, pct: Math.max(2, Math.min(99, avg)) };
      }
    }
    return out;
  }, [uploadTasks]);

  const scheduleBankRefresh = () => {
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
    }
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      onRefresh();
    }, 200);
  };

  const syncBankUploadStatus = () => {
    const remaining = activeWorkersRef.current + uploadQueueRef.current.length;
    setActiveUploadCount(
      remaining,
      remaining > 0 ? `Unggah ${remaining} bahan (${campaign.title})` : undefined
    );
  };

  const pumpBankUploadQueue = () => {
    const isMob =
      isMobileApp() ||
      (typeof navigator !== 'undefined' &&
        /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || ''));
    const maxConcurrent = isMob ? 2 : 3;
    syncBankUploadStatus();
    while (activeWorkersRef.current < maxConcurrent && uploadQueueRef.current.length > 0) {
      const next = uploadQueueRef.current.shift()!;
      activeWorkersRef.current += 1;
      syncBankUploadStatus();
      setUploadTasks((prev) =>
        prev.map((t) => (t.id === next.id ? { ...t, status: 'uploading', progress: 4 } : t))
      );

      void (async () => {
        try {
          const res = await clipcutApi.uploadBankAsset(
            campaign.id,
            next.bucket,
            next.file,
            skipDup,
            (pct) => {
              setUploadTasks((prev) =>
                prev.map((t) =>
                  t.id === next.id ? { ...t, status: 'uploading', progress: Math.max(4, pct) } : t
                )
              );
            },
            undefined,
            true
          );
          setUploadTasks((prev) =>
            prev.map((t) => (t.id === next.id ? { ...t, status: 'done', progress: 100 } : t))
          );
          if (res.reused_existing) {
            bankUploadSuccessCountRef.current += 1;
            notify(`"${next.file.name}" dipulihkan ke ${next.bucket.toUpperCase()}.`, 'success');
          } else if (res.skipped_duplicate) {
            notify(
              res.can_reuse === false
                ? `"${next.file.name}" sudah pernah dirender di video final.`
                : `"${next.file.name}" duplikat dilewati di ${next.bucket.toUpperCase()}.`,
              'info'
            );
          } else {
            bankUploadSuccessCountRef.current += 1;
            notify(`"${next.file.name}" masuk ke ${next.bucket.toUpperCase()}.`, 'success');
          }
          scheduleBankRefresh();
        } catch (err: any) {
          setUploadTasks((prev) =>
            prev.map((t) => (t.id === next.id ? { ...t, status: 'error' } : t))
          );
          notify(err?.message || `Gagal mengunggah ${next.file.name}`, 'error');
        } finally {
          activeWorkersRef.current -= 1;
          window.setTimeout(() => {
            setUploadTasks((prev) =>
              prev.filter(
                (t) => t.id !== next.id || (t.status !== 'done' && t.status !== 'error')
              )
            );
          }, 900);
          pumpBankUploadQueue();
          if (activeWorkersRef.current === 0 && uploadQueueRef.current.length === 0) {
            const doneCount = bankUploadSuccessCountRef.current;
            bankUploadSuccessCountRef.current = 0;
            if (doneCount > 0) {
              notifyUploadBatchCompleted(
                doneCount,
                `${doneCount} bahan "${campaign.title}" selesai diunggah`
              );
            } else {
              setActiveUploadCount(0);
            }
          }
        }
      })();
    }
  };

  const handleUploadFiles = (bucket: AssetBucket, rawFiles: FileList | null) => {
    if (!rawFiles || rawFiles.length === 0) return;
    unlockFocusAudioContext();
    let filesToUpload = Array.from(rawFiles);
    let ignoredNonVideo = 0;

    if (bucket === 'detail' || bucket === 'demo' || bucket === 'umum') {
      const { accepted, ignoredCount } = partitionVideoMp4MovFiles(rawFiles);
      filesToUpload = accepted;
      ignoredNonVideo = ignoredCount;
      if (filesToUpload.length === 0) {
        notify(
          ignoredNonVideo > 0
            ? `Tidak ditemukan video .mp4 atau .mov (${ignoredNonVideo} file non-video diabaikan).`
            : 'Tidak ditemukan file video .mp4 atau .mov.',
          'error'
        );
        return;
      }
      if (ignoredNonVideo > 0) {
        notify(
          `Ditemukan ${filesToUpload.length} video MP4/MOV siap unggah (${ignoredNonVideo} file non-video diabaikan).`,
          'info'
        );
      }
    }

    const added: BankUploadTask[] = filesToUpload.map((file) => {
      const id = `bankup_${bucket}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      uploadQueueRef.current.push({ id, bucket, file });
      return {
        id,
        bucket,
        filename: file.name,
        progress: 0,
        status: 'queued',
      };
    });
    setUploadTasks((prev) => [
      ...prev.filter((t) => t.status === 'queued' || t.status === 'uploading'),
      ...added,
    ]);
    pumpBankUploadQueue();
  };

  const handleSmartFiles = async (rawFiles: FileList | null, videoOnly = false) => {
    if (!rawFiles || rawFiles.length === 0) return;
    unlockFocusAudioContext();
    let filesToUpload = Array.from(rawFiles);
    if (videoOnly) {
      const { accepted, ignoredCount } = partitionVideoMp4MovFiles(rawFiles);
      filesToUpload = accepted;
      if (filesToUpload.length === 0) {
        notify(
          ignoredCount > 0
            ? `Tidak ditemukan video .mp4 atau .mov di folder tersebut (${ignoredCount} file non-video diabaikan).`
            : 'Tidak ditemukan file video .mp4 atau .mov di folder tersebut.',
          'error'
        );
        return;
      }
      if (ignoredCount > 0) {
        notify(
          `Ditemukan ${filesToUpload.length} video MP4/MOV siap unggah (${ignoredCount} file non-video diabaikan).`,
          'info'
        );
      }
    }
    setSmartBusy(true);
    const batchId = `batch_${Date.now().toString(36)}`;
    try {
      for (let i = 0; i < filesToUpload.length; i++) {
        const f = filesToUpload[i];
        const rel = (f as any).webkitRelativePath || f.name;
        await clipcutApi.uploadSmartFile(
          campaign.id,
          batchId,
          f,
          rel,
          skipDup,
          useAiVision,
          undefined,
          null,
          videoOnly
        );
      }
      const job = await clipcutApi.finalizeSmartUpload(campaign.id, batchId, useAiVision);
      setSmartJob(job);
      setSmartOpen(true);
    } catch (err: any) {
      notify(err.message || 'Smart Auto-Intake gagal', 'error');
    } finally {
      setSmartBusy(false);
    }
  };

  const handleScanLocalFolder = async () => {
    if (!localFolderPath.trim()) {
      notify('Masukkan atau pilih folder di server terlebih dahulu.', 'error');
      return;
    }
    setSmartBusy(true);
    try {
      const job = await clipcutApi.startSmartLocalScan(campaign.id, {
        folder_path: localFolderPath.trim(),
        skip_duplicate: skipDup,
        use_ai_vision: useAiVision,
      });
      setSmartJob(job);
      setSmartOpen(true);
    } catch (err: any) {
      notify(err.message || 'Gagal memindai folder', 'error');
    } finally {
      setSmartBusy(false);
    }
  };

  const handleRunAutoPair = async () => {
    setApLoading(true);
    try {
      const hasHybridAvail = ledger.some(
        (e) => e.bucket === 'umum' && e.status === 'available' && e.media_role === 'hybrid'
      );
      const res = await clipcutApi.runAutoPair(campaign.id, {
        min_detail: campaign.autopair_min_detail ?? 0,
        min_demo: campaign.autopair_min_demo ?? 0,
        rasio_durasi_min: campaign.autopair_rasio_durasi ?? 1.0,
        wajib_detail_dan_demo:
          (campaign.footage_mode || 'multi_demo_detail') === 'multi_demo_detail' && !hasHybridAvail
            ? true
            : Boolean(campaign.autopair_wajib_detail_demo),
      });
      setPreviewOverride(res.preview);
      notify(`${res.created.length} Video Unit baru otomatis dibuat.`, 'success');
      onRefresh();
      if (res.created.length > 0) {
        onGoToVideos();
      }
    } catch (err: any) {
      notify(err.message || 'Auto-Pair gagal', 'error');
    } finally {
      setApLoading(false);
    }
  };

  const handleCreateManualVideo = async () => {
    if (!manualVoId && manualVideoIds.length === 0) {
      notify('Pilih minimal 1 VO atau klip video.', 'error');
      return;
    }
    setCreatingManual(true);
    try {
      const detailIds = ledger
        .filter((e) => e.bucket === 'detail' && manualVideoIds.includes(e.id))
        .map((e) => e.id);
      const demoIds = ledger
        .filter((e) => e.bucket === 'demo' && manualVideoIds.includes(e.id))
        .map((e) => e.id);
      const umumIds = ledger
        .filter((e) => e.bucket === 'umum' && manualVideoIds.includes(e.id))
        .map((e) => e.id);

      const created = await clipcutApi.createManualVideo(campaign.id, {
        title: manualTitle.trim() || null,
        vo_entry_id: manualVoId || null,
        detail_entry_ids: detailIds,
        demo_entry_ids: demoIds,
        umum_entry_ids: umumIds,
      });
      notify('Video Unit manual berhasil dibuat.', 'success');
      setManualOpen(false);
      setManualTitle('');
      setManualVoId('');
      setManualVideoIds([]);
      onRefresh();
      if (onVideoCreated) {
        onVideoCreated(created);
      } else {
        onGoToVideos();
      }
    } catch (err: any) {
      notify(err.message || 'Gagal membuat video unit', 'error');
    } finally {
      setCreatingManual(false);
    }
  };

  const handleOpenOldClipsModal = async () => {
    setOldClipsOpen(true);
    setOldClipsLoading(true);
    setSelectedOldClipKeys({});
    try {
      const res = await clipcutApi.listRelatedOldClips(campaign.id);
      const clips = Array.isArray(res?.clips) ? res.clips : [];
      setOldClipsList(clips);
      setOldClipsProductLabel(res?.product_name || campaign.nama_produk || campaign.title);
    } catch (err: any) {
      setOldClipsList([]);
      notify(err?.message || 'Gagal memuat daftar klip batch lama.', 'error');
    } finally {
      setOldClipsLoading(false);
    }
  };

  const handleConfirmImportOldClips = async () => {
    const entries = Object.entries(selectedOldClipKeys);
    if (entries.length === 0 || oldClipsImporting) return;
    setOldClipsImporting(true);
    try {
      const payload = entries
        .map(([compoundKey, targetBucket]) => {
          const clip = oldClipsList.find(
            (c) => `${c.source_campaign_id}::${c.entry_id}` === compoundKey
          );
          if (!clip) return null;
          return {
            source_campaign_id: clip.source_campaign_id,
            entry_id: clip.entry_id,
            target_bucket: targetBucket,
          };
        })
        .filter((x): x is { source_campaign_id: string; entry_id: string; target_bucket: 'detail' | 'demo' | 'umum' } => Boolean(x));

      if (payload.length === 0) return;
      const res = await clipcutApi.importOldClipsToCampaign(campaign.id, payload);
      const importedCount =
        typeof res?.imported_count === 'number'
          ? res.imported_count
          : res && 'imported' in res && Array.isArray(res.imported)
            ? res.imported.length
            : payload.length;
      if (importedCount > 0) {
        notify(`${importedCount} klip dari batch lama berhasil diimpor.`, 'success');
      } else if (res?.skipped_duplicates > 0) {
        notify(`${res.skipped_duplicates} klip duplikat sudah ada di batch ini.`, 'info');
      }
      setOldClipsOpen(false);
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Gagal mengimpor klip dari batch lama.', 'error');
    } finally {
      setOldClipsImporting(false);
    }
  };

  const availableVo = ledger.filter((e) => e.bucket === 'vo' && e.status === 'available');
  const availableClips = ledger.filter(
    (e) =>
      (e.bucket === 'detail' || e.bucket === 'demo' || e.bucket === 'umum') &&
      e.status === 'available'
  );

  return (
    <div className="space-y-3">
      {/* Hidden Smart Auto-Intake Inputs */}
      <input
        ref={smartFileInputRef}
        type="file"
        multiple
        accept="video/*,audio/*,.txt"
        className="hidden"
        onChange={(e) => {
          void handleSmartFiles(e.target.files, false);
          e.target.value = '';
        }}
      />
      <input
        ref={smartFolderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as any)}
        className="hidden"
        onChange={(e) => {
          void handleSmartFiles(e.target.files, true);
          e.target.value = '';
        }}
      />

      {/* Compact Symmetric Top Action Bar (Auto-Pair, Manual, Old Clips, Smart-Intake Toggle) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <button
          type="button"
          disabled={
            apLoading ||
            activePreview.ringkasan.akan_dibuat === 0 ||
            activePreview.preflight_gate?.status === 'blocked'
          }
          onClick={() => void handleRunAutoPair()}
          className="min-h-[40px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer whitespace-nowrap"
        >
          {apLoading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          ) : (
            <Wand2 className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="tabular-nums">
            Pasangkan ({activePreview.ringkasan.akan_dibuat})
          </span>
        </button>

        <button
          type="button"
          onClick={() => setManualOpen((v) => !v)}
          aria-expanded={manualOpen}
          className={`min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span>Rakit Manual</span>
        </button>

        <button
          type="button"
          data-testid="clipcut-import-old-clips-btn"
          onClick={() => void handleOpenOldClipsModal()}
          className={`min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
        >
          <History className="w-3.5 h-3.5 text-blue-500 shrink-0" />
          <span>Impor Klip Lama</span>
        </button>

        <button
          type="button"
          onClick={() => setOpenSmartIntake((v) => !v)}
          aria-expanded={openSmartIntake}
          className={`min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
        >
          <Sparkles className="w-3.5 h-3.5 text-blue-500 shrink-0" />
          <span>Auto-Intake AI</span>
          {openSmartIntake ? (
            <ChevronUp className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 shrink-0" />
          )}
        </button>
      </div>

      {/* Collapsed Smart Auto-Intake Sub-Menu */}
      {openSmartIntake && (
        <div className={`${GLOBAL_THEME_SURFACES.neutralSubCard} p-3 space-y-2.5 animate-page-enter`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={useAiVision}
                onChange={(e) => setUseAiVision(e.target.checked)}
                className="rounded border-slate-300"
              />
              AI Vision
            </label>
            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={skipDup}
                onChange={(e) => setSkipDup(e.target.checked)}
                className="rounded border-slate-300"
              />
              Lewati Duplikat
            </label>
          </div>

          <div className={isMobileApp() ? 'grid grid-cols-1 gap-2' : 'grid grid-cols-2 gap-2'}>
            <button
              type="button"
              disabled={smartBusy}
              onClick={() => smartFileInputRef.current?.click()}
              className="min-h-[38px] px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {smartBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>Pilih File</span>
            </button>
            {!isMobileApp() && (
              <button
                type="button"
                disabled={smartBusy}
                onClick={() => smartFolderInputRef.current?.click()}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Pilih Folder</span>
              </button>
            )}
          </div>

          {!isMobileApp() && !isLocalClipcutMode() && (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={localFolderPath}
                onChange={(e) => setLocalFolderPath(e.target.value)}
                placeholder="Path folder server..."
                className={`flex-1 h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
              />
              <button
                type="button"
                onClick={() => setDirBrowserOpen(true)}
                className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-bold cursor-pointer"
                title="Jelajahi folder server"
              >
                ...
              </button>
              <button
                type="button"
                disabled={smartBusy || !localFolderPath.trim()}
                onClick={() => void handleScanLocalFolder()}
                className="h-9 px-3 rounded-xl bg-slate-800 dark:bg-zinc-700 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                Scan
              </button>
            </div>
          )}
        </div>
      )}

      {/* Collapsed Manual Builder Sub-Menu */}
      {manualOpen && (
        <div className={`${GLOBAL_THEME_SURFACES.neutralSubCard} p-3 space-y-2.5 animate-page-enter`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={manualTitle}
              onChange={(e) => setManualTitle(e.target.value)}
              placeholder="Judul video (opsional)"
              className={`h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
            />
            <select
              value={manualVoId}
              onChange={(e) => setManualVoId(e.target.value)}
              className={`h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
            >
              <option value="">VO Audio ({availableVo.length})</option>
              {availableVo.map((v, vIdx) => (
                <option key={v.id} value={v.id}>
                  {formatConsistentScriptTitle({ order: vIdx + 1, rawTitle: v.filename })} ({fmtDurasi(v.durasi)})
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
            {availableClips.map((c) => {
              const active = manualVideoIds.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() =>
                    setManualVideoIds((prev) =>
                      active ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                    )
                  }
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    active
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200'
                  }`}
                >
                  [{c.bucket}] {c.filename} ({fmtDurasi(c.durasi)})
                </button>
              );
            })}
            {availableClips.length === 0 && (
              <span className="text-xs text-slate-400">Belum ada klip video tersedia.</span>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setManualOpen(false)}
              className="h-8 px-3 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-bold cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={creatingManual}
              onClick={() => void handleCreateManualVideo()}
              className="h-8 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              {creatingManual && <Loader2 className="w-3 h-3 animate-spin" />}
              Buat Video
            </button>
          </div>
        </div>
      )}

      {(() => {
        const hasPendingVo = (activePreview.ringkasan?.vo_tersedia ?? 0) > 0;
        if (!hasPendingVo) return null;
        const gate = activePreview.preflight_gate;
        const isBlocked = gate?.status === 'blocked';
        const messages =
          isBlocked && gate?.blocking_issues?.length
            ? gate.blocking_issues
            : gate?.warnings?.length
              ? gate.warnings
              : activePreview.dual_footage_warnings || [];
        if (messages.length === 0 || (activePreview.dual_footage_valid !== false && !isBlocked)) {
          return null;
        }
        return (
          <div
            className={`px-3 py-2 rounded-xl border text-[11px] space-y-0.5 ${
              isBlocked
                ? 'border-rose-300 dark:border-rose-800/80 bg-rose-50/90 dark:bg-rose-950/35 text-rose-900 dark:text-rose-200'
                : 'border-amber-300 dark:border-amber-800/80 bg-amber-50/85 dark:bg-amber-950/35 text-amber-900 dark:text-amber-200'
            }`}
          >
            <div className="font-extrabold">
              {isBlocked
                ? 'Syarat Minimal Footage Belum Terpenuhi'
                : 'Peringatan Kategori Demo + Detail'}
            </div>
            {messages.map((w, idx) => (
              <div key={idx}>{w}</div>
            ))}
          </div>
        );
      })()}

      {activePreview.siap_dibuat.length > 0 && (
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold tabular-nums">
            {activePreview.siap_dibuat.length} video siap dirakit
          </span>
          <button
            type="button"
            onClick={onGoToVideos}
            className="text-[11px] font-bold text-blue-600 dark:text-sky-400 inline-flex items-center gap-1 cursor-pointer hover:underline"
          >
            Ke Hasil <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Collapsed-by-Default Asset Buckets (VO, Detail, Demo, Umum, BGM) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {BUCKET_META.map((b) => {
          const items = ledger.filter((e) => e.bucket === b.id);
          const bucketProg = bucketProgressMap[b.id];
          const isUploading = Boolean(bucketProg);
          const isBucketOpen = Boolean(openBuckets[b.id]);
          const shortBucketLabel =
            b.id === 'vo'
              ? 'VO & Skrip'
              : b.id === 'detail'
                ? 'Klip Detail'
                : b.id === 'demo'
                  ? 'Klip Demo'
                  : b.id === 'umum'
                    ? '1-Shot / B-Roll'
                    : 'Musik BGM';
          const BucketIcon = b.id === 'vo' ? Mic : b.id === 'bgm' ? Music : b.id === 'umum' ? Layers : Video;

          return (
            <div
              key={b.id}
              className={`${GLOBAL_THEME_SURFACES.neutralSubCard} overflow-hidden`}
            >
              <div className="px-3 py-2 flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-expanded={isBucketOpen}
                  onClick={() =>
                    setOpenBuckets((prev) => ({ ...prev, [b.id]: !prev[b.id] }))
                  }
                  className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
                >
                  <BucketIcon className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400 shrink-0" />
                  <span className="text-xs font-bold text-[#0F1E45] dark:text-white truncate">
                    {shortBucketLabel}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-400 dark:text-zinc-500 tabular-nums shrink-0">
                    ({items.length})
                  </span>
                  {isBucketOpen ? (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                </button>

                <label
                  title={`Unggah ${shortBucketLabel}`}
                  className="h-7 px-2.5 rounded-lg bg-slate-900 dark:bg-zinc-800 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {isUploading ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Upload className="w-3 h-3" />
                  )}
                  <span>{isUploading ? `${bucketProg?.pct ?? 0}%` : 'Unggah'}</span>
                  <input
                    type="file"
                    multiple
                    accept={b.accept}
                    className="hidden"
                    onChange={(e) => {
                      handleUploadFiles(b.id, e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {isBucketOpen && (
                <div className="px-3 pb-2.5 pt-1.5 border-t border-slate-200/70 dark:border-zinc-800 space-y-1.5 max-h-44 overflow-y-auto">
                  {items.length === 0 ? (
                    <div className="py-3 text-center text-[11px] text-slate-400">
                      Kosong
                    </div>
                  ) : (
                    items.map((item, idx) => {
                      const bgmMood =
                        b.id === 'bgm'
                          ? bgm_items?.find((x) => x.filename === item.filename)?.mood || 'santai'
                          : null;
                      const displayFileName =
                        b.id === 'vo'
                          ? formatConsistentScriptTitle({
                              order: idx + 1,
                              rawTitle: item.filename,
                            })
                          : item.filename;
                      return (
                        <div
                          key={item.id}
                          className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900/70 border border-slate-200/70 dark:border-zinc-800 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold text-[#0F1E45] dark:text-white truncate">
                              {displayFileName}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-zinc-400 flex items-center gap-1.5 tabular-nums">
                              <span>{fmtDurasi(item.durasi)}</span>
                              <span aria-hidden="true">·</span>
                              <span>{fmtBytes(item.size_bytes)}</span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {item.status === 'reserved' && Number(item.usage_render_count || 0) === 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  void clipcutApi
                                    .releaseBankAsset(campaign.id, item.id)
                                    .then(() => {
                                      notify(`"${item.filename}" dipulihkan ke stok.`, 'success');
                                      onRefresh();
                                    })
                                    .catch((err) => notify(err.message, 'error'))
                                }
                                className="h-7 px-2 rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300 text-[10px] font-bold cursor-pointer"
                                title="Lepas dari draft yang belum dirender"
                              >
                                Pulihkan
                              </button>
                            )}
                            {item.usable === false && !item.manual_usable_override && (
                              <button
                                type="button"
                                onClick={() =>
                                  void clipcutApi
                                    .setBankAssetUsable(campaign.id, item.id, true)
                                    .then(() => {
                                      notify(`"${item.filename}" ditandai layak pakai.`, 'success');
                                      onRefresh();
                                    })
                                    .catch((err) => notify(err.message, 'error'))
                                }
                                className="h-7 px-2 rounded-lg bg-amber-500/12 text-amber-700 dark:text-amber-300 text-[10px] font-bold cursor-pointer"
                                title={item.unusable_reason || 'Izinkan klip tetap dipakai'}
                              >
                                Tetap Pakai
                              </button>
                            )}
                            {(b.id === 'detail' || b.id === 'demo' || b.id === 'umum') &&
                              item.status !== 'consumed' &&
                              Number(item.usage_render_count || 0) === 0 && (
                                <select
                                  value={
                                    b.id === 'umum' && item.media_role === 'hybrid' ? 'hybrid' : b.id
                                  }
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    const targetBucket =
                                      val === 'hybrid' ? 'umum' : (val as 'detail' | 'demo' | 'umum');
                                    const targetRole = val === 'hybrid' ? 'hybrid' : targetBucket;
                                    void clipcutApi
                                      .moveBankAssetBucket(
                                        campaign.id,
                                        item.id,
                                        targetBucket,
                                        targetRole
                                      )
                                      .then(() => onRefresh())
                                      .catch((err) => notify(err.message, 'error'));
                                  }}
                                  className={`h-7 px-1.5 rounded-lg text-[10px] font-bold ${GLOBAL_THEME_SURFACES.neutralInput}`}
                                  title="Pindah kategori klip"
                                >
                                  <option value="detail">Detail</option>
                                  <option value="demo">Demo</option>
                                  <option value="hybrid">1-Shot</option>
                                  <option value="umum">Umum</option>
                                </select>
                              )}

                            {b.id === 'bgm' && bgmMood && (
                              <select
                                value={bgmMood}
                                onChange={(e) =>
                                  void clipcutApi
                                    .setBgmMood(campaign.id, item.filename, e.target.value as BgmMood)
                                    .then(() => {
                                      notify('Mood BGM diperbarui.', 'success');
                                      onRefresh();
                                    })
                                    .catch((err) => notify(err.message, 'error'))
                                }
                                className={`h-7 px-1.5 rounded-lg text-[10px] font-bold ${GLOBAL_THEME_SURFACES.neutralInput}`}
                              >
                                <option value="enerjik">Enerjik</option>
                                <option value="santai">Santai</option>
                                <option value="estetik">Estetik</option>
                              </select>
                            )}

                            {item.status !== 'consumed' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void clipcutApi
                                    .deleteBankAsset(campaign.id, item.id, b.id)
                                    .then(() => {
                                      notify('Berkas dihapus.', 'info');
                                      onRefresh();
                                    })
                                    .catch((err) => notify(err.message, 'error'))
                                }
                                className="h-7 w-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-500 cursor-pointer"
                                title="Hapus berkas"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <ClipCutSmartImportModal
        open={smartOpen}
        campaignId={campaign.id}
        job={smartJob}
        existingVoEntries={ledger.filter((e) => e.bucket === 'vo')}
        onClose={() => setSmartOpen(false)}
        onCommitted={onRefresh}
        notify={notify}
      />

      <DirBrowserModal
        open={dirBrowserOpen}
        initialPath={localFolderPath}
        onSelect={(p) => setLocalFolderPath(p)}
        onClose={() => setDirBrowserOpen(false)}
      />

      {oldClipsOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-testid="clipcut-old-clips-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Impor Klip dari Batch Lama"
            className="fixed inset-0 z-[1250] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => !oldClipsImporting && setOldClipsOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-lg max-h-[85dvh] bg-white dark:bg-[#141A29] border border-slate-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-[#0F1E45] dark:text-white truncate">
                    Impor Klip Detail / Demo dari Batch Lama
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                    Produk: {oldClipsProductLabel || campaign.nama_produk || campaign.title}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={oldClipsImporting}
                  onClick={() => setOldClipsOpen(false)}
                  aria-label="Tutup modal impor klip"
                  className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-600 dark:text-zinc-300 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5">
                {oldClipsLoading ? (
                  <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                    <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                    <span>Mencari klip terkait di batch sebelumnya...</span>
                  </div>
                ) : oldClipsList.length === 0 ? (
                  <div className="py-10 px-4 text-center space-y-1.5 rounded-2xl border border-dashed border-slate-200 dark:border-zinc-800">
                    <History className="w-7 h-7 mx-auto text-slate-400" />
                    <p className="text-xs font-bold text-slate-700 dark:text-zinc-200">
                      Belum ada klip dari batch lama untuk produk ini
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                      Unggah klip ke batch hari ini atau buat proyek lain dengan produk yang sama untuk memakai klip lintas batch.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-slate-500 dark:text-zinc-400">
                        {oldClipsList.length} klip ditemukan
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const selectable = oldClipsList.filter((c) => !c.already_in_campaign);
                          if (Object.keys(selectedOldClipKeys).length >= selectable.length && selectable.length > 0) {
                            setSelectedOldClipKeys({});
                          } else {
                            const next: Record<string, 'detail' | 'demo' | 'umum'> = {};
                            for (const c of selectable) {
                              next[`${c.source_campaign_id}::${c.entry_id}`] = c.bucket;
                            }
                            setSelectedOldClipKeys(next);
                          }
                        }}
                        className="font-bold text-blue-600 dark:text-sky-400 hover:underline cursor-pointer"
                      >
                        Pilih / Batal Semua Baru
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {oldClipsList.map((clip) => {
                        const cKey = `${clip.source_campaign_id}::${clip.entry_id}`;
                        const isSelected = Boolean(selectedOldClipKeys[cKey]);
                        const chosenBucket = selectedOldClipKeys[cKey] || clip.bucket;
                        return (
                          <div
                            key={cKey}
                            onClick={() => {
                              if (clip.already_in_campaign) return;
                              setSelectedOldClipKeys((prev) => {
                                const next = { ...prev };
                                if (next[cKey]) delete next[cKey];
                                else next[cKey] = clip.bucket;
                                return next;
                              });
                            }}
                            className={`p-2.5 rounded-xl border flex items-center justify-between gap-2.5 transition-colors ${
                              clip.already_in_campaign
                                ? 'opacity-55 border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/30 cursor-not-allowed'
                                : isSelected
                                  ? 'border-blue-500 bg-blue-50/75 dark:bg-sky-950/35 cursor-pointer'
                                  : 'border-slate-200 dark:border-zinc-800 hover:border-slate-300 bg-white dark:bg-zinc-900/60 cursor-pointer'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <span
                                className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                  isSelected
                                    ? 'bg-blue-600 border-blue-600 text-white'
                                    : 'border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900'
                                }`}
                              >
                                {isSelected && <Check className="w-3.5 h-3.5" />}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold text-[#0F1E45] dark:text-white truncate">
                                  {clip.filename}
                                </div>
                                <div className="text-[10.5px] text-slate-500 dark:text-zinc-400 truncate tabular-nums">
                                  {clip.source_campaign_title} · {fmtDurasi(clip.durasi)} · {fmtBytes(clip.size_bytes)}
                                </div>
                              </div>
                            </div>

                            {clip.already_in_campaign ? (
                              <span className="px-2 py-0.5 rounded-md bg-slate-200 dark:bg-zinc-800 text-[10px] font-bold text-slate-600 dark:text-zinc-300 shrink-0">
                                Sudah Ada
                              </span>
                            ) : (
                              <select
                                value={chosenBucket}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => {
                                  const nextBucket = e.target.value as 'detail' | 'demo' | 'umum';
                                  setSelectedOldClipKeys((prev) => ({
                                    ...prev,
                                    [cKey]: nextBucket,
                                  }));
                                }}
                                aria-label={`Target bucket untuk ${clip.filename}`}
                                className={`h-7 px-2 rounded-lg text-[10.5px] font-bold shrink-0 ${GLOBAL_THEME_SURFACES.neutralInput}`}
                              >
                                <option value="detail">Detail</option>
                                <option value="demo">Demo</option>
                                <option value="umum">Umum</option>
                              </select>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              <div className="px-4 py-3 border-t border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2 shrink-0">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                  {Object.keys(selectedOldClipKeys).length} dipilih
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={oldClipsImporting}
                    onClick={() => setOldClipsOpen(false)}
                    className={`h-9 px-3.5 rounded-xl text-xs font-bold cursor-pointer ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    data-testid="clipcut-confirm-import-old-clips-btn"
                    disabled={oldClipsImporting || Object.keys(selectedOldClipKeys).length === 0}
                    onClick={() => void handleConfirmImportOldClips()}
                    className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
                  >
                    {oldClipsImporting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Impor ({Object.keys(selectedOldClipKeys).length})</span>
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
