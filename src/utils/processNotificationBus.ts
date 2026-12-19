/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { QueueState } from '../types/clipcut';
import { unlockFocusAudioContext } from './focusAudioProtocol';

export type ProcessCompletionEvent =
  | {
      kind: 'upload_done';
      count: number;
      label: string;
    }
  | {
      kind: 'render_done';
      completedCount: number;
      failedCount: number;
      label: string;
      campaignId?: string;
    };

export interface ActiveProcessSnapshot {
  activeUploadCount: number;
  activeRenderCount: number;
  activeLabel: string | null;
}

type EventListener = (event: ProcessCompletionEvent) => void;
type StatusListener = (snapshot: ActiveProcessSnapshot) => void;

const eventListeners = new Set<EventListener>();
const statusListeners = new Set<StatusListener>();

const seenActiveRenderJobIds = new Set<string>();
const notifiedCompletedRenderJobIds = new Set<string>();
const jobTitleMap = new Map<string, string>();
const jobCampaignMap = new Map<string, string>();

let currentActiveUploadCount = 0;
let currentActiveRenderCount = 0;
let currentActiveLabel: string | null = null;

function emitStatus(): void {
  const snapshot: ActiveProcessSnapshot = {
    activeUploadCount: currentActiveUploadCount,
    activeRenderCount: currentActiveRenderCount,
    activeLabel: currentActiveLabel,
  };
  statusListeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {
      // ignore listener errors
    }
  });
}

function emitEvent(event: ProcessCompletionEvent): void {
  eventListeners.forEach((cb) => {
    try {
      cb(event);
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribeProcessCompletion(listener: EventListener): () => void {
  eventListeners.add(listener);
  return () => {
    eventListeners.delete(listener);
  };
}

export function subscribeActiveProcessStatus(listener: StatusListener): () => void {
  statusListeners.add(listener);
  listener({
    activeUploadCount: currentActiveUploadCount,
    activeRenderCount: currentActiveRenderCount,
    activeLabel: currentActiveLabel,
  });
  return () => {
    statusListeners.delete(listener);
  };
}

export function setActiveUploadCount(count: number, label?: string): void {
  const safeCount = Math.max(0, Math.round(count));
  if (safeCount > 0) {
    unlockFocusAudioContext();
  }
  currentActiveUploadCount = safeCount;
  if (safeCount > 0) {
    currentActiveLabel = label || `Mengunggah ${safeCount} berkas`;
  } else if (currentActiveRenderCount === 0) {
    currentActiveLabel = null;
  }
  emitStatus();
}

export function notifyUploadBatchCompleted(count: number, label?: string): void {
  if (count <= 0) return;
  currentActiveUploadCount = 0;
  if (currentActiveRenderCount === 0) {
    currentActiveLabel = null;
  }
  emitStatus();
  emitEvent({
    kind: 'upload_done',
    count,
    label: label || `${count} berkas selesai diunggah`,
  });
}

/**
 * Inspects a ClipCut render queue snapshot and emits a single 'render_done'
 * notification event when previously active jobs finish rendering.
 */
export function reportQueueSnapshotForNotifications(queue: QueueState | null | undefined): void {
  if (!queue || !Array.isArray(queue.jobs)) return;

  const activeJobs = queue.jobs.filter(
    (j) => j.status === 'queued' || j.status === 'running'
  );
  for (const job of activeJobs) {
    seenActiveRenderJobIds.add(job.id);
    if (job.video_title) {
      jobTitleMap.set(job.id, job.video_title);
    }
    if (job.campaign_id) {
      jobCampaignMap.set(job.id, job.campaign_id);
    }
  }

  if (activeJobs.length > 0) {
    unlockFocusAudioContext();
  }

  const nextActiveCount = activeJobs.length;
  const runningJob = activeJobs.find((j) => j.status === 'running') || activeJobs[0];
  const nextLabel =
    nextActiveCount > 0
      ? runningJob?.video_title
        ? `Render: ${runningJob.video_title}`
        : `Merender ${nextActiveCount} video`
      : null;

  if (
    nextActiveCount !== currentActiveRenderCount ||
    nextLabel !== currentActiveLabel
  ) {
    currentActiveRenderCount = nextActiveCount;
    if (nextLabel) {
      currentActiveLabel = nextLabel;
    } else if (currentActiveUploadCount === 0) {
      currentActiveLabel = null;
    }
    emitStatus();
  }

  // Only emit completion notification once the active batch drains to 0, or per finished batch
  if (nextActiveCount > 0 || seenActiveRenderJobIds.size === 0) return;

  let newlyCompleted = 0;
  let newlyFailed = 0;
  let lastTitle = '';
  let lastCampaignId = '';

  for (const job of queue.jobs) {
    if (!seenActiveRenderJobIds.has(job.id)) continue;
    if (notifiedCompletedRenderJobIds.has(job.id)) continue;
    if (job.status === 'completed') {
      notifiedCompletedRenderJobIds.add(job.id);
      seenActiveRenderJobIds.delete(job.id);
      newlyCompleted += 1;
      lastTitle = job.video_title || jobTitleMap.get(job.id) || lastTitle;
      lastCampaignId = job.campaign_id || jobCampaignMap.get(job.id) || lastCampaignId;
    } else if (job.status === 'failed' || job.status === 'skipped') {
      notifiedCompletedRenderJobIds.add(job.id);
      seenActiveRenderJobIds.delete(job.id);
      if (job.status === 'failed') {
        newlyFailed += 1;
        lastCampaignId = job.campaign_id || jobCampaignMap.get(job.id) || lastCampaignId;
      }
    }
  }

  if (newlyCompleted > 0 || newlyFailed > 0) {
    const label =
      newlyCompleted === 1 && newlyFailed === 0 && lastTitle
        ? `Render "${lastTitle}" selesai`
        : newlyCompleted > 0 && newlyFailed === 0
          ? `${newlyCompleted} video selesai dirender`
          : newlyCompleted > 0
            ? `${newlyCompleted} video selesai dirender (${newlyFailed} gagal)`
            : `${newlyFailed} render gagal diproses`;

    emitEvent({
      kind: 'render_done',
      completedCount: newlyCompleted,
      failedCount: newlyFailed,
      label,
      ...(lastCampaignId ? { campaignId: lastCampaignId } : {}),
    });
  }
}
