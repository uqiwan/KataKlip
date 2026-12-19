/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  FileArchive,
  FileText,
  Film,
  Layers,
  Lightbulb,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  Search,
  Sliders,
  Sparkles,
  UploadCloud,
  Wand2,
  X,
} from 'lucide-react';
import {
  computeMonotonicProcessProgress,
  estimateProcessDurationMs,
  getProcessCopy,
  type ProcessMode,
  type ProcessStage,
} from '../utils/processProgress';

export interface UnifiedProcessModalProps {
  isOpen: boolean;
  mode: ProcessMode;
  stage: ProcessStage;
  titleOverride?: string;
  subtitleOverride?: string;
  contextSummary?: string;
  sourceCount?: number;
  scriptCount?: number;
  durationSeconds?: number;
  completedUnits?: number;
  totalUnits?: number;
  externalPercent?: number;
  liveStepText?: string;
  unitLabel?: string;
  cancellable?: boolean;
  minimizable?: boolean;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  taskKey?: string;
  onCancel?: () => void;
}

const WAVE_BARS = [
  { heightClass: 'h-2.5', delay: '0ms' },
  { heightClass: 'h-4', delay: '140ms' },
  { heightClass: 'h-5', delay: '280ms' },
  { heightClass: 'h-3.5', delay: '420ms' },
  { heightClass: 'h-5', delay: '180ms' },
  { heightClass: 'h-4', delay: '320ms' },
  { heightClass: 'h-2.5', delay: '80ms' },
];

function resolveStageIcons(stage: ProcessStage) {
  switch (stage) {
    case 'brief':
      return { StartIcon: Search, EndIcon: FileText };
    case 'script':
    case 'script_refine':
      return { StartIcon: Sliders, EndIcon: Wand2 };
    case 'vo_single':
    case 'vo_batch':
    case 'voice_clone':
      return { StartIcon: Mic, EndIcon: FileText };
    case 'step5_sync':
      return { StartIcon: FileText, EndIcon: Clapperboard };
    case 'upload_footage':
    case 'smart_import':
      return { StartIcon: UploadCloud, EndIcon: Layers };
    case 'auto_pair':
      return { StartIcon: Layers, EndIcon: Clapperboard };
    case 'timeline_ai':
      return { StartIcon: Sliders, EndIcon: Clapperboard };
    case 'render_preview':
    case 'render_final':
      return { StartIcon: Clapperboard, EndIcon: Film };
    case 'export_package':
    case 'download_prepare':
      return { StartIcon: Film, EndIcon: FileArchive };
    default:
      return { StartIcon: Sparkles, EndIcon: Film };
  }
}

export const UnifiedProcessModal: React.FC<UnifiedProcessModalProps> = ({
  isOpen,
  mode,
  stage,
  titleOverride,
  subtitleOverride,
  contextSummary,
  sourceCount,
  scriptCount,
  durationSeconds,
  completedUnits,
  totalUnits,
  externalPercent,
  liveStepText,
  unitLabel = 'skrip',
  cancellable = true,
  minimizable = false,
  secondaryActionLabel,
  onSecondaryAction,
  taskKey,
  onCancel,
}) => {
  const [visible, setVisible] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);
  const [minimizedTaskKey, setMinimizedTaskKey] = useState<string | null>(null);
  const effectiveTaskKey = taskKey || `${mode}:${stage}`;
  const isMinimized = Boolean(
    minimizable && minimizedTaskKey && minimizedTaskKey === effectiveTaskKey
  );
  const [progressPercent, setProgressPercent] = useState(0);
  const [stageIndex, setStageIndex] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(12);
  const [activeTipIndex, setActiveTipIndex] = useState(0);
  const [captionTick, setCaptionTick] = useState(0);

  const startTimeRef = useRef<number>(Date.now());
  const prevPercentRef = useRef<number>(0);
  const prevTaskKeyRef = useRef<string>(effectiveTaskKey);
  const cancelledRef = useRef<boolean>(false);
  const wasOpenRef = useRef<boolean>(false);
  const finishTimerRef = useRef<number | null>(null);
  const completedUnitsRef = useRef<number | undefined>(completedUnits);
  const totalUnitsRef = useRef<number | undefined>(totalUnits);
  const externalPercentRef = useRef<number | undefined>(externalPercent);

  completedUnitsRef.current = completedUnits;
  totalUnitsRef.current = totalUnits;
  externalPercentRef.current = externalPercent;

  const estimatedTotalMs = useMemo(
    () =>
      estimateProcessDurationMs({
        mode,
        stage,
        scriptCount,
        durationSeconds,
        sourceCount,
      }),
    [mode, stage, scriptCount, durationSeconds, sourceCount]
  );

  const estimatedTotalMsRef = useRef<number>(estimatedTotalMs);
  estimatedTotalMsRef.current = estimatedTotalMs;

  const copy = useMemo(() => getProcessCopy(mode, stage), [mode, stage]);

  // Synchronize open -> finishing -> closed lifecycle cleanly (only reset on isOpen transition)
  useEffect(() => {
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }

    if (isOpen) {
      if (!wasOpenRef.current) {
        cancelledRef.current = false;
        wasOpenRef.current = true;
        startTimeRef.current = Date.now();
        prevPercentRef.current = 0;
        setIsFinishing(false);
        setMinimizedTaskKey(null);
        setProgressPercent(0);
        setStageIndex(0);
        setRemainingSeconds(Math.max(4, Math.ceil(estimatedTotalMsRef.current / 1000)));
        setActiveTipIndex(0);
        setCaptionTick(0);
      }
      setVisible(true);
      return;
    }

    // Closed via user Cancel: close immediately with zero 100% completion flash
    if (cancelledRef.current) {
      wasOpenRef.current = false;
      setVisible(false);
      setIsFinishing(false);
      setMinimizedTaskKey(null);
      return;
    }

    // Closed via natural completion: glide briefly to 100% for crisp visual closure
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      prevPercentRef.current = 100;
      setIsFinishing(true);
      setProgressPercent(100);
      setStageIndex(3);
      setRemainingSeconds(0);

      finishTimerRef.current = window.setTimeout(() => {
        setVisible(false);
        setIsFinishing(false);
        setMinimizedTaskKey(null);
        finishTimerRef.current = null;
      }, 420);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (finishTimerRef.current !== null) {
        window.clearTimeout(finishTimerRef.current);
      }
    };
  }, []);

  // Reset progress baseline smoothly when switching between different active tasks
  useEffect(() => {
    if (!isOpen) return;
    if (prevTaskKeyRef.current !== effectiveTaskKey) {
      prevTaskKeyRef.current = effectiveTaskKey;
      startTimeRef.current = Date.now();
      prevPercentRef.current =
        typeof externalPercentRef.current === 'number' && Number.isFinite(externalPercentRef.current)
          ? Math.max(0, Math.min(99, Math.round(externalPercentRef.current)))
          : 0;
      setProgressPercent(prevPercentRef.current);
      setStageIndex(0);
    }
  }, [isOpen, effectiveTaskKey]);

  // Monotonic 0% -> 98% (or externalPercent -> 99%) progress ticker
  useEffect(() => {
    if (!isOpen) return;

    const tick = () => {
      const elapsedMs = Date.now() - startTimeRef.current;
      const snapshot = computeMonotonicProcessProgress({
        elapsedMs,
        estimatedTotalMs: estimatedTotalMsRef.current,
        prevPercent: prevPercentRef.current,
        isFinishing: false,
        completedUnits: completedUnitsRef.current,
        totalUnits: totalUnitsRef.current,
        externalPercent: externalPercentRef.current,
      });
      prevPercentRef.current = snapshot.percent;
      setProgressPercent(snapshot.percent);
      setStageIndex(snapshot.stageIndex);
      setRemainingSeconds(snapshot.remainingSeconds);
    };

    tick();
    const interval = window.setInterval(tick, 150);
    return () => window.clearInterval(interval);
  }, [isOpen]);

  // Rotate entertaining tips & micro-captions while waiting
  useEffect(() => {
    if (!visible || isFinishing) return;

    const tipInterval = window.setInterval(() => {
      setActiveTipIndex((prev) => (prev + 1) % copy.tips.length);
    }, 4600);

    const captionInterval = window.setInterval(() => {
      setCaptionTick((prev) => (prev + 1) % copy.microCaptions.length);
    }, 2600);

    return () => {
      window.clearInterval(tipInterval);
      window.clearInterval(captionInterval);
    };
  }, [visible, isFinishing, copy.tips.length, copy.microCaptions.length]);

  const handleCancelClick = () => {
    if (!cancellable || !onCancel) return;
    cancelledRef.current = true;
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    setVisible(false);
    setIsFinishing(false);
    onCancel();
  };

  if (!visible) return null;

  const isAffiliate = mode === 'affiliate';
  const isCreator = mode === 'creator';
  const modeLabel = isAffiliate
    ? 'Affiliator'
    : isCreator
    ? 'Konten Kreator'
    : 'Edit Video 9:16';
  const stageLabel = subtitleOverride?.trim() || copy.stageBadge;
  const resolvedTitle = titleOverride?.trim() || copy.title;

  const topStripeClass = isFinishing
    ? 'bg-emerald-500'
    : isAffiliate
    ? 'bg-blue-600'
    : isCreator
    ? 'bg-violet-600'
    : 'bg-indigo-600';

  const accentTextClass = isFinishing
    ? 'text-emerald-600 dark:text-emerald-400'
    : isAffiliate
    ? 'text-blue-600 dark:text-blue-400'
    : isCreator
    ? 'text-violet-600 dark:text-violet-400'
    : 'text-indigo-600 dark:text-indigo-400';

  const accentBorderSoftClass = isFinishing
    ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30'
    : isAffiliate
    ? 'border-blue-200/80 dark:border-blue-800/60 bg-blue-50/70 dark:bg-blue-950/30'
    : isCreator
    ? 'border-violet-200/80 dark:border-violet-800/60 bg-violet-50/70 dark:bg-violet-950/30'
    : 'border-indigo-200/80 dark:border-indigo-800/60 bg-indigo-50/70 dark:bg-indigo-950/30';

  const accentSolidClass = isFinishing
    ? 'bg-emerald-600 text-white'
    : isAffiliate
    ? 'bg-blue-600 text-white'
    : isCreator
    ? 'bg-violet-600 text-white'
    : 'bg-indigo-600 text-white';

  const progressBarClass = isFinishing
    ? 'bg-emerald-500'
    : isAffiliate
    ? 'bg-blue-600'
    : isCreator
    ? 'bg-violet-600'
    : 'bg-indigo-600';

  const waveBarClass = isFinishing
    ? 'bg-emerald-500/80'
    : isAffiliate
    ? 'bg-blue-500/85 dark:bg-blue-400/85'
    : isCreator
    ? 'bg-violet-500/85 dark:bg-violet-400/85'
    : 'bg-indigo-500/85 dark:bg-indigo-400/85';

  const orbitBorderClass = isAffiliate
    ? 'border-blue-400/50 dark:border-blue-500/40'
    : isCreator
    ? 'border-violet-400/50 dark:border-violet-500/40'
    : 'border-indigo-400/50 dark:border-indigo-500/40';

  const activeTip = copy.tips[activeTipIndex % copy.tips.length];
  const liveCaption = isFinishing
    ? 'Selesai! Menyiapkan tampilan studio...'
    : liveStepText && liveStepText.trim()
    ? liveStepText.trim()
    : copy.microCaptions[(stageIndex + captionTick) % copy.microCaptions.length];

  const { StartIcon: StartNodeIcon, EndIcon: EndNodeIcon } = resolveStageIcons(stage);

  const modalContent = isMinimized && minimizable ? (
    <div
      data-testid="unified-process-modal-minimized"
      data-mode={mode}
      data-stage={stage}
      style={{
        bottom: 'max(1rem, env(safe-area-inset-bottom))',
        right: 'max(1rem, env(safe-area-inset-right))',
      }}
      className="fixed z-[180] w-[min(340px,calc(100vw-2rem))] rounded-2xl bg-white/95 dark:bg-[#141A29]/95 backdrop-blur-md border border-slate-200 dark:border-zinc-700 shadow-2xl overflow-hidden animate-in fade-in duration-150"
      role="status"
      aria-live="polite"
    >
      <div className={`h-1 w-full ${topStripeClass}`} />
      <div className="p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {isFinishing ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            ) : (
              <Loader2 className={`w-4 h-4 animate-spin shrink-0 ${accentTextClass}`} />
            )}
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                {resolvedTitle}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                {liveCaption}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <span className={`text-xs font-extrabold tabular-nums mr-1 ${accentTextClass}`}>
              {progressPercent}%
            </span>
            <button
              type="button"
              onClick={() => setMinimizedTaskKey(null)}
              title="Perbesar tampilan proses"
              aria-label="Perbesar tampilan proses"
              className="w-8 h-8 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center justify-center cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            {cancellable && onCancel && !isFinishing && (
              <button
                type="button"
                onClick={handleCancelClick}
                title="Batalkan proses"
                aria-label="Batalkan proses"
                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#141A29] text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
        <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${progressBarClass}`}
            style={{ width: `${Math.max(4, progressPercent)}%` }}
          />
        </div>
      </div>
    </div>
  ) : (
    <div
      data-testid="unified-process-modal"
      data-mode={mode}
      data-stage={stage}
      style={{
        paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
        paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
      }}
      className="fixed inset-0 z-[180] flex items-center justify-center px-3 sm:px-5 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unified-process-title"
      aria-busy={!isFinishing}
    >
      <div className="w-full max-w-md max-h-full flex flex-col overflow-hidden rounded-2xl bg-white dark:bg-[#141A29] border border-slate-200/90 dark:border-zinc-800 shadow-2xl">
        {/* Top Mode Accent Stripe */}
        <div className={`h-1 w-full shrink-0 transition-colors duration-300 ${topStripeClass}`} />

        {/* Compact Studio Header */}
        <div className="shrink-0 px-3.5 sm:px-4 py-2.5 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wide uppercase leading-none">
              <span className={accentTextClass}>{modeLabel}</span>
              <span className="text-slate-300 dark:text-zinc-600">·</span>
              <span className="text-slate-500 dark:text-zinc-400">{stageLabel}</span>
            </div>
            <h2
              id="unified-process-title"
              className="mt-1 text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-white truncate leading-tight"
            >
              {resolvedTitle}
            </h2>
            {contextSummary && contextSummary.trim() && (
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400 truncate leading-tight">
                {contextSummary}
              </p>
            )}
          </div>

          <div className="shrink-0 text-right">
            <div
              data-testid="unified-process-percent"
              className={`text-lg sm:text-xl font-extrabold tabular-nums leading-none transition-colors ${accentTextClass}`}
            >
              {progressPercent}%
            </div>
            <div className="mt-0.5 text-[10px] font-medium text-slate-500 dark:text-zinc-400 tabular-nums leading-none">
              {isFinishing
                ? 'Selesai'
                : typeof completedUnits === 'number' &&
                  typeof totalUnits === 'number' &&
                  totalUnits > 0
                ? `${Math.min(completedUnits, totalUnits)}/${totalUnits} ${unitLabel}`
                : `~${remainingSeconds} dtk`}
            </div>
          </div>
        </div>

        {/* Compact Center — Fits cleanly on mobile without scrolling; falls back to scroll only on extreme landscape viewports */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 sm:px-4 py-2.5 space-y-2.5">
          {/* Compact Creative Pipeline + Live Equalizer */}
          <div className="rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 px-3 py-2.5">
            <div className="flex items-center justify-between gap-1.5">
              {/* Node 1 */}
              <div className="flex flex-col items-center gap-0.5 w-16 shrink-0 text-center">
                <div className="w-7 h-7 rounded-lg bg-white dark:bg-[#141A29] border border-slate-200 dark:border-zinc-700 flex items-center justify-center text-slate-600 dark:text-zinc-300 shadow-xs">
                  <StartNodeIcon className="w-3.5 h-3.5" />
                </div>
                <span className="text-[9.5px] font-semibold text-slate-600 dark:text-zinc-400 leading-tight truncate max-w-full">
                  {copy.pipeline[0]}
                </span>
              </div>

              {/* Animated Track 1 -> 2 */}
              <div className="flex-1 h-1 bg-slate-200 dark:bg-zinc-800 rounded-full overflow-hidden relative mb-3">
                {!isFinishing ? (
                  <div
                    className={`absolute inset-y-0 w-1/2 rounded-full animate-studio-travel ${progressBarClass}`}
                  />
                ) : (
                  <div className="h-full w-full bg-emerald-500" />
                )}
              </div>

              {/* Node 2: Studio Core with Orbital Ring */}
              <div className="flex flex-col items-center gap-0.5 shrink-0 text-center">
                <div className="relative w-9 h-9 flex items-center justify-center">
                  {!isFinishing && (
                    <div
                      className={`absolute inset-0 rounded-full border-2 border-dashed animate-studio-orbit ${orbitBorderClass}`}
                    />
                  )}
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center shadow-xs transition-colors duration-300 ${accentSolidClass}`}
                  >
                    {isFinishing ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                  </div>
                </div>
                <span className={`text-[9.5px] font-bold leading-tight ${accentTextClass}`}>
                  {copy.pipeline[1]}
                </span>
              </div>

              {/* Animated Track 2 -> 3 */}
              <div className="flex-1 h-1 bg-slate-200 dark:bg-zinc-800 rounded-full overflow-hidden relative mb-3">
                {!isFinishing ? (
                  <div
                    className={`absolute inset-y-0 w-1/2 rounded-full animate-studio-travel ${progressBarClass}`}
                    style={{ animationDelay: '750ms' }}
                  />
                ) : (
                  <div className="h-full w-full bg-emerald-500" />
                )}
              </div>

              {/* Node 3 */}
              <div className="flex flex-col items-center gap-0.5 w-16 shrink-0 text-center">
                <div
                  className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-colors duration-300 shadow-xs ${
                    isFinishing
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-white dark:bg-[#141A29] border-slate-200 dark:border-zinc-700 text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  <EndNodeIcon className="w-3.5 h-3.5" />
                </div>
                <span className="text-[9.5px] font-semibold text-slate-600 dark:text-zinc-400 leading-tight truncate max-w-full">
                  {copy.pipeline[2]}
                </span>
              </div>
            </div>

            {/* Compact Equalizer & Live Rotating Micro-Caption */}
            <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-zinc-800/80 flex items-center justify-between gap-2.5">
              <div className="flex items-end gap-0.5 h-5 shrink-0 px-0.5" aria-hidden="true">
                {WAVE_BARS.map((bar, idx) => (
                  <span
                    key={idx}
                    className={`w-1 rounded-full ${bar.heightClass} ${waveBarClass} ${
                      isFinishing ? '' : 'animate-studio-wave'
                    }`}
                    style={isFinishing ? { transform: 'scaleY(0.55)' } : { animationDelay: bar.delay }}
                  />
                ))}
              </div>
              <p className="flex-1 min-w-0 text-[11px] font-medium text-slate-600 dark:text-zinc-300 truncate leading-tight">
                {liveCaption}
              </p>
            </div>
          </div>

          {/* Stable 0%-100% Progress Bar + 4 Compact Single-Line Steps */}
          <div className="space-y-2">
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPercent}
              aria-label={copy.title}
              className="w-full h-2 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden"
            >
              <div
                className={`relative h-full rounded-full transition-all duration-300 ease-out overflow-hidden ${progressBarClass}`}
                style={{ width: `${Math.max(4, progressPercent)}%` }}
              >
                {!isFinishing && (
                  <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/35 to-transparent animate-shimmer" />
                )}
              </div>
            </div>

            <div className="space-y-1">
              {copy.steps.map((stepText, idx) => {
                const isDone = isFinishing || idx < stageIndex;
                const isCurrent = !isFinishing && idx === stageIndex;
                return (
                  <div
                    key={idx}
                    className={`flex items-center gap-2 px-2 py-1 rounded-lg border text-[11px] transition-colors ${
                      isDone
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200/70 dark:border-emerald-800/50 text-emerald-800 dark:text-emerald-200 font-medium'
                        : isCurrent
                        ? `${accentBorderSoftClass} text-slate-900 dark:text-white font-semibold`
                        : 'bg-transparent border-transparent text-slate-400 dark:text-zinc-500'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                        isDone
                          ? 'bg-emerald-600 text-white'
                          : isCurrent
                          ? accentSolidClass
                          : 'bg-slate-200 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400'
                      }`}
                    >
                      {isDone ? (
                        <Check className="w-2.5 h-2.5" />
                      ) : isCurrent ? (
                        <Loader2 className="w-2.5 h-2.5 animate-spin" />
                      ) : (
                        <span className="text-[9px] font-bold">{idx + 1}</span>
                      )}
                    </div>
                    <span className="min-w-0 truncate leading-tight">{stepText}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Compact Entertaining Studio Tip Card */}
          {activeTip && (
            <div className="rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/80 dark:bg-zinc-900/60 px-3 py-2">
              <div className="flex items-center justify-between gap-2 mb-0.5">
                <div className="flex items-center gap-1.5 min-w-0 text-[10.5px] font-semibold">
                  <Lightbulb className="w-3 h-3 text-amber-500 shrink-0" />
                  <span className={accentTextClass}>Tips Studio</span>
                  <span className="text-slate-300 dark:text-zinc-600">·</span>
                  <span className="text-slate-500 dark:text-zinc-400 truncate">
                    {activeTip.label}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveTipIndex((prev) => (prev - 1 + copy.tips.length) % copy.tips.length)
                    }
                    aria-label="Tips sebelumnya"
                    className="w-6 h-6 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#141A29] flex items-center justify-center text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTipIndex((prev) => (prev + 1) % copy.tips.length)}
                    aria-label="Tips berikutnya"
                    className="w-6 h-6 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#141A29] flex items-center justify-center text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <p className="text-[11px] font-bold text-slate-800 dark:text-zinc-100 truncate">
                {activeTip.title}
              </p>
              <p className="mt-0.5 text-[10.5px] text-slate-600 dark:text-zinc-400 leading-snug line-clamp-2">
                {activeTip.body}
              </p>
            </div>
          )}
        </div>

        {/* Fixed Compact Footer with Cancel Action */}
        <div className="shrink-0 px-3.5 sm:px-4 py-2 border-t border-slate-100 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-[11px] font-medium text-slate-500 dark:text-zinc-400 min-w-0">
            {isFinishing ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            ) : (
              <Loader2 className={`w-3.5 h-3.5 animate-spin shrink-0 ${accentTextClass}`} />
            )}
            <span className="truncate">
              {isFinishing ? 'Hampir siap...' : 'Proses studio berjalan aktif'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
            {secondaryActionLabel && onSecondaryAction && !isFinishing && (
              <button
                type="button"
                data-testid="unified-process-secondary-btn"
                onClick={onSecondaryAction}
                className="interactive-btn shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#141A29] hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-bold text-slate-700 dark:text-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{secondaryActionLabel}</span>
              </button>
            )}
            {minimizable && !isFinishing && (
              <button
                type="button"
                data-testid="unified-process-minimize-btn"
                onClick={() => setMinimizedTaskKey(effectiveTaskKey)}
                className="interactive-btn shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#141A29] hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Perkecil</span>
              </button>
            )}
            {cancellable && onCancel && (
              <button
                type="button"
                data-testid="unified-process-cancel-btn"
                onClick={handleCancelClick}
                disabled={isFinishing}
                className="interactive-btn shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#141A29] hover:bg-rose-50 hover:border-rose-300 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:border-rose-800 dark:hover:text-rose-300 text-xs font-semibold text-slate-700 dark:text-zinc-200 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                <span>Batal</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
