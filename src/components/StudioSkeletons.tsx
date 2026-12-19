/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { AppMode } from '../types/creator';
import { GLOBAL_THEME_SURFACES } from '../utils/globalDesignTokens';

interface BriefSkeletonPreviewProps {
  mode: AppMode;
  compact?: boolean;
}

export const BriefSkeletonPreview: React.FC<BriefSkeletonPreviewProps> = ({
  mode,
  compact = false,
}) => {
  const isCreator = mode === 'creator';
  const accentPill = isCreator
    ? 'bg-violet-100 dark:bg-violet-950/60 border-violet-200 dark:border-violet-800/60 text-violet-700 dark:text-violet-300'
    : 'bg-blue-100 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800/60 text-blue-700 dark:text-blue-300';
  const accentBtn = isCreator
    ? 'bg-violet-600/20 dark:bg-violet-500/25'
    : 'bg-blue-600/20 dark:bg-blue-500/25';

  return (
    <div
      data-testid="brief-skeleton-preview"
      aria-hidden="true"
      className={`${GLOBAL_THEME_SURFACES.card} ${
        compact ? 'p-3 space-y-2.5' : 'p-4 sm:p-5 space-y-3.5'
      } text-left animate-pulse`}
    >
      {/* Header placeholder */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-zinc-800">
        <div className="flex items-center gap-2 min-w-0">
          <div className={`w-7 h-7 rounded-lg shrink-0 ${accentBtn}`} />
          <div className="space-y-1.5">
            <div className="h-3 w-32 sm:w-44 rounded-md bg-slate-200 dark:bg-zinc-800" />
            <div className="h-2 w-20 rounded-md bg-slate-100 dark:bg-zinc-800/70" />
          </div>
        </div>
        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${accentPill}`}>
          Brief AI
        </span>
      </div>

      {/* Field rows */}
      <div className={`grid grid-cols-1 ${compact ? 'gap-2' : 'sm:grid-cols-2 gap-3'}`}>
        <div className="space-y-1.5 p-2.5 rounded-xl bg-slate-50/90 dark:bg-zinc-900/70 border border-slate-200/70 dark:border-zinc-800">
          <div className="h-2 w-20 rounded bg-slate-200 dark:bg-zinc-800" />
          <div className="h-3 w-4/5 rounded bg-slate-200/90 dark:bg-zinc-700/80" />
          <div className="h-2.5 w-3/5 rounded bg-slate-200/70 dark:bg-zinc-800" />
        </div>
        {!compact && (
          <div className="space-y-1.5 p-2.5 rounded-xl bg-slate-50/90 dark:bg-zinc-900/70 border border-slate-200/70 dark:border-zinc-800">
            <div className="h-2 w-24 rounded bg-slate-200 dark:bg-zinc-800" />
            <div className="h-3 w-5/6 rounded bg-slate-200/90 dark:bg-zinc-700/80" />
            <div className="h-2.5 w-2/3 rounded bg-slate-200/70 dark:bg-zinc-800" />
          </div>
        )}
      </div>

      {/* Bullet chips */}
      <div className="flex flex-wrap gap-1.5">
        <span className="h-5 w-20 rounded-lg bg-slate-100 dark:bg-zinc-800" />
        <span className="h-5 w-28 rounded-lg bg-slate-100 dark:bg-zinc-800" />
        <span className="h-5 w-24 rounded-lg bg-slate-100 dark:bg-zinc-800" />
      </div>
    </div>
  );
};

interface ScriptSkeletonPreviewProps {
  mode: AppMode;
  scriptCount?: number;
  compact?: boolean;
}

export const ScriptSkeletonPreview: React.FC<ScriptSkeletonPreviewProps> = ({
  mode,
  scriptCount = 3,
  compact = false,
}) => {
  const isCreator = mode === 'creator';
  const pillCount = Math.max(1, Math.min(compact ? 3 : 5, scriptCount));

  const activePillCls = isCreator
    ? 'bg-violet-600 text-white border-violet-600'
    : 'bg-blue-600 text-white border-blue-600';
  const activeTabCls = isCreator
    ? 'bg-white dark:bg-[#141A29] text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800/70 shadow-2xs'
    : 'bg-white dark:bg-[#141A29] text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/70 shadow-2xs';
  const primaryCtaWire = isCreator
    ? 'bg-violet-600/20 dark:bg-violet-500/25 border-violet-300/60 dark:border-violet-700/50'
    : 'bg-blue-600/20 dark:bg-blue-500/25 border-blue-300/60 dark:border-blue-700/50';

  return (
    <div
      data-testid="script-skeleton-preview"
      aria-hidden="true"
      className={`${compact ? 'space-y-2' : 'space-y-3'} text-left animate-pulse`}
    >
      {/* Switcher pills wireframe */}
      {pillCount > 1 && (
        <div className="flex items-center gap-1.5 overflow-hidden">
          {Array.from({ length: pillCount }).map((_, idx) => (
            <span
              key={idx}
              className={`inline-flex items-center h-7 px-2.5 rounded-lg text-[10px] font-bold border ${
                idx === 0
                  ? activePillCls
                  : 'bg-white dark:bg-[#141A29] text-slate-400 dark:text-zinc-500 border-slate-200/90 dark:border-zinc-800'
              }`}
            >
              {isCreator ? 'Versi' : 'Skrip'} {String(idx + 1).padStart(2, '0')}
            </span>
          ))}
        </div>
      )}

      {/* Studio Card Wireframe */}
      <div
        className={`${GLOBAL_THEME_SURFACES.card} ${
          compact ? 'p-3 space-y-2.5' : 'p-4 sm:p-5 space-y-3.5'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-zinc-800">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span
              className={`h-5 w-16 rounded-md ${
                isCreator
                  ? 'bg-violet-100 dark:bg-violet-950/60'
                  : 'bg-blue-100 dark:bg-blue-950/60'
              }`}
            />
            <span className="h-3.5 w-2/5 rounded-md bg-slate-200 dark:bg-zinc-800" />
          </div>
          <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-zinc-800 shrink-0" />
        </div>

        {/* 4 Segmented Tabs Wireframe */}
        <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 text-[10px] font-bold text-center">
          <span className={`py-1 px-1.5 rounded-lg border truncate ${activeTabCls}`}>
            Naskah
          </span>
          <span className="py-1 px-1.5 text-slate-400 dark:text-zinc-500 truncate">
            Visual
          </span>
          <span className="py-1 px-1.5 text-slate-400 dark:text-zinc-500 truncate">
            Voice Over
          </span>
          <span className="py-1 px-1.5 text-slate-400 dark:text-zinc-500 truncate">
            Caption
          </span>
        </div>

        {/* Script body lines */}
        <div className={`space-y-2 ${compact ? 'py-1' : 'py-2'}`}>
          <div className="h-3 w-11/12 rounded bg-slate-200 dark:bg-zinc-800" />
          <div className="h-3 w-full rounded bg-slate-200/85 dark:bg-zinc-800/80" />
          <div className="h-3 w-4/5 rounded bg-slate-200/75 dark:bg-zinc-800/70" />
          {!compact && (
            <>
              <div className="h-3 w-10/12 rounded bg-slate-100 dark:bg-zinc-800/60 pt-1" />
              <div className="h-3 w-3/4 rounded bg-slate-100 dark:bg-zinc-800/50" />
            </>
          )}
        </div>

        {/* Footer 2 primary action buttons + icon row */}
        <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-1">
            <span className={`h-8 sm:h-9 flex-1 max-w-[140px] rounded-xl border ${primaryCtaWire}`} />
            <span className="h-8 sm:h-9 w-24 rounded-xl bg-slate-100 dark:bg-zinc-800 border border-slate-200/80 dark:border-zinc-700" />
          </div>
          <div className="flex items-center gap-1">
            <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-zinc-800" />
            <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-zinc-800" />
          </div>
        </div>
      </div>
    </div>
  );
};
