/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Edit3,
  FileEdit,
  FileText,
  Film,
  FolderKanban,
  HardDriveDownload,
  Layers,
  Loader2,
  MoreHorizontal,
  Package,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Square,
  Trash2,
  Wand2,
  X,
  XCircle,
} from 'lucide-react';
import { clipcutApi } from '../../services/clipcutApi';
import {
  bacaMesinPerencana,
  simpanMesinPerencana,
  type MesinPerencana,
} from '../../utils/clipcutMesinPerencana';
import type {
  CampaignDetailResponse,
  CtaWarnaTema,
  HookGaya,
  HookWarna,
  ModeBingkai,
  PlatformTarget,
  QueueJob,
  QueueMode,
  QueueState,
  RencanaResponse,
  RenderQualityPreset,
  SubtitlePosisi,
  VideoUnitSummary,
  WatermarkPosisi,
} from '../../types/clipcut';
import {
  buildDownloadVideoStem,
  buildProjectZipFilename,
  extractScriptCodeInfo,
  formatConsistentScriptTitle,
} from '../../../shared/scriptNaming';
import {
  buatPaketCaptionUpload,
  type MinimalRencanaForExport,
} from '../../../shared/clipcutExportMeta';
import { useRegisterProcessOverlay } from '../../contexts/ProcessOverlayContext';
import type { LiveOverlaySettings } from '../../utils/clipcutTimelineHelpers';
import { GLOBAL_THEME_SURFACES } from '../../utils/globalDesignTokens';
import { unlockFocusAudioContext } from '../../utils/focusAudioProtocol';
import {
  downloadValidatedMedia,
  fetchValidatedMediaBlobUrl,
} from '../../utils/mediaDownload';
import {
  ClipCutLivePreviewPlayer,
  type ClipCutLivePreviewHandle,
} from './ClipCutLivePreviewPlayer';
import { InfoUploadModal } from './ClipCutExportModals';
import {
  ConfirmModal,
  SectionCard,
  SwitchField,
  VIDEO_STATUS_META,
} from './ClipCutUiPrimitives';

interface ClipCutVideoListTabProps {
  detail: CampaignDetailResponse;
  queue: QueueState;
  onRefresh: () => void;
  onRefreshQueue?: () => void;
  onEditVideo: (videoId: string) => void;
  onGoToSetup: () => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  modeAccent?: 'affiliate' | 'creator';
  highlightedVideoId?: string | null;
  onClearHighlightedVideo?: () => void;
}

export const ClipCutVideoListTab: React.FC<ClipCutVideoListTabProps> = ({
  detail,
  queue,
  onRefresh,
  onRefreshQueue,
  onEditVideo,
  onGoToSetup,
  notify,
  modeAccent = 'affiliate',
  highlightedVideoId = null,
  onClearHighlightedVideo,
}) => {
  const { campaign, videos } = detail;
  const isCreator = modeAccent === 'creator';
  const accentTextClass = isCreator
    ? 'text-violet-600 dark:text-violet-400'
    : 'text-blue-600 dark:text-sky-400';
  const accentPrimaryBtnClass = isCreator
    ? 'bg-violet-600 hover:bg-violet-700 text-white'
    : 'bg-blue-600 hover:bg-blue-700 text-white';

  const [busyMode, setBusyMode] = useState<string | null>(null);
  // Saklar mesin perencana (Gelombang 14): satu kontrol tahap 5,
  // default lama, tersimpan per proyek/campaign.
  const [mesinPerencana, setMesinPerencana] = useState<MesinPerencana>(() =>
    bacaMesinPerencana(campaign.id)
  );
  useEffect(() => {
    setMesinPerencana(bacaMesinPerencana(campaign.id));
  }, [campaign.id]);
  const pilihMesinPerencana = (mesin: MesinPerencana) => {
    setMesinPerencana(mesin);
    simpanMesinPerencana(campaign.id, mesin);
  };
  const [queueBusy, setQueueBusy] = useState(false);
  const [infoUploadVideo, setInfoUploadVideo] = useState<VideoUnitSummary | null>(null);
  const [switchingVersionId, setSwitchingVersionId] = useState<string | null>(null);
  const [downloadingMap, setDownloadingMap] = useState<Record<string, number>>({});
  const [downloadingAllZip, setDownloadingAllZip] = useState(false);
  const [downloadingSelectedZip, setDownloadingSelectedZip] = useState(false);
  const [downloadingBackupZip, setDownloadingBackupZip] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedVideoIds, setSelectedVideoIds] = useState<Set<string>>(() => new Set());
  const [openRowMenuState, setOpenRowMenuState] = useState<{
    video: VideoUnitSummary;
    rect: { top: number; bottom: number; left: number; right: number };
    triggerEl: HTMLElement | null;
  } | null>(null);
  const [rowMenuCoords, setRowMenuCoords] = useState<{
    top: number;
    left: number;
    maxHeight: number;
  } | null>(null);
  const [reorderMode, setReorderMode] = useState(false);
  const [pendingDeleteVideo, setPendingDeleteVideo] = useState<VideoUnitSummary | null>(null);
  const [deletingVideoBusy, setDeletingVideoBusy] = useState(false);
  const [pendingBulkDeleteVideos, setPendingBulkDeleteVideos] = useState<VideoUnitSummary[] | null>(
    null
  );
  const [bulkDeletingBusy, setBulkDeletingBusy] = useState(false);
  const [queueMenuState, setQueueMenuState] = useState<{
    rect: { top: number; bottom: number; left: number; right: number };
    triggerEl: HTMLElement | null;
  } | null>(null);
  const [queueMenuCoords, setQueueMenuCoords] = useState<{
    top: number;
    left: number;
    maxHeight: number;
  } | null>(null);
  const [failedThumbIds, setFailedThumbIds] = useState<Set<string>>(() => new Set());

  // Quick Video Preview Modal state
  const [previewVideo, setPreviewVideo] = useState<VideoUnitSummary | null>(null);
  const [previewRencanaData, setPreviewRencanaData] = useState<RencanaResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewOpenedAt, setPreviewOpenedAt] = useState<number>(() => Date.now());
  const [modalVideoLoading, setModalVideoLoading] = useState(false);
  const [modalVideoError, setModalVideoError] = useState<string | null>(null);
  const [modalVideoBlob, setModalVideoBlob] = useState<{ src: string; url: string } | null>(null);
  const [modalRetryNonce, setModalRetryNonce] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const rowMenuPanelRef = useRef<HTMLDivElement | null>(null);
  const queueMenuPanelRef = useRef<HTMLDivElement | null>(null);
  const quickPreviewPlayerRef = useRef<ClipCutLivePreviewHandle | null>(null);
  const previewVideoElemRef = useRef<HTMLVideoElement | null>(null);
  const previewBackdropDownRef = useRef(false);
  const previewHistoryTokenRef = useRef<string | null>(null);
  const previewClosingFromPopstateRef = useRef(false);
  const modalFallbackTriedRef = useRef<string | null>(null);
  const modalFallbackAbortRef = useRef<AbortController | null>(null);
  const modalBlobRef = useRef<{ src: string; url: string } | null>(null);
  modalBlobRef.current = modalVideoBlob;

  const closeRowMenu = useCallback(() => {
    setOpenRowMenuState(null);
    setRowMenuCoords(null);
  }, []);

  const closeQueueMenu = useCallback(() => {
    setQueueMenuState(null);
    setQueueMenuCoords(null);
  }, []);

  const [recentUpdatedId, setRecentUpdatedId] = useState<string | null>(null);
  useEffect(() => {
    if (!highlightedVideoId) return;
    setRecentUpdatedId(highlightedVideoId);
    const scrollTimer = window.setTimeout(() => {
      const el = containerRef.current?.querySelector(
        `[data-testid="clipcut-video-row-${highlightedVideoId}"]`
      );
      if (el && 'scrollIntoView' in el) {
        (el as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }, 80);
    const clearTimer = window.setTimeout(() => {
      setRecentUpdatedId(null);
      onClearHighlightedVideo?.();
    }, 4500);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [highlightedVideoId, onClearHighlightedVideo]);

  const activeDownloadEntry = Object.entries(downloadingMap)[0];
  useRegisterProcessOverlay(
    `clipcut-videolist-ops-${campaign.id}`,
    busyMode !== null
      ? {
          mode: modeAccent,
          stage: 'auto_pair',
          titleOverride:
            busyMode === 'reroll_auto'
              ? 'Merender Variasi Baru'
              : 'Menyiapkan Antrean Render',
          contextSummary: campaign.title,
          liveStepText:
            busyMode === 'reroll_auto'
              ? 'Menyusun variasi klip & ritme baru (versi lama tetap disimpan)...'
              : 'Memasukkan video ke antrean render prioritas...',
          priority: 48,
          cancellable: false,
        }
      : null
  );

  useRegisterProcessOverlay(
    `clipcut-videolist-dl-${campaign.id}`,
    downloadingAllZip || downloadingSelectedZip || downloadingBackupZip || Boolean(activeDownloadEntry)
      ? {
          mode: modeAccent,
          stage: 'download_prepare',
          titleOverride: downloadingBackupZip
            ? 'Mengemas Backup Proyek (ZIP)'
            : downloadingSelectedZip
              ? `Mengemas ${selectedVideoIds.size} Video Terpilih (ZIP)`
              : downloadingAllZip
                ? 'Mengemas Semua Video (ZIP)'
                : undefined,
          contextSummary: campaign.title,
          externalPercent:
            downloadingAllZip || downloadingSelectedZip || downloadingBackupZip
              ? undefined
              : Math.max(5, Math.min(99, activeDownloadEntry?.[1] ?? 0)),
          liveStepText: downloadingBackupZip
            ? 'Mengemas video final, rekaman VO, dan skrip ke file Backup ZIP...'
            : downloadingSelectedZip
              ? 'Mengemas video pilihan Anda ke satu file ZIP...'
              : downloadingAllZip
                ? 'Mengemas semua video final ke satu file ZIP...'
                : 'Memverifikasi & mengunduh file MP4 valid...',
          priority: 55,
          cancellable: false,
        }
      : null
  );

  useEffect(() => {
    setSelectedVideoIds(new Set());
    setSelectMode(false);
    closeRowMenu();
    closeQueueMenu();
  }, [campaign.id, closeRowMenu, closeQueueMenu]);

  useLayoutEffect(() => {
    if (!openRowMenuState || typeof window === 'undefined') {
      setRowMenuCoords(null);
      return;
    }
    const margin = 12;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const panelRect = rowMenuPanelRef.current?.getBoundingClientRect();
    const menuWidth = Math.min(224, vw - margin * 2);
    const measuredHeight = panelRect && panelRect.height > 20 ? panelRect.height : 250;
    const { rect } = openRowMenuState;
    const left = Math.max(margin, Math.min(vw - menuWidth - margin, rect.right - menuWidth));
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUpward = spaceBelow < measuredHeight && spaceAbove > spaceBelow;

    if (openUpward) {
      const maxHeight = Math.max(120, spaceAbove - 6);
      const usedHeight = Math.min(measuredHeight, maxHeight);
      const top = Math.max(margin, rect.top - usedHeight - 6);
      setRowMenuCoords({ top, left, maxHeight });
    } else {
      const maxHeight = Math.max(120, spaceBelow - 6);
      const usedHeight = Math.min(measuredHeight, maxHeight);
      const top = Math.max(margin, Math.min(vh - usedHeight - margin, rect.bottom + 6));
      setRowMenuCoords({ top, left, maxHeight });
    }
  }, [openRowMenuState]);

  useEffect(() => {
    if (!openRowMenuState) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        (rowMenuPanelRef.current?.contains(target) || openRowMenuState.triggerEl?.contains(target))
      ) {
        return;
      }
      closeRowMenu();
    };
    const onScroll = (e: Event) => {
      const target = e.target;
      if (target instanceof Node && rowMenuPanelRef.current?.contains(target)) return;
      closeRowMenu();
    };
    const onResize = () => closeRowMenu();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const trigger = openRowMenuState.triggerEl;
        closeRowMenu();
        trigger?.focus?.();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [openRowMenuState, closeRowMenu]);

  useLayoutEffect(() => {
    if (!queueMenuState || typeof window === 'undefined') {
      setQueueMenuCoords(null);
      return;
    }
    const margin = 12;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const panelRect = queueMenuPanelRef.current?.getBoundingClientRect();
    const menuWidth = Math.min(256, vw - margin * 2);
    const measuredHeight = panelRect && panelRect.height > 20 ? panelRect.height : 260;
    const { rect } = queueMenuState;
    const left = Math.max(margin, Math.min(vw - menuWidth - margin, rect.right - menuWidth));
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUpward = spaceBelow < measuredHeight && spaceAbove > spaceBelow;

    if (openUpward) {
      const maxHeight = Math.max(120, spaceAbove - 6);
      const usedHeight = Math.min(measuredHeight, maxHeight);
      const top = Math.max(margin, rect.top - usedHeight - 6);
      setQueueMenuCoords({ top, left, maxHeight });
    } else {
      const maxHeight = Math.max(120, spaceBelow - 6);
      const usedHeight = Math.min(measuredHeight, maxHeight);
      const top = Math.max(margin, Math.min(vh - usedHeight - margin, rect.bottom + 6));
      setQueueMenuCoords({ top, left, maxHeight });
    }
  }, [queueMenuState]);

  useEffect(() => {
    if (!queueMenuState) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        (queueMenuPanelRef.current?.contains(target) || queueMenuState.triggerEl?.contains(target))
      ) {
        return;
      }
      closeQueueMenu();
    };
    const onScroll = (e: Event) => {
      const target = e.target;
      if (target instanceof Node && queueMenuPanelRef.current?.contains(target)) return;
      closeQueueMenu();
    };
    const onResize = () => closeQueueMenu();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const trigger = queueMenuState.triggerEl;
        closeQueueMenu();
        trigger?.focus?.();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [queueMenuState, closeQueueMenu]);

  const campaignJobs = useMemo(
    () => queue.jobs.filter((j) => j.campaign_id === campaign.id),
    [queue.jobs, campaign.id]
  );

  // Prefer active ('running' | 'queued') job per video when historical completed/failed jobs exist
  const jobByVideoId = useMemo(() => {
    const map = new Map<string, QueueJob>();
    for (const job of campaignJobs) {
      const existing = map.get(job.video_id);
      if (!existing) {
        map.set(job.video_id, job);
      } else {
        const existingActive = existing.status === 'running' || existing.status === 'queued';
        const nextActive = job.status === 'running' || job.status === 'queued';
        if (!existingActive || nextActive) {
          map.set(job.video_id, job);
        }
      }
    }
    return map;
  }, [campaignJobs]);

  const queueOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    let pos = 1;
    for (const job of queue.jobs) {
      if (job.status === 'queued') {
        map.set(job.id, pos++);
      }
    }
    return map;
  }, [queue.jobs]);

  const runningCampaignJobs = campaignJobs.filter((j) => j.status === 'running');
  const queuedCampaignJobs = campaignJobs.filter((j) => j.status === 'queued');
  const failedCampaignJobs = campaignJobs.filter((j) => j.status === 'failed');
  const completedCampaignJobs = campaignJobs.filter((j) => j.status === 'completed');

  const unrenderedVideoIds = useMemo(
    () =>
      videos
        .filter((v) => {
          if (v.status === 'menunggu_bahan') return false;
          const job = jobByVideoId.get(v.id);
          const active = job?.status === 'running' || job?.status === 'queued';
          return !v.has_output && !active;
        })
        .map((v) => v.id),
    [videos, jobByVideoId]
  );

  const approvedUnrenderedIds = useMemo(
    () =>
      videos
        .filter((v) => {
          if (!v.marked_ready || v.status === 'menunggu_bahan') return false;
          const job = jobByVideoId.get(v.id);
          const active = job?.status === 'running' || job?.status === 'queued';
          return !v.has_output && !active;
        })
        .map((v) => v.id),
    [videos, jobByVideoId]
  );

  const execQueueAction = async (fn: () => Promise<QueueState>) => {
    setQueueBusy(true);
    try {
      await fn();
      onRefreshQueue?.();
      onRefresh();
    } catch (err: any) {
      notify(err.message || 'Aksi antrean gagal', 'error');
    } finally {
      setQueueBusy(false);
    }
  };

  const hasVideoOwnFootage = (v: VideoUnitSummary) => {
    const vMode = v.footage_mode || campaign.footage_mode || 'multi_demo_detail';
    if (vMode === 'single_per_video') {
      return v.umum_files.length + v.demo_files.length + v.detail_files.length > 0;
    }
    return v.umum_files.length > 0 || (v.demo_files.length > 0 && v.detail_files.length > 0);
  };

  const preflightGate = detail.auto_pair_preview?.preflight_gate;
  const hasPendingUnpairedScripts =
    (detail.auto_pair_preview?.ringkasan?.vo_tersedia ?? 0) > 0 ||
    videos.some((v) => v.status === 'menunggu_bahan');
  const isQuotaBlocked = preflightGate?.status === 'blocked' && hasPendingUnpairedScripts;

  const enqueue = async (
    mode: QueueMode,
    videoIds?: string[],
    prioritize = false,
    qualityOverride?: RenderQualityPreset
  ) => {
    unlockFocusAudioContext();
    const targetVideosForCheck = videoIds?.length
      ? videos.filter((v) => videoIds.includes(v.id))
      : unrenderedVideoIds
          .map((id) => videos.find((v) => v.id === id))
          .filter((v): v is VideoUnitSummary => Boolean(v));
    const allTargetsAlreadyPaired =
      targetVideosForCheck.length > 0 &&
      targetVideosForCheck.every((v) => v.has_output || hasVideoOwnFootage(v));
    if (isQuotaBlocked && mode === 'full_auto' && !allTargetsAlreadyPaired) {
      notify(
        preflightGate?.blocking_issues?.[0] ||
          'Jumlah footage belum memenuhi jumlah skrip. Lengkapi footage terlebih dahulu.',
        'error'
      );
      return;
    }
    setBusyMode(mode);
    try {
      const res = await clipcutApi.enqueueCampaign(
        campaign.id,
        mode,
        videoIds ?? null,
        true,
        prioritize,
        qualityOverride,
        false,
        mesinPerencana
      );
      if (res.added.length === 0) {
        notify(
          res.skipped_duplicates.length > 0
            ? 'Video sudah berada di dalam antrean aktif.'
            : 'Video belum memiliki pasangan VO & footage lengkap. Lengkapi bahan di Langkah 1 terlebih dahulu.',
          'info'
        );
      } else {
        notify(
          qualityOverride === 'standar_1080p' || qualityOverride === 'tinggi_1080p'
            ? `${res.added.length} video dimasukkan ke antrean Render HD (1080p).`
            : `${res.added.length} video dimasukkan ke antrean render.`,
          'success'
        );
      }
      onRefreshQueue?.();
      onRefresh();
    } catch (err: any) {
      notify(err.message || 'Gagal memasukkan ke antrean', 'error');
    } finally {
      setBusyMode(null);
    }
  };

  const handleDownloadVideoMp4 = async (v: VideoUnitSummary) => {
    setDownloadingMap((prev) => ({ ...prev, [v.id]: 1 }));
    try {
      const activeVer = v.active_version ?? undefined;
      const stem = buildDownloadVideoStem({
        projectName: campaign.project_name || campaign.nama_produk || campaign.title || campaign.id,
        productName: campaign.nama_produk || campaign.title,
        waveNumber: campaign.wave_number,
        waveCode: campaign.wave_code,
        angle: v.strategi_hook || undefined,
        order: v.order || 1,
        rawTitle: activeVer ? `${v.title}_v${activeVer}` : v.title,
        batchDate: campaign.created_at || v.rendered_at,
        fallbackId: v.id,
      });
      const res = await downloadValidatedMedia({
        url: clipcutApi.videoStreamUrl(v.proyek_key, 'final', {
          download: true,
          filename: `${stem}.mp4`,
          version: activeVer,
          bust: v.rendered_at || Date.now(),
        }),
        filename: `${stem}.mp4`,
        expectedKind: 'mp4',
        onProgress: (pct) => {
          setDownloadingMap((prev) => ({ ...prev, [v.id]: pct }));
        },
      });
      notify(`Video "${res.filename}" berhasil diunduh.`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Gagal mengunduh video MP4.', 'error');
    } finally {
      setDownloadingMap((prev) => {
        const next = { ...prev };
        delete next[v.id];
        return next;
      });
    }
  };

  const handleDownloadAllZip = async () => {
    setDownloadingAllZip(true);
    try {
      const zipFilename = buildProjectZipFilename(
        campaign.project_name || campaign.nama_produk || campaign.title || campaign.id,
        campaign.id,
        {
          productName: campaign.nama_produk,
          waveNumber: campaign.wave_number,
          waveCode: campaign.wave_code,
          batchDate: campaign.created_at,
        }
      );
      const prepared = await clipcutApi.prepareAllZipDownload(campaign.id, zipFilename);
      const res = await downloadValidatedMedia({
        url: prepared.url,
        filename: prepared.filename,
        expectedKind: 'zip',
      });
      notify(`Arsip "${res.filename}" berhasil diunduh.`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Gagal mengunduh arsip ZIP semua video.', 'error');
    } finally {
      setDownloadingAllZip(false);
    }
  };

  const handleDownloadSelectedZip = async () => {
    const downloadableIds = videos
      .filter((v) => selectedVideoIds.has(v.id) && v.has_output)
      .map((v) => v.id);
    if (downloadableIds.length === 0 || downloadingSelectedZip) return;
    setDownloadingSelectedZip(true);
    try {
      const prepared = await clipcutApi.prepareSelectedZipDownload(
        campaign.id,
        downloadableIds
      );
      const res = await downloadValidatedMedia({
        url: prepared.url,
        filename: prepared.filename,
        expectedKind: 'zip',
      });
      notify(`Arsip pilihan "${res.filename}" berhasil diunduh.`, 'success');
      setSelectMode(false);
      setSelectedVideoIds(new Set());
    } catch (err: any) {
      notify(err?.message || 'Gagal mengunduh arsip ZIP video terpilih.', 'error');
    } finally {
      setDownloadingSelectedZip(false);
    }
  };

  const toggleSelectVideo = (videoId: string) => {
    setSelectedVideoIds((prev) => {
      const next = new Set(prev);
      if (next.has(videoId)) next.delete(videoId);
      else next.add(videoId);
      return next;
    });
  };

  const handleDownloadBackupZip = async () => {
    setDownloadingBackupZip(true);
    try {
      const zipFilename = buildProjectZipFilename(
        campaign.project_name || campaign.nama_produk || campaign.title || campaign.id,
        campaign.id,
        {
          productName: campaign.nama_produk,
          waveNumber: campaign.wave_number,
          waveCode: campaign.wave_code,
          batchDate: campaign.created_at,
        }
      ).replace(/\.zip$/i, '_BackupProyek.zip');
      const res = await downloadValidatedMedia({
        url: clipcutApi.campaignBackupZipUrl(campaign.id),
        filename: zipFilename,
        expectedKind: 'zip',
      });
      notify(`Backup proyek "${res.filename}" berhasil diunduh.`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Gagal mengunduh Backup ZIP proyek.', 'error');
    } finally {
      setDownloadingBackupZip(false);
    }
  };

  const handleSwitchVersion = async (v: VideoUnitSummary, targetVersion: number) => {
    if (switchingVersionId === v.id || Number(v.active_version) === Number(targetVersion)) return;
    setSwitchingVersionId(v.id);
    try {
      const updated = await clipcutApi.switchVideoVersion(campaign.id, v.id, targetVersion);
      if (previewVideo && previewVideo.id === v.id) {
        resetModalMediaFallback();
        setPreviewOpenedAt(Date.now());
        setModalRetryNonce((n) => n + 1);
        setPreviewVideo(updated);
      }
      onRefresh();
      notify(`Versi aktif diubah ke v${targetVersion}.`, 'info');
    } catch (err: any) {
      notify(err?.message || `Gagal mengganti ke versi v${targetVersion}.`, 'error');
    } finally {
      setSwitchingVersionId(null);
    }
  };

  const handleQuickCopyCaption = async (v: VideoUnitSummary) => {
    try {
      let rencanaForExport: MinimalRencanaForExport = {
        proyek: v.proyek_key,
        judul_skrip: v.title,
        durasi_audio: v.vo_durasi,
        produk: {
          nama_produk: campaign.nama_produk || campaign.title || campaign.id,
          preset: campaign.preset || 'umum',
          hook_text: v.hook_text_override || campaign.hook_text_default || null,
          cta_text: campaign.cta_text_default || null,
          angle: v.strategi_hook || null,
        },
        pengaturan: {
          platform_target: campaign.platform_target || 'universal',
          promo_badge_text: campaign.promo_badge_text || '',
        },
      };
      if (v.has_rencana) {
        try {
          const res = await clipcutApi.getRencana(v.proyek_key);
          if (res?.rencana) rencanaForExport = res.rencana;
        } catch {
          // fallback to summary metadata
        }
      }
      const paket = buatPaketCaptionUpload(
        rencanaForExport,
        campaign.platform_target || 'universal'
      );
      const fullCaption = `${paket.caption_body}\n\n${paket.hashtags.join(' ')}`.trim();
      await navigator.clipboard.writeText(fullCaption);
      notify(`Caption "${v.title}" disalin ke clipboard.`, 'success');
    } catch {
      notify('Gagal menyalin caption. Gunakan Info Upload & Caption.', 'error');
    }
  };

  const handleMove = async (index: number, dir: -1 | 1) => {
    const readyList = videos.filter((v) => v.has_output);
    const pendingList = videos.filter((v) => !v.has_output);
    const targetIdx = index + dir;
    if (targetIdx < 0 || targetIdx >= readyList.length) return;
    const nextReady = [...readyList];
    const [moved] = nextReady.splice(index, 1);
    nextReady.splice(targetIdx, 0, moved);
    const next = [...nextReady, ...pendingList];
    try {
      await clipcutApi.reorderVideos(
        campaign.id,
        next.map((v) => v.id)
      );
      onRefresh();
    } catch (err: any) {
      notify(err.message || 'Gagal mengubah urutan', 'error');
    }
  };

  const handleDelete = async (v: VideoUnitSummary) => {
    setDeletingVideoBusy(true);
    try {
      const res = await clipcutApi.deleteOrReleaseVideo(campaign.id, v.id);
      setPendingDeleteVideo(null);
      setSelectedVideoIds((prev) => {
        if (!prev.has(v.id)) return prev;
        const next = new Set(prev);
        next.delete(v.id);
        return next;
      });
      if (res.released_to_bank > 0) {
        notify(`${res.released_to_bank} bahan dikembalikan ke stok`, 'info');
      } else {
        notify(`Video "${v.title}" berhasil dihapus.`, 'info');
      }
      onRefresh();
    } catch (err: any) {
      notify(err.message || 'Gagal menghapus video', 'error');
    } finally {
      setDeletingVideoBusy(false);
    }
  };

  const handleBulkDeleteVideos = async (targets: VideoUnitSummary[]) => {
    if (targets.length === 0 || bulkDeletingBusy) return;
    setBulkDeletingBusy(true);
    let deletedCount = 0;
    let totalReleased = 0;
    let failedCount = 0;
    try {
      for (const target of targets) {
        try {
          const res = await clipcutApi.deleteOrReleaseVideo(campaign.id, target.id);
          deletedCount += 1;
          totalReleased += Number(res.released_to_bank || 0);
        } catch {
          failedCount += 1;
        }
      }
      setPendingBulkDeleteVideos(null);
      setSelectedVideoIds(new Set());
      setSelectMode(false);
      if (failedCount > 0 && deletedCount > 0) {
        notify(
          `${deletedCount} video dihapus, ${failedCount} gagal dihapus.`,
          'info'
        );
      } else if (failedCount > 0) {
        notify('Gagal menghapus video terpilih.', 'error');
      } else if (totalReleased > 0) {
        notify(
          `${deletedCount} video dihapus · ${totalReleased} bahan dikembalikan ke stok.`,
          'info'
        );
      } else {
        notify(`${deletedCount} video berhasil dihapus.`, 'info');
      }
      onRefreshQueue?.();
      onRefresh();
    } finally {
      setBulkDeletingBusy(false);
    }
  };

  const resetModalMediaFallback = useCallback(() => {
    modalFallbackAbortRef.current?.abort();
    modalFallbackAbortRef.current = null;
    modalFallbackTriedRef.current = null;
    setModalVideoLoading(false);
    setModalVideoError(null);
    setModalVideoBlob((prev) => {
      if (prev?.url) {
        try {
          URL.revokeObjectURL(prev.url);
        } catch {
          // ignore
        }
      }
      return null;
    });
  }, []);

  useEffect(() => {
    return () => {
      modalFallbackAbortRef.current?.abort();
      quickPreviewPlayerRef.current?.pause();
      const vidEl = previewVideoElemRef.current;
      if (vidEl) {
        try {
          vidEl.pause();
          vidEl.removeAttribute('src');
          vidEl.load();
        } catch {
          // ignore
        }
      }
      if (modalBlobRef.current?.url) {
        try {
          URL.revokeObjectURL(modalBlobRef.current.url);
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const triggerModalVideoFallback = useCallback(async (directSrc: string, labelTitle: string) => {
    if (!directSrc) {
      setModalVideoLoading(false);
      return;
    }
    if (modalFallbackTriedRef.current === directSrc) {
      setModalVideoLoading(false);
      setModalVideoError('Gagal memutar video pratinjau. Ketuk Muat Ulang untuk mencoba lagi.');
      return;
    }
    modalFallbackTriedRef.current = directSrc;
    setModalVideoLoading(true);
    setModalVideoError(null);

    modalFallbackAbortRef.current?.abort();
    const ctrl = new AbortController();
    modalFallbackAbortRef.current = ctrl;

    try {
      const res = await fetchValidatedMediaBlobUrl({
        url: directSrc,
        filename: `${labelTitle || 'preview'}.mp4`,
        expectedKind: 'mp4',
        signal: ctrl.signal,
      });
      if (ctrl.signal.aborted) {
        URL.revokeObjectURL(res.objectUrl);
        return;
      }
      setModalVideoBlob({ src: directSrc, url: res.objectUrl });
    } catch (err: any) {
      if (ctrl.signal.aborted) return;
      setModalVideoLoading(false);
      setModalVideoError(
        err?.message || 'Gagal memuat aliran video pratinjau dari server.'
      );
    }
  }, []);

  const closePreviewModal = useCallback(() => {
    quickPreviewPlayerRef.current?.pause();
    const vidEl = previewVideoElemRef.current;
    if (vidEl) {
      try {
        vidEl.pause();
        vidEl.removeAttribute('src');
        vidEl.load();
      } catch {
        // ignore
      }
    }
    resetModalMediaFallback();
    setPreviewVideo(null);
    setPreviewRencanaData(null);
    setPreviewLoading(false);
  }, [resetModalMediaFallback]);

  const openPreviewModal = async (v: VideoUnitSummary) => {
    if (v.status === 'menunggu_bahan') {
      notify('Lengkapi bahan video terlebih dahulu untuk memutar pratinjau.', 'info');
      return;
    }
    resetModalMediaFallback();
    setPreviewOpenedAt(Date.now());
    setModalRetryNonce(0);
    setPreviewVideo(v);
    setPreviewRencanaData(null);

    if (v.has_output) {
      setModalVideoLoading(true);
      return;
    }

    if (v.has_rencana) {
      setPreviewLoading(true);
      try {
        const res = await clipcutApi.getRencana(v.proyek_key);
        setPreviewRencanaData(res);
        window.setTimeout(() => {
          quickPreviewPlayerRef.current?.seekToGlobalTime(0, { autoplay: true });
        }, 80);
      } catch (err: any) {
        notify(err?.message || 'Gagal memuat pratinjau video.', 'error');
      } finally {
        setPreviewLoading(false);
      }
    } else {
      const hasRawClip = Boolean(v.demo_files[0] || v.umum_files[0] || v.detail_files[0]);
      if (hasRawClip) {
        setModalVideoLoading(true);
      }
    }
  };

  useEffect(() => {
    if (!previewVideo) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closePreviewModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    previewClosingFromPopstateRef.current = false;
    const modalToken = `crp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    try {
      const prevState =
        window.history.state && typeof window.history.state === 'object'
          ? window.history.state
          : {};
      window.history.pushState({ ...prevState, clipcutResultsPreviewId: modalToken }, '');
      previewHistoryTokenRef.current = modalToken;
    } catch {
      previewHistoryTokenRef.current = null;
    }

    const handlePopState = (e: PopStateEvent) => {
      const activeToken = previewHistoryTokenRef.current;
      if (!activeToken) return;
      const stateToken =
        e.state && typeof e.state === 'object'
          ? (e.state as any).clipcutResultsPreviewId
          : null;
      if (stateToken === activeToken) return;
      previewHistoryTokenRef.current = null;
      previewClosingFromPopstateRef.current = true;
      closePreviewModal();
    };
    window.addEventListener('popstate', handlePopState);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('popstate', handlePopState);
      const tokenToPop = previewHistoryTokenRef.current;
      previewHistoryTokenRef.current = null;
      if (tokenToPop && !previewClosingFromPopstateRef.current) {
        try {
          const curState = window.history.state;
          if (
            curState &&
            typeof curState === 'object' &&
            (curState as any).clipcutResultsPreviewId === tokenToPop
          ) {
            window.history.back();
          }
        } catch {
          // ignore
        }
      }
      previewClosingFromPopstateRef.current = false;
    };
  }, [previewVideo, closePreviewModal]);

  const readyVideos = useMemo(() => videos.filter((v) => v.has_output), [videos]);
  const pendingVideos = useMemo(() => videos.filter((v) => !v.has_output), [videos]);
  const completedOutputsCount = readyVideos.length;
  const selectableVideos = useMemo(
    () => readyVideos.filter((v) => jobByVideoId.get(v.id)?.status !== 'running'),
    [readyVideos, jobByVideoId]
  );
  const selectedDownloadableIds = useMemo(
    () => readyVideos.filter((v) => selectedVideoIds.has(v.id) && v.has_output).map((v) => v.id),
    [readyVideos, selectedVideoIds]
  );
  const selectedDeletableVideos = useMemo(
    () => selectableVideos.filter((v) => selectedVideoIds.has(v.id)),
    [selectableVideos, selectedVideoIds]
  );
  const toggleSelectAllVideos = () => {
    if (selectableVideos.length === 0) return;
    if (selectedDeletableVideos.length === selectableVideos.length) {
      setSelectedVideoIds(new Set());
    } else {
      setSelectedVideoIds(new Set(selectableVideos.map((v) => v.id)));
    }
  };
  const totalQueueScope =
    runningCampaignJobs.length +
    queuedCampaignJobs.length +
    failedCampaignJobs.length +
    completedCampaignJobs.length;

  const { queueOverallPct, queueEtaLabel } = useMemo(() => {
    if (totalQueueScope === 0) {
      return { queueOverallPct: 0, queueEtaLabel: null as string | null };
    }
    const progressSum = campaignJobs.reduce((acc, j) => {
      if (j.status === 'completed' || j.status === 'failed' || j.status === 'skipped') {
        return acc + 100;
      }
      if (j.status === 'running') {
        return acc + Math.max(2, Math.min(99, Number(j.progress_pct || 0)));
      }
      return acc;
    }, 0);
    const pct = Math.max(0, Math.min(100, Math.round(progressSum / Math.max(1, totalQueueScope))));

    const remainingUnits =
      queuedCampaignJobs.length +
      runningCampaignJobs.reduce(
        (acc, j) => acc + Math.max(0.05, 1 - Math.min(99, Number(j.progress_pct || 0)) / 100),
        0
      );
    const avgSec = 28;
    const etaSec = remainingUnits > 0 ? Math.round(remainingUnits * avgSec) : 0;
    const etaText =
      etaSec <= 0
        ? null
        : etaSec < 60
          ? `~${etaSec} dtk`
          : `~${Math.ceil(etaSec / 60)} mnt`;
    return { queueOverallPct: pct, queueEtaLabel: etaText };
  }, [campaignJobs, totalQueueScope, queuedCampaignJobs.length, runningCampaignJobs]);

  const activeRunningJob = runningCampaignJobs[0] || null;
  const hasSecondaryStatusItems =
    runningCampaignJobs.length > 0 ||
    queuedCampaignJobs.length > 0 ||
    failedCampaignJobs.length > 0 ||
    pendingVideos.length > 0;
  const showQueueBar =
    runningCampaignJobs.length > 0 ||
    queuedCampaignJobs.length > 0 ||
    failedCampaignJobs.length > 0 ||
    queue.status === 'running';

  return (
    <div ref={containerRef} className="flex-1 flex flex-col gap-4">
      <div className="space-y-4">
        <SectionCard
        title={`Hasil (${readyVideos.length})`}
        right={
          <div className="flex items-center gap-1.5 shrink-0 flex-wrap" data-clipcut-menu-root="true">
            <div
              className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 p-0.5"
              role="group"
              aria-label="Mesin perencana"
              title="Mesin lama adalah bawaan. Mesin baru (uji) memilih adegan dengan perencana generasi baru; ganti saklar lalu render ulang untuk membandingkan."
            >
              {(
                [
                  ['lama', 'Mesin lama'],
                  ['baru', 'Mesin baru (uji)'],
                ] as Array<[MesinPerencana, string]>
              ).map(([mesin, label]) => (
                <button
                  key={mesin}
                  type="button"
                  data-testid={`clipcut-mesin-${mesin}-btn`}
                  aria-pressed={mesinPerencana === mesin}
                  onClick={() => pilihMesinPerencana(mesin)}
                  className={`min-h-[32px] px-2.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                    mesinPerencana === mesin
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {approvedUnrenderedIds.length > 0 && (
              <button
                type="button"
                data-testid="clipcut-render-approved-btn"
                disabled={busyMode !== null || isQuotaBlocked}
                title={isQuotaBlocked ? (preflightGate?.blocking_issues?.[0] || preflightGate?.warnings?.[0] || 'Lengkapi footage terlebih dahulu') : undefined}
                onClick={() => void enqueue('full_auto', approvedUnrenderedIds, true)}
                className="interactive-press min-h-[36px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40 cursor-pointer shadow-xs"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Render Disetujui ({approvedUnrenderedIds.length})</span>
              </button>
            )}

            {unrenderedVideoIds.length > 0 && (
              <button
                type="button"
                disabled={busyMode !== null || isQuotaBlocked}
                title={isQuotaBlocked ? (preflightGate?.blocking_issues?.[0] || preflightGate?.warnings?.[0] || 'Lengkapi footage terlebih dahulu') : undefined}
                onClick={() => void enqueue('full_auto', unrenderedVideoIds)}
                className={`interactive-press min-h-[36px] px-3 sm:px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40 cursor-pointer shadow-xs ${accentPrimaryBtnClass}`}
              >
                {busyMode === 'full_auto' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5" />
                )}
                <span>Render Semua ({unrenderedVideoIds.length})</span>
              </button>
            )}

            {selectableVideos.length > 0 && (
              <button
                type="button"
                data-testid="clipcut-toggle-select-btn"
                onClick={() => {
                  setSelectMode((prev) => {
                    if (prev) setSelectedVideoIds(new Set());
                    return !prev;
                  });
                }}
                className={`min-h-[36px] px-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  selectMode
                    ? isCreator
                      ? 'bg-violet-50 dark:bg-violet-950/60 border border-violet-300 dark:border-violet-700 text-violet-700 dark:text-violet-300'
                      : 'bg-blue-50 dark:bg-sky-950/60 border border-blue-300 dark:border-sky-700 text-[#1677FF] dark:text-sky-300'
                    : GLOBAL_THEME_SURFACES.mutedBtn
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>{selectMode ? 'Batal Pilih' : 'Pilih'}</span>
              </button>
            )}

            {reorderMode && (
              <button
                type="button"
                data-testid="clipcut-toggle-reorder-btn"
                onClick={() => setReorderMode(false)}
                className={`min-h-[36px] px-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  isCreator
                    ? 'bg-violet-50 dark:bg-violet-950/60 border border-violet-300 dark:border-violet-700 text-violet-700 dark:text-violet-300'
                    : 'bg-blue-50 dark:bg-sky-950/60 border border-blue-300 dark:border-sky-700 text-[#1677FF] dark:text-sky-300'
                }`}
              >
                <ArrowUpDown className="w-3.5 h-3.5" />
                <span>Selesai Urutkan</span>
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                data-testid="clipcut-results-queue-menu-btn"
                aria-label="Menu opsi render dan antrean"
                aria-expanded={Boolean(queueMenuState)}
                aria-haspopup="menu"
                onClick={(e) => {
                  e.stopPropagation();
                  if (queueMenuState) {
                    closeQueueMenu();
                    return;
                  }
                  const btn = e.currentTarget;
                  const r = btn.getBoundingClientRect();
                  setQueueMenuCoords(null);
                  setQueueMenuState({
                    rect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right },
                    triggerEl: btn,
                  });
                }}
                className={`min-h-[36px] w-[36px] rounded-xl ${GLOBAL_THEME_SURFACES.mutedBtn} flex items-center justify-center cursor-pointer`}
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
            </div>
          </div>
        }
      >
        {/* Clean Unboxed Typographic Breadcrumb */}
        <div
          data-testid="clipcut-results-breadcrumb"
          className="mb-3 flex items-center gap-1.5 flex-wrap text-[11px] font-medium text-slate-500 dark:text-zinc-400"
        >
          <span className="inline-flex items-center gap-1 font-semibold text-[#0F1E45] dark:text-zinc-200 min-w-0 max-w-[160px] truncate">
            <FolderKanban className="w-3 h-3 shrink-0 opacity-70" />
            <span className="truncate">{campaign.project_name || campaign.title}</span>
          </span>
          {(campaign.nama_produk || campaign.title) &&
            (campaign.nama_produk || campaign.title).toLowerCase() !==
              (campaign.project_name || campaign.title).toLowerCase() && (
              <>
                <ChevronRight className="w-3 h-3 text-slate-300 dark:text-zinc-600 shrink-0" />
                <span className="inline-flex items-center gap-1 min-w-0 max-w-[160px] truncate">
                  <Package className="w-3 h-3 shrink-0 opacity-70" />
                  <span className="truncate">{campaign.nama_produk || campaign.title}</span>
                </span>
              </>
            )}
          {campaign.wave_code && (
            <>
              <span aria-hidden="true" className="text-slate-300 dark:text-zinc-600">·</span>
              <span className={`font-bold tabular-nums shrink-0 ${accentTextClass}`}>
                {campaign.wave_code}
              </span>
            </>
          )}
          <span aria-hidden="true" className="text-slate-300 dark:text-zinc-600">·</span>
          <span className="tabular-nums shrink-0">{videos.length} Skrip</span>
          <span aria-hidden="true" className="text-slate-300 dark:text-zinc-600">·</span>
          <span className="tabular-nums shrink-0">
            {videos.filter((v) => v.has_vo).length} VO
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-zinc-600">·</span>
          <span className="tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
            {completedOutputsCount} Video
          </span>
        </div>

        {/* Tujuan akhir tahap Selesai: hasil render siap dipakai */}
        <div
          data-testid="clipcut-results-selesai-strip"
          className="mb-3 flex items-start gap-2 text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400"
        >
          <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <p>
            <span className="font-bold text-slate-700 dark:text-zinc-200">Selesai.</span>{' '}
            {readyVideos.length > 0
              ? `${readyVideos.length} video final siap diputar dan diunduh sebagai MP4. Salin caption untuk unggahan, atau buat variasi bila ingin susunan klip berbeda — versi yang sudah jadi tetap tersimpan.`
              : 'Begitu render selesai, video final muncul di sini untuk diputar, diunduh sebagai MP4, disalin caption-nya, atau dibuatkan variasi.'}
          </p>
        </div>

        {/* Unified Live Render Queue Monitor (directly inside Hasil & Render — no separate page) */}
        {showQueueBar && (
          <div
            data-testid="clipcut-inline-queue-controls"
            className="mb-3.5 px-3.5 py-3 rounded-xl border border-slate-200/85 dark:border-zinc-800 bg-slate-50/80 dark:bg-zinc-900/60 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-xs flex items-center gap-2 flex-wrap tabular-nums">
                  {runningCampaignJobs.length > 0 ? (
                    <span className={`font-bold inline-flex items-center gap-1.5 ${accentTextClass}`}>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span>Merender {runningCampaignJobs.length} video</span>
                    </span>
                  ) : queuedCampaignJobs.length > 0 ? (
                    <span className="font-bold text-amber-600 dark:text-amber-400">
                      {queuedCampaignJobs.length} video menunggu antrean
                    </span>
                  ) : failedCampaignJobs.length > 0 ? (
                    <span className="font-bold text-rose-600 dark:text-rose-400">
                      {failedCampaignJobs.length} video gagal dirender
                    </span>
                  ) : (
                    <span className={`font-bold ${accentTextClass}`}>Progres render aktif</span>
                  )}
                  <span className="text-slate-400 dark:text-zinc-500">·</span>
                  <span className="font-bold text-[#0F1E45] dark:text-white">{queueOverallPct}%</span>
                  {queueEtaLabel && (
                    <>
                      <span className="text-slate-400 dark:text-zinc-500">·</span>
                      <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                        Estimasi {queueEtaLabel}
                      </span>
                    </>
                  )}
                </div>
                {activeRunningJob && (
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                    {activeRunningJob.video_title}
                    {activeRunningJob.step ? ` — ${activeRunningJob.step}` : ''}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                {queue.status === 'running' ? (
                  <button
                    type="button"
                    disabled={queueBusy}
                    onClick={() => void execQueueAction(() => clipcutApi.pauseQueue())}
                    className="interactive-press min-h-[36px] px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-800 dark:text-amber-300 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    <span>Jeda</span>
                  </button>
                ) : queuedCampaignJobs.length > 0 ? (
                  <button
                    type="button"
                    disabled={queueBusy}
                    onClick={() => void execQueueAction(() => clipcutApi.startQueue())}
                    className={`interactive-press min-h-[36px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                      unrenderedVideoIds.length > 0
                        ? GLOBAL_THEME_SURFACES.secondaryBtn
                        : accentPrimaryBtnClass
                    }`}
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Mulai ({queuedCampaignJobs.length})</span>
                  </button>
                ) : null}
                {failedCampaignJobs.length > 0 && (
                  <button
                    type="button"
                    disabled={queueBusy}
                    onClick={() => void execQueueAction(() => clipcutApi.retryQueue())}
                    className="interactive-press min-h-[36px] px-3 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Ulangi ({failedCampaignJobs.length})</span>
                  </button>
                )}
              </div>
            </div>

            <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-zinc-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isCreator ? 'bg-violet-600' : 'bg-blue-600'
                }`}
                style={{ width: `${queueOverallPct}%` }}
              />
            </div>

            <div className="flex items-center gap-3 flex-wrap text-[11px] font-medium text-slate-500 dark:text-zinc-400 tabular-nums">
              {queuedCampaignJobs.length > 0 && (
                <span>Menunggu: {queuedCampaignJobs.length}</span>
              )}
              {runningCampaignJobs.length > 0 && (
                <span>Merender: {runningCampaignJobs.length}</span>
              )}
              {completedCampaignJobs.length > 0 && (
                <span className="text-emerald-700 dark:text-emerald-400">
                  Selesai: {completedCampaignJobs.length}
                </span>
              )}
              {failedCampaignJobs.length > 0 && (
                <span className="text-rose-600 dark:text-rose-400">
                  Gagal: {failedCampaignJobs.length}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Quiet Pending Strip (only when no active queue bar is shown) */}
        {!showQueueBar && videos.length > 0 && hasSecondaryStatusItems && pendingVideos.length > 0 && (
          <div className="mb-3 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums">
            <span className="inline-flex items-center gap-1 font-medium">
              <FileEdit className="w-3.5 h-3.5 text-slate-400" />
              <span>{pendingVideos.length} video belum selesai dirender</span>
            </span>
            <button
              type="button"
              onClick={onGoToSetup}
              className={`font-bold hover:underline cursor-pointer ${accentTextClass}`}
            >
              Siapkan Video →
            </button>
          </div>
        )}

        {/* Quota Enforcement Gate Warning */}
        {isQuotaBlocked && (
          <div
            data-testid="clipcut-quota-blocked-banner"
            className="mb-3 px-3.5 py-2.5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 flex items-center justify-between gap-3 flex-wrap"
          >
            <div className="min-w-0 flex-1 flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200">
              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="font-semibold">
                {preflightGate?.blocking_issues?.[0] ||
                  preflightGate?.warnings?.[0] ||
                  'Footage belum cukup untuk jumlah skrip. Lengkapi footage sebelum render.'}
              </span>
            </div>
            <button
              type="button"
              onClick={onGoToSetup}
              className="h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold whitespace-nowrap cursor-pointer shrink-0"
            >
              Lengkapi Footage
            </button>
          </div>
        )}

        {/* Multi-select helper bar */}
        {selectMode && selectableVideos.length > 0 && (
          <div className="mb-2.5 px-3 py-2 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/80 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              data-testid="clipcut-select-all-btn"
              onClick={toggleSelectAllVideos}
              className="font-bold text-[#1677FF] dark:text-sky-400 hover:underline inline-flex items-center gap-1.5 cursor-pointer"
            >
              {selectedDeletableVideos.length === selectableVideos.length ? (
                <>
                  <CheckSquare className="w-3.5 h-3.5" />
                  <span>Batal Semua</span>
                </>
              ) : (
                <>
                  <Square className="w-3.5 h-3.5" />
                  <span>Pilih Semua ({selectableVideos.length})</span>
                </>
              )}
            </button>
            <span className="text-slate-500 dark:text-zinc-400 tabular-nums font-medium">
              {selectedDeletableVideos.length} terpilih
            </span>
          </div>
        )}

        {readyVideos.length === 0 ? (
          <div className="py-10 px-4 text-center space-y-3 border border-dashed border-slate-200 dark:border-zinc-800 rounded-2xl">
            <p className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
              {pendingVideos.length > 0
                ? `${pendingVideos.length} video sedang diproses atau menunggu selesai. Progresnya langsung terpantau di atas — begitu selesai, video MP4 siap diputar & diunduh di sini.`
                : 'Belum ada video yang selesai dirender.'}
            </p>
            <div className="flex items-center justify-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={onGoToSetup}
                className={`interactive-press min-h-[40px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  pendingVideos.length > 0
                    ? GLOBAL_THEME_SURFACES.secondaryBtn
                    : accentPrimaryBtnClass
                }`}
              >
                <Plus className="w-4 h-4" />
                <span>{pendingVideos.length > 0 ? 'Kelola Footage' : 'Siapkan Video'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-zinc-800/90 rounded-2xl border border-slate-200/85 dark:border-zinc-800 bg-white dark:bg-[#141A29]">
            {readyVideos.map((v, idx) => {
              const statusMeta = VIDEO_STATUS_META[v.status];
              const job = jobByVideoId.get(v.id);
              const isRunning = job?.status === 'running';
              const isQueued = job?.status === 'queued';
              const isFailed = job?.status === 'failed';
              const queuePos = job ? queueOrderMap.get(job.id) : undefined;
              const clipCount =
                v.detail_files.length + v.demo_files.length + v.umum_files.length;
              const versions = Array.isArray(v.output_versions) ? v.output_versions : [];
              const activeVersionNum =
                v.active_version ?? (versions.length > 0 ? versions[versions.length - 1].version : null);
              const isSelected = selectedVideoIds.has(v.id);
              const isRowMenuOpen = openRowMenuState?.video.id === v.id;

              const shortStatusLabel = isRunning
                ? `Merender ${job?.progress_pct ?? 0}%`
                : isQueued
                  ? `Antre${queuePos ? ` #${queuePos}` : ''}`
                  : isFailed
                    ? 'Gagal'
                    : v.status === 'menunggu_bahan'
                      ? 'Butuh Bahan'
                      : statusMeta.label;

              const statusTextClass = isRunning
                ? `${accentTextClass} font-bold`
                : isQueued
                  ? 'text-amber-600 dark:text-amber-400 font-bold'
                  : isFailed
                    ? 'text-rose-600 dark:text-rose-400 font-bold'
                    : 'text-slate-500 dark:text-zinc-400 font-medium';

              const isRecentlyUpdated = recentUpdatedId === v.id;
              const resolvedVersionNum = activeVersionNum ?? (v.has_output ? 1 : null);
              const codeInfo = extractScriptCodeInfo(v.title, v.order || idx + 1);
              const displayTitle = formatConsistentScriptTitle({
                order: codeInfo.order || idx + 1,
                variantTag: codeInfo.variantTag,
                rawTitle: v.title,
              });

              return (
                <div
                  key={v.id}
                  data-testid={`clipcut-video-row-${v.id}`}
                  className={`px-3 py-2.5 sm:px-4 transition-colors ${
                    isRecentlyUpdated
                      ? isCreator
                        ? 'bg-violet-50/85 dark:bg-violet-950/35 ring-1 ring-inset ring-violet-400/50'
                        : 'bg-blue-50/85 dark:bg-sky-950/35 ring-1 ring-inset ring-blue-400/50'
                      : isRunning
                        ? 'bg-blue-50/40 dark:bg-sky-950/15'
                        : ''
                  }`}
                >
                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                    {selectMode && !isRunning && (
                      <button
                        type="button"
                        data-testid={`clipcut-video-select-${v.id}`}
                        aria-label={`Pilih ${displayTitle}`}
                        aria-pressed={isSelected}
                        onClick={() => toggleSelectVideo(v.id)}
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                          isSelected
                            ? 'text-blue-600 dark:text-sky-400 bg-blue-50 dark:bg-sky-950/50'
                            : 'text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200'
                        }`}
                      >
                        {isSelected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
                      </button>
                    )}

                    {/* Clean Compact 9:16 Thumbnail */}
                    <button
                      type="button"
                      data-testid={`clipcut-video-play-btn-${v.id}`}
                      aria-label={`Putar pratinjau ${displayTitle}`}
                      title={
                        v.status === 'menunggu_bahan'
                          ? 'Lengkapi bahan video terlebih dahulu'
                          : 'Putar pratinjau'
                      }
                      disabled={v.status === 'menunggu_bahan'}
                      onClick={() => void openPreviewModal(v)}
                      className="group relative w-[42px] h-[74px] sm:w-[46px] sm:h-[82px] rounded-xl overflow-hidden bg-slate-900 border border-slate-200/80 dark:border-zinc-700/80 shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
                    >
                      {!failedThumbIds.has(v.id) && v.status !== 'menunggu_bahan' ? (
                        <img
                          src={clipcutApi.videoCoverThumbUrl(
                            v.proyek_key,
                            `${v.active_version || ''}_${v.rendered_at || v.updated_at}`
                          )}
                          alt={displayTitle}
                          loading="lazy"
                          onError={() =>
                            setFailedThumbIds((prev) => new Set(prev).add(v.id))
                          }
                          className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                      ) : (
                        <div className="absolute inset-0 flex items-center justify-center bg-slate-900">
                          <Film className="w-4 h-4 text-slate-600" />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent pointer-events-none" />
                      <div className="absolute inset-0 z-[2] flex items-center justify-center pointer-events-none">
                        <span className="w-6 h-6 rounded-full flex items-center justify-center bg-black/60 group-hover:bg-blue-600 text-white border border-white/30 shadow-sm transition-transform group-hover:scale-110">
                          <Play className="w-2.5 h-2.5 fill-current ml-0.5" />
                        </span>
                      </div>
                    </button>

                    {/* Full-Width Title + Version Icon Below Title + Symmetrical Compact Action Bar */}
                    <div className="min-w-0 flex-1 flex flex-col gap-1.5">
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <h4 className="w-full text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-white leading-snug line-clamp-2 break-words">
                          {displayTitle}
                        </h4>

                        {reorderMode && !isRunning && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              aria-label="Naikkan urutan"
                              disabled={idx === 0}
                              onClick={() => void handleMove(idx, -1)}
                              className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-600 dark:text-zinc-300 flex items-center justify-center cursor-pointer disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Turunkan urutan"
                              disabled={idx === readyVideos.length - 1}
                              onClick={() => void handleMove(idx, 1)}
                              className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-600 dark:text-zinc-300 flex items-center justify-center cursor-pointer disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Row 2: Compact Version Icon Below Title (or Live Queue Status) + Symmetrical Quick Actions */}
                      <div className="flex items-center justify-between gap-1.5 sm:gap-2 min-w-0" data-video-row-menu="true">
                        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                          {v.has_output && resolvedVersionNum ? (
                            <span
                              data-testid={`clipcut-video-version-badge-${v.id}`}
                              title={
                                versions.length > 1
                                  ? `Versi aktif V${resolvedVersionNum} dari ${versions.length} versi`
                                  : `Versi output V${resolvedVersionNum}`
                              }
                              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 tabular-nums leading-none shrink-0 ${
                                isRecentlyUpdated
                                  ? 'bg-emerald-600 text-white text-xs font-extrabold shadow-xs px-2'
                                  : versions.length > 1
                                    ? isCreator
                                      ? 'bg-violet-600/15 dark:bg-violet-500/25 text-violet-700 dark:text-violet-300 border border-violet-300/70 dark:border-violet-700/70 text-[11.5px] font-extrabold'
                                      : 'bg-blue-600/15 dark:bg-sky-500/25 text-blue-700 dark:text-sky-300 border border-blue-300/70 dark:border-sky-700/70 text-[11.5px] font-extrabold'
                                    : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 border border-slate-200/80 dark:border-zinc-700/80 text-[11px] font-extrabold'
                              }`}
                            >
                              <Layers className="w-3 h-3 shrink-0" />
                              <span>V{resolvedVersionNum}</span>
                              {isRecentlyUpdated && (
                                <span className="text-[10px] font-bold opacity-95">· Baru</span>
                              )}
                            </span>
                          ) : null}

                          {(!v.has_output || isRunning || isQueued || isFailed) && (
                            <span className={`inline-flex items-center gap-1 text-[11px] truncate ${statusTextClass}`}>
                              {isRunning ? (
                                <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                              ) : isQueued ? (
                                <Clock className="w-3 h-3 shrink-0" />
                              ) : isFailed ? (
                                <XCircle className="w-3 h-3 shrink-0" />
                              ) : null}
                              <span className="truncate">{shortStatusLabel}</span>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 ml-auto">
                          {!v.has_output &&
                            (v.status === 'menunggu_bahan' ? (
                              <button
                                type="button"
                                onClick={onGoToSetup}
                                className="interactive-press h-8 px-2 sm:px-2.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/35 text-amber-800 dark:text-amber-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <Plus className="w-3.5 h-3.5 shrink-0" />
                                <span>Bahan</span>
                              </button>
                            ) : isQueued && job ? (
                              <button
                                type="button"
                                disabled={queueBusy}
                                onClick={() => void execQueueAction(() => clipcutApi.moveQueueJob(job.id, 'top'))}
                                className={`interactive-press h-8 px-2 sm:px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.secondaryBtn} text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 whitespace-nowrap`}
                              >
                                <ArrowUp className={`w-3.5 h-3.5 shrink-0 ${accentTextClass}`} />
                                <span>Prioritas</span>
                              </button>
                            ) : isRunning ? (
                              <span className={`h-8 px-2 sm:px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.secondaryBtn} text-[11px] font-bold inline-flex items-center gap-1 opacity-75 whitespace-nowrap`}>
                                <Loader2 className={`w-3.5 h-3.5 animate-spin shrink-0 ${accentTextClass}`} />
                                <span>Proses</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={busyMode !== null || (isQuotaBlocked && !hasVideoOwnFootage(v))}
                                title={
                                  isQuotaBlocked && !hasVideoOwnFootage(v)
                                    ? preflightGate?.blocking_issues?.[0] ||
                                      preflightGate?.warnings?.[0] ||
                                      'Lengkapi footage terlebih dahulu'
                                    : undefined
                                }
                                onClick={() => void enqueue('full_auto', [v.id], true)}
                                className={`interactive-press h-8 px-2 sm:px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shadow-xs disabled:opacity-45 whitespace-nowrap ${accentPrimaryBtnClass}`}
                              >
                                <Wand2 className="w-3.5 h-3.5 shrink-0" />
                                <span>{isFailed ? 'Ulangi' : 'Render'}</span>
                              </button>
                            ))}

                          <button
                            type="button"
                            data-testid={`clipcut-edit-video-btn-${v.id}`}
                            onClick={() => onEditVideo(v.id)}
                            className={`interactive-press h-8 px-2 sm:px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.secondaryBtn} text-[11px] sm:text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap`}
                          >
                            <Edit3 className={`w-3.5 h-3.5 shrink-0 ${accentTextClass}`} />
                            <span>Edit</span>
                          </button>

                          {!isRunning && (
                            <button
                              type="button"
                              data-testid={`clipcut-row-menu-btn-${v.id}`}
                              aria-label={`Opsi lainnya untuk ${displayTitle}`}
                              aria-expanded={isRowMenuOpen}
                              aria-haspopup="menu"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isRowMenuOpen) {
                                  closeRowMenu();
                                  return;
                                }
                                const btn = e.currentTarget;
                                const r = btn.getBoundingClientRect();
                                setRowMenuCoords(null);
                                setOpenRowMenuState({
                                  video: v,
                                  rect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right },
                                  triggerEl: btn,
                                });
                              }}
                              className={`h-8 w-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                                isRowMenuOpen
                                  ? 'border border-[#1677FF] bg-blue-50 dark:bg-sky-950/60 text-[#1677FF] dark:text-sky-400'
                                  : GLOBAL_THEME_SURFACES.mutedBtn
                              }`}
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Aksi tujuan akhir (Selesai): putar, unduh MP4, caption, variasi */}
                      {v.has_output && (
                        <div
                          data-testid={`clipcut-final-actions-${v.id}`}
                          className="flex items-center gap-1.5 flex-wrap"
                        >
                          <button
                            type="button"
                            data-testid={`clipcut-final-play-btn-${v.id}`}
                            aria-label={`Putar video final ${displayTitle}`}
                            onClick={() => void openPreviewModal(v)}
                            className={`interactive-press h-8 px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.secondaryBtn} text-[11px] sm:text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap`}
                          >
                            <Play className={`w-3.5 h-3.5 shrink-0 ${accentTextClass}`} />
                            <span>Putar</span>
                          </button>
                          <button
                            type="button"
                            data-testid={`clipcut-final-download-btn-${v.id}`}
                            disabled={downloadingMap[v.id] !== undefined}
                            title="Unduh video MP4 final"
                            onClick={() => void handleDownloadVideoMp4(v)}
                            className="interactive-press h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] sm:text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            {downloadingMap[v.id] !== undefined ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                            ) : (
                              <Download className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>
                              {downloadingMap[v.id] !== undefined
                                ? `Mengunduh ${downloadingMap[v.id]}%`
                                : 'Unduh MP4'}
                            </span>
                          </button>
                          <button
                            type="button"
                            data-testid={`clipcut-final-caption-btn-${v.id}`}
                            title="Salin caption & hashtag untuk unggahan"
                            onClick={() => void handleQuickCopyCaption(v)}
                            className={`interactive-press h-8 px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.secondaryBtn} text-[11px] sm:text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap`}
                          >
                            <Copy className={`w-3.5 h-3.5 shrink-0 ${accentTextClass}`} />
                            <span>Caption</span>
                          </button>
                          {(v.has_output || v.has_rencana) &&
                            v.status !== 'menunggu_bahan' &&
                            !isRunning &&
                            !isQueued && (
                              <button
                                type="button"
                                data-testid={`clipcut-reroll-btn-${v.id}`}
                                disabled={busyMode !== null}
                                title="Buat variasi baru dari susunan klip berbeda (versi ini tetap tersimpan)"
                                onClick={() => void enqueue('reroll_auto', [v.id], true)}
                                className={`interactive-press h-8 px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.secondaryBtn} text-[11px] sm:text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 whitespace-nowrap`}
                              >
                                <RotateCcw className={`w-3.5 h-3.5 shrink-0 ${accentTextClass}`} />
                                <span>Buat Variasi</span>
                              </button>
                            )}
                        </div>
                      )}

                      {/* Compact Error Strip Only */}
                      {isFailed && job?.error && (
                        <div className="px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                          Gagal: {job.error}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

      </SectionCard>
      </div>

      {/* Uniform Sticky Bottom Action Bar */}
      <div
        data-testid="clipcut-results-sticky-bottom-bar"
        className={GLOBAL_THEME_SURFACES.stickyBottomBar}
      >
        <div className="min-w-0 flex items-center gap-2 text-[11px] font-semibold text-slate-600 dark:text-zinc-300 tabular-nums truncate">
          <span>
            {selectMode && selectedDeletableVideos.length > 0
              ? `${selectedDeletableVideos.length} video terpilih`
              : videos.length === 0
                ? 'Belum ada video'
                : completedOutputsCount > 0
                  ? `${completedOutputsCount}/${videos.length} video siap unduh`
                  : `${videos.length} video dalam daftar`}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0 ml-auto">
          {selectMode && selectedDeletableVideos.length > 0 ? (
            <>
              <button
                type="button"
                data-testid="clipcut-results-bulk-delete-btn"
                disabled={bulkDeletingBusy || downloadingSelectedZip}
                onClick={() => setPendingBulkDeleteVideos(selectedDeletableVideos)}
                className="interactive-press min-h-[40px] px-3.5 sm:px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>Hapus ({selectedDeletableVideos.length})</span>
              </button>
              {selectedDownloadableIds.length > 0 && (
                <button
                  type="button"
                  data-testid="clipcut-results-download-selected-zip-btn"
                  disabled={downloadingSelectedZip || bulkDeletingBusy}
                  onClick={() => void handleDownloadSelectedZip()}
                  className={`interactive-press min-h-[40px] px-4 sm:px-5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs disabled:opacity-50 ${accentPrimaryBtnClass}`}
                >
                  {downloadingSelectedZip ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>
                    {downloadingSelectedZip
                      ? 'Menyiapkan ZIP...'
                      : `Unduh (${selectedDownloadableIds.length})`}
                  </span>
                </button>
              )}
            </>
          ) : completedOutputsCount >= 1 ? (
            <button
              type="button"
              data-testid="clipcut-results-download-all-zip-btn"
              disabled={downloadingAllZip}
              onClick={() => void handleDownloadAllZip()}
              className="interactive-press min-h-[40px] px-4 sm:px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs disabled:opacity-50"
            >
              {downloadingAllZip ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>{downloadingAllZip ? 'Menyiapkan ZIP...' : 'Unduh Semua ZIP'}</span>
            </button>
          ) : unrenderedVideoIds.length > 0 ? (
            <button
              type="button"
              disabled={busyMode !== null || isQuotaBlocked}
              onClick={() => void enqueue('full_auto', unrenderedVideoIds)}
              className={`interactive-press min-h-[40px] px-4 sm:px-5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs disabled:opacity-40 ${accentPrimaryBtnClass}`}
            >
              {busyMode === 'full_auto' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Wand2 className="w-4 h-4" />
              )}
              <span>Render Semua ({unrenderedVideoIds.length})</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onGoToSetup}
              className={`interactive-press min-h-[40px] px-4 sm:px-5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs ${accentPrimaryBtnClass}`}
            >
              <Plus className="w-4 h-4" />
              <span>Siapkan Video</span>
            </button>
          )}
        </div>
      </div>

      {/* Quick 9:16 Video Preview Modal (Portaled to body so top nav never clips it) */}
      {previewVideo &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-testid="clipcut-results-preview-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Pratinjau ${previewVideo.title}`}
            className="fixed inset-0 z-[130] h-[100dvh] w-full overflow-hidden bg-black/95 backdrop-blur-xs flex flex-col justify-between select-none"
            onPointerDown={(e) => {
              const target = e.target as HTMLElement | null;
              previewBackdropDownRef.current = !target?.closest('[data-preview-interactive="true"]');
            }}
            onClick={(e) => {
              const startedOutside = previewBackdropDownRef.current;
              previewBackdropDownRef.current = false;
              const target = e.target as HTMLElement | null;
              if (startedOutside && !target?.closest('[data-preview-interactive="true"]')) {
                closePreviewModal();
              }
            }}
          >
            {/* Top Modal Header */}
            <div
              data-preview-interactive="true"
              className="relative z-10 w-full shrink-0 px-3.5 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 border-b border-white/10 bg-[#0B0F1A]/90"
            >
              <div className="max-w-lg mx-auto flex items-center justify-between gap-3 text-white">
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-extrabold truncate">
                    {formatConsistentScriptTitle({
                      order:
                        previewVideo.order ||
                        extractScriptCodeInfo(previewVideo.title, 1).order,
                      rawTitle: previewVideo.title,
                    })}
                  </div>
                  <div className="text-[11px] text-zinc-400 flex items-center gap-2 flex-wrap">
                    <span>
                      {previewVideo.has_output
                        ? previewVideo.active_version
                          ? `Video Final v${previewVideo.active_version} Siap Unduh`
                          : 'Video Final Siap Unduh'
                        : previewVideo.has_rencana
                          ? 'Live Preview Draft Timeline'
                          : 'Pratinjau Klip Awal'}
                    </span>
                    {Array.isArray(previewVideo.output_versions) &&
                      previewVideo.output_versions.length > 1 && (
                        <div className="flex items-center gap-1">
                          {previewVideo.output_versions.map((ver) => {
                            const active =
                              Number(ver.version) === Number(previewVideo.active_version);
                            return (
                              <button
                                key={ver.version}
                                type="button"
                                disabled={switchingVersionId === previewVideo.id}
                                onClick={() => void handleSwitchVersion(previewVideo, ver.version)}
                                className={`h-5 px-2 rounded text-[10px] font-extrabold cursor-pointer transition-colors ${
                                  active
                                    ? 'bg-blue-600 text-white'
                                    : 'bg-white/15 text-zinc-200 hover:bg-white/25'
                                }`}
                              >
                                v{ver.version}
                              </button>
                            );
                          })}
                        </div>
                      )}
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="clipcut-results-preview-close-btn"
                  aria-label="Tutup pratinjau video"
                  title="Tutup pratinjau"
                  onClick={closePreviewModal}
                  className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/25 flex items-center justify-center cursor-pointer shrink-0 shadow-md active:scale-95 transition-transform"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* 9:16 Stage (Strictly unclipped proportional container-query sizing) */}
            <div className="flex-1 min-h-0 w-full px-3 sm:px-6 py-2.5 flex items-center justify-center">
              <div className="w-full h-full [container-type:size] flex items-center justify-center">
                {previewVideo.has_output ? (
                  (() => {
                    const directFinalSrc = clipcutApi.videoStreamUrl(previewVideo.proyek_key, 'final', {
                      version: previewVideo.active_version ?? undefined,
                      bust: `${previewVideo.active_version || ''}_${previewVideo.rendered_at || previewOpenedAt}`,
                    });
                    const effectiveFinalSrc =
                      modalVideoBlob && modalVideoBlob.src === directFinalSrc
                        ? modalVideoBlob.url
                        : directFinalSrc;
                    const coverPosterUrl = clipcutApi.videoCoverThumbUrl(
                      previewVideo.proyek_key,
                      previewVideo.rendered_at || previewOpenedAt
                    );
                    return (
                      <div
                        data-preview-interactive="true"
                        className="relative w-[min(100cqw,calc(100cqh*9/16))] h-[min(100cqh,calc(100cqw*16/9))] rounded-2xl overflow-hidden bg-black border border-white/15 shadow-2xl"
                      >
                    <video
                      ref={previewVideoElemRef}
                      key={`${previewVideo.id}-${previewVideo.active_version || 1}-${modalRetryNonce}-${modalVideoBlob ? 'blob' : 'stream'}`}
                      controls
                      autoPlay
                      playsInline
                      preload="auto"
                      poster={coverPosterUrl}
                      onLoadStart={() => {
                        setModalVideoLoading(true);
                        setModalVideoError(null);
                      }}
                      onLoadedMetadata={() => setModalVideoLoading(false)}
                      onLoadedData={() => setModalVideoLoading(false)}
                      onCanPlay={() => setModalVideoLoading(false)}
                      onError={() => {
                        void triggerModalVideoFallback(directFinalSrc, previewVideo.title);
                      }}
                      className="w-full h-full object-contain bg-black"
                      src={effectiveFinalSrc}
                    />
                    {modalVideoLoading && !modalVideoError && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30">
                        <div className="w-10 h-10 rounded-full bg-black/70 border border-white/20 flex items-center justify-center text-white shadow">
                          <Loader2 className="w-5 h-5 animate-spin" />
                        </div>
                      </div>
                    )}
                    {modalVideoError && (
                      <div className="absolute inset-0 bg-slate-950/90 p-5 flex flex-col items-center justify-center text-center gap-3">
                        <AlertCircle className="w-7 h-7 text-amber-400" />
                        <p className="text-xs text-zinc-200 leading-relaxed max-w-[230px]">
                          {modalVideoError}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            resetModalMediaFallback();
                            setModalVideoLoading(true);
                            setPreviewOpenedAt(Date.now());
                            setModalRetryNonce((n) => n + 1);
                          }}
                          className="min-h-[34px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Muat Ulang Pratinjau</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()
            ) : previewLoading ? (
              <div
                data-preview-interactive="true"
                className="w-[min(100cqw,calc(100cqh*9/16))] h-[min(100cqh,calc(100cqw*16/9))] rounded-2xl bg-slate-950 border border-white/15 flex flex-col items-center justify-center gap-2 text-zinc-300"
              >
                <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                <span className="text-xs font-semibold">Memuat pratinjau timeline...</span>
              </div>
            ) : previewRencanaData?.rencana ? (
              (() => {
                const ren = previewRencanaData.rencana;
                const ov = ren.overlay;
                const peng = ren.pengaturan || {};
                const overlayCfg: LiveOverlaySettings = {
                  hookAktif: ov ? ov.hook_aktif !== false : true,
                  hookText: ov?.hook_text || '',
                  hookWarna: (ov?.hook_warna_tekanan || 'kuning') as HookWarna,
                  hookGaya: (ov?.hook_gaya_teks || 'box_kontras') as HookGaya,
                  hookPosisi: (ov?.hook_posisi || peng.hook_posisi || 'atas') as any,
                  hookPosX: ov?.hook_pos_x ?? peng.hook_pos_x ?? null,
                  hookPosY: ov?.hook_pos_y ?? peng.hook_pos_y ?? null,
                  hookScale: ov?.hook_scale ?? peng.hook_scale ?? null,
                  promoBadgeText: String(ov?.promo_badge_text ?? peng.promo_badge_text ?? ''),
                  ctaAktif: ov ? ov.cta_aktif !== false : true,
                  ctaText: ov?.cta_text || '',
                  ctaAlasan: ov?.cta_alasan_text || '',
                  ctaAlasanAktif: ov ? ov.cta_alasan_aktif !== false : true,
                  ctaWarna: (ov?.cta_warna_tema || peng.cta_warna_tema || 'coral_amber') as CtaWarnaTema,
                  ctaPosisi: (ov?.cta_posisi || peng.cta_posisi || 'auto') as any,
                  ctaPosX: ov?.cta_pos_x ?? peng.cta_pos_x ?? null,
                  ctaPosY: ov?.cta_pos_y ?? peng.cta_pos_y ?? null,
                  ctaScale: ov?.cta_scale ?? peng.cta_scale ?? null,
                  subAktif: ov ? Boolean(ov.subtitle_aktif) : Boolean(peng.subtitle_aktif),
                  subPosisi: (ov?.subtitle_posisi || peng.subtitle_posisi || 'standar') as SubtitlePosisi,
                  subPosX: ov?.subtitle_pos_x ?? peng.subtitle_pos_x ?? null,
                  subPosY: ov?.subtitle_pos_y ?? peng.subtitle_pos_y ?? null,
                  subFontSize: Number(ov?.subtitle_ukuran_font ?? peng.subtitle_ukuran_font ?? 54),
                  watermarkText: String(ov?.watermark_text ?? peng.watermark_text ?? ''),
                  watermarkPosisi: (ov?.watermark_posisi || peng.watermark_posisi || 'kanan_atas') as WatermarkPosisi,
                  progressBar:
                    ov?.progress_bar_aktif !== undefined
                      ? Boolean(ov.progress_bar_aktif)
                      : peng.progress_bar_aktif !== false,
                };
                return (
                  <div
                    data-preview-interactive="true"
                    className="h-full w-full flex items-center justify-center"
                  >
                    <ClipCutLivePreviewPlayer
                      ref={quickPreviewPlayerRef}
                      proyekKey={previewVideo.proyek_key}
                      mode="live"
                      rencana={ren}
                      hasOutput={false}
                      hasPreviewReady={false}
                      hasVoAudio={Boolean(previewRencanaData.media?.audio?.length || previewVideo.has_vo)}
                      playerBust={previewVideo.updated_at ? Date.parse(previewVideo.updated_at) || 0 : 0}
                      editRevision={0}
                      selectedSlotIdx={0}
                      sourcePreviewVideoId={ren.slot?.[0]?.video_id ?? null}
                      modeBingkai={(peng.mode_bingkai === 'blur' ? 'blur' : 'crop') as ModeBingkai}
                      efekVignette={Boolean(ov?.efek_vignette ?? peng.efek_vignette)}
                      platformTarget={(peng.platform_target || 'tiktok') as PlatformTarget}
                      overlaySettings={overlayCfg}
                      compact={false}
                      showScrubber={true}
                      className="h-full justify-center"
                    />
                  </div>
                );
              })()
            ) : (
              (() => {
                const rawClip =
                  previewVideo.demo_files[0] ||
                  previewVideo.umum_files[0] ||
                  previewVideo.detail_files[0];
                if (!rawClip) {
                  return (
                    <div
                      data-preview-interactive="true"
                      className="p-6 rounded-2xl bg-slate-900 border border-white/15 text-xs text-zinc-300 text-center"
                    >
                      Belum ada klip video yang bisa diputar.
                    </div>
                  );
                }
                const directRawSrc = clipcutApi.videoStreamUrl(previewVideo.proyek_key, 'file', {
                  file: rawClip,
                  bust: previewOpenedAt,
                });
                const effectiveRawSrc =
                  modalVideoBlob && modalVideoBlob.src === directRawSrc
                    ? modalVideoBlob.url
                    : directRawSrc;
                const rawPosterUrl = clipcutApi.videoCoverThumbUrl(
                  previewVideo.proyek_key,
                  previewOpenedAt
                );
                return (
                  <div
                    data-preview-interactive="true"
                    className="relative w-[min(100cqw,calc(100cqh*9/16))] h-[min(100cqh,calc(100cqw*16/9))] rounded-2xl overflow-hidden bg-black border border-white/15 shadow-2xl"
                  >
                    <video
                      ref={previewVideoElemRef}
                      key={`${rawClip}-${modalRetryNonce}-${modalVideoBlob ? 'blob' : 'stream'}`}
                      controls
                      autoPlay
                      playsInline
                      preload="auto"
                      poster={rawPosterUrl}
                      onLoadStart={() => {
                        setModalVideoLoading(true);
                        setModalVideoError(null);
                      }}
                      onLoadedMetadata={() => setModalVideoLoading(false)}
                      onLoadedData={() => setModalVideoLoading(false)}
                      onCanPlay={() => setModalVideoLoading(false)}
                      onError={() => {
                        void triggerModalVideoFallback(directRawSrc, rawClip);
                      }}
                      className="w-full h-full object-contain bg-black"
                      src={effectiveRawSrc}
                    />
                    {modalVideoLoading && !modalVideoError && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30">
                        <div className="w-10 h-10 rounded-full bg-black/70 border border-white/20 flex items-center justify-center text-white shadow">
                          <Loader2 className="w-5 h-5 animate-spin" />
                        </div>
                      </div>
                    )}
                    {modalVideoError && (
                      <div className="absolute inset-0 bg-slate-950/90 p-5 flex flex-col items-center justify-center text-center gap-3">
                        <AlertCircle className="w-7 h-7 text-amber-400" />
                        <p className="text-xs text-zinc-200 leading-relaxed max-w-[230px]">
                          {modalVideoError}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            resetModalMediaFallback();
                            setModalVideoLoading(true);
                            setPreviewOpenedAt(Date.now());
                            setModalRetryNonce((n) => n + 1);
                          }}
                          className="min-h-[34px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Muat Ulang Pratinjau</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()
            )}
              </div>
            </div>

            {/* Docked Bottom Action Bar (Matching Main Sticky Action Bar Style) */}
            <div
              data-preview-interactive="true"
              className="w-full shrink-0 border-t border-white/15 bg-[#141A29]/95 backdrop-blur-md px-3.5 sm:px-6 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.45)]"
            >
              <div className="max-w-lg mx-auto grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-testid="clipcut-results-preview-edit-btn"
                  onClick={() => {
                    const targetId = previewVideo.id;
                    closePreviewModal();
                    onEditVideo(targetId);
                  }}
                  className={`interactive-press min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shadow-sm ${accentPrimaryBtnClass}`}
                >
                  <Edit3 className="w-4 h-4 shrink-0" />
                  <span>Edit Manual</span>
                </button>

                <button
                  type="button"
                  data-testid="clipcut-results-preview-download-btn"
                  disabled={!previewVideo.has_output || downloadingMap[previewVideo.id] !== undefined}
                  title={
                    !previewVideo.has_output
                      ? 'Render video terlebih dahulu untuk mengunduh MP4'
                      : 'Unduh video MP4 final'
                  }
                  onClick={() => void handleDownloadVideoMp4(previewVideo)}
                  className="interactive-press min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shadow-sm disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Unduh MP4</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      <InfoUploadModal
        open={Boolean(infoUploadVideo)}
        campaignId={campaign.id}
        campaignName={campaign.title}
        campaignProductName={campaign.nama_produk}
        campaignPreset={campaign.preset}
        campaignHookDefault={campaign.hook_text_default}
        campaignCtaDefault={campaign.cta_text_default}
        campaignPromoBadge={campaign.promo_badge_text}
        video={infoUploadVideo}
        onClose={() => setInfoUploadVideo(null)}
        notify={notify}
        modeAccent={modeAccent}
      />

      <ConfirmModal
        open={Boolean(pendingDeleteVideo)}
        title="Yakin hapus video ini?"
        message={
          pendingDeleteVideo
            ? `Video "${pendingDeleteVideo.title}" akan dihapus permanen. Klip cadangan yang belum terpakai akan dikembalikan ke stok.`
            : ''
        }
        confirmLabel={deletingVideoBusy ? 'Menghapus...' : 'Hapus Video'}
        danger={true}
        onConfirm={() => {
          if (pendingDeleteVideo && !deletingVideoBusy) {
            void handleDelete(pendingDeleteVideo);
          }
        }}
        onCancel={() => !deletingVideoBusy && setPendingDeleteVideo(null)}
      />

      <ConfirmModal
        open={Boolean(pendingBulkDeleteVideos && pendingBulkDeleteVideos.length > 0)}
        title={`Hapus ${pendingBulkDeleteVideos?.length || 0} Video Terpilih?`}
        message={`Sebanyak ${pendingBulkDeleteVideos?.length || 0} video yang dipilih akan dihapus permanen. Klip footage cadangan yang belum terpakai akan dikembalikan ke stok proyek.`}
        confirmLabel={bulkDeletingBusy ? 'Menghapus...' : `Hapus ${pendingBulkDeleteVideos?.length || 0} Video`}
        danger={true}
        onConfirm={() => {
          if (pendingBulkDeleteVideos && !bulkDeletingBusy) {
            void handleBulkDeleteVideos(pendingBulkDeleteVideos);
          }
        }}
        onCancel={() => !bulkDeletingBusy && setPendingBulkDeleteVideos(null)}
      />

      {/* Portal: Header Queue & Backup Options Menu */}
      {queueMenuState &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={queueMenuPanelRef}
            role="menu"
            data-testid="clipcut-results-queue-floating-menu"
            aria-label="Menu opsi render dan antrean"
            style={{
              top: queueMenuCoords
                ? `${queueMenuCoords.top}px`
                : `${Math.max(12, queueMenuState.rect.bottom + 6)}px`,
              left: queueMenuCoords
                ? `${queueMenuCoords.left}px`
                : `${Math.max(12, queueMenuState.rect.right - 256)}px`,
              maxHeight: queueMenuCoords ? `${queueMenuCoords.maxHeight}px` : '70dvh',
              visibility: queueMenuCoords ? 'visible' : 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-[1260] w-64 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#141A29] shadow-2xl p-2 space-y-1.5"
          >
            <SwitchField
              label="Anti-Sleep Mode"
              checked={queue.anti_sleep}
              onChange={(next) => void execQueueAction(() => clipcutApi.setAntiSleep(next))}
              disabled={queueBusy}
            />
            {queue.status === 'running' ? (
              <button
                type="button"
                role="menuitem"
                disabled={queueBusy}
                onClick={() => {
                  closeQueueMenu();
                  void execQueueAction(() => clipcutApi.pauseQueue());
                }}
                className="w-full px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-left text-xs font-bold text-amber-600 dark:text-amber-400 flex items-center gap-2 cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>Jeda Antrean</span>
              </button>
            ) : queuedCampaignJobs.length > 0 ? (
              <button
                type="button"
                role="menuitem"
                disabled={queueBusy}
                onClick={() => {
                  closeQueueMenu();
                  void execQueueAction(() => clipcutApi.startQueue());
                }}
                className="w-full px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-left text-xs font-bold text-blue-600 dark:text-sky-400 flex items-center gap-2 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Mulai Render ({queuedCampaignJobs.length})</span>
              </button>
            ) : null}
            {failedCampaignJobs.length > 0 && (
              <button
                type="button"
                role="menuitem"
                disabled={queueBusy}
                onClick={() => {
                  closeQueueMenu();
                  void execQueueAction(() => clipcutApi.retryQueue());
                }}
                className="w-full px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-left text-xs font-bold text-rose-600 dark:text-rose-400 flex items-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Ulangi Gagal ({failedCampaignJobs.length})</span>
              </button>
            )}
            {completedCampaignJobs.length > 0 && (
              <button
                type="button"
                role="menuitem"
                disabled={queueBusy}
                onClick={() => {
                  closeQueueMenu();
                  void execQueueAction(() => clipcutApi.clearQueue());
                }}
                className="w-full px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-left text-xs font-bold text-slate-700 dark:text-zinc-200 flex items-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5 text-slate-400" />
                <span>Bersihkan Riwayat Antrean</span>
              </button>
            )}
            {videos.length > 1 && (
              <button
                type="button"
                role="menuitem"
                data-testid="clipcut-toggle-reorder-btn"
                onClick={() => {
                  closeQueueMenu();
                  setReorderMode((prev) => !prev);
                }}
                className="w-full px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-left text-xs font-bold text-slate-700 dark:text-zinc-200 flex items-center gap-2 cursor-pointer"
              >
                <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                <span>{reorderMode ? 'Selesai Urutkan Video' : 'Urutkan Daftar Video'}</span>
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              disabled={busyMode !== null || videos.length === 0}
              onClick={() => {
                closeQueueMenu();
                void enqueue('auto_draft');
              }}
              className="w-full px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-left text-xs font-bold text-slate-700 dark:text-zinc-200 flex items-center gap-2 cursor-pointer disabled:opacity-40"
            >
              <Wand2 className="w-3.5 h-3.5 text-slate-400" />
              <span>Susun Draft Timeline Semua</span>
            </button>
            <button
              type="button"
              role="menuitem"
              data-testid="clipcut-menu-backup-zip-btn"
              disabled={downloadingBackupZip || videos.length === 0}
              onClick={() => {
                closeQueueMenu();
                void handleDownloadBackupZip();
              }}
              className="w-full px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-left text-xs font-bold text-blue-700 dark:text-sky-300 flex items-center gap-2 cursor-pointer disabled:opacity-40"
            >
              <HardDriveDownload className="w-3.5 h-3.5 shrink-0" />
              <span>Backup Proyek Lengkap (ZIP)</span>
            </button>
          </div>,
          document.body
        )}

      {/* Portal: Viewport-Aware Per-Row Action Menu (never clipped inside list rows) */}
      {openRowMenuState &&
        typeof document !== 'undefined' &&
        (() => {
          const v = openRowMenuState.video;
          const job = jobByVideoId.get(v.id);
          const isQueued = job?.status === 'queued';
          const versions = Array.isArray(v.output_versions) ? v.output_versions : [];
          const activeVersionNum =
            v.active_version ?? (versions.length > 0 ? versions[versions.length - 1].version : null);
          return createPortal(
            <div
              ref={rowMenuPanelRef}
              role="menu"
              data-video-row-menu="true"
              data-testid={`clipcut-row-floating-menu-${v.id}`}
              aria-label={`Opsi video ${v.title}`}
              style={{
                top: rowMenuCoords
                  ? `${rowMenuCoords.top}px`
                  : `${Math.max(12, openRowMenuState.rect.bottom + 6)}px`,
                left: rowMenuCoords
                  ? `${rowMenuCoords.left}px`
                  : `${Math.max(12, openRowMenuState.rect.right - 224)}px`,
                maxHeight: rowMenuCoords ? `${rowMenuCoords.maxHeight}px` : '70dvh',
                visibility: rowMenuCoords ? 'visible' : 'hidden',
              }}
              onClick={(e) => e.stopPropagation()}
              className="fixed z-[1260] w-56 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#141A29] shadow-2xl py-1.5"
            >
              {v.has_output && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid={`clipcut-download-btn-${v.id}`}
                  disabled={downloadingMap[v.id] !== undefined}
                  onClick={() => {
                    closeRowMenu();
                    void handleDownloadVideoMp4(v);
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50/80 dark:hover:bg-emerald-950/35 flex items-center gap-2 cursor-pointer disabled:opacity-45"
                >
                  {downloadingMap[v.id] !== undefined ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Download className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>Unduh MP4</span>
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                data-testid={`clipcut-quick-copy-caption-btn-${v.id}`}
                onClick={() => {
                  closeRowMenu();
                  void handleQuickCopyCaption(v);
                }}
                className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Salin Caption Cepat</span>
              </button>

              {v.has_output && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid={`clipcut-render-hd-${v.id}`}
                  disabled={busyMode !== null}
                  onClick={() => {
                    closeRowMenu();
                    void enqueue(
                      v.has_rencana ? 'render_only' : 'full_auto',
                      [v.id],
                      true,
                      'standar_1080p'
                    );
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer"
                >
                  <Film className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  <span>Render HD 1080p</span>
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                data-testid={`clipcut-copy-caption-btn-${v.id}`}
                onClick={() => {
                  closeRowMenu();
                  setInfoUploadVideo(v);
                }}
                className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>Info Upload &amp; Caption</span>
              </button>

              {versions.length > 1 && (
                <div className="px-3 py-1.5 border-t border-slate-100 dark:border-zinc-800 mt-1">
                  <div className="text-[10px] font-bold text-slate-400 dark:text-zinc-500 uppercase tracking-wide mb-1">
                    Pilih Versi Output
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {versions.map((ver) => {
                      const isActiveVer = Number(ver.version) === Number(activeVersionNum);
                      return (
                        <button
                          key={ver.version}
                          type="button"
                          disabled={switchingVersionId === v.id}
                          onClick={() => {
                            closeRowMenu();
                            void handleSwitchVersion(v, ver.version);
                          }}
                          className={`h-6 px-2 rounded text-[11px] font-bold cursor-pointer tabular-nums ${
                            isActiveVer
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                          }`}
                        >
                          V{ver.version}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {isQueued && job && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={queueBusy}
                  onClick={() => {
                    closeRowMenu();
                    void execQueueAction(() => clipcutApi.deleteQueueJob(job.id));
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 flex items-center gap-2 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5 shrink-0" />
                  <span>Batalkan Antrean</span>
                </button>
              )}

              <div className="border-t border-slate-100 dark:border-zinc-800 mt-1 pt-1">
                <button
                  type="button"
                  role="menuitem"
                  data-testid={`clipcut-video-delete-btn-${v.id}`}
                  onClick={() => {
                    closeRowMenu();
                    setPendingDeleteVideo(v);
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Hapus Video</span>
                </button>
              </div>
            </div>,
            document.body
          );
        })()}
    </div>
  );
};
