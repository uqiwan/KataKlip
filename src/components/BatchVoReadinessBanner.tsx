/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RotateCcw, X } from 'lucide-react';
import type { BatchVoItemStatus } from '../utils/gagaswaraClipCutBatch';

export interface BatchVoIssuesState {
  scope: 'affiliate' | 'creator';
  projectKey: string;
  readyCount: number;
  total: number;
  failedItems: BatchVoItemStatus[];
  itemsStatus: BatchVoItemStatus[];
  mode?: 'stage4_only' | 'continue_stage5';
}

interface BatchVoReadinessBannerProps {
  issues: BatchVoIssuesState;
  isRetrying?: boolean;
  onRetryFailed: () => void;
  onDismiss: () => void;
}

export const BatchVoReadinessBanner: React.FC<BatchVoReadinessBannerProps> = ({
  issues,
  isRetrying = false,
  onRetryFailed,
  onDismiss,
}) => {
  const failedCount = issues.failedItems.length;
  const isAllReady = failedCount === 0 && issues.readyCount >= issues.total;

  return (
    <div
      data-testid="batch-vo-readiness-banner"
      role="status"
      className={`rounded-2xl border px-4 py-3 shadow-xs space-y-2.5 ${
        isAllReady
          ? 'bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-900/70'
          : 'bg-amber-50/95 dark:bg-amber-950/35 border-amber-200/90 dark:border-amber-900/70'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          {isAllReady ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-white">
              {issues.readyCount} dari {issues.total} voice over siap
            </p>
            <p className="text-[11px] sm:text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
              {isAllReady
                ? 'Semua voice over & SRT sudah siap. Kamu bisa unduh di Tahap 4 atau lanjut ke Tahap 5.'
                : `${failedCount} skrip belum selesai dibuat. Voice over yang sudah siap tetap tersimpan — ulangi yang gagal agar seluruh skrip lengkap.`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          disabled={isRetrying}
          aria-label="Tutup ringkasan kesiapan voice over"
          className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer disabled:opacity-40 shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {!isAllReady && (
        <div className="space-y-2 pt-0.5">
          <ul className="space-y-1">
            {issues.failedItems.map((item) => (
              <li
                key={`${item.scriptId}-${item.index}`}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2 rounded-xl bg-white/80 dark:bg-[#141A29]/80 border border-amber-200/70 dark:border-amber-900/50 px-3 py-1.5 text-[11px]"
              >
                <span className="font-bold text-[#0F1E45] dark:text-white truncate">
                  Skrip {item.index + 1}: {item.title}
                </span>
                <span className="text-amber-700 dark:text-amber-300 sm:text-right break-words">
                  {item.error || 'Gagal dibuat'}
                </span>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              data-testid="batch-vo-retry-failed-btn"
              onClick={onRetryFailed}
              disabled={isRetrying}
              className="interactive-btn min-h-[36px] px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
            >
              {isRetrying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{isRetrying ? 'Mengulangi...' : `Ulangi Gagal (${failedCount})`}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
