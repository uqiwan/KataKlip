/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { AppMode } from '../types/creator';
import type { StepNavNumber } from '../utils/stepNavState';
import {
  getModeAccentTokens,
  getStepPageHeaderCopy,
  shouldShowStepHeaderMeta,
} from '../utils/globalDesignTokens';

interface StepPageHeaderProps {
  mode: AppMode;
  step: StepNavNumber;
  titleOverride?: string;
  descriptionOverride?: string;
  rightSlot?: React.ReactNode;
}

/**
 * Clean single-row editorial studio header across all workflow pages:
 * - Left: page name (e.g. "Edit Video") without repeating mode label already shown in global Header
 */
export const StepPageHeader: React.FC<StepPageHeaderProps> = ({
  mode,
  step,
  titleOverride,
  descriptionOverride,
  rightSlot,
}) => {
  const defaults = getStepPageHeaderCopy(mode, step);
  const showMeta = shouldShowStepHeaderMeta(mode);
  const accent = getModeAccentTokens(mode);

  return (
    <header
      data-testid={`step-page-header-${step}`}
      className="px-0.5 pt-0.5 pb-0.5"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex items-center gap-2">
          <h2 className="text-[21px] sm:text-[26px] font-extrabold tracking-[-0.025em] leading-[1.12] text-balance truncate">
            {titleOverride ? (
              <span className="text-[#0F1E45] dark:text-white">{titleOverride}</span>
            ) : (
              <>
                <span className="text-[#0F1E45] dark:text-white">{defaults.titleLead} </span>
                <span className={accent.textAccent}>{defaults.titleAccent}</span>
              </>
            )}
          </h2>
          {rightSlot && <div className="shrink-0">{rightSlot}</div>}
        </div>
      </div>

      <div
        aria-hidden="true"
        className={`mt-1.5 w-8 h-[2.5px] rounded-full ${
          mode === 'creator'
            ? 'bg-violet-600 dark:bg-violet-400'
            : 'bg-blue-600 dark:bg-sky-400'
        }`}
      />

      {(descriptionOverride || showMeta) && (
        <p className="mt-1.5 text-xs sm:text-sm font-medium text-slate-600 dark:text-zinc-400 leading-snug">
          {descriptionOverride || defaults.description}
        </p>
      )}
    </header>
  );
};
