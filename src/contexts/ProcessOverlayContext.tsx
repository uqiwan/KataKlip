/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { UnifiedProcessModal } from '../components/UnifiedProcessModal';
import type { ProcessMode, ProcessStage } from '../utils/processProgress';

export interface ProcessOverlayTaskConfig {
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
  onCancel?: () => void;
  /** Higher priority wins when two background + foreground processes run simultaneously */
  priority?: number;
}

interface InternalTaskEntry {
  id: string;
  seq: number;
  config: ProcessOverlayTaskConfig;
}

interface ProcessOverlayContextValue {
  upsertTask: (id: string, config: ProcessOverlayTaskConfig | null) => void;
}

const ProcessOverlayContext = createContext<ProcessOverlayContextValue | null>(null);

export const ProcessOverlayProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [tasks, setTasks] = useState<Record<string, InternalTaskEntry>>({});
  const seqRef = useRef(0);

  const upsertTask = useCallback((id: string, config: ProcessOverlayTaskConfig | null) => {
    setTasks((prev) => {
      const existing = prev[id];
      if (!config) {
        if (!existing) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      }
      seqRef.current += 1;
      return {
        ...prev,
        [id]: {
          id,
          seq: existing ? existing.seq : seqRef.current,
          config,
        },
      };
    });
  }, []);

  const activeEntry = useMemo(() => {
    const entries = Object.values(tasks) as InternalTaskEntry[];
    if (entries.length === 0) return null;
    entries.sort((a, b) => {
      const pDiff = (b.config.priority ?? 10) - (a.config.priority ?? 10);
      if (pDiff !== 0) return pDiff;
      return b.seq - a.seq;
    });
    return entries[0];
  }, [tasks]);

  // Remember the last active mode/stage briefly so closing fade-out animation (420ms) keeps consistent labels
  const lastConfigRef = useRef<ProcessOverlayTaskConfig>({
    mode: 'affiliate',
    stage: 'brief',
  });
  if (activeEntry) {
    lastConfigRef.current = activeEntry.config;
  }
  const activeConfig = activeEntry?.config ?? lastConfigRef.current;

  const ctxValue = useMemo(() => ({ upsertTask }), [upsertTask]);

  return (
    <ProcessOverlayContext.Provider value={ctxValue}>
      {children}
      <UnifiedProcessModal
        isOpen={Boolean(activeEntry)}
        taskKey={activeEntry?.id}
        mode={activeConfig.mode}
        stage={activeConfig.stage}
        titleOverride={activeConfig.titleOverride}
        subtitleOverride={activeConfig.subtitleOverride}
        contextSummary={activeConfig.contextSummary}
        sourceCount={activeConfig.sourceCount}
        scriptCount={activeConfig.scriptCount}
        durationSeconds={activeConfig.durationSeconds}
        completedUnits={activeConfig.completedUnits}
        totalUnits={activeConfig.totalUnits}
        externalPercent={activeConfig.externalPercent}
        liveStepText={activeConfig.liveStepText}
        unitLabel={activeConfig.unitLabel}
        cancellable={activeConfig.cancellable}
        minimizable={activeConfig.minimizable}
        secondaryActionLabel={activeConfig.secondaryActionLabel}
        onSecondaryAction={activeConfig.onSecondaryAction}
        onCancel={activeConfig.onCancel}
      />
    </ProcessOverlayContext.Provider>
  );
};

export function useProcessOverlay() {
  const ctx = useContext(ProcessOverlayContext);
  if (!ctx) {
    return {
      upsertTask: (_id: string, _config: ProcessOverlayTaskConfig | null) => {},
    };
  }
  return ctx;
}

/**
 * Declaratively registers a reactive boolean/progress task into the single global floating overlay.
 * Automatically unregisters on component unmount or when `task` becomes `null`.
 */
export function useRegisterProcessOverlay(
  taskId: string,
  task: ProcessOverlayTaskConfig | null
): void {
  const { upsertTask } = useProcessOverlay();
  const onCancelRef = useRef(task?.onCancel);
  onCancelRef.current = task?.onCancel;
  const onSecondaryActionRef = useRef(task?.onSecondaryAction);
  onSecondaryActionRef.current = task?.onSecondaryAction;

  const isActive = Boolean(task);
  const mode = task?.mode ?? 'affiliate';
  const stage = task?.stage ?? 'brief';
  const titleOverride = task?.titleOverride;
  const subtitleOverride = task?.subtitleOverride;
  const contextSummary = task?.contextSummary;
  const sourceCount = task?.sourceCount;
  const scriptCount = task?.scriptCount;
  const durationSeconds = task?.durationSeconds;
  const completedUnits = task?.completedUnits;
  const totalUnits = task?.totalUnits;
  const externalPercent = task?.externalPercent;
  const liveStepText = task?.liveStepText;
  const unitLabel = task?.unitLabel;
  const cancellable = task?.cancellable;
  const minimizable = task?.minimizable;
  const secondaryActionLabel = task?.secondaryActionLabel;
  const priority = task?.priority;
  const hasOnCancel = Boolean(task?.onCancel);
  const hasSecondaryAction = Boolean(task?.onSecondaryAction);

  useEffect(() => {
    if (!isActive) {
      upsertTask(taskId, null);
      return;
    }
    upsertTask(taskId, {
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
      unitLabel,
      cancellable,
      minimizable,
      secondaryActionLabel,
      priority,
      onSecondaryAction: hasSecondaryAction ? () => onSecondaryActionRef.current?.() : undefined,
      onCancel: hasOnCancel ? () => onCancelRef.current?.() : undefined,
    });
  }, [
    upsertTask,
    taskId,
    isActive,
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
    unitLabel,
    cancellable,
    minimizable,
    secondaryActionLabel,
    priority,
    hasSecondaryAction,
    hasOnCancel,
  ]);

  useEffect(() => {
    return () => {
      upsertTask(taskId, null);
    };
  }, [upsertTask, taskId]);
}
