/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Download,
  Edit3,
  FileText,
  Film,
  FolderPlus,
  Loader2,
  Play,
  Video,
  X,
} from 'lucide-react';
import type { HistorySession } from '../../types';
import type { CreatorHistorySession } from '../../types/creator';
import type {
  CampaignDetailResponse,
  ClipcutSourceOrigin,
  LedgerEntry,
  RelatedOldClipItem,
  VideoUnitSummary,
} from '../../types/clipcut';
import { clipcutApi } from '../../services/clipcutApi';
import { isLocalClipcutMode } from '../../services/clipcutLocalMode';
import { apiUrl } from '../../utils/api';
import { downloadValidatedMedia } from '../../utils/mediaDownload';
import { buildDownloadVideoStem, buildProjectZipFilename } from '../../../shared/scriptNaming';
import { GLOBAL_THEME_SURFACES } from '../../utils/globalDesignTokens';

export interface ProjectDetailDrawerProps {
  open: boolean;
  onClose: () => void;
  productTitle: string;
  campaignId: string;
  sourceOrigin: ClipcutSourceOrigin;
  affiliateSession?: HistorySession | null;
  creatorSession?: CreatorHistorySession | null;
  onOpenStudio?: (
    campaignId: string,
    videoId: string | null,
    step: 'results' | 'editor',
    sourceOrigin?: string | null
  ) => void;
  onLoadAffiliate?: (sess: HistorySession) => void;
  onLoadCreator?: (sess: CreatorHistorySession) => void;
  onPlayVideo?: (payload: {
    campaignId: string;
    campaignTitle: string;
    sourceOrigin: ClipcutSourceOrigin;
    video: VideoUnitSummary;
  }) => void;
  notify: (text: string, type?: 'success' | 'error' | 'info') => void;
  onMutated?: () => void;
}

type DetailTab = 'videos' | 'footage' | 'scripts';
type FootageFilter = 'all' | 'demo' | 'detail' | 'umum';

function fmtDuration(sec?: number | null): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return '—';
  return `${sec.toFixed(1)} dtk`;
}

function fmtSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${mb.toFixed(1)} MB`;
}

export const ProjectDetailDrawer: React.FC<ProjectDetailDrawerProps> = ({
  open,
  onClose,
  productTitle,
  campaignId,
  sourceOrigin,
  affiliateSession,
  creatorSession,
  onOpenStudio,
  onLoadAffiliate,
  onLoadCreator,
  onPlayVideo,
  notify,
  onMutated,
}) => {
  const [detail, setDetail] = useState<CampaignDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<DetailTab>('videos');
  const [footageFilter, setFootageFilter] = useState<FootageFilter>('all');
  const [expandedScriptIdx, setExpandedScriptIdx] = useState<number | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  // Selection for partial ZIP downloads
  const [selectedVideoIds, setSelectedVideoIds] = useState<Set<string>>(() => new Set());
  const [downloadingSingleId, setDownloadingSingleId] = useState<string | null>(null);
  const [downloadingZipMode, setDownloadingZipMode] = useState<'all' | 'selected' | null>(null);

  // Optional old clips import drawer inside Footage tab
  const [oldClipsOpen, setOldClipsOpen] = useState(false);
  const [oldClips, setOldClips] = useState<RelatedOldClipItem[]>([]);
  const [loadingOldClips, setLoadingOldClips] = useState(false);
  const [selectedOldClipIds, setSelectedOldClipIds] = useState<Set<string>>(() => new Set());
  const [importingOldClips, setImportingOldClips] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    try {
      const data = await clipcutApi.getCampaignDetail(campaignId);
      setDetail(data);
    } catch (err: any) {
      notify(err?.message || 'Gagal memuat detail proyek.', 'error');
    } finally {
      setLoading(false);
    }
  }, [campaignId, notify]);

  useEffect(() => {
    if (!open) return;
    setSelectedVideoIds(new Set());
    setExpandedScriptIdx(null);
    setOldClipsOpen(false);
    void loadDetail();
  }, [open, loadDetail]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const videos = useMemo(() => detail?.videos || [], [detail]);
  const ledger = useMemo(() => detail?.ledger || [], [detail]);
  const readyVideos = useMemo(() => videos.filter((v) => v.has_output), [videos]);

  const footageEntries = useMemo(
    () =>
      ledger.filter(
        (e) => e.bucket === 'demo' || e.bucket === 'detail' || e.bucket === 'umum'
      ),
    [ledger]
  );

  const filteredFootage = useMemo(() => {
    if (footageFilter === 'all') return footageEntries;
    return footageEntries.filter((e) => e.bucket === footageFilter);
  }, [footageEntries, footageFilter]);

  const voCount = useMemo(
    () => ledger.filter((e) => e.bucket === 'vo').length,
    [ledger]
  );

  const quotaSummaryText = useMemo(() => {
    const camp = detail?.campaign;
    if (!camp) return '';
    const scriptCount = Math.max(videos.length, affiliateSession?.scripts.length || 0);
    const mode = camp.footage_mode || 'multi_demo_detail';
    if (mode === 'single_per_video') {
      const totalClips = footageEntries.length;
      return `${totalClips}/${Math.max(1, scriptCount)} klip utama`;
    }
    const demoCount = footageEntries.filter((e) => e.bucket === 'demo').length;
    const detailCount = footageEntries.filter((e) => e.bucket === 'detail').length;
    return `${demoCount}/${Math.max(1, scriptCount)} demo · ${detailCount}/${Math.max(1, scriptCount)} detail`;
  }, [detail, videos.length, affiliateSession, footageEntries]);

  const toggleVideoSelected = (videoId: string) => {
    setSelectedVideoIds((prev) => {
      const next = new Set(prev);
      if (next.has(videoId)) next.delete(videoId);
      else next.add(videoId);
      return next;
    });
  };

  const toggleSelectAllReady = () => {
    if (readyVideos.length === 0) return;
    if (selectedVideoIds.size === readyVideos.length) {
      setSelectedVideoIds(new Set());
    } else {
      setSelectedVideoIds(new Set(readyVideos.map((v) => v.id)));
    }
  };

  const handleDownloadSingle = async (v: VideoUnitSummary) => {
    if (!v.has_output || downloadingSingleId || !detail) return;
    setDownloadingSingleId(v.id);
    try {
      const camp = detail.campaign;
      const activeVer = v.active_version ?? undefined;
      const stem = buildDownloadVideoStem({
        projectName: camp.nama_produk || camp.title || camp.id,
        order: v.order || 1,
        rawTitle: activeVer ? `${v.title}_v${activeVer}` : v.title,
        batchDate: camp.created_at || v.rendered_at,
        fallbackId: v.id,
      });
      await downloadValidatedMedia({
        url: clipcutApi.videoStreamUrl(v.proyek_key, 'final', {
          download: true,
          filename: `${stem}.mp4`,
          version: activeVer,
          bust: v.rendered_at || Date.now(),
        }),
        filename: `${stem}.mp4`,
        expectedKind: 'mp4',
      });
      notify(`Video "${stem}.mp4" berhasil diunduh.`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Gagal mengunduh video MP4.', 'error');
    } finally {
      setDownloadingSingleId(null);
    }
  };

  const handleDownloadAllZip = async () => {
    if (!detail || readyVideos.length === 0 || downloadingZipMode) return;
    setDownloadingZipMode('all');
    try {
      const camp = detail.campaign;
      const fallbackName = buildProjectZipFilename(camp.nama_produk || camp.title || camp.id, camp.id, {
        batchDate: camp.created_at,
      });
      const { url, filename } = await clipcutApi.prepareAllZipDownload(camp.id, fallbackName);
      const res = await downloadValidatedMedia({
        url,
        filename,
        expectedKind: 'zip',
      });
      notify(`Arsip "${res.filename}" berhasil diunduh.`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Gagal mengunduh semua video (ZIP).', 'error');
    } finally {
      setDownloadingZipMode(null);
    }
  };

  const handleDownloadSelectedZip = async () => {
    if (!detail || selectedVideoIds.size === 0 || downloadingZipMode) return;
    setDownloadingZipMode('selected');
    try {
      const ids = Array.from(selectedVideoIds);
      const { url, filename } = await clipcutApi.prepareSelectedZipDownload(detail.campaign.id, ids);
      const res = await downloadValidatedMedia({
        url,
        filename,
        expectedKind: 'zip',
      });
      notify(`${ids.length} video terpilih berhasil diunduh (${res.filename}).`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Gagal mengunduh video terpilih.', 'error');
    } finally {
      setDownloadingZipMode(null);
    }
  };

  const handleToggleOldClips = async () => {
    if (oldClipsOpen) {
      setOldClipsOpen(false);
      return;
    }
    setOldClipsOpen(true);
    setLoadingOldClips(true);
    try {
      const res = await clipcutApi.listRelatedOldClips(campaignId);
      setOldClips(Array.isArray(res.clips) ? res.clips : []);
    } catch (err: any) {
      notify(err?.message || 'Gagal memuat klip batch lama.', 'error');
    } finally {
      setLoadingOldClips(false);
    }
  };

  const handleImportOldClips = async () => {
    if (selectedOldClipIds.size === 0 || importingOldClips) return;
    setImportingOldClips(true);
    try {
      const chosen = oldClips.filter((c) => selectedOldClipIds.has(`${c.source_campaign_id}:${c.entry_id}`));
      const res = await clipcutApi.importOldClipsToCampaign(
        campaignId,
        chosen.map((c) => ({
          source_campaign_id: c.source_campaign_id,
          entry_id: c.entry_id,
          target_bucket: c.bucket,
        }))
      );
      notify(`${res.imported_count ?? chosen.length} klip lama ditambahkan ke proyek.`, 'success');
      setSelectedOldClipIds(new Set());
      setOldClipsOpen(false);
      await loadDetail();
      onMutated?.();
    } catch (err: any) {
      notify(err?.message || 'Gagal mengimpor klip lama.', 'error');
    } finally {
      setImportingOldClips(false);
    }
  };

  const handleCopyScript = async (text: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      window.setTimeout(() => setCopiedIdx((cur) => (cur === idx ? null : cur)), 1800);
      notify('Teks skrip disalin.', 'success');
    } catch {
      notify('Gagal menyalin skrip.', 'error');
    }
  };

  const getEntryThumbUrl = (entry: LedgerEntry & { thumb_url?: string }): string | null => {
    if (entry.thumb_url) return entry.thumb_url;
    if (isLocalClipcutMode()) return null;
    return apiUrl(
      `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/bank/${encodeURIComponent(entry.id)}/thumb`
    );
  };

  if (!open || typeof document === 'undefined') return null;

  const isCreator = sourceOrigin === 'gagaswara_creator';
  const campTitle = detail?.campaign?.title || 'Detail Proyek';
  const scriptItems = affiliateSession?.scripts || [];
  const scriptCount = Math.max(scriptItems.length, videos.length);

  return createPortal(
    <div
      data-testid="project-detail-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Detail proyek ${campTitle}`}
      className="fixed inset-0 z-[1200] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        data-testid="project-detail-drawer"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl h-[90dvh] sm:h-auto sm:max-h-[86dvh] bg-white dark:bg-[#121725] border border-slate-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Mobile grab handle */}
        <div className="flex sm:hidden justify-center pt-2.5 pb-1 shrink-0">
          <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>

        {/* Clean Breadcrumb & Header */}
        <div className="px-4 py-3 border-b border-slate-200/85 dark:border-zinc-800 shrink-0 space-y-2">
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-zinc-400 truncate">
                <span className="truncate">{productTitle || 'Produk'}</span>
                <ChevronRight className="w-3 h-3 shrink-0 text-slate-400" />
                <span className="truncate text-slate-700 dark:text-zinc-200">{campTitle}</span>
              </div>
              <h3 className="text-sm sm:text-base font-extrabold text-[#0F1E45] dark:text-white tracking-tight truncate mt-0.5">
                {campTitle}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums mt-0.5">
                {scriptCount} Skrip · {footageEntries.length} Footage · {readyVideos.length}/{videos.length} Video Siap
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {readyVideos.length > 0 && (
                <button
                  type="button"
                  data-testid="project-detail-download-all-btn"
                  disabled={downloadingZipMode !== null}
                  onClick={() => void handleDownloadAllZip()}
                  className="min-h-[36px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {downloadingZipMode === 'all' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">Unduh Semua ZIP</span>
                  <span className="sm:hidden">ZIP</span>
                </button>
              )}
              <button
                type="button"
                data-testid="project-detail-close-btn"
                aria-label="Tutup detail proyek"
                onClick={onClose}
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-600 dark:text-zinc-300 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 3 Clean Hierarchy Tabs: Video Hasil · Footage · Skrip */}
          <div
            role="tablist"
            aria-label="Isi proyek"
            className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800"
          >
            {(
              [
                { id: 'videos', label: `Video Hasil (${videos.length})` },
                { id: 'footage', label: `Footage (${footageEntries.length})` },
                { id: 'scripts', label: `Skrip (${scriptCount})` },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`project-detail-tab-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={`h-8 px-2 rounded-lg text-[11px] sm:text-xs font-bold transition-colors cursor-pointer truncate tabular-nums ${
                    active
                      ? isCreator
                        ? 'bg-violet-600 text-white shadow-xs'
                        : 'bg-[#1677FF] text-white shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Tab Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3 space-y-2.5">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
              <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
              <span>Memuat detail proyek...</span>
            </div>
          ) : !detail ? (
            <div className="py-12 text-center text-xs text-slate-500">Data proyek tidak tersedia.</div>
          ) : activeTab === 'videos' ? (
            <>
              {readyVideos.length > 0 && (
                <div className="flex items-center justify-between gap-2 pb-1">
                  <button
                    type="button"
                    data-testid="project-detail-select-all-btn"
                    onClick={toggleSelectAllReady}
                    className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      {selectedVideoIds.size === readyVideos.length
                        ? 'Batal Pilih Semua'
                        : `Pilih Semua Siap (${readyVideos.length})`}
                    </span>
                  </button>
                  {onOpenStudio && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenStudio(campaignId, null, 'results', sourceOrigin);
                      }}
                      className="text-xs font-bold text-[#1677FF] dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Buka di Studio</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {videos.length === 0 ? (
                <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 dark:border-zinc-800 rounded-2xl">
                  <p className="text-xs font-semibold text-slate-500">Belum ada unit video di proyek ini.</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {videos.map((v) => {
                    const isChecked = selectedVideoIds.has(v.id);
                    const thumbUrl =
                      v.status !== 'menunggu_bahan'
                        ? clipcutApi.videoCoverThumbUrl(
                            v.proyek_key,
                            `${v.active_version || ''}_${v.rendered_at || v.updated_at}`
                          )
                        : null;
                    const durText = fmtDuration(v.vo_durasi ?? v.footage_durasi_total);
                    return (
                      <div
                        key={v.id}
                        data-testid={`project-detail-video-${v.id}`}
                        className={`p-2.5 rounded-xl border flex items-center gap-2.5 transition-colors ${
                          isChecked
                            ? 'border-blue-400 dark:border-sky-600 bg-blue-50/40 dark:bg-sky-950/25'
                            : 'border-slate-200/85 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-900/50'
                        }`}
                      >
                        {v.has_output && (
                          <input
                            type="checkbox"
                            aria-label={`Pilih ${v.title}`}
                            data-testid={`project-detail-video-checkbox-${v.id}`}
                            checked={isChecked}
                            onChange={() => toggleVideoSelected(v.id)}
                            className="w-4 h-4 rounded border-slate-300 text-[#1677FF] focus:ring-[#1677FF] cursor-pointer shrink-0"
                          />
                        )}

                        <button
                          type="button"
                          disabled={v.status === 'menunggu_bahan' || !onPlayVideo}
                          onClick={() =>
                            onPlayVideo?.({
                              campaignId,
                              campaignTitle: campTitle,
                              sourceOrigin,
                              video: v,
                            })
                          }
                          aria-label={`Putar ${v.title}`}
                          className="relative w-10 aspect-[9/16] rounded-lg overflow-hidden bg-slate-900 border border-slate-300/60 dark:border-zinc-700 shrink-0 flex items-center justify-center cursor-pointer disabled:cursor-default"
                        >
                          {thumbUrl ? (
                            <img src={thumbUrl} alt={v.title} loading="lazy" className="w-full h-full object-cover" />
                          ) : (
                            <Film className="w-3.5 h-3.5 text-slate-500" />
                          )}
                          {v.has_output && (
                            <span className="absolute inset-0 bg-black/30 flex items-center justify-center text-white">
                              <Play className="w-3.5 h-3.5 fill-current" />
                            </span>
                          )}
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-extrabold text-[#0F1E45] dark:text-white truncate">
                            {v.title}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums mt-0.5 flex items-center gap-1.5">
                            <span
                              className={
                                v.has_output
                                  ? 'font-bold text-emerald-600 dark:text-emerald-400'
                                  : 'font-semibold'
                              }
                            >
                              {v.has_output
                                ? 'Siap Unduh'
                                : v.has_rencana
                                  ? 'Draft Timeline'
                                  : 'Menunggu Bahan'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{durText}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {v.has_output && (
                            <button
                              type="button"
                              data-testid={`project-detail-download-mp4-${v.id}`}
                              disabled={Boolean(downloadingSingleId)}
                              onClick={() => void handleDownloadSingle(v)}
                              className="h-9 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              {downloadingSingleId === v.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                              <span className="hidden sm:inline">MP4</span>
                            </button>
                          )}
                          {onOpenStudio && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenStudio(campaignId, v.id, 'editor', sourceOrigin);
                              }}
                              className={`h-9 px-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Edit</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : activeTab === 'footage' ? (
            <div className="space-y-3">
              {/* Clean Quota Bar + Studio Link */}
              <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/75 dark:bg-zinc-900/50 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#0F1E45] dark:text-white tabular-nums">
                  Stok Footage: <span className="text-[#1677FF] dark:text-sky-400">{quotaSummaryText}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleToggleOldClips()}
                    className={`h-8 px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>Impor Batch Lama</span>
                  </button>
                  {onOpenStudio && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenStudio(campaignId, null, 'results', sourceOrigin);
                      }}
                      className="h-8 px-2.5 rounded-lg bg-[#1677FF] hover:bg-[#1262D6] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Video className="w-3.5 h-3.5" />
                      <span>Tambah di Studio</span>
                    </button>
                  )}
                </div>
              </div>

              {oldClipsOpen && (
                <div className="p-3 rounded-xl border border-blue-200 dark:border-sky-800/70 bg-blue-50/50 dark:bg-sky-950/25 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0F1E45] dark:text-white">
                      Klip dari Batch Sebelumnya
                    </span>
                    {selectedOldClipIds.size > 0 && (
                      <button
                        type="button"
                        disabled={importingOldClips}
                        onClick={() => void handleImportOldClips()}
                        className="h-7 px-2.5 rounded-lg bg-[#1677FF] hover:bg-[#1262D6] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {importingOldClips && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>Impor ({selectedOldClipIds.size})</span>
                      </button>
                    )}
                  </div>
                  {loadingOldClips ? (
                    <div className="py-4 text-center text-xs text-slate-500">Memuat klip...</div>
                  ) : oldClips.length === 0 ? (
                    <div className="py-3 text-center text-xs text-slate-500">
                      Belum ada klip lama dari produk ini.
                    </div>
                  ) : (
                    <div className="max-h-48 overflow-y-auto space-y-1.5">
                      {oldClips.map((c) => {
                        const k = `${c.source_campaign_id}:${c.entry_id}`;
                        const checked = selectedOldClipIds.has(k);
                        return (
                          <label
                            key={k}
                            className="p-2 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center gap-2 cursor-pointer text-xs"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={Boolean(c.already_in_campaign)}
                              onChange={() =>
                                setSelectedOldClipIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(k)) next.delete(k);
                                  else next.add(k);
                                  return next;
                                })
                              }
                            />
                            <span className="truncate flex-1 font-semibold text-slate-700 dark:text-zinc-200">
                              {c.filename}
                            </span>
                            <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                              {c.bucket} · {fmtDuration(c.durasi)}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Bucket Filter */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    { id: 'all', label: `Semua (${footageEntries.length})` },
                    { id: 'demo', label: `Demo (${footageEntries.filter((e) => e.bucket === 'demo').length})` },
                    { id: 'detail', label: `Detail (${footageEntries.filter((e) => e.bucket === 'detail').length})` },
                    { id: 'umum', label: `Umum (${footageEntries.filter((e) => e.bucket === 'umum').length})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFootageFilter(f.id)}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                      footageFilter === f.id
                        ? 'bg-blue-50 dark:bg-sky-950/50 border-blue-300 dark:border-sky-700 text-[#1677FF] dark:text-sky-300'
                        : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {filteredFootage.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-zinc-800 rounded-2xl">
                  Belum ada footage pada kategori ini.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {filteredFootage.map((entry) => {
                    const thumb = getEntryThumbUrl(entry as LedgerEntry & { thumb_url?: string });
                    return (
                      <div
                        key={entry.id}
                        className="p-2 rounded-xl border border-slate-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 flex items-center gap-2.5"
                      >
                        <div className="w-9 h-12 rounded-lg overflow-hidden bg-slate-900 shrink-0 flex items-center justify-center">
                          {thumb ? (
                            <img src={thumb} alt={entry.filename} loading="lazy" className="w-full h-full object-cover" />
                          ) : (
                            <Film className="w-3.5 h-3.5 text-slate-500" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-[#0F1E45] dark:text-white truncate">
                            {entry.filename}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums mt-0.5">
                            {entry.bucket.toUpperCase()} · {fmtDuration(entry.durasi)}
                            {fmtSize(entry.size_bytes) ? ` · ${fmtSize(entry.size_bytes)}` : ''}
                            {' · '}
                            {entry.status === 'consumed' || entry.status === 'reserved' || entry.assigned_video_id
                              ? 'Terpakai'
                              : 'Siap Pakai'}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            /* Scripts Tab (Level 3: Scripts & VO status) */
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 pb-1">
                <span className="text-xs font-bold text-slate-600 dark:text-zinc-300 tabular-nums">
                  {scriptCount} Skrip · {voCount} VO Siap
                </span>
                {((affiliateSession && onLoadAffiliate) || (creatorSession && onLoadCreator)) && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      if (affiliateSession && onLoadAffiliate) onLoadAffiliate(affiliateSession);
                      else if (creatorSession && onLoadCreator) onLoadCreator(creatorSession);
                    }}
                    className="text-xs font-bold text-[#1677FF] dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Buka di Pembuat Skrip</span>
                  </button>
                )}
              </div>

              {scriptItems.length > 0 ? (
                scriptItems.map((sc, idx) => {
                  const expanded = expandedScriptIdx === idx;
                  const matchingVid = videos[idx];
                  const bodyText =
                    sc.voiceoverOnly ||
                    sc.segments?.map((s) => s.spokenDialogue).filter(Boolean).join('\n\n') ||
                    '';
                  return (
                    <div
                      key={sc.id || idx}
                      className="rounded-xl border border-slate-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedScriptIdx(expanded ? null : idx)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="text-xs font-extrabold text-[#0F1E45] dark:text-white truncate">
                            {idx + 1}. {sc.title}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                            {sc.angle || 'Skrip Video'}
                            {matchingVid?.vo_file ? ' · VO Siap' : ''}
                            {matchingVid?.has_output ? ' · Video Selesai' : ''}
                          </div>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          {bodyText && (
                            <button
                              type="button"
                              aria-label="Salin skrip"
                              onClick={() => void handleCopyScript(bodyText, idx)}
                              className="h-8 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-600 dark:text-zinc-300 inline-flex items-center gap-1 cursor-pointer"
                            >
                              {copiedIdx === idx ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={expanded ? 'Tutup isi skrip' : 'Lihat isi skrip'}
                            onClick={() => setExpandedScriptIdx(expanded ? null : idx)}
                            className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 flex items-center justify-center cursor-pointer"
                          >
                            {expanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                      {expanded && bodyText && (
                        <p className="text-xs text-slate-600 dark:text-zinc-300 whitespace-pre-wrap leading-relaxed pt-2 border-t border-slate-100 dark:border-zinc-800">
                          {bodyText}
                        </p>
                      )}
                    </div>
                  );
                })
              ) : (
                videos.map((v, idx) => (
                  <div
                    key={v.id}
                    className="rounded-xl border border-slate-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-extrabold text-[#0F1E45] dark:text-white truncate">
                        {idx + 1}. {v.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                        {v.vo_file ? `VO Siap (${fmtDuration(v.vo_durasi)})` : 'Belum ada VO'}
                        {v.has_srt ? ' · Subtitle SRT' : ''}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Sticky Partial Selection Download Bar */}
        {activeTab === 'videos' && selectedVideoIds.size > 0 && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#141A29] shrink-0 flex items-center justify-between gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <span className="text-xs font-bold text-[#0F1E45] dark:text-white tabular-nums">
              {selectedVideoIds.size} video terpilih
            </span>
            <button
              type="button"
              data-testid="project-detail-download-selected-btn"
              disabled={downloadingZipMode !== null}
              onClick={() => void handleDownloadSelectedZip()}
              className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {downloadingZipMode === 'selected' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>Unduh Terpilih ({selectedVideoIds.size})</span>
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
