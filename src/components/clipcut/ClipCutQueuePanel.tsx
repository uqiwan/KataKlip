/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Download,
  Edit3,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { clipcutApi } from '../../services/clipcutApi';
import type { QueueJob, QueueJobStatus, QueueState } from '../../types/clipcut';
import {
  buildDownloadVideoStem,
  extractScriptCodeInfo,
  formatConsistentScriptTitle,
} from '../../../shared/scriptNaming';
import { useRegisterProcessOverlay } from '../../contexts/ProcessOverlayContext';
import { GLOBAL_THEME_SURFACES } from '../../utils/globalDesignTokens';
import { downloadValidatedMedia } from '../../utils/mediaDownload';
import { SectionCard, SwitchField, fmtDurasi } from './ClipCutUiPrimitives';

interface ClipCutQueuePanelProps {
  queue: QueueState;
  activeCampaignTitle: string | null;
  onBackToCampaign?: () => void;
  onOpenVideoEditor: (campaignId: string, videoId: string) => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const JOB_STATUS_BADGE: Record<QueueJobStatus, string> = {
  queued: 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300',
  running: 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-sky-300',
  completed: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  failed: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
  skipped: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
};

export const ClipCutQueuePanel: React.FC<ClipCutQueuePanelProps> = ({
  queue,
  activeCampaignTitle,
  onBackToCampaign,
  onOpenVideoEditor,
  notify,
}) => {
  const [busy, setBusy] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadPct, setDownloadPct] = useState<number>(0);

  const activeDownloadJob = downloadingId
    ? queue.jobs.find((j) => j.id === downloadingId) || null
    : null;

  useRegisterProcessOverlay(
    'clipcut-queue-dl',
    downloadingId
      ? {
          mode: 'editor',
          stage: 'download_prepare',
          contextSummary: activeDownloadJob
            ? formatConsistentScriptTitle({
                order: extractScriptCodeInfo(activeDownloadJob.video_title, 1).order,
                rawTitle: activeDownloadJob.video_title,
              })
            : 'Video MP4',
          externalPercent: downloadPct,
          liveStepText: 'Memverifikasi & mengunduh file MP4 valid...',
          priority: 55,
          cancellable: false,
        }
      : null
  );

  const handleDownloadJobMp4 = async (job: QueueJob) => {
    setDownloadingId(job.id);
    setDownloadPct(0);
    try {
      const parsedOrder = extractScriptCodeInfo(job.video_title, 1).order;
      const stem = buildDownloadVideoStem({
        projectName: job.campaign_title || job.campaign_id,
        order: parsedOrder,
        rawTitle: job.video_title,
        fallbackId: job.video_id,
      });
      const res = await downloadValidatedMedia({
        url: clipcutApi.videoStreamUrl(job.proyek_key, 'final', {
          download: true,
          filename: `${stem}.mp4`,
        }),
        filename: `${stem}.mp4`,
        expectedKind: 'mp4',
        onProgress: (pct) => setDownloadPct(pct),
      });
      notify(`Video "${res.filename}" berhasil diunduh.`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Gagal mengunduh file MP4.', 'error');
    } finally {
      setDownloadingId(null);
      setDownloadPct(0);
    }
  };

  const execAction = async (fn: () => Promise<QueueState>, okMsg?: string) => {
    setBusy(true);
    try {
      await fn();
      if (okMsg) notify(okMsg, 'success');
    } catch (err: any) {
      notify(err.message || 'Aksi antrean gagal', 'error');
    } finally {
      setBusy(false);
    }
  };

  const queuedCount = queue.jobs.filter((j) => j.status === 'queued').length;
  const completedCount = queue.jobs.filter((j) => j.status === 'completed').length;
  const failedCount = queue.jobs.filter((j) => j.status === 'failed').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {onBackToCampaign && (
            <button
              type="button"
              onClick={onBackToCampaign}
              className="h-8 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {activeCampaignTitle ? `Kembali ke ${activeCampaignTitle}` : 'Kembali ke Daftar Video'}
            </button>
          )}
          <span className="text-xs font-bold text-slate-500 dark:text-zinc-400">
            Status: <span className="uppercase text-blue-600 dark:text-sky-400">{queue.status}</span>
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {queue.status === 'running' ? (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void execAction(
                  () => clipcutApi.pauseQueue(),
                  'Antrean dijeda setelah video aktif selesai.'
                )
              }
              className="h-8 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Pause className="w-3.5 h-3.5" />
              Jeda Antrean
            </button>
          ) : (
            <button
              type="button"
              disabled={busy || queuedCount === 0}
              onClick={() => void execAction(() => clipcutApi.startQueue(), 'Antrean dimulai.')}
              className="h-8 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              Mulai Render ({queuedCount})
            </button>
          )}
          {failedCount > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void execAction(() => clipcutApi.retryQueue(), 'Tugas gagal dimasukkan ulang.')
              }
              className="h-8 px-3 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Ulangi Gagal ({failedCount})
            </button>
          )}
          {completedCount > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void execAction(() => clipcutApi.clearQueue(), 'Riwayat selesai dibersihkan.')
              }
              className="h-8 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold text-slate-600 dark:text-zinc-300 cursor-pointer"
            >
              Bersihkan Selesai
            </button>
          )}
        </div>
      </div>

      <SwitchField
        label="Anti-Sleep Mode"
        hint="Menjaga sistem tetap aktif selama proses antrean render massal berjalan"
        checked={queue.anti_sleep}
        onChange={(next) => void execAction(() => clipcutApi.setAntiSleep(next))}
      />

      <SectionCard
        title={`Antrean Render Massal (${queue.jobs.length})`}
        subtitle={`Menunggu: ${queuedCount} · Selesai: ${completedCount} · Gagal: ${failedCount}`}
      >
        {queue.jobs.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            Antrean kosong. Buka daftar video proyek untuk memasukkan video ke antrean render otomatis.
          </div>
        ) : (
          <div className="space-y-2.5">
            {queue.jobs.map((job) => (
              <div
                key={job.id}
                className={`${GLOBAL_THEME_SURFACES.neutralSubCard} p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-extrabold text-[#0F1E45] dark:text-white truncate">
                      {formatConsistentScriptTitle({
                        order: extractScriptCodeInfo(job.video_title, 1).order,
                        rawTitle: job.video_title,
                      })}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                        JOB_STATUS_BADGE[job.status]
                      }`}
                    >
                      {job.status}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                      {job.campaign_title} · {job.mode}
                    </span>
                  </div>

                  <div className="text-[11px] text-slate-600 dark:text-zinc-300 flex items-center gap-2">
                    {job.status === 'running' && <Loader2 className="w-3 h-3 animate-spin text-blue-600" />}
                    {job.status === 'completed' && (
                      <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                    )}
                    {job.status === 'failed' && <XCircle className="w-3 h-3 text-rose-500" />}
                    <span>{job.error || job.step}</span>
                    {job.duration_sec !== null && (
                      <span className="text-slate-400">({fmtDurasi(job.duration_sec)})</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {job.status === 'completed' && (
                    <button
                      type="button"
                      disabled={downloadingId === job.id}
                      onClick={() => void handleDownloadJobMp4(job)}
                      className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    >
                      {downloadingId === job.id ? (
                        <>
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>{downloadPct > 0 ? `${downloadPct}%` : 'Cek...'}</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-3 h-3" />
                          <span>MP4</span>
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenVideoEditor(job.campaign_id, job.video_id)}
                    className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                    Editor
                  </button>
                  {job.status === 'queued' && (
                    <button
                      type="button"
                      onClick={() => void execAction(() => clipcutApi.moveQueueJob(job.id, 'top'))}
                      title="Prioritaskan paling atas"
                      className="h-8 w-8 rounded-lg border border-slate-200 dark:border-zinc-700 flex items-center justify-center text-slate-600 dark:text-zinc-300 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {job.status !== 'running' && (
                    <button
                      type="button"
                      onClick={() => void execAction(() => clipcutApi.deleteQueueJob(job.id))}
                      title="Hapus dari antrean"
                      className="h-8 w-8 rounded-lg border border-slate-200 dark:border-zinc-700 flex items-center justify-center text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
};
