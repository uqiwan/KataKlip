/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  History,
  Lock,
} from 'lucide-react';
import type { AppMode } from '../types/creator';
import {
  STEP_NAV_ITEMS,
  getStepVisualState,
  type StepNavNumber,
} from '../utils/stepNavState';
import { GLOBAL_LAYOUT_IDS } from '../utils/globalDesignTokens';

export interface StepNavAction {
  step: StepNavNumber;
  onClick: () => void;
  disabled: boolean;
  /** Tahap belum tercapai: tetap bisa diklik untuk umpan balik validasi, tanpa menjalankan aksi. */
  locked?: boolean;
  title: string;
  isBusy?: boolean;
  busyLabel?: string;
  testId?: string;
}

export interface SubStepNavItem {
  id: 'setup' | 'results';
  numberLabel: string;
  label: string;
  active: boolean;
  completed: boolean;
  unlocked: boolean;
  isBusy?: boolean;
  onClick: () => void;
}

export interface GlobalWorkflowNavProps {
  ariaLabel: string;
  currentStep: StepNavNumber;
  mode?: AppMode | null;
  steps: [StepNavAction, StepNavAction, StepNavAction, StepNavAction, StepNavAction];
  /** 'topbar' for mobile/tablet (<lg), 'sidebar' for desktop left rail (lg+) */
  variant?: 'topbar' | 'sidebar';
  onSwitchModeDirect?: (mode: AppMode) => void;
  onOpenModeSelector?: () => void;
  onOpenHistory?: () => void;
  historyCount?: number;
  /** Collapses mobile 5-step bar into a 1-line context bar when deep-editing in Step 5 ('editor') */
  isDeepEditorFocus?: boolean;
  deepEditorTitle?: string;
  onExitDeepEditor?: () => void;
  /** Desktop sidebar-only sub-steps shown under Step 5 (Visual & Render) */
  stage5SubSteps?: SubStepNavItem[];
}

/**
 * Dual-mode adaptive workflow navigation:
 * - Mobile / Tablet (<lg): Slim Top Stepper directly beneath Header (leaving the bottom strictly for 1 Action Bar).
 * - Desktop (lg+): Clean Left Sidebar Rail with vertical 5-step progress, quick Mode Switch, and History shortcut.
 */
export const GlobalWorkflowNav: React.FC<GlobalWorkflowNavProps> = ({
  ariaLabel,
  currentStep,
  mode = 'affiliate',
  steps,
  variant = 'topbar',
  onOpenHistory,
  historyCount = 0,
  isDeepEditorFocus = false,
  deepEditorTitle,
  onExitDeepEditor,
  stage5SubSteps,
}) => {
  const isCreator = mode === 'creator';

  const activeBadgeCls = isCreator
    ? 'bg-violet-600 text-white shadow-2xs'
    : 'bg-blue-600 text-white shadow-2xs';

  const activeSurfaceCls = isCreator
    ? 'bg-violet-50/90 dark:bg-violet-950/45 border-violet-200/90 dark:border-violet-800/70 text-violet-800 dark:text-violet-200'
    : 'bg-blue-50/90 dark:bg-blue-950/45 border-blue-200/90 dark:border-sky-800/70 text-blue-800 dark:text-sky-200';

  const activeTextCls = isCreator
    ? 'text-violet-700 dark:text-violet-300'
    : 'text-blue-700 dark:text-sky-300';

  const completedConnectorCls = 'bg-emerald-500/70 dark:bg-emerald-500/60';
  const defaultConnectorCls = 'bg-slate-200 dark:bg-zinc-800';

  // ===========================================================================
  // VARIANT A: MOBILE / TABLET SLIM TOP STEPPER (<lg)
  // ===========================================================================
  if (variant === 'topbar') {
    if (isDeepEditorFocus && onExitDeepEditor) {
      return (
        <div
          id={GLOBAL_LAYOUT_IDS.workflowNavTopbar}
          data-testid="global-workflow-nav-topbar"
          className="lg:hidden w-full border-b border-slate-200/80 dark:border-zinc-800/90 bg-white/94 dark:bg-[#0D1322]/94 backdrop-blur-md"
        >
          <div className="max-w-6xl mx-auto px-3 sm:px-5 h-10 flex items-center justify-between gap-2">
            <button
              type="button"
              data-testid="clipcut-deep-editor-back-btn"
              onClick={onExitDeepEditor}
              className="min-h-[34px] px-2 -ml-1.5 rounded-lg text-xs font-bold text-[#0F1E45] dark:text-white hover:bg-slate-100 dark:hover:bg-zinc-800/70 inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span>Hasil &amp; Render</span>
            </button>

            <div className="min-w-0 flex items-center gap-1.5 text-[11px] font-semibold">
              {deepEditorTitle && (
                <span className="text-slate-600 dark:text-zinc-300 truncate max-w-[165px] sm:max-w-xs">
                  {deepEditorTitle}
                </span>
              )}
              <span className={`font-extrabold tabular-nums shrink-0 ${activeTextCls}`}>
                05/05
              </span>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div
        id={GLOBAL_LAYOUT_IDS.workflowNavTopbar}
        data-testid="global-workflow-nav-topbar"
        className="lg:hidden w-full border-b border-slate-200/80 dark:border-zinc-800/90 bg-white/94 dark:bg-[#0D1322]/94 backdrop-blur-md select-none"
      >
        <nav
          aria-label={ariaLabel}
          className="max-w-6xl mx-auto px-2 sm:px-5 py-1 flex items-center justify-between gap-1"
        >
          {steps.map((action, index) => {
            const theme = STEP_NAV_ITEMS[index];
            const visualState = getStepVisualState(action.step, currentStep);
            const isActive = visualState === 'active';
            const isCompleted = visualState === 'completed';

            const labelText =
              action.isBusy && isActive && action.busyLabel ? action.busyLabel : theme.label;

            return (
              <React.Fragment key={action.step}>
                <button
                  type="button"
                  data-testid={action.testId ? `${action.testId}-topbar` : undefined}
                  data-step-number={action.step}
                  data-step-state={visualState}
                  onClick={action.onClick}
                  disabled={action.disabled}
                  aria-current={isActive ? 'step' : undefined}
                  aria-disabled={action.locked || undefined}
                  aria-label={`${action.step}. ${theme.label}${action.locked ? ' (terkunci)' : ''}`}
                  title={action.title}
                  className={`group min-h-[34px] rounded-xl px-1.5 sm:px-2.5 flex items-center justify-center gap-1.5 border transition-all duration-150 ${
                    isActive
                      ? `${activeSurfaceCls} px-2 sm:px-2.5 shrink-0`
                      : isCompleted
                        ? 'border-transparent text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/30 shrink-0 sm:flex-1 sm:min-w-0'
                        : 'border-transparent text-slate-500 dark:text-zinc-400 hover:bg-slate-100/70 dark:hover:bg-zinc-800/50 shrink-0 sm:flex-1 sm:min-w-0'
                  } ${
                    action.disabled
                      ? 'cursor-not-allowed opacity-45'
                      : action.locked
                        ? 'opacity-55 cursor-pointer active:scale-[0.98]'
                        : action.isBusy && isActive
                          ? 'cursor-wait'
                          : 'cursor-pointer active:scale-[0.98]'
                  }`}
                >
                  <span
                    className={`w-[18px] h-[18px] rounded-full flex items-center justify-center text-[10px] font-extrabold leading-none tabular-nums shrink-0 ${
                      isActive
                        ? activeBadgeCls
                        : isCompleted
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200/90 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                    }`}
                  >
                    {action.isBusy && isActive ? (
                      <span className="w-2.5 h-2.5 border-2 border-white/35 border-t-white rounded-full animate-spin" />
                    ) : isCompleted ? (
                      <Check className="w-2.5 h-2.5 stroke-[3]" aria-hidden="true" />
                    ) : (
                      action.step
                    )}
                  </span>

                  <span
                    className={`text-[11px] leading-none whitespace-nowrap ${
                      isActive
                        ? 'font-bold inline'
                        : isCompleted
                          ? 'font-semibold hidden sm:inline truncate'
                          : 'font-medium hidden sm:inline truncate'
                    }`}
                  >
                    {labelText}
                  </span>
                </button>

                {index < steps.length - 1 && (
                  <div
                    aria-hidden="true"
                    className={`h-[1.5px] flex-1 min-w-[4px] max-w-[20px] rounded-full transition-colors ${
                      isCompleted ? completedConnectorCls : defaultConnectorCls
                    }`}
                  />
                )}
              </React.Fragment>
            );
          })}
        </nav>
      </div>
    );
  }

  // ===========================================================================
  // VARIANT B: DESKTOP FULL-HEIGHT LEFT SIDEBAR RAIL (lg+)
  // ===========================================================================
  return (
    <aside
      id={GLOBAL_LAYOUT_IDS.workflowNavSidebar}
      data-testid="global-workflow-nav"
      aria-label={ariaLabel}
      className="hidden lg:flex lg:flex-col w-[240px] shrink-0 select-none bg-white/88 dark:bg-[#111726]/92 backdrop-blur-md border-r border-slate-200/85 dark:border-zinc-800/85"
    >
      <div className="sticky top-[61px] min-h-[calc(100dvh-61px)] max-h-[calc(100dvh-61px)] overflow-y-auto px-3.5 py-4 flex flex-col justify-between gap-4">
        <div className="space-y-3">
          {/* Section Heading */}
          <div className="px-2 flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
              Tahap Kerja
            </span>
            <span className={`text-[11px] font-extrabold tabular-nums ${activeTextCls}`}>
              0{currentStep}/05
            </span>
          </div>

          {/* 5 Vertical Steps */}
          <nav aria-label={ariaLabel} className="space-y-1">
            {steps.map((action, index) => {
              const theme = STEP_NAV_ITEMS[index];
              const visualState = getStepVisualState(action.step, currentStep);
              const isActive = visualState === 'active';
              const isCompleted = visualState === 'completed';

              const labelText =
                action.isBusy && isActive && action.busyLabel ? action.busyLabel : theme.label;

              const showStage5Subs =
                action.step === 5 &&
                isActive &&
                Array.isArray(stage5SubSteps) &&
                stage5SubSteps.length > 0;

              return (
                <div key={action.step} className="space-y-1">
                  <button
                    type="button"
                    data-testid={action.testId}
                    data-step-number={action.step}
                    data-step-state={visualState}
                    onClick={action.onClick}
                    disabled={action.disabled}
                    aria-current={isActive ? 'step' : undefined}
                    aria-disabled={action.locked || undefined}
                    title={action.title}
                    className={`group w-full min-h-[42px] px-2.5 py-2 rounded-xl border flex items-center gap-2.5 text-left transition-all duration-150 ${
                      isActive
                        ? activeSurfaceCls
                        : 'border-transparent hover:bg-slate-100/80 dark:hover:bg-zinc-800/55 text-slate-700 dark:text-zinc-300'
                    } ${
                      action.disabled
                        ? 'cursor-not-allowed opacity-45 hover:bg-transparent dark:hover:bg-transparent'
                        : action.locked
                          ? 'opacity-55 cursor-pointer'
                          : action.isBusy && isActive
                          ? 'cursor-wait'
                          : 'cursor-pointer active:scale-[0.99]'
                    }`}
                  >
                    <span
                      data-testid={
                        action.testId ? `${action.testId}-badge` : `step-nav-badge-${action.step}`
                      }
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-extrabold leading-none tabular-nums shrink-0 transition-colors ${
                        isActive
                          ? activeBadgeCls
                          : isCompleted
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400'
                      }`}
                    >
                      {action.isBusy && isActive ? (
                        <span className="w-3 h-3 border-2 border-white/35 border-t-white rounded-full animate-spin" />
                      ) : isCompleted ? (
                        <Check className="w-3.5 h-3.5 stroke-[2.75]" aria-hidden="true" />
                      ) : action.disabled ? (
                        <Lock className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        action.step
                      )}
                    </span>

                    <span
                      className={`flex-1 min-w-0 text-[13px] leading-none truncate whitespace-nowrap ${
                        isActive
                          ? 'font-bold'
                          : isCompleted
                            ? 'font-semibold text-[#0F1E45] dark:text-zinc-100'
                            : 'font-medium text-slate-600 dark:text-zinc-400'
                      }`}
                    >
                      {labelText}
                    </span>

                    {isActive && (
                      <ChevronRight className={`w-3.5 h-3.5 shrink-0 ${activeTextCls}`} aria-hidden="true" />
                    )}
                  </button>

                  {showStage5Subs && (
                    <div
                      data-testid="sidebar-stage5-substeps"
                      role="group"
                      aria-label="Sub-tahapan Visual & Render"
                      className="ml-5 pl-3 border-l border-slate-200 dark:border-zinc-800 space-y-0.5 py-0.5"
                    >
                      {stage5SubSteps.map((sub) => (
                        <button
                          key={sub.id}
                          type="button"
                          data-testid={`sidebar-stage5-sub-${sub.id}`}
                          aria-current={sub.active ? 'step' : undefined}
                          aria-disabled={!sub.unlocked || undefined}
                          onClick={sub.onClick}
                          className={`w-full min-h-[34px] px-2.5 py-1.5 rounded-lg flex items-center gap-2 text-left text-xs transition-colors ${
                            sub.active
                              ? isCreator
                                ? 'bg-violet-500/10 text-violet-700 dark:bg-violet-400/15 dark:text-violet-200 font-bold cursor-default'
                                : 'bg-blue-500/10 text-blue-700 dark:bg-sky-400/15 dark:text-sky-200 font-bold cursor-default'
                              : sub.unlocked
                                ? 'text-slate-600 dark:text-zinc-300 hover:bg-slate-100/80 dark:hover:bg-zinc-800/55 font-medium cursor-pointer'
                                : 'text-slate-400 dark:text-zinc-500 opacity-65 cursor-pointer'
                          }`}
                        >
                          <span
                            className={`w-[18px] h-[18px] rounded-full flex items-center justify-center text-[10px] font-bold tabular-nums shrink-0 ${
                              sub.completed
                                ? 'bg-emerald-600 text-white'
                                : sub.active
                                  ? activeBadgeCls
                                  : 'bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400'
                            }`}
                          >
                            {sub.completed ? (
                              <Check className="w-2.5 h-2.5 stroke-[3]" aria-hidden="true" />
                            ) : sub.isBusy && sub.active ? (
                              <span className="w-2 h-2 border-2 border-white/35 border-t-white rounded-full animate-spin" />
                            ) : !sub.unlocked ? (
                              <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                            ) : (
                              sub.numberLabel
                            )}
                          </span>
                          <span className="truncate whitespace-nowrap">{sub.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </div>

        {/* Single Primary Workspace Shortcut at Lower Rail (Mode switch & Home live in Header) */}
        {onOpenHistory && (
          <div className="pt-3 border-t border-slate-200/80 dark:border-zinc-800/90 space-y-1">
            <button
              type="button"
              data-testid="sidebar-history-btn"
              onClick={onOpenHistory}
              className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-100/80 dark:hover:bg-zinc-800/55 hover:text-[#0F1E45] dark:hover:text-white cursor-pointer transition-colors"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <History className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 shrink-0" />
                <span className="truncate whitespace-nowrap">Pusat Proyek</span>
              </span>
              <span className="text-[11px] font-bold text-slate-400 dark:text-zinc-500 tabular-nums shrink-0">
                {historyCount}
              </span>
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
