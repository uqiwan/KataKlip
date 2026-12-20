/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  FolderKanban,
  FolderPlus,
  Loader2,
  Lock,
  SlidersHorizontal,
} from 'lucide-react';
import { clipcutApi, subscribeLocalQueue } from '../../services/clipcutApi';
import type {
  CampaignDetailResponse,
  CampaignSummary,
  ProjectTemplate,
  QueueState,
} from '../../types/clipcut';
import {
  getActiveClipcutEngineInfo,
  getRuntimeLocalFallbackReason,
  isLocalClipcutMode,
  setRuntimeLocalFallback,
  subscribeRuntimeLocalFallback,
} from '../../services/clipcutLocalMode';
import { hasCustomBackendUrl, isMobileApp, testBackendConnection } from '../../utils/api';
import { GLOBAL_THEME_SURFACES } from '../../utils/globalDesignTokens';
import {
  type ClipCutLegacyStep,
  type ClipCutSubStage,
  normalizeClipCutSubStage,
  resolveClipCutSmartLandingStage,
  resolveClipCutStageAvailability,
} from '../../utils/stepNavState';
import { useRegisterProcessOverlay } from '../../contexts/ProcessOverlayContext';
import { reportQueueSnapshotForNotifications } from '../../utils/processNotificationBus';
import { ClipCutCampaignModal } from './ClipCutCampaignModal';
import {
  ClipCutExpressWorkspace,
  type ClipCutExpressSyncInfo,
} from './ClipCutExpressWorkspace';
import { ClipCutQueuePanel } from './ClipCutQueuePanel';
import { ClipCutSettingsModal } from './ClipCutSettingsModal';
import { ClipCutDirectManualEditor } from './ClipCutDirectManualEditor';
import {
  type ClipCutToastItem,
  ConfirmModal,
  ToastStack,
} from './ClipCutUiPrimitives';
import { ClipCutVideoListTab } from './ClipCutVideoListTab';

export interface ClipCutInitialTarget {
  campaignId: string;
  videoId?: string | null;
  step?: ClipCutLegacyStep;
  patternPromptToken?: number;
  navToken?: number;
}

interface ClipCutSuiteProps {
  isOpen: boolean;
  initialTarget?: ClipCutInitialTarget | null;
  onCloseSuite: () => void;
  embedded?: boolean;
  modeAccent?: 'affiliate' | 'creator';
  onBackToScripts?: () => void;
  onOpenProjectHub?: () => void;
  onSwitchCampaign?: (campaignId: string) => void;
  expressSyncInfo?: ClipCutExpressSyncInfo;
  onStepStateChange?: (info: {
    isDeepEditor: boolean;
    title?: string;
    onBackToResults?: () => void;
  }) => void;
  onRegisterBackHandler?: (handler: (() => boolean) | null) => void;
}

export const ClipCutSuite: React.FC<ClipCutSuiteProps> = ({
  isOpen,
  initialTarget,
  onCloseSuite,
  embedded: _embedded = true,
  modeAccent = 'affiliate',
  onOpenProjectHub,
  onSwitchCampaign,
  expressSyncInfo,
  onStepStateChange,
  onRegisterBackHandler,
}) => {
  const [view, setView] = useState<'campaign' | 'queue'>('campaign');
  const [step, setStep] = useState<ClipCutSubStage>(() =>
    normalizeClipCutSubStage(initialTarget?.step, Boolean(initialTarget?.videoId))
  );
  const [defaultBankExpanded, setDefaultBankExpanded] = useState<boolean>(
    initialTarget?.step === 'bank'
  );

  const [campaignsLoading, setCampaignsLoading] = useState(true);
  const [campaignsList, setCampaignsList] = useState<CampaignSummary[]>([]);
  const [templates, setTemplates] = useState<ProjectTemplate[]>([]);

  const [activeCampaignId, setActiveCampaignId] = useState<string | null>(
    initialTarget?.campaignId || null
  );
  const [campaignDetail, setCampaignDetail] = useState<CampaignDetailResponse | null>(null);
  const [activeVideoId, setActiveVideoId] = useState<string | null>(
    initialTarget?.videoId || null
  );
  const [lastRenderedVideoId, setLastRenderedVideoId] = useState<string | null>(null);

  const [queue, setQueue] = useState<QueueState>({
    status: 'idle',
    pause_after_current: false,
    anti_sleep: false,
    active_job_id: null,
    jobs: [],
    updated_at: '',
  });

  const [campaignModalOpen, setCampaignModalOpen] = useState(false);
  const [editingCampaign, setEditingCampaign] = useState<CampaignSummary | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [studioQualityPreset, setStudioQualityPreset] = useState<string>('cepat_720p');
  const [localFallbackReason, setLocalFallbackReason] = useState<string | null>(() =>
    getRuntimeLocalFallbackReason()
  );
  const [toasts, setToasts] = useState<ClipCutToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    danger?: boolean;
    onConfirm: () => void;
  }>({ open: false, title: '', message: '', onConfirm: () => {} });

  const smartLandedKeyRef = useRef<string | null>(null);
  const queueJobsRef = useRef<QueueState['jobs']>([]);
  const queueFingerprintRef = useRef<string>('');
  const effectiveStepRef = useRef<ClipCutSubStage>('setup');
  queueJobsRef.current = queue.jobs;

  const commitQueueIfChanged = useCallback((next: QueueState) => {
    const fp = `${next.status}|${next.active_job_id || ''}|${next.pause_after_current ? 1 : 0}|${next.anti_sleep ? 1 : 0}|${next.jobs
      .map((j) => `${j.id}:${j.status}:${Math.round(j.progress_pct || 0)}:${j.step || ''}`)
      .join(';')}`;
    if (fp === queueFingerprintRef.current) return;
    queueFingerprintRef.current = fp;
    setQueue(next);
  }, []);

  const notify = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(
      () => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      },
      type === 'error' ? 3200 : 1800
    );
  }, []);

  const refreshStudioQualitySummary = useCallback(async () => {
    try {
      const res = await clipcutApi.getStudioSettings();
      if (res?.studio_settings?.render_quality_preset) {
        setStudioQualityPreset(res.studio_settings.render_quality_preset);
      }
    } catch {
      // keep default summary label
    }
  }, []);

  const refreshHub = useCallback(async () => {
    setCampaignsLoading(true);
    try {
      const res = await clipcutApi.listCampaigns();
      setCampaignsList(Array.isArray(res.campaigns) ? res.campaigns : []);
      setTemplates(res.templates);
    } catch (err: any) {
      notify(err.message || 'Gagal memuat proyek video KataKlip', 'error');
    } finally {
      setCampaignsLoading(false);
    }
  }, [notify]);

  const refreshQueue = useCallback(async (): Promise<QueueState | null> => {
    try {
      const q = await clipcutApi.getQueue();
      commitQueueIfChanged(q);
      return q;
    } catch {
      return null;
    }
  }, [commitQueueIfChanged]);

  const refreshCampaignDetail = useCallback(async (id: string): Promise<CampaignDetailResponse | null> => {
    try {
      const res = await clipcutApi.getCampaignDetail(id);
      setCampaignDetail(res);
      return res;
    } catch (err: any) {
      notify(err.message || 'Gagal memuat detail proyek', 'error');
      return null;
    }
  }, [notify]);

  const openCampaign = useCallback(
    async (
      id: string,
      explicitStep?: ClipCutLegacyStep,
      videoId?: string,
      allowSmartLanding = false
    ) => {
      setActiveCampaignId(id);
      setView('campaign');
      setStep(normalizeClipCutSubStage(explicitStep, Boolean(videoId)));
      setDefaultBankExpanded(explicitStep === 'bank');
      setActiveVideoId(videoId || null);
      setLastRenderedVideoId(null);

      const [detail, freshQueue] = await Promise.all([
        refreshCampaignDetail(id),
        allowSmartLanding ? refreshQueue() : Promise.resolve(null),
      ]);

      if (allowSmartLanding && detail) {
        const qJobs = freshQueue?.jobs ?? queueJobsRef.current;
        const hasActiveQueueJobs = qJobs.some(
          (j) => j.campaign_id === id && (j.status === 'running' || j.status === 'queued')
        );
        const availableVoCount = detail.ledger.filter(
          (entry) => entry.bucket === 'vo' && entry.status === 'available'
        ).length;
        const renderableVideosCount = detail.videos.filter(
          (v) => v.status !== 'menunggu_bahan'
        ).length;
        const hasCompletedOutputs = detail.videos.some((v) => Boolean(v.has_output));
        const resolvedStage = resolveClipCutSmartLandingStage({
          explicitStep,
          videoId,
          hasActiveQueueJobs,
          videosCount: detail.videos.length,
          renderableVideosCount,
          availableVoCount,
          hasCompletedOutputs,
        });
        setStep(resolvedStage);
      }

      const matchedVideo = videoId ? detail?.videos.find((v) => v.id === videoId) : undefined;
      void clipcutApi
        .saveSession({
          last_campaign_id: id,
          last_video_id: videoId || null,
          last_proyek_key: matchedVideo?.proyek_key || (videoId ? `c:${id}:${videoId}` : null),
        })
        .catch(() => {});
    },
    [refreshCampaignDetail, refreshQueue]
  );

  const openVideoEditor = useCallback(
    (cid: string, vid: string) => {
      setDefaultBankExpanded(false);
      void openCampaign(cid, 'editor', vid, false);
    },
    [openCampaign]
  );

  useEffect(() => {
    return subscribeRuntimeLocalFallback(() => {
      setLocalFallbackReason(getRuntimeLocalFallbackReason());
    });
  }, []);

  useEffect(() => {
    if (!isOpen || isLocalClipcutMode()) return;
    let cancelled = false;
    void (async () => {
      const ping = await testBackendConnection();
      if (cancelled) return;
      if (ping.ok && ping.supportsClipcut === false) {
        setRuntimeLocalFallback(
          'Server cloud ini tidak memiliki FFmpeg — beralih otomatis ke Mode Lokal Perangkat agar edit & render MP4 tetap lancar.'
        );
      } else if (!ping.ok && (isMobileApp() || hasCustomBackendUrl())) {
        setRuntimeLocalFallback(
          `Server (${ping.error || 'tidak terjangkau'}) — beralih otomatis ke Mode Lokal Perangkat.`
        );
      } else {
        return;
      }
      if (activeCampaignId) {
        void refreshCampaignDetail(activeCampaignId);
      }
      void refreshHub();
      void refreshQueue();
      void refreshStudioQualitySummary();
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeCampaignId, refreshCampaignDetail, refreshHub, refreshQueue, refreshStudioQualitySummary]);

  useEffect(() => {
    if (!isOpen) {
      smartLandedKeyRef.current = null;
      return;
    }

    if (effectiveStepRef.current !== 'editor') {
      void refreshHub();
      void refreshQueue();
      void refreshStudioQualitySummary();
    }

    if (initialTarget?.campaignId) {
      const targetKey = `${initialTarget.campaignId}:${initialTarget.step || ''}:${initialTarget.videoId || ''}:${initialTarget.patternPromptToken || ''}:${initialTarget.navToken || ''}`;
      if (smartLandedKeyRef.current !== targetKey) {
        smartLandedKeyRef.current = targetKey;
        void openCampaign(
          initialTarget.campaignId,
          initialTarget.step,
          initialTarget.videoId || undefined,
          !Boolean(initialTarget.patternPromptToken && initialTarget.step === 'setup')
        );
      } else if (effectiveStepRef.current !== 'editor') {
        void refreshCampaignDetail(initialTarget.campaignId);
      }
    } else {
      smartLandedKeyRef.current = null;
    }
  }, [
    isOpen,
    initialTarget?.campaignId,
    initialTarget?.videoId,
    initialTarget?.step,
    initialTarget?.patternPromptToken,
    initialTarget?.navToken,
    expressSyncInfo?.cachedVoCount,
    expressSyncInfo?.syncedScriptsCount,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    let es: EventSource | null = null;
    let pollTimer: number | null = null;
    let sseOpen = false;
    let disposed = false;
    let lastCompletedCount = -1;
    let lastQueueUpdateAt = Date.now();
    let hasActiveJobsRef = false;

    const handleQueueUpdate = (parsed: QueueState) => {
      if (!parsed || !Array.isArray(parsed.jobs)) return;
      lastQueueUpdateAt = Date.now();
      reportQueueSnapshotForNotifications(parsed);
      hasActiveJobsRef = parsed.jobs.some(
        (j) => j.status === 'running' || j.status === 'queued'
      );
      commitQueueIfChanged(parsed);
      const completedCount = parsed.jobs.filter(
        (j) => j.status === 'completed' || j.status === 'failed'
      ).length;
      if (
        lastCompletedCount >= 0 &&
        completedCount !== lastCompletedCount &&
        activeCampaignId &&
        effectiveStepRef.current !== 'editor'
      ) {
        void refreshCampaignDetail(activeCampaignId);
      }
      lastCompletedCount = completedCount;
    };

    if (isLocalClipcutMode()) {
      void clipcutApi
        .getQueue()
        .then((q) => {
          if (!disposed) handleQueueUpdate(q);
        })
        .catch(() => {});
      const unsub = subscribeLocalQueue((q) => {
        if (!disposed) handleQueueUpdate(q);
      });
      return () => {
        disposed = true;
        unsub();
      };
    }

    let sseRetryCount = 0;
    let lastSseAttemptAt = 0;
    let pollErrorStreak = 0;
    let lastResumeAt = 0;

    const getRateLimitBackoffMs = () => {
      if (pollErrorStreak <= 0) return 0;
      return Math.min(30_000, 4_000 * Math.pow(2, pollErrorStreak - 1));
    };

    const scheduleNextPoll = () => {
      if (disposed) return;
      if (pollTimer !== null) {
        window.clearTimeout(pollTimer);
      }
      const sseStale =
        hasActiveJobsRef && Date.now() - lastQueueUpdateAt > 8500;
      if (sseStale && sseOpen) {
        sseOpen = false;
      }
      const isHidden =
        typeof document !== 'undefined' && document.visibilityState === 'hidden';
      const inDeepEditor = effectiveStepRef.current === 'editor';
      const baseIntervalMs = isHidden
        ? hasActiveJobsRef
          ? 12000
          : 30000
        : inDeepEditor && !hasActiveJobsRef
          ? 25000
          : sseOpen
            ? 15000
            : hasActiveJobsRef
              ? 4000
              : 8000;
      const intervalMs = Math.max(baseIntervalMs, getRateLimitBackoffMs());
      pollTimer = window.setTimeout(() => {
        if (disposed) return;
        if ((isHidden || inDeepEditor) && !hasActiveJobsRef) {
          scheduleNextPoll();
          return;
        }
        void clipcutApi
          .getQueue()
          .then((q) => {
            pollErrorStreak = 0;
            handleQueueUpdate(q);
          })
          .catch((err: any) => {
            if (err?.status === 429 || err?.isRateLimited) {
              pollErrorStreak = Math.min(pollErrorStreak + 1, 5);
            } else {
              pollErrorStreak = Math.min(pollErrorStreak + 1, 3);
            }
          })
          .finally(() => {
            if (
              pollErrorStreak === 0 &&
              (!es || es.readyState === EventSource.CLOSED)
            ) {
              const sseCooldown = Math.min(30_000, 3_500 * Math.pow(2, Math.min(sseRetryCount, 4)));
              if (Date.now() - lastSseAttemptAt >= sseCooldown) {
                connectSse();
              }
            }
            scheduleNextPoll();
          });
      }, intervalMs);
    };

    const connectSse = () => {
      if (disposed) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      lastSseAttemptAt = Date.now();
      try {
        es?.close();
        es = new EventSource(clipcutApi.queueStreamUrl());
        es.onopen = () => {
          sseOpen = true;
          sseRetryCount = 0;
          lastQueueUpdateAt = Date.now();
        };
        es.onerror = () => {
          sseOpen = false;
          sseRetryCount = Math.min(sseRetryCount + 1, 5);
          // Close EventSource on error so browser doesn't tight-loop reconnect against a 429 proxy
          try {
            es?.close();
          } catch {}
          es = null;
        };
        es.onmessage = (ev) => {
          sseOpen = true;
          sseRetryCount = 0;
          try {
            const parsed = JSON.parse(ev.data) as QueueState;
            handleQueueUpdate(parsed);
          } catch {
            // ignore
          }
        };
      } catch {
        sseOpen = false;
        sseRetryCount = Math.min(sseRetryCount + 1, 5);
      }
    };

    const refreshOnResume = (force = false) => {
      if (disposed) return;
      if (!force && typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (!force && now - lastResumeAt < 8_000) return;
      lastResumeAt = now;
      void refreshQueue();
      if (activeCampaignId && effectiveStepRef.current !== 'editor') {
        void refreshCampaignDetail(activeCampaignId);
      }
      if (
        pollErrorStreak === 0 &&
        (!es || es.readyState === EventSource.CLOSED) &&
        now - lastSseAttemptAt >= 8_000
      ) {
        connectSse();
      }
    };

    const handleVisibilityOrOnline = () => refreshOnResume(false);
    const handleNativeResume = () => refreshOnResume(false);

    connectSse();
    scheduleNextPoll();

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    }
    let appPluginHandle: { remove?: () => void } | null = null;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleVisibilityOrOnline);
      window.addEventListener('focus', handleNativeResume);
      (window as any).__clipcutOnAndroidResume = handleNativeResume;
      const capApp = (window as any).Capacitor?.Plugins?.App;
      if (capApp && typeof capApp.addListener === 'function') {
        Promise.resolve(
          capApp.addListener('appStateChange', (state: { isActive?: boolean }) => {
            if (state?.isActive) handleNativeResume();
          })
        )
          .then((handle) => {
            if (disposed) handle?.remove?.();
            else appPluginHandle = handle;
          })
          .catch(() => {});
      }
    }

    return () => {
      disposed = true;
      es?.close();
      if (pollTimer !== null) {
        window.clearTimeout(pollTimer);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleVisibilityOrOnline);
        window.removeEventListener('focus', handleNativeResume);
        if ((window as any).__clipcutOnAndroidResume === handleNativeResume) {
          delete (window as any).__clipcutOnAndroidResume;
        }
      }
      appPluginHandle?.remove?.();
    };
  }, [isOpen, activeCampaignId, commitQueueIfChanged, refreshCampaignDetail, refreshQueue]);

  const campaignPendingCount = activeCampaignId
    ? queue.jobs.filter(
        (j) =>
          j.campaign_id === activeCampaignId && (j.status === 'queued' || j.status === 'running')
      ).length
    : 0;
  const campaignActiveJob = activeCampaignId
    ? queue.jobs.find((j) => j.campaign_id === activeCampaignId && j.status === 'running')
    : undefined;

  const isSuiteSyncing =
    isOpen && !campaignDetail && Boolean(expressSyncInfo?.isSyncing || campaignsLoading);
  const relevantQueueJobs = activeCampaignId
    ? queue.jobs.filter((j) => j.campaign_id === activeCampaignId)
    : queue.jobs;
  const overlayPendingCount = campaignPendingCount;
  const overlayRunningJob = campaignActiveJob;
  const completedBatchJobs = relevantQueueJobs.filter((j) => j.status === 'completed').length;
  const totalBatchJobs = Math.max(
    overlayPendingCount,
    relevantQueueJobs.filter(
      (j) => j.status === 'queued' || j.status === 'running' || j.status === 'completed'
    ).length
  );
  const activeJobFraction = overlayRunningJob
    ? Math.max(0.06, Math.min(0.99, (overlayRunningJob.progress_pct ?? 6) / 100))
    : 0.04;
  const overallQueuePercent =
    totalBatchJobs > 1
      ? Math.max(
          6,
          Math.min(
            99,
            Math.round(((completedBatchJobs + activeJobFraction) / totalBatchJobs) * 100)
          )
        )
      : Math.max(8, Math.min(98, overlayRunningJob?.progress_pct ?? 12));

  useRegisterProcessOverlay(
    `clipcut-suite-sync-${modeAccent}`,
    isSuiteSyncing
      ? {
          mode: modeAccent,
          stage: 'step5_sync',
          contextSummary: 'Menyiapkan Ruang Edit Video 9:16',
          liveStepText: 'Menyinkronkan skrip, Voice Over, dan subtitle .srt ke Studio...',
          priority: 28,
          cancellable: false,
        }
      : null
  );

  useRegisterProcessOverlay(
    `clipcut-render-queue-${activeCampaignId || 'global'}`,
    isOpen && overlayPendingCount > 0
      ? {
          mode: modeAccent,
          stage: 'render_final',
          titleOverride:
            totalBatchJobs > 1
              ? `Merender ${totalBatchJobs} Video 9:16`
              : overlayRunningJob
                ? `Merender: ${overlayRunningJob.video_title}`
                : 'Menyiapkan Render Video 9:16',
          contextSummary: overlayRunningJob?.video_title || campaignDetail?.campaign.title || 'Antrean Studio',
          completedUnits: totalBatchJobs > 1 ? completedBatchJobs : undefined,
          totalUnits: totalBatchJobs > 1 ? totalBatchJobs : undefined,
          unitLabel: 'video',
          externalPercent: overallQueuePercent,
          liveStepText: overlayRunningJob
            ? totalBatchJobs > 1
              ? `Video ${Math.min(totalBatchJobs, completedBatchJobs + 1)}/${totalBatchJobs} (${Math.round(overlayRunningJob.progress_pct || 0)}%) · ${overlayRunningJob.step || 'Merender video...'}`
              : overlayRunningJob.step || 'Merender video 9:16...'
            : `Menunggu giliran antrean (${overlayPendingCount} video aktif)...`,
          minimizable: true,
          priority: 15,
          cancellable: true,
          onCancel: () => {
            void clipcutApi
              .pauseQueue()
              .then(() => {
                notify('Antrean dijeda setelah video aktif selesai.', 'info');
                return refreshQueue();
              })
              .catch(() => {});
          },
        }
      : null
  );

  const videosCount = campaignDetail?.videos.length ?? 0;
  const renderableVideosCount =
    campaignDetail?.videos.filter((v) => v.status !== 'menunggu_bahan').length ?? 0;
  const isCampaignRendering = Boolean(campaignActiveJob) || campaignPendingCount > 0;
  const activeVideoObj = activeVideoId
    ? campaignDetail?.videos.find((v) => v.id === activeVideoId)
    : undefined;
  const hasActiveVideo = Boolean(activeVideoObj || (campaignDetail && campaignDetail.videos.length > 0));
  const stageAvailability = resolveClipCutStageAvailability({
    requestedStage: step,
    videosCount,
    renderableVideosCount,
    hasActiveQueueJobs: isCampaignRendering,
    hasActiveVideo,
  });
  const effectiveStep = stageAvailability.effectiveStage;
  effectiveStepRef.current = effectiveStep;
  const isDeepEditorActive = Boolean(
    isOpen && view === 'campaign' && campaignDetail && effectiveStep === 'editor'
  );

  useEffect(() => {
    if (!onStepStateChange) return;
    onStepStateChange({
      isDeepEditor: isDeepEditorActive,
      title: isDeepEditorActive ? activeVideoObj?.title : undefined,
      onBackToResults: isDeepEditorActive
        ? () => {
            setStep('results');
            if (activeCampaignId) {
              void refreshCampaignDetail(activeCampaignId);
              void refreshQueue();
            }
          }
        : undefined,
    });
  }, [onStepStateChange, isDeepEditorActive, activeVideoObj?.title, activeCampaignId]);

  useEffect(() => {
    return () => {
      onStepStateChange?.({ isDeepEditor: false });
    };
  }, [onStepStateChange]);

  useEffect(() => {
    if (!isOpen) {
      onRegisterBackHandler?.(null);
      return;
    }

    const handleHardwareBack = (): boolean => {
      const verticalHandler = (window as any).__clipcutVerticalBackHandler;
      if (typeof verticalHandler === 'function' && verticalHandler()) {
        return true;
      }
      if (confirmState.open) {
        setConfirmState((prev) => ({ ...prev, open: false }));
        return true;
      }
      if (settingsOpen) {
        setSettingsOpen(false);
        return true;
      }
      if (campaignModalOpen) {
        setCampaignModalOpen(false);
        return true;
      }
      if (view === 'queue') {
        setView('campaign');
        return true;
      }
      if (view === 'campaign' && effectiveStep === 'editor') {
        setStep('results');
        if (activeCampaignId) {
          void refreshCampaignDetail(activeCampaignId);
          void refreshQueue();
        }
        return true;
      }
      return false;
    };

    if (typeof window !== 'undefined') {
      (window as any).__clipcutSuiteBackHandler = handleHardwareBack;
    }
    onRegisterBackHandler?.(handleHardwareBack);

    return () => {
      if (
        typeof window !== 'undefined' &&
        (window as any).__clipcutSuiteBackHandler === handleHardwareBack
      ) {
        delete (window as any).__clipcutSuiteBackHandler;
      }
      onRegisterBackHandler?.(null);
    };
  }, [
    isOpen,
    view,
    effectiveStep,
    activeCampaignId,
    campaignDetail,
    confirmState.open,
    settingsOpen,
    campaignModalOpen,
    onRegisterBackHandler,
  ]);

  if (!isOpen) return null;

  const studioQualityLabel =
    studioQualityPreset === 'cepat_720p'
      ? '720p Cepat'
      : studioQualityPreset === 'tinggi_1080p'
        ? '1080p Tajam'
        : '1080p Standar';

  const renderProgressiveStepper = () => {
    if (view !== 'campaign' || !campaignDetail) return null;

    const isCreator = modeAccent === 'creator';
    const activeBadgeCls = isCreator
      ? 'bg-violet-600 text-white'
      : 'bg-blue-600 text-white';
    const activeCardCls = isCreator
      ? 'bg-violet-50/90 dark:bg-violet-950/40 text-violet-800 dark:text-violet-200 border-violet-300 dark:border-violet-700'
      : 'bg-blue-50/90 dark:bg-sky-950/40 text-[#0F1E45] dark:text-white border-blue-300 dark:border-sky-700';
    const completedBadgeCls = 'bg-emerald-600 text-white';

    const steps = [
      {
        id: 'setup' as const,
        num: '1',
        mobileLabel: 'Footage',
        label: 'Masukkan Footage',
        unlocked: true,
        completed: stageAvailability.results && effectiveStep !== 'setup',
        active: effectiveStep === 'setup',
        hint: 'Pilih pola & unggah klip produk',
      },
      {
        id: 'results' as const,
        num: '2',
        mobileLabel: renderableVideosCount > 0 ? `Hasil (${renderableVideosCount})` : 'Hasil',
        label:
          renderableVideosCount > 0
            ? `Hasil Video (${renderableVideosCount})`
            : 'Hasil Video',
        unlocked: stageAvailability.results,
        completed: effectiveStep === 'editor',
        active: effectiveStep === 'results',
        hint: stageAvailability.results
          ? 'Pantau render & unduh MP4'
          : 'Unggah footage & rakit video di Langkah 1 terlebih dahulu',
      },
      {
        id: 'editor' as const,
        num: '3',
        mobileLabel: 'Edit',
        label: 'Edit Manual',
        unlocked: stageAvailability.editor,
        completed: false,
        active: effectiveStep === 'editor',
        hint: stageAvailability.editor
          ? 'Buka editor layar penuh hitam untuk ganti, pangkas, & atur klip manual'
          : 'Buat atau pilih video terlebih dahulu untuk masuk editor manual',
      },
    ];

    const embeddedActiveCls = isCreator
      ? 'bg-white dark:bg-[#141A29] text-violet-700 dark:text-violet-300 shadow-xs ring-1 ring-violet-300/80 dark:ring-violet-700/80'
      : 'bg-white dark:bg-[#141A29] text-[#0F1E45] dark:text-white shadow-xs ring-1 ring-blue-300/80 dark:ring-sky-700/80';

    return (
      <nav
        aria-label="Tahapan Edit Video"
        className="grid grid-cols-3 gap-1 w-full"
      >
        {steps.map((item) => (
          <button
            key={item.id}
            type="button"
            data-testid={`clipcut-substage-${item.id}`}
            aria-disabled={!item.unlocked}
            aria-current={item.active ? 'step' : undefined}
            title={item.hint}
            onClick={() => {
              if (!item.unlocked) {
                notify(item.hint, 'info');
                return;
              }
              if (item.id === 'editor' && activeCampaignId && !activeVideoId) {
                const targetVid =
                  campaignDetail?.videos.find((v) => v.status !== 'menunggu_bahan') ||
                  campaignDetail?.videos[0];
                if (targetVid) {
                  openVideoEditor(activeCampaignId, targetVid.id);
                  return;
                }
              }
              setStep(item.id);
            }}
            className={`min-h-[38px] px-1.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 min-w-0 transition-all ${
              item.active
                ? `${embeddedActiveCls} cursor-default`
                : item.unlocked
                  ? 'text-slate-700 dark:text-zinc-200 hover:bg-white/70 dark:hover:bg-zinc-800/70 cursor-pointer'
                  : 'text-slate-400 dark:text-zinc-600 opacity-75 cursor-pointer'
            }`}
          >
            <span
              className={`w-4 h-4 sm:w-5 sm:h-5 rounded-full text-[10px] sm:text-[11px] font-extrabold inline-flex items-center justify-center shrink-0 tabular-nums ${
                item.completed
                  ? completedBadgeCls
                  : item.active
                    ? activeBadgeCls
                    : item.unlocked
                      ? 'bg-slate-200 dark:bg-zinc-700 text-slate-700 dark:text-zinc-200'
                      : 'bg-slate-200/70 dark:bg-zinc-800 text-slate-400 dark:text-zinc-600'
              }`}
            >
              {item.completed ? (
                <Check className="w-2.5 h-2.5 sm:w-3 sm:h-3 stroke-[2.5]" />
              ) : item.id === 'results' && item.active && isCampaignRendering ? (
                <Loader2 className="w-2.5 h-2.5 sm:w-3 sm:h-3 animate-spin" />
              ) : !item.unlocked ? (
                <Lock className="w-2.5 h-2.5" />
              ) : (
                item.num
              )}
            </span>
            <span className="sm:hidden truncate">{item.mobileLabel}</span>
            <span className="hidden sm:inline truncate">{item.label}</span>
          </button>
        ))}
      </nav>
    );
  };

  const renderMainBody = () => (
    <>
      {!campaignDetail && (expressSyncInfo?.isSyncing || campaignsLoading) ? (
        <div
          data-testid="clipcut-step5-syncing"
          className={`${GLOBAL_THEME_SURFACES.card} p-8 max-w-2xl mx-auto flex flex-col items-center justify-center gap-2 text-center`}
        >
          <Loader2
            className={`w-6 h-6 animate-spin ${
              modeAccent === 'creator'
                ? 'text-violet-600 dark:text-violet-400'
                : 'text-blue-600 dark:text-sky-400'
            }`}
          />
          <p className="text-xs font-semibold text-slate-600 dark:text-zinc-300">
            Menyiapkan Ruang Edit Video 9:16...
          </p>
        </div>
      ) : !campaignDetail ? (
        <div className={`${GLOBAL_THEME_SURFACES.card} p-6 max-w-md mx-auto text-center space-y-3`}>
          <p className="text-xs font-semibold text-slate-600 dark:text-zinc-300">
            Proyek video belum dimuat atau sudah selesai.
          </p>
          <button
            type="button"
            onClick={onCloseSuite}
            className={`min-h-[38px] px-4 rounded-xl text-xs font-bold cursor-pointer ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
          >
            Kembali
          </button>
        </div>
      ) : (
        <>
          {view === 'campaign' && activeCampaignId && campaignDetail && (
            <>
              {effectiveStep === 'setup' && (
                <div key="stage-setup" className="animate-page-enter flex-1 flex flex-col">
                  <ClipCutExpressWorkspace
                    detail={campaignDetail}
                    queue={queue}
                    onRefresh={async () => {
                      await Promise.all([
                        refreshCampaignDetail(activeCampaignId),
                        refreshHub(),
                        refreshQueue(),
                      ]);
                    }}
                    onGoToResults={() => setStep('results')}
                    onOpenVideoEditor={(vid) => openVideoEditor(activeCampaignId, vid)}
                    onBatchCreated={() => {
                      setView('queue');
                      void refreshCampaignDetail(activeCampaignId);
                      void refreshQueue();
                      void refreshHub();
                    }}
                    defaultShowBankAdvanced={defaultBankExpanded}
                    patternResetToken={initialTarget?.patternPromptToken}
                    notify={notify}
                    syncInfo={
                      !initialTarget?.campaignId || activeCampaignId === initialTarget.campaignId
                        ? expressSyncInfo
                        : undefined
                    }
                    modeAccent={modeAccent}
                    studioQualityLabel={studioQualityLabel}
                    onOpenCampaignSettings={() => {
                      setEditingCampaign(campaignDetail.campaign);
                      setCampaignModalOpen(true);
                    }}
                    onOpenStudioSettings={() => setSettingsOpen(true)}
                  />
                </div>
              )}

              {effectiveStep === 'results' && (
                <div key="stage-results" className="animate-page-enter flex-1 flex flex-col">
                  <ClipCutVideoListTab
                    detail={campaignDetail}
                    queue={queue}
                    onRefresh={() => {
                      void refreshCampaignDetail(activeCampaignId);
                      void refreshQueue();
                      void refreshHub();
                    }}
                    onRefreshQueue={() => void refreshQueue()}
                    onEditVideo={(vid) => openVideoEditor(activeCampaignId, vid)}
                    onGoToSetup={() => setStep('setup')}
                    onGoToQueue={() => setView('queue')}
                    notify={notify}
                    modeAccent={modeAccent}
                    highlightedVideoId={lastRenderedVideoId}
                    onClearHighlightedVideo={() => setLastRenderedVideoId(null)}
                  />
                </div>
              )}

              {effectiveStep === 'editor' && (() => {
                const resolvedEditorVideoId =
                  activeVideoId ||
                  campaignDetail.videos.find((v) => v.status !== 'menunggu_bahan')?.id ||
                  campaignDetail.videos[0]?.id ||
                  null;
                if (!resolvedEditorVideoId) return null;
                return (
                  <div
                    key={`stage-editor-${resolvedEditorVideoId}`}
                    className="animate-page-enter flex-1 flex flex-col"
                  >
                    <ClipCutDirectManualEditor
                      campaignId={activeCampaignId}
                      campaignTitle={campaignDetail.campaign.nama_produk || campaignDetail.campaign.title}
                      videoId={resolvedEditorVideoId}
                      projectVideos={campaignDetail.videos}
                      bgmFiles={campaignDetail.bgm_files || []}
                      onSelectVideo={(vid) => openVideoEditor(activeCampaignId, vid)}
                      onBackToList={() => {
                        setStep('results');
                        void refreshCampaignDetail(activeCampaignId);
                        void refreshQueue();
                      }}
                      onRenderCompleted={(renderedVidId) => {
                        setLastRenderedVideoId(renderedVidId);
                        setStep('results');
                        void refreshCampaignDetail(activeCampaignId);
                        void refreshQueue();
                        void refreshHub();
                      }}
                      onCampaignChanged={() => {
                        void refreshCampaignDetail(activeCampaignId);
                        void refreshQueue();
                        void refreshHub();
                      }}
                      notify={notify}
                      modeAccent={modeAccent}
                    />
                  </div>
                );
              })()}
            </>
          )}

          {view === 'queue' && (
            <ClipCutQueuePanel
              queue={queue}
              activeCampaignTitle={campaignDetail?.campaign.title ?? null}
              onBackToCampaign={() => {
                setView('campaign');
                setStep('results');
                if (activeCampaignId) {
                  void refreshCampaignDetail(activeCampaignId);
                }
              }}
              onOpenVideoEditor={(cid, vid) => openVideoEditor(cid, vid)}
              notify={notify}
            />
          )}
        </>
      )}
    </>
  );

  const renderModalsAndToasts = () => (
    <>
      <ClipCutCampaignModal
        open={campaignModalOpen}
        editing={editingCampaign}
        templates={templates}
        existingCampaigns={campaignsList}
        sourceOrigin={modeAccent === 'creator' ? 'gagaswara_creator' : 'gagaswara_affiliate'}
        onClose={() => setCampaignModalOpen(false)}
        onSaved={(saved) => {
          void refreshHub();
          if (editingCampaign && activeCampaignId === saved.id) {
            void refreshCampaignDetail(saved.id);
          } else if (!editingCampaign) {
            onSwitchCampaign?.(saved.id);
            void openCampaign(saved.id, 'setup', undefined, false);
          }
        }}
        onAppliedAndQueued={(cid, qState) => {
          if (qState) commitQueueIfChanged(qState);
          else void refreshQueue();
          if (activeCampaignId === cid) {
            void refreshCampaignDetail(cid);
            setStep('results');
          }
        }}
        onTemplatesChanged={() => void refreshHub()}
        notify={notify}
      />

      <ClipCutSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSaved={() => {
          void refreshHub();
          void refreshStudioQualitySummary();
        }}
        notify={notify}
      />

      <ConfirmModal
        open={confirmState.open}
        title={confirmState.title}
        message={confirmState.message}
        confirmLabel={confirmState.confirmLabel}
        danger={confirmState.danger}
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState((prev) => ({ ...prev, open: false }))}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </>
  );

  const isEditorStage = view === 'campaign' && campaignDetail && effectiveStep === 'editor';
  return (
    <div
      data-testid="clipcut-embedded-step5"
      className="animate-page-enter flex-1 flex flex-col gap-2.5 sm:gap-3.5"
    >
      {/* Auto-fallback Mode Lokal notice when server lacks FFmpeg or custom URL unreachable */}
      {localFallbackReason && !isEditorStage && (
        <div
          data-testid="clipcut-local-fallback-banner"
          className="px-3 py-2 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 text-[11px] font-semibold text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2"
        >
          <span>{localFallbackReason}</span>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="px-2 py-1 rounded-lg bg-white/80 dark:bg-zinc-900 border border-amber-300 dark:border-amber-700 text-[10px] font-extrabold cursor-pointer shrink-0"
          >
            Setelan Server
          </button>
        </div>
      )}

      {/* Compact Project Switcher Bar (Step 5) */}
      {view === 'campaign' && campaignDetail && !isEditorStage && (() => {
        const activeCamp = campaignDetail.campaign;
        const switchOptions = campaignsList.some((c) => c.id === activeCamp.id)
          ? campaignsList
          : [activeCamp, ...campaignsList];
        const readyLabel =
          activeCamp.progres.total_video > 0
            ? `${activeCamp.progres.selesai}/${activeCamp.progres.total_video} Siap`
            : 'Draft Baru';
        const engineInfo = getActiveClipcutEngineInfo();
        return (
          <div
            data-testid="clipcut-project-switcher"
            className="px-3 py-2 rounded-xl bg-white dark:bg-[#141A29] border border-slate-200/90 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 shadow-2xs"
          >
            <div className="min-w-0 flex-1 flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                  <span className="text-xs font-extrabold text-[#0F1E45] dark:text-white truncate">
                    {activeCamp.nama_produk || activeCamp.title}
                  </span>
                  <span className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-zinc-800 text-[10px] font-bold text-slate-600 dark:text-zinc-300 shrink-0 tabular-nums">
                    {readyLabel}
                  </span>
                  <button
                    type="button"
                    data-testid="clipcut-engine-mode-badge"
                    onClick={() => setSettingsOpen(true)}
                    title={engineInfo.description}
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 cursor-pointer transition-colors ${
                      engineInfo.mode === 'server'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60'
                        : 'bg-amber-50 text-amber-700 border border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60'
                    }`}
                  >
                    {engineInfo.label}
                  </button>
                </div>
              </div>

              {switchOptions.length > 1 && (
                <select
                  aria-label="Pindah proyek video"
                  data-testid="clipcut-project-switcher-select"
                  value={activeCamp.id}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    if (!nextId || nextId === activeCamp.id) return;
                    onSwitchCampaign?.(nextId);
                    void openCampaign(nextId, 'results', undefined, true);
                  }}
                  className={`h-8 max-w-[180px] sm:max-w-[220px] px-2.5 rounded-lg text-[11px] font-bold cursor-pointer truncate ${GLOBAL_THEME_SURFACES.neutralInput}`}
                >
                  {switchOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nama_produk || c.title} ({c.progres.selesai}/{c.progres.total_video})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
              <button
                type="button"
                data-testid="clipcut-switcher-settings-btn"
                onClick={() => {
                  setEditingCampaign(activeCamp);
                  setCampaignModalOpen(true);
                }}
                title="Setelan Proyek & Terapkan Ulang"
                className={`h-8 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Setelan Proyek</span>
              </button>

              <button
                type="button"
                data-testid="clipcut-switcher-new-project-btn"
                onClick={() => {
                  setEditingCampaign(null);
                  setCampaignModalOpen(true);
                }}
                title="Buat Proyek Video Baru"
                className={`h-8 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Proyek Baru</span>
              </button>

              {onOpenProjectHub && (
                <button
                  type="button"
                  data-testid="clipcut-switcher-hub-btn"
                  onClick={onOpenProjectHub}
                  title="Kelola Semua Proyek & Riwayat"
                  className={`h-8 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                    modeAccent === 'creator'
                      ? 'bg-violet-50 dark:bg-violet-950/50 border border-violet-200 dark:border-violet-800 text-violet-700 dark:text-violet-300'
                      : 'bg-blue-50 dark:bg-sky-950/50 border border-blue-200 dark:border-sky-800 text-[#1677FF] dark:text-sky-300'
                  }`}
                >
                  <FolderKanban className="w-3.5 h-3.5" />
                  <span>Kelola Semua</span>
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {/* Single Integrated 3-Stage Segmented Stepper (collapsed on mobile during deep editor) */}
      {view === 'campaign' && campaignDetail && (
        <div
          data-testid="clipcut-progressive-stepper"
          className={`${isEditorStage ? 'hidden lg:block ' : ''}p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900/80 border border-slate-200/80 dark:border-zinc-800`}
        >
          {renderProgressiveStepper()}
        </div>
      )}

      {renderMainBody()}

      {renderModalsAndToasts()}
    </div>
  );
};
