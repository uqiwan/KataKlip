/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Loader2,
  Sparkles,
  Check,
  X,
} from 'lucide-react';
import {
  calculateCreatorWordTargets,
  formatDurationLabel,
  resolveCreatorGenerationProgress,
} from '../../utils/creatorHelpers';
import type { CreatorScriptSettings } from '../../types/creator';
import { ScriptSkeletonPreview } from '../StudioSkeletons';

interface CreatorProgressModalProps {
  isGenerating: boolean;
  settings: CreatorScriptSettings;
  onCancel: () => void;
}

const CREATOR_GENERATION_STAGES = [
  'Menyusun kerangka struktur & alur pembahasan konten...',
  'Menulis narasi lisan utuh sesuai target durasi & karakter suara...',
  'Menyeimbangkan kedalaman materi, transisi, dan retensi audiens...',
  'Memvalidasi target kata, catatan produksi & finalisasi skrip...',
];

export const CreatorProgressModal: React.FC<CreatorProgressModalProps> = ({
  isGenerating,
  settings,
  onCancel,
}) => {
  const [progressPercent, setProgressPercent] = useState(0);
  const [stageIndex, setStageIndex] = useState(0);
  const [isFinishing, setIsFinishing] = useState(false);

  const startTimeRef = useRef<number>(0);
  const activeSessionRef = useRef<boolean>(false);
  const cancelledRef = useRef<boolean>(false);
  const finishTimerRef = useRef<number | null>(null);

  const wordTargets = calculateCreatorWordTargets(settings.foundation);

  useEffect(() => {
    if (!isGenerating) {
      if (activeSessionRef.current && !cancelledRef.current && !isFinishing) {
        setIsFinishing(true);
        const done = resolveCreatorGenerationProgress({
          elapsedMs: Date.now() - startTimeRef.current,
          targetDurationSeconds: wordTargets.targetDurationSeconds,
          isFinishing: true,
        });
        setProgressPercent(done.percent);
        setStageIndex(done.stageIndex);

        finishTimerRef.current = window.setTimeout(() => {
          setIsFinishing(false);
          activeSessionRef.current = false;
          setProgressPercent(0);
          setStageIndex(0);
        }, 380);
      } else if (cancelledRef.current) {
        activeSessionRef.current = false;
        setIsFinishing(false);
        setProgressPercent(0);
        setStageIndex(0);
      }
      return;
    }

    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }

    if (!activeSessionRef.current) {
      activeSessionRef.current = true;
      cancelledRef.current = false;
      startTimeRef.current = Date.now();
      setIsFinishing(false);
      setProgressPercent(0);
      setStageIndex(0);
    }

    const ticker = window.setInterval(() => {
      const elapsed = Date.now() - startTimeRef.current;
      const next = resolveCreatorGenerationProgress({
        elapsedMs: elapsed,
        targetDurationSeconds: wordTargets.targetDurationSeconds,
        isFinishing: false,
      });
      setProgressPercent(next.percent);
      setStageIndex(next.stageIndex);
    }, 180);

    return () => {
      window.clearInterval(ticker);
    };
  }, [isGenerating, isFinishing, wordTargets.targetDurationSeconds]);

  useEffect(() => {
    return () => {
      if (finishTimerRef.current !== null) {
        window.clearTimeout(finishTimerRef.current);
      }
    };
  }, []);

  const isVisible = isGenerating || isFinishing;
  if (!isVisible) return null;

  const handleCancelClick = () => {
    cancelledRef.current = true;
    activeSessionRef.current = false;
    setIsFinishing(false);
    setProgressPercent(0);
    onCancel();
  };

  return (
    <div
      data-testid="creator-progress-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px] animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label="Proses Pembuatan Skrip Konten Kreator"
    >
      <div className="bg-white dark:bg-[#141A29] border border-slate-200/90 dark:border-zinc-800 shadow-2xl rounded-2xl max-w-md w-full p-5 sm:p-6 relative overflow-hidden space-y-3.5 animate-in zoom-in-95 duration-150">
        {/* Top Accent Line */}
        <div className="absolute top-0 inset-x-0 h-1 bg-violet-600" />

        {/* Header */}
        <div className="flex items-center gap-3 pt-1">
          <div
            className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 text-white shadow-sm ${
              progressPercent >= 100
                ? 'bg-emerald-600'
                : 'bg-violet-600'
            }`}
          >
            {progressPercent >= 100 ? (
              <Check className="w-6 h-6 stroke-[2.5]" />
            ) : (
              <Sparkles className="w-5 h-5 animate-pulse" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight">
              {progressPercent >= 100 ? 'Skrip Final Siap!' : 'Menyusun Skrip Konten Kreator'}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
              {formatDurationLabel(wordTargets.targetDurationSeconds)} • ~{wordTargets.estimatedWords} kata • {settings.foundation.platform}
            </p>
          </div>
        </div>

        {/* Live Card Skeleton Preview */}
        <ScriptSkeletonPreview mode="creator" scriptCount={1} compact />

        {/* 0% - 100% Progress Box */}
        <div className="bg-slate-50 dark:bg-zinc-900/70 rounded-xl border border-slate-200/90 dark:border-zinc-800 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="inline-flex items-center gap-1.5 text-violet-700 dark:text-violet-300">
              {progressPercent >= 100 ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              ) : (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
              <span>{progressPercent >= 100 ? 'Selesai' : 'Memproses...'}</span>
            </span>
            <span
              data-testid="creator-progress-percent"
              className="text-sm font-extrabold tabular-nums text-slate-900 dark:text-white"
            >
              {progressPercent}%
            </span>
          </div>

          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercent}
            className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden"
          >
            <div
              className={`h-full rounded-full transition-[width] duration-150 ease-linear ${
                progressPercent >= 100
                  ? 'bg-emerald-500'
                  : 'bg-violet-600'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, progressPercent))}%` }}
            />
          </div>

          <div className="pt-1 space-y-1.5">
            {CREATOR_GENERATION_STAGES.map((label, idx) => {
              const completed = idx < stageIndex || progressPercent >= 100;
              const current = idx === stageIndex && progressPercent < 100;
              return (
                <div
                  key={label}
                  className={`flex items-start gap-2 text-[11px] rounded-lg px-2 py-1 transition-colors ${
                    current
                      ? 'bg-violet-50 dark:bg-violet-950/45 text-violet-950 dark:text-violet-100 font-semibold'
                      : completed
                      ? 'text-slate-500 dark:text-zinc-400 font-medium'
                      : 'text-slate-400 dark:text-zinc-600'
                  }`}
                >
                  <span className="mt-0.5 shrink-0">
                    {completed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    ) : current ? (
                      <span className="w-3.5 h-3.5 flex items-center justify-center">
                        <span className="w-2 h-2 rounded-full bg-violet-600 animate-ping" />
                      </span>
                    ) : (
                      <Circle className="w-3 h-3 text-slate-300 dark:text-zinc-700" />
                    )}
                  </span>
                  <span className="leading-snug">{label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Cancel Button */}
        {progressPercent < 100 && (
          <div className="flex justify-end">
            <button
              type="button"
              data-testid="creator-cancel-generate-btn"
              onClick={handleCancelClick}
              className="interactive-btn inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl border-[1.5px] border-rose-400/70 bg-rose-50/70 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 text-xs font-bold cursor-pointer transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              <span>Batal</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
