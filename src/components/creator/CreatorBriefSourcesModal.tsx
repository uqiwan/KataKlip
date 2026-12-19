/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, FileSearch, X } from 'lucide-react';
import type { CreatorBrief } from '../../types/creator';
import { stripTechnicalSourceIds } from '../../utils/creatorBriefHelpers';
import { AutoResizeTextarea } from './AutoResizeTextarea';

interface CreatorBriefSourcesModalProps {
  isOpen: boolean;
  onClose: () => void;
  brief: CreatorBrief;
  onChangeBrief: (next: CreatorBrief) => void;
}

function arrayToLines(arr: string[]): string {
  return (arr || []).join('\n');
}

function linesToArray(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

export const CreatorBriefSourcesModal: React.FC<CreatorBriefSourcesModalProps> = ({
  isOpen,
  onClose,
  brief,
  onChangeBrief,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const conflictWarnings = brief.inputSummary.conflictWarnings || [];
  const lowRelevanceWarnings = brief.inputSummary.lowRelevanceWarnings || [];
  const failedSources = brief.inputSummary.failedSources || [];
  const unverifiedMarkers = brief.keyPoints.unverifiedMarkers || [];
  const hasAnyWarning =
    conflictWarnings.length > 0 ||
    lowRelevanceWarnings.length > 0 ||
    failedSources.length > 0 ||
    unverifiedMarkers.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="creator-brief-sources-modal-title"
    >
      <div
        className="w-full sm:max-w-2xl max-h-[88dvh] bg-white dark:bg-[#141A29] rounded-t-3xl sm:rounded-2xl border border-slate-200/90 dark:border-zinc-800 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" aria-hidden="true" />
        </div>

        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-300 flex items-center justify-center shrink-0">
              <FileSearch className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="creator-brief-sources-modal-title"
                className="text-sm sm:text-base font-bold text-[#0F1E45] dark:text-white truncate"
              >
                Laporan Bahan &amp; Verifikasi Sumber
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                {brief.inputSummary.analyzedCount} sumber terbaca
                {brief.inputSummary.failedCount > 0
                  ? ` · ${brief.inputSummary.failedCount} gagal`
                  : ''}
                {hasAnyWarning ? ' · Ada catatan untuk dicek' : ' · Semua sumber sinkron'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup laporan bahan"
            className="min-h-[44px] min-w-[44px] rounded-xl inline-flex items-center justify-center text-slate-500 hover:text-[#0F1E45] dark:text-zinc-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-5 overflow-y-auto overscroll-contain space-y-5">
          {/* Contextual Warnings Summary */}
          {hasAnyWarning ? (
            <div
              data-testid="creator-brief-warnings-banner"
              className="p-3.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-300/75 dark:border-amber-800/50 text-xs text-amber-900 dark:text-amber-200 space-y-2"
            >
              {conflictWarnings.length > 0 && (
                <div>
                  <div className="font-bold inline-flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Informasi Bertentangan</span>
                  </div>
                  <ul className="list-disc pl-5 mt-1 space-y-0.5">
                    {conflictWarnings.map((w, idx) => (
                      <li key={idx}>{stripTechnicalSourceIds(w)}</li>
                    ))}
                  </ul>
                </div>
              )}

              {lowRelevanceWarnings.length > 0 && (
                <div>
                  <div className="font-bold inline-flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Sumber Kurang Relevan</span>
                  </div>
                  <ul className="list-disc pl-5 mt-1 space-y-0.5">
                    {lowRelevanceWarnings.map((w, idx) => (
                      <li key={idx}>{stripTechnicalSourceIds(w)}</li>
                    ))}
                  </ul>
                </div>
              )}

              {failedSources.length > 0 && (
                <div>
                  <span className="font-bold">Sumber Gagal Dibaca: </span>
                  <span>
                    {failedSources.map((s) => stripTechnicalSourceIds(s)).join(', ')}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-emerald-50/75 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/50 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Tidak ditemukan pertentangan informasi antar-sumber.</span>
            </div>
          )}

          {/* Ringkasan Gabungan */}
          <div className="space-y-1.5">
            <label
              htmlFor="creator-brief-combined-summary"
              className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200"
            >
              Ringkasan Gabungan Sumber
            </label>
            <AutoResizeTextarea
              id="creator-brief-combined-summary"
              minHeight={72}
              data-testid="creator-brief-combined-summary"
              value={stripTechnicalSourceIds(brief.inputSummary.combinedSummary)}
              onChange={(e) =>
                onChangeBrief({
                  ...brief,
                  inputSummary: {
                    ...brief.inputSummary,
                    combinedSummary: e.target.value,
                  },
                })
              }
              className="w-full p-3 rounded-xl text-xs sm:text-sm bg-slate-50/75 dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-700 text-[#0F1E45] dark:text-white leading-relaxed focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/15"
            />
          </div>

          {/* Ringkasan per Sumber */}
          {brief.inputSummary.perSource.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                Ringkasan per Sumber
              </div>
              <div className="divide-y divide-slate-100 dark:divide-zinc-800 rounded-xl border border-slate-200/90 dark:border-zinc-800 overflow-hidden">
                {brief.inputSummary.perSource.map((ps, i) => (
                  <div
                    key={ps.sourceId || i}
                    className="p-3 bg-white dark:bg-zinc-900/50 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[#0F1E45] dark:text-white break-words">
                        {stripTechnicalSourceIds(ps.sourceName) || `Sumber ${i + 1}`}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 shrink-0 uppercase">
                        {ps.sourceType}
                      </span>
                    </div>
                    <AutoResizeTextarea
                      minHeight={44}
                      value={stripTechnicalSourceIds(ps.summary)}
                      onChange={(e) => {
                        const nextPerSource = brief.inputSummary.perSource.map((item, idx) =>
                          idx === i ? { ...item, summary: e.target.value } : item
                        );
                        onChangeBrief({
                          ...brief,
                          inputSummary: {
                            ...brief.inputSummary,
                            perSource: nextPerSource,
                          },
                        });
                      }}
                      className="w-full p-2.5 rounded-lg text-xs bg-slate-50/75 dark:bg-zinc-950/70 border border-slate-200/80 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 leading-relaxed focus:outline-none focus:border-violet-500"
                    />
                    {ps.limitations && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300">
                        Keterbatasan: {stripTechnicalSourceIds(ps.limitations)}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Klaim Belum Terverifikasi */}
          <div className="space-y-1.5">
            <label
              htmlFor="creator-brief-unverified-markers"
              className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200"
            >
              Penanda Klaim Belum Terverifikasi
            </label>
            <AutoResizeTextarea
              id="creator-brief-unverified-markers"
              minHeight={48}
              data-testid="creator-brief-unverified-markers"
              placeholder="Kosongkan jika seluruh klaim sudah terverifikasi dari sumber"
              value={arrayToLines(unverifiedMarkers)}
              onChange={(e) =>
                onChangeBrief({
                  ...brief,
                  keyPoints: {
                    ...brief.keyPoints,
                    unverifiedMarkers: linesToArray(e.target.value),
                  },
                })
              }
              className="w-full p-2.5 rounded-xl text-xs bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-700 text-[#0F1E45] dark:text-white leading-relaxed focus:outline-none focus:border-violet-500"
            />
          </div>

          {/* Catatan Audit Opsional */}
          <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                  Catatan Informasi Bertentangan
                </label>
                <AutoResizeTextarea
                  minHeight={44}
                  data-testid="creator-brief-conflict-warnings"
                  placeholder="Kosongkan jika tidak ada konflik"
                  value={arrayToLines(conflictWarnings)}
                  onChange={(e) =>
                    onChangeBrief({
                      ...brief,
                      inputSummary: {
                        ...brief.inputSummary,
                        conflictWarnings: linesToArray(e.target.value),
                      },
                    })
                  }
                  className="w-full p-2.5 rounded-xl text-xs bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-700 text-[#0F1E45] dark:text-white leading-relaxed focus:outline-none focus:border-violet-500"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                  Catatan Sumber Kurang Relevan
                </label>
                <AutoResizeTextarea
                  minHeight={44}
                  data-testid="creator-brief-low-relevance-warnings"
                  placeholder="Kosongkan jika semua sumber relevan"
                  value={arrayToLines(lowRelevanceWarnings)}
                  onChange={(e) =>
                    onChangeBrief({
                      ...brief,
                      inputSummary: {
                        ...brief.inputSummary,
                        lowRelevanceWarnings: linesToArray(e.target.value),
                      },
                    })
                  }
                  className="w-full p-2.5 rounded-xl text-xs bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-700 text-[#0F1E45] dark:text-white leading-relaxed focus:outline-none focus:border-violet-500"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                Catatan Keterbatasan Analisis
              </label>
              <AutoResizeTextarea
                minHeight={44}
                data-testid="creator-brief-limitation-notes"
                placeholder="Kosongkan jika seluruh bahan terbaca lengkap"
                value={arrayToLines(brief.inputSummary.limitationNotes)}
                onChange={(e) =>
                  onChangeBrief({
                    ...brief,
                    inputSummary: {
                      ...brief.inputSummary,
                      limitationNotes: linesToArray(e.target.value),
                    },
                  })
                }
                className="w-full p-2.5 rounded-xl text-xs bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-700 text-[#0F1E45] dark:text-white leading-relaxed focus:outline-none focus:border-violet-500"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-100 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 rounded-xl text-xs sm:text-sm font-bold bg-violet-600 hover:bg-violet-700 text-white cursor-pointer transition-colors"
          >
            Selesai Meninjau
          </button>
        </div>
      </div>
    </div>
  );
};
