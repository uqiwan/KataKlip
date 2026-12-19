/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  FileText,
  Film,
  Loader2,
  Music,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { clipcutApi } from '../../services/clipcutApi';
import type {
  LedgerEntry,
  SmartBucketTarget,
  SmartCommitDecision,
  SmartImportJobSummary,
} from '../../types/clipcut';
import { useRegisterProcessOverlay } from '../../contexts/ProcessOverlayContext';
import { GLOBAL_THEME_SURFACES } from '../../utils/globalDesignTokens';
import { fmtBytes, fmtDurasi } from './ClipCutUiPrimitives';

interface ClipCutSmartImportModalProps {
  open: boolean;
  campaignId: string;
  job: SmartImportJobSummary | null;
  existingVoEntries: LedgerEntry[];
  onClose: () => void;
  onCommitted: () => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

type ModalCategoryOption = SmartBucketTarget | 'hybrid';

const BUCKET_OPTIONS: Array<{ value: ModalCategoryOption; label: string }> = [
  { value: 'vo', label: 'VO Audio' },
  { value: 'detail', label: 'Video Detail' },
  { value: 'demo', label: 'Video Demo' },
  { value: 'hybrid', label: 'Video 1-Shot Lengkap' },
  { value: 'umum', label: 'Video Umum' },
  { value: 'bgm', label: 'BGM Musik' },
  { value: 'script', label: 'Skrip VO (.txt)' },
  { value: 'ignore', label: 'Abaikan' },
];

export const ClipCutSmartImportModal: React.FC<ClipCutSmartImportModalProps> = ({
  open,
  campaignId,
  job: initialJob,
  existingVoEntries,
  onClose,
  onCommitted,
  notify,
}) => {
  const [job, setJob] = useState<SmartImportJobSummary | null>(initialJob);
  const [decisions, setDecisions] = useState<Record<string, ModalCategoryOption>>({});
  const [scriptPairs, setScriptPairs] = useState<Record<string, string>>({});
  const [skipDuplicate, setSkipDuplicate] = useState(true);
  const [committing, setCommitting] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setJob(initialJob);
    if (initialJob) {
      const dec: Record<string, ModalCategoryOption> = {};
      const pairs: Record<string, string> = {};
      for (const it of initialJob.items) {
        dec[it.item_id] =
          it.detected_bucket === 'umum' && it.media_role === 'hybrid'
            ? 'hybrid'
            : it.detected_bucket;
        if (it.paired_vo_item_id) pairs[it.item_id] = `item:${it.paired_vo_item_id}`;
        else if (it.paired_vo_existing_filename)
          pairs[it.item_id] = `existing:${it.paired_vo_existing_filename}`;
      }
      setDecisions(dec);
      setScriptPairs(pairs);
    }
  }, [initialJob]);

  useEffect(() => {
    if (!open || !job || job.status !== 'scanning') return;
    const t = setInterval(() => {
      void clipcutApi
        .getSmartJob(campaignId, job.batch_id)
        .then((next) => {
          setJob(next);
          if (next.status !== 'scanning') {
            const dec: Record<string, ModalCategoryOption> = {};
            for (const it of next.items) {
              dec[it.item_id] =
                it.detected_bucket === 'umum' && it.media_role === 'hybrid'
                  ? 'hybrid'
                  : it.detected_bucket;
            }
            setDecisions(dec);
          }
        })
        .catch(() => {});
    }, 1000);
    return () => clearInterval(t);
  }, [open, job?.batch_id, job?.status, campaignId]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const voCandidates = useMemo(() => {
    if (!job) return [];
    return job.items.filter((it) => decisions[it.item_id] === 'vo');
  }, [job, decisions]);

  const handleCancel = async () => {
    audioRef.current?.pause();
    if (job && job.status !== 'committed') {
      void clipcutApi.discardSmartJob(campaignId, job.batch_id).catch(() => {});
    }
    onClose();
  };

  useRegisterProcessOverlay(
    `clipcut-smart-modal-${campaignId}`,
    open && job && (job.status === 'scanning' || committing)
      ? {
          mode: 'editor',
          stage: 'smart_import',
          titleOverride: committing
            ? 'Menyimpan Bahan ke Proyek'
            : 'Memindai & Memilah Bahan Otomatis',
          contextSummary: `${job.total_files || job.items.length || 0} berkas media`,
          sourceCount: job.total_files || job.items.length || 1,
          completedUnits: job.status === 'scanning' ? job.processed_files : undefined,
          totalUnits: job.status === 'scanning' ? job.total_files : undefined,
          externalPercent:
            job.status === 'scanning'
              ? Math.max(
                  10,
                  Math.round(
                    ((job.processed_files || 0) / Math.max(1, job.total_files || 1)) * 95
                  )
                )
              : 65,
          liveStepText: committing
            ? 'Menyalin berkas tervalidasi ke Bank Bahan proyek...'
            : `Memindai & mengklasifikasikan ${job.processed_files}/${job.total_files} berkas...`,
          unitLabel: 'berkas',
          priority: 52,
          cancellable: job.status === 'scanning',
          onCancel: job.status === 'scanning' ? () => void handleCancel() : undefined,
        }
      : null
  );

  if (!open || !job) return null;

  const togglePlayAudio = (itemId: string) => {
    if (playingId === itemId) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }
    audioRef.current?.pause();
    const audio = new Audio(
      clipcutApi.smartPreviewUrl(campaignId, job.batch_id, itemId, 'audio')
    );
    audioRef.current = audio;
    audio.onended = () => setPlayingId(null);
    void audio.play().catch(() => {});
    setPlayingId(itemId);
  };

  const handleCommit = async () => {
    setCommitting(true);
    try {
      const decList: SmartCommitDecision[] = job.items.map((it) => {
        const rawTarget =
          decisions[it.item_id] ||
          (it.detected_bucket === 'umum' && it.media_role === 'hybrid'
            ? 'hybrid'
            : it.detected_bucket);
        const target: SmartBucketTarget = rawTarget === 'hybrid' ? 'umum' : rawTarget;
        const pairVal = scriptPairs[it.item_id] || '';
        return {
          item_id: it.item_id,
          final_bucket: target,
          ...(rawTarget === 'hybrid'
            ? { media_role: 'hybrid' as const }
            : target === 'demo' || target === 'detail' || target === 'umum'
              ? { media_role: target }
              : {}),
          paired_vo_item_id: pairVal.startsWith('item:') ? pairVal.slice(5) : null,
          paired_vo_existing_filename: pairVal.startsWith('existing:')
            ? pairVal.slice(9)
            : null,
        };
      });
      const res = await clipcutApi.commitSmartImport(campaignId, {
        batch_id: job.batch_id,
        skip_duplicate: skipDuplicate,
        decisions: decList,
      });
      notify(
        `${res.committed_count} bahan dimasukkan ke Bank Bahan${
          res.skipped_duplicates > 0 ? ` (${res.skipped_duplicates} duplikat dilewati)` : ''
        }.`,
        'success'
      );
      onCommitted();
      onClose();
    } catch (err: any) {
      notify(err.message || 'Gagal memasukkan bahan', 'error');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) void handleCancel();
      }}
    >
      <div className="w-full max-w-4xl bg-white dark:bg-[#141A29] border border-slate-200 dark:border-zinc-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between bg-slate-50 dark:bg-[#0F1524]">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-[#0F1E45] dark:text-white truncate">
                Review Klasifikasi Smart Auto-Intake ({job.items.length} file)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                Periksa kategori otomatis (VO, Detail, Demo, BGM, Skrip) sebelum masuk ke Bank Bahan.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleCancel()}
            className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-zinc-800 text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-3 flex-1">
          {job.ai_warning && (
            <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{job.ai_warning}</span>
            </div>
          )}

          {job.status === 'scanning' ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
              <div className="text-xs font-bold">
                Memindai & mengklasifikasikan {job.processed_files}/{job.total_files} berkas...
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {job.items.map((item) => {
                const target = decisions[item.item_id] || item.detected_bucket;
                return (
                  <div
                    key={item.item_id}
                    className={`${GLOBAL_THEME_SURFACES.neutralSubCard} p-3 flex flex-col sm:flex-row sm:items-center gap-3`}
                  >
                    <div className="w-12 h-16 rounded-lg bg-slate-200 dark:bg-zinc-800 flex items-center justify-center shrink-0 overflow-hidden">
                      {item.media_kind === 'video' && item.preview_thumb_ready ? (
                        <img
                          src={clipcutApi.smartPreviewUrl(
                            campaignId,
                            job.batch_id,
                            item.item_id,
                            'thumb'
                          )}
                          alt={item.original_name}
                          className="w-full h-full object-cover"
                        />
                      ) : item.media_kind === 'audio' ? (
                        <button
                          type="button"
                          onClick={() => togglePlayAudio(item.item_id)}
                          className="w-full h-full flex items-center justify-center text-blue-600 dark:text-sky-400 cursor-pointer"
                          title="Putar pratinjau audio"
                        >
                          {playingId === item.item_id ? (
                            <Volume2 className="w-5 h-5 animate-pulse" />
                          ) : (
                            <Music className="w-5 h-5" />
                          )}
                        </button>
                      ) : item.media_kind === 'script' ? (
                        <FileText className="w-5 h-5 text-slate-500" />
                      ) : (
                        <Film className="w-5 h-5 text-slate-400" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-[#0F1E45] dark:text-white truncate">
                          {item.original_name}
                        </span>
                        <span className="text-[10px] text-slate-500 dark:text-zinc-400">
                          {fmtDurasi(item.durasi)} · {fmtBytes(item.size_bytes)}
                        </span>
                        {item.duplicate_of && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                            Duplikat: {item.duplicate_of}
                          </span>
                        )}
                      </div>
                      {item.reasons.length > 0 && (
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                          {item.reasons.join(' · ')}
                        </div>
                      )}
                      {target === 'script' && (
                        <select
                          value={scriptPairs[item.item_id] || ''}
                          onChange={(e) =>
                            setScriptPairs((prev) => ({ ...prev, [item.item_id]: e.target.value }))
                          }
                          className={`mt-1 h-8 px-2.5 rounded-lg text-[11px] ${GLOBAL_THEME_SURFACES.neutralInput}`}
                        >
                          <option value="">-- Pasangkan ke VO (otomatis/nama mirip) --</option>
                          {voCandidates.map((v) => (
                            <option key={v.item_id} value={`item:${v.item_id}`}>
                              VO Baru: {v.original_name}
                            </option>
                          ))}
                          {existingVoEntries.map((v) => (
                            <option key={v.id} value={`existing:${v.filename}`}>
                              VO Bank: {v.filename}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div className="shrink-0">
                      <select
                        value={target}
                        onChange={(e) =>
                          setDecisions((prev) => ({
                            ...prev,
                            [item.item_id]: e.target.value as ModalCategoryOption,
                          }))
                        }
                        className={`h-8 px-2.5 rounded-xl text-xs font-bold ${GLOBAL_THEME_SURFACES.neutralInput}`}
                      >
                        {BUCKET_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-[#0F1524]">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-zinc-200 cursor-pointer">
            <input
              type="checkbox"
              checked={skipDuplicate}
              onChange={(e) => setSkipDuplicate(e.target.checked)}
              className="rounded border-slate-300"
            />
            Lewati berkas duplikat otomatis
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold text-slate-700 dark:text-zinc-200 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={committing || job.status === 'scanning'}
              onClick={() => void handleCommit()}
              className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {committing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              Masukkan ke Bank Bahan
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
