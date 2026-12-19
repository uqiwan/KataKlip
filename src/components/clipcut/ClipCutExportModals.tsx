/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Captions,
  Check,
  Copy,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Mic,
  Package,
  ScanSearch,
  Scissors,
  X,
} from 'lucide-react';
import { clipcutApi } from '../../services/clipcutApi';
import type {
  ExportPackageMetadata,
  PlatformTarget,
  VideoUnitSummary,
} from '../../types/clipcut';
import { buildDownloadVideoStem } from '../../../shared/scriptNaming';
import {
  buatMarkdownUploadItem,
  buatPaketCaptionUpload,
  type MinimalRencanaForExport,
} from '../../../shared/clipcutExportMeta';
import { useRegisterProcessOverlay } from '../../contexts/ProcessOverlayContext';
import { GLOBAL_THEME_SURFACES } from '../../utils/globalDesignTokens';
import { downloadValidatedMedia } from '../../utils/mediaDownload';
import { fmtDurasi } from './ClipCutUiPrimitives';

const PLATFORMS: Array<{ id: PlatformTarget; label: string }> = [
  { id: 'universal', label: 'Universal' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'shopee', label: 'Shopee' },
  { id: 'reels', label: 'Reels' },
  { id: 'shorts', label: 'Shorts' },
];

export const InfoUploadModal: React.FC<{
  open: boolean;
  campaignId: string;
  campaignName?: string;
  campaignProductName?: string | null;
  campaignPreset?: string | null;
  campaignHookDefault?: string | null;
  campaignCtaDefault?: string | null;
  campaignPromoBadge?: string | null;
  video: VideoUnitSummary | null;
  onClose: () => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  modeAccent?: 'affiliate' | 'creator';
}> = ({
  open,
  campaignId,
  campaignName,
  campaignProductName,
  campaignPreset,
  campaignHookDefault,
  campaignCtaDefault,
  campaignPromoBadge,
  video,
  onClose,
  notify,
  modeAccent = 'affiliate',
}) => {
  const [platform, setPlatform] = useState<PlatformTarget>('universal');
  const [rencana, setRencana] = useState<MinimalRencanaForExport | null>(null);
  const [loadingRencana, setLoadingRencana] = useState(false);
  const [pkg, setPkg] = useState<ExportPackageMetadata | null>(null);
  const [loadingPkg, setLoadingPkg] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [downloadPct, setDownloadPct] = useState(0);

  const isCreator = modeAccent === 'creator';
  const accentPrimaryBtnClass = isCreator
    ? 'bg-violet-600 hover:bg-violet-700 text-white'
    : 'bg-blue-600 hover:bg-blue-700 text-white';

  const loadPackageMeta = useCallback(
    async (target: PlatformTarget, targetVideo: VideoUnitSummary) => {
      if (!targetVideo.has_output && !targetVideo.has_rencana) {
        setPkg(null);
        return;
      }
      setLoadingPkg(true);
      try {
        const res = await clipcutApi.exportPackage(campaignId, targetVideo.id, target);
        setPkg(res);
      } catch {
        setPkg(null);
      } finally {
        setLoadingPkg(false);
      }
    },
    [campaignId]
  );

  useEffect(() => {
    if (!open || !video) return;
    setPlatform('universal');
    setCopiedKey(null);
    setPkg(null);

    const fallbackRencana: MinimalRencanaForExport = {
      proyek: video.proyek_key,
      judul_skrip: video.title,
      durasi_audio: video.vo_durasi,
      produk: {
        nama_produk: campaignProductName || campaignName || campaignId,
        preset: campaignPreset || 'umum',
        hook_text: video.hook_text_override || campaignHookDefault || null,
        cta_text: campaignCtaDefault || null,
        angle: video.strategi_hook || null,
      },
      pengaturan: {
        platform_target: 'universal',
        promo_badge_text: campaignPromoBadge || '',
      },
    };
    setRencana(fallbackRencana);

    if (video.has_rencana) {
      setLoadingRencana(true);
      clipcutApi
        .getRencana(video.proyek_key)
        .then((res) => {
          if (res?.rencana) setRencana(res.rencana);
        })
        .catch(() => {})
        .finally(() => setLoadingRencana(false));
    } else {
      setLoadingRencana(false);
    }

    if (video.has_output) {
      void loadPackageMeta('universal', video);
    }
  }, [
    open,
    video?.id,
    campaignId,
    campaignName,
    campaignProductName,
    campaignPreset,
    campaignHookDefault,
    campaignCtaDefault,
    campaignPromoBadge,
    loadPackageMeta,
  ]);

  useRegisterProcessOverlay(
    `clipcut-info-upload-${campaignId}-${video?.id || 'none'}`,
    open && video && downloadingZip
      ? {
          mode: 'editor',
          stage: 'download_prepare',
          titleOverride: 'Mengemas Paket Upload (ZIP)',
          contextSummary: video.title,
          externalPercent: downloadPct,
          liveStepText: 'Memverifikasi & mengunduh arsip paket ZIP...',
          priority: 58,
          cancellable: false,
        }
      : null
  );

  if (!open || !video || !rencana || typeof document === 'undefined') return null;

  const paket = buatPaketCaptionUpload(rencana, platform);
  const hashtagLine = paket.hashtags.join(' ');
  const fullCaption = `${paket.caption_body}\n\n${hashtagLine}`.trim();
  const stem = buildDownloadVideoStem({
    projectName: campaignProductName || campaignName || campaignId,
    order: video.order || 1,
    rawTitle: video.title,
    fallbackId: video.id,
  });

  const handleCopy = async (key: string, value: string, label: string) => {
    const clean = String(value || '').trim();
    if (!clean) return;
    try {
      await navigator.clipboard.writeText(clean);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
      notify(`${label} disalin ke clipboard.`, 'success');
    } catch {
      notify('Gagal menyalin teks ke clipboard.', 'error');
    }
  };

  const handleDownloadZip = async () => {
    setDownloadingZip(true);
    setDownloadPct(0);
    try {
      if (!pkg) {
        const resPkg = await clipcutApi.exportPackage(campaignId, video.id, platform);
        setPkg(resPkg);
      }
      const res = await downloadValidatedMedia({
        url: clipcutApi.exportPackageDownloadUrl(campaignId, video.id, platform),
        filename: `${stem}_${platform}_Paket.zip`,
        expectedKind: 'zip',
        onProgress: (pct) => setDownloadPct(pct),
      });
      notify(`Paket "${res.filename}" berhasil diunduh.`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Gagal mengunduh paket ZIP.', 'error');
    } finally {
      setDownloadingZip(false);
      setDownloadPct(0);
    }
  };

  const copyItems: Array<{ key: string; label: string; value: string; badge?: string }> = [
    { key: 'title_hook', label: '1. Judul Utama Video', value: paket.title_hook },
    { key: 'title_short', label: '2. Alternatif Judul Singkat', value: paket.title_short },
    { key: 'hook_overlay', label: '3. Hook Cover / Teks Sampul', value: paket.hook_overlay },
    {
      key: 'caption_full',
      label: '4. Caption Siap Tempel (Dengan Hashtag)',
      value: fullCaption,
    },
    {
      key: 'caption_body',
      label: '5. Isi Caption Saja (Tanpa Hashtag)',
      value: paket.caption_body,
    },
    { key: 'hashtags', label: '6. Metatag & Hashtag', value: hashtagLine },
    { key: 'cta_text', label: '7. Teks CTA / Ajakan Aksi', value: paket.cta_text },
    ...paket.comment_starters.map((komentar, kIdx) => ({
      key: `komentar_${kIdx + 1}`,
      label: `Komentar Pancingan ${kIdx + 1}`,
      badge:
        kIdx === 0
          ? 'Pengalaman'
          : kIdx === 1
            ? 'Varian'
            : kIdx === 2
              ? 'Diskusi'
              : 'Pin Info',
      value: komentar,
    })),
  ];

  const coverUrl =
    pkg?.cover_file && video.has_output
      ? clipcutApi.exportPackageCoverUrl(campaignId, video.id, platform)
      : null;

  return createPortal(
    <div
      data-testid="clipcut-caption-copy-modal"
      role="dialog"
      aria-modal="true"
      aria-label={`Info Upload ${video.title}`}
      className="fixed inset-0 z-[135] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl bg-white dark:bg-[#141A29] border border-slate-200 dark:border-zinc-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88dvh]">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3 bg-slate-50 dark:bg-[#0F1524]">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-[#0F1E45] dark:text-white truncate">
                Info Upload — {video.title}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                Salin judul, caption, hashtag, komentar pancingan, atau unduh paket ZIP siap posting.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal info upload"
            className="p-2 rounded-lg hover:bg-slate-200/70 dark:hover:bg-zinc-800 text-slate-500 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-3 pb-2.5 border-b border-slate-100 dark:border-zinc-800/80 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex flex-wrap gap-1.5">
            {PLATFORMS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPlatform(p.id);
                  if (video.has_output) void loadPackageMeta(p.id, video);
                }}
                className={`h-8 px-3 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                  platform === p.id
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 hover:border-blue-400'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          {(loadingRencana || loadingPkg) && (
            <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" />
              Menyiapkan metadata...
            </span>
          )}
        </div>

        <div className="p-5 overflow-y-auto space-y-3">
          {/* Compact Technical Info Section */}
          {(() => {
            const clipCount =
              video.detail_files.length + video.demo_files.length + video.umum_files.length;
            const sliceLabel =
              video.segment_slice_total &&
              video.segment_slice_total > 1 &&
              video.segment_slice_index != null
                ? `Potongan ${video.segment_slice_index + 1}/${video.segment_slice_total}`
                : null;
            return (
              <div
                data-testid="clipcut-info-upload-technical"
                className={`${GLOBAL_THEME_SURFACES.neutralSubCard} px-3.5 py-2.5 flex items-center gap-3 flex-wrap text-[11px] text-slate-600 dark:text-zinc-300 tabular-nums`}
              >
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Mic className="w-3.5 h-3.5 text-slate-400" />
                  <span>VO: {video.vo_file ? fmtDurasi(video.vo_durasi) : 'Belum ada'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Film className="w-3.5 h-3.5 text-slate-400" />
                  <span>
                    Footage: {clipCount} klip ({fmtDurasi(video.footage_durasi_total)})
                  </span>
                </span>
                {video.slot_count > 0 && (
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <LayoutGrid className="w-3.5 h-3.5 text-slate-400" />
                    <span>{video.slot_count} adegan</span>
                  </span>
                )}
                {video.skrip_file?.toLowerCase().endsWith('.srt') && (
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                    <Captions className="w-3.5 h-3.5" />
                    <span>Subtitle .srt</span>
                  </span>
                )}
                {(video.demo_files.length > 0 || video.detail_files.length > 0) && (
                  <span className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-sky-400 whitespace-nowrap">
                    <ScanSearch className="w-3.5 h-3.5" />
                    <span>
                      {video.demo_files.length > 0 && video.detail_files.length > 0
                        ? 'Demo + Detail'
                        : '1-Shot'}
                    </span>
                  </span>
                )}
                {sliceLabel && (
                  <span className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-300 whitespace-nowrap">
                    <Scissors className="w-3.5 h-3.5" />
                    <span>{sliceLabel}</span>
                  </span>
                )}
              </div>
            );
          })()}

          {coverUrl && (
            <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={coverUrl}
                  alt="Cover video"
                  className="w-12 h-20 object-cover rounded-lg border border-slate-200 dark:border-zinc-700 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#0F1E45] dark:text-white flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                    <span>Cover Thumbnail Siap</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 truncate">
                    {pkg?.cover_file} · Sudah masuk dalam Paket ZIP
                  </div>
                </div>
              </div>
              <a
                href={coverUrl}
                download={pkg?.cover_file || `${stem}_cover.jpg`}
                className={`h-8 px-3 rounded-lg ${GLOBAL_THEME_SURFACES.secondaryBtn} text-[11px] font-bold inline-flex items-center gap-1 shrink-0`}
              >
                <Download className="w-3 h-3" />
                <span>Cover</span>
              </a>
            </div>
          )}

          {copyItems.map((item) => {
            const isCopied = copiedKey === item.key;
            return (
              <div
                key={item.key}
                className={`${GLOBAL_THEME_SURFACES.neutralSubCard} p-3 space-y-1.5`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[11px] font-bold text-[#0F1E45] dark:text-zinc-200 truncate">
                      {item.label}
                    </span>
                    {item.badge && (
                      <span className="text-[10px] font-semibold text-slate-500 dark:text-zinc-400 shrink-0">
                        · {item.badge}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    data-testid={`clipcut-copy-block-${item.key}`}
                    onClick={() => void handleCopy(item.key, item.value, item.label)}
                    className={`h-7 px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors ${
                      isCopied
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 hover:border-blue-400'
                    }`}
                  >
                    {isCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{isCopied ? 'Tersalin' : 'Salin'}</span>
                  </button>
                </div>
                <pre className="text-xs text-slate-700 dark:text-zinc-300 whitespace-pre-wrap break-words font-sans leading-relaxed select-text">
                  {item.value || '-'}
                </pre>
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-[#0F1524]">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                const md = buatMarkdownUploadItem({
                  rencana,
                  videoFilename: `${stem}.mp4`,
                  videoTitle: video.title,
                  orderNumber: video.order,
                  platformOverride: platform,
                });
                const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${stem}.md`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                notify(`File "${stem}.md" berhasil diunduh.`, 'success');
              }}
              className={`h-9 px-3 rounded-xl ${GLOBAL_THEME_SURFACES.secondaryBtn} text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Catatan .md</span>
            </button>

            {(video.has_output || video.has_rencana) && (
              <button
                type="button"
                disabled={downloadingZip}
                onClick={() => void handleDownloadZip()}
                className={`h-9 px-3.5 rounded-xl ${GLOBAL_THEME_SURFACES.secondaryBtn} text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap`}
              >
                {downloadingZip ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Package className="w-3.5 h-3.5 text-blue-500" />
                )}
                <span>
                  {downloadingZip
                    ? downloadPct > 0
                      ? `ZIP ${downloadPct}%`
                      : 'Menyiapkan...'
                    : 'Unduh Paket ZIP'}
                </span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className={`h-9 px-4 rounded-xl text-xs font-bold cursor-pointer ${accentPrimaryBtnClass}`}
          >
            Selesai
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
