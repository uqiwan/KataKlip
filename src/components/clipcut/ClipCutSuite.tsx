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
  Settings,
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
  getClipCutSubStageLabel,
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
import { ClipCutSettingsModal } from './ClipCutSettingsModal';
import { ClipCutDirectManualEditor } from './ClipCutDirectManualEditor';
import {
  type ClipCutToastItem,
  ConfirmModal,
  ToastStack,
} from './ClipCutUiPrimitives';
import { ClipCutVideoListTab } from './ClipCutVideoListTab';
import { projectMenuItems, type ProjectMenuItemId } from './clipcutResultsUi';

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
  /**
   * G17: breadcrumb explorer di atas tahap 5 sudah menampilkan judul produk
   * dan tombol Pusat Proyek; sembunyikan duplikatnya di kartu bawahnya.
   * Pemilih proyek, progres, dan menu opsi tetap tampil.
   */
  hideDuplicateProductTitle?: boolean;
  /**
   * G18: bila diisi, tombol Menu proyek dirender pemanggil di baris
   * breadcrumb explorer di atas tahap 5 (node dikirim lewat callback ini).
   * Tanpa callback, menu menempel di baris stepper di dalam suite.
   */
  onProjectMenuNodeChange?: (node: React.ReactNode | null) => void;
  onStepStateChange?: (info: {
    isDeepEditor: boolean;
    title?: string;
    onBackToResults?: () => void;
    stage5SubStage?: {
      activeStage: 'setup' | 'results';
      resultsUnlocked: boolean;
      resultsCount: number;
      isRendering: boolean;
      onSelectStage: (stage: 'setup' | 'results') => void;
    };
  }) => void;
  onRegisterBackHandler?: (handler: (() => boolean) | null) => void;
}


/**
 * G18 — satu tombol "Menu" ringkas berisi setelan proyek, proyek baru,
 * setelan mesin & kualitas (isi menu titik tiga lama), plus Pusat Proyek dan
 * Pindah Proyek yang dulu berdiri sendiri di baris kartu yang sama. Tombol
 * ini menempel di baris breadcrumb explorer (atau baris stepper bila tidak
 * ada breadcrumb di atasnya); tidak ada lagi baris berisi titik tiga doang.
 */
const ClipCutProjectMenu: React.FC<{
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onAction: (id: Exclude<ProjectMenuItemId, 'pindah-proyek'>) => void;
  switchOptions: CampaignSummary[];
  activeCampaignId: string;
  onSwitchProject: (id: string) => void;
  hasProjectHub: boolean;
}> = ({ open, onToggle, onClose, onAction, switchOptions, activeCampaignId, onSwitchProject, hasProjectHub }) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const itemIcon = (id: ProjectMenuItemId) =>
    id === 'setelan-proyek' ? (
      <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
    ) : id === 'proyek-baru' ? (
      <FolderPlus className="w-3.5 h-3.5 text-slate-400 shrink-0" />
    ) : id === 'setelan-mesin-kualitas' ? (
      <Settings className="w-3.5 h-3.5 text-slate-400 shrink-0" />
    ) : (
      <FolderKanban className="w-3.5 h-3.5 text-slate-400 shrink-0" />
    );
  const itemTestId = (id: ProjectMenuItemId) =>
    id === 'setelan-proyek'
      ? 'clipcut-switcher-settings-btn'
      : id === 'proyek-baru'
        ? 'clipcut-switcher-new-project-btn'
        : id === 'setelan-mesin-kualitas'
          ? 'clipcut-switcher-studio-settings-btn'
          : 'clipcut-switcher-hub-btn';

  return (
    <div className="relative shrink-0" ref={rootRef}>
      <button
        type="button"
        data-testid="clipcut-project-menu-btn"
        aria-label="Menu proyek dan setelan"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={onToggle}
        className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${GLOBAL_THEME_SURFACES.mutedBtn}`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
        <span>Menu</span>
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Menu proyek dan setelan"
          className="absolute right-0 top-full mt-1.5 z-40 w-60 rounded-2xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#141A29] shadow-2xl p-1.5 space-y-0.5"
        >
          {projectMenuItems({ hasProjectHub, projectCount: switchOptions.length }).map((item) =>
            item.id === 'pindah-proyek' ? (
              <div key={item.id} className="px-3 py-2 border-t border-slate-100 dark:border-zinc-800 mt-1">
                <label
                  htmlFor="clipcut-project-switcher-select"
                  className="block text-[10px] font-bold text-slate-400 dark:text-zinc-500 uppercase tracking-wide mb-1"
                >
                  {item.label}
                </label>
                <select
                  id="clipcut-project-switcher-select"
                  aria-label="Pindah proyek video"
                  data-testid="clipcut-project-switcher-select"
                  value={activeCampaignId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    if (!nextId || nextId === activeCampaignId) return;
                    onClose();
                    onSwitchProject(nextId);
                  }}
                  className={`h-9 w-full px-2.5 rounded-xl text-[11px] font-semibold cursor-pointer truncate ${GLOBAL_THEME_SURFACES.neutralInput}`}
                >
                  {switchOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nama_produk || c.title} ({c.progres.selesai}/{c.progres.total_video})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                data-testid={itemTestId(item.id)}
                onClick={() => {
                  onClose();
                  onAction(item.id as Exclude<ProjectMenuItemId, 'pindah-proyek'>);
                }}
                className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-semibold text-[#0F1E45] dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800 inline-flex items-center gap-2 cursor-pointer"
              >
                {itemIcon(item.id)}
                <span>{item.label}</span>
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
};

export const ClipCutSuite: React.FC<ClipCutSuiteProps> = ({
  isOpen,
  initialTarget,
  onCloseSuite,
  embedded: _embedded = true,
  modeAccent = 'affiliate',
  onOpenProjectHub,
  onSwitchCampaign,
  expressSyncInfo,
  hideDuplicateProductTitle: _hideDuplicateProductTitle = false,
  onProjectMenuNodeChange,
  onStepStateChange,
  onRegisterBackHandler,
}) => {
  const [step, setStep] = useState<ClipCutSubStage>(() =>
    normalizeClipCutSubStage(initialTarget?.step, Boolean(initialTarget?.videoId))
  );
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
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
  const [studioQualityPreset, setStudioQualityPreset] = useState<string>('standar_1080p');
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
          liveStepText: 'Sedang mencocokkan visual dengan narasi…',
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
  const isDeepEditorActive = Boolean(isOpen && campaignDetail && effectiveStep === 'editor');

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
      stage5SubStage: campaignDetail
        ? {
            activeStage: effectiveStep === 'setup' ? 'setup' : 'results',
            resultsUnlocked: stageAvailability.results,
            resultsCount: renderableVideosCount,
            isRendering: isCampaignRendering,
            onSelectStage: (next) => {
              if (next === 'results' && !stageAvailability.results) {
                notify('Unggah footage & rakit video di tahap Siapkan Footage terlebih dahulu.', 'info');
                return;
              }
              setStep(next);
            },
          }
        : undefined,
    });
  }, [
    onStepStateChange,
    isDeepEditorActive,
    activeVideoObj?.title,
    activeCampaignId,
    campaignDetail,
    effectiveStep,
    stageAvailability.results,
    renderableVideosCount,
    isCampaignRendering,
    notify,
  ]);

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
      if (projectMenuOpen) {
        setProjectMenuOpen(false);
        return true;
      }
      if (effectiveStep === 'editor') {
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
    projectMenuOpen,
    effectiveStep,
    activeCampaignId,
    campaignDetail,
    confirmState.open,
    settingsOpen,
    campaignModalOpen,
    onRegisterBackHandler,
  ]);

  // G18: node Menu proyek untuk baris breadcrumb explorer (bila pemanggil
  // menyediakan tempatnya) atau baris stepper (fallback kreator/themed).
  const projectMenuNodeChangeRef = useRef(onProjectMenuNodeChange);
  projectMenuNodeChangeRef.current = onProjectMenuNodeChange;
  // Callback pemanggil sering berupa arrow inline; lewat ref agar node menu
  // tidak dibangun ulang (dan tidak memicu render berulang) tiap render induk.
  const projectMenuCallbacksRef = useRef({ onOpenProjectHub, onSwitchCampaign });
  projectMenuCallbacksRef.current = { onOpenProjectHub, onSwitchCampaign };
  const buildProjectMenuNode = useCallback((): React.ReactNode | null => {
    if (!campaignDetail || effectiveStep === 'editor') return null;
    const activeCamp = campaignDetail.campaign;
    const switchOptions = campaignsList.some((c) => c.id === activeCamp.id)
      ? campaignsList
      : [activeCamp, ...campaignsList];
    return (
      <ClipCutProjectMenu
        open={projectMenuOpen}
        onToggle={() => setProjectMenuOpen((v) => !v)}
        onClose={() => setProjectMenuOpen(false)}
        hasProjectHub={Boolean(projectMenuCallbacksRef.current.onOpenProjectHub)}
        switchOptions={switchOptions}
        activeCampaignId={activeCamp.id}
        onSwitchProject={(nextId) => {
          projectMenuCallbacksRef.current.onSwitchCampaign?.(nextId);
          void openCampaign(nextId, 'results', undefined, true);
        }}
        onAction={(id) => {
          if (id === 'setelan-proyek') {
            setEditingCampaign(activeCamp);
            setCampaignModalOpen(true);
          } else if (id === 'proyek-baru') {
            setEditingCampaign(null);
            setCampaignModalOpen(true);
          } else if (id === 'setelan-mesin-kualitas') {
            setSettingsOpen(true);
          } else if (id === 'pusat-proyek') {
            projectMenuCallbacksRef.current.onOpenProjectHub?.();
          }
        }}
      />
    );
  }, [campaignDetail, campaignsList, effectiveStep, projectMenuOpen, openCampaign]);

  useEffect(() => {
    const register = projectMenuNodeChangeRef.current;
    if (!register) return;
    register(isOpen ? buildProjectMenuNode() : null);
    return () => register(null);
  }, [isOpen, buildProjectMenuNode]);

  if (!isOpen) return null;

  const studioQualityLabel =
    studioQualityPreset === 'cepat_720p'
      ? '720p Cepat'
      : studioQualityPreset === 'tinggi_1080p'
        ? '1080p Tajam'
        : '1080p Standar';

  const renderProgressiveStepper = () => {
    if (!campaignDetail) return null;

    const isCreator = modeAccent === 'creator';
    const activeBadgeCls = isCreator
      ? 'bg-violet-600 text-white'
      : 'bg-blue-600 text-white';
    const completedBadgeCls = 'bg-emerald-600 text-white';

    const steps = [
      {
        id: 'setup' as const,
        num: '1',
        mobileLabel: getClipCutSubStageLabel('setup', { compact: true }),
        label: getClipCutSubStageLabel('setup'),
        unlocked: true,
        completed: stageAvailability.results && effectiveStep !== 'setup',
        active: effectiveStep === 'setup',
        hint: 'Unggah footage; gaya & opsi lanjutan di bawah',
      },
      {
        id: 'results' as const,
        num: '2',
        mobileLabel: getClipCutSubStageLabel('results', {
          compact: true,
          readyCount: renderableVideosCount,
        }),
        label: getClipCutSubStageLabel('results', {
          readyCount: renderableVideosCount,
        }),
        unlocked: stageAvailability.results,
        completed: effectiveStep === 'editor',
        active: effectiveStep === 'results' || effectiveStep === 'editor',
        hint: stageAvailability.results
          ? 'Selesai: pantau progres render, putar, unduh MP4, salin caption, atau buat variasi'
          : 'Unggah footage & rakit video di tahap Siapkan Video terlebih dahulu',
      },
    ];

    const embeddedActiveCls = isCreator
      ? 'bg-white dark:bg-[#141A29] text-violet-700 dark:text-violet-300 shadow-xs ring-1 ring-violet-300/80 dark:ring-violet-700/80'
      : 'bg-white dark:bg-[#141A29] text-[#0F1E45] dark:text-white shadow-xs ring-1 ring-blue-300/80 dark:ring-sky-700/80';

    return (
      <nav
        aria-label="Tahapan Visual & Render"
        className="grid grid-cols-2 gap-1 flex-1 min-w-0"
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
              setStep(item.id);
            }}
            className={`min-h-[38px] px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 min-w-0 transition-all ${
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
          {activeCampaignId && campaignDetail && (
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
                      setStep('results');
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
                    studioQualityPreset={studioQualityPreset}
                    onChangeStudioQuality={async (nextPreset) => {
                      const prev = studioQualityPreset;
                      setStudioQualityPreset(nextPreset);
                      try {
                        await clipcutApi.saveStudioSettings({
                          render_quality_preset: nextPreset as any,
                        });
                        notify(
                          `Kualitas render diatur ke ${
                            nextPreset === 'cepat_720p'
                              ? '720p Cepat'
                              : nextPreset === 'tinggi_1080p'
                                ? '1080p Tajam'
                                : '1080p Standar'
                          }.`,
                          'success'
                        );
                      } catch (err: any) {
                        setStudioQualityPreset(prev);
                        notify(err?.message || 'Gagal menyimpan kualitas render.', 'error');
                      }
                    }}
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

  const isEditorStage = Boolean(campaignDetail && effectiveStep === 'editor');
  return (
    <div
      data-testid="clipcut-embedded-step5"
      className="animate-page-enter flex-1 flex flex-col gap-2.5 sm:gap-3.5"
    >
      {/* Fallback notice shown ONLY when runtime automatically drops to local device mode */}
      {localFallbackReason && !isEditorStage && (
        <div
          data-testid="clipcut-local-fallback-banner"
          className="px-3.5 py-2.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 text-[11px] font-semibold text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2"
        >
          <span>{localFallbackReason}</span>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="min-h-[30px] px-2.5 rounded-lg bg-white/85 dark:bg-zinc-900 border border-amber-300 dark:border-amber-700 text-[10.5px] font-bold cursor-pointer shrink-0"
          >
            Setelan Server
          </button>
        </div>
      )}

      {/* Clean 2-Stage Segmented Stepper (mobile/tablet only; desktop shows sub-steps in left sidebar) */}
      {campaignDetail && (
        <div
          data-testid="clipcut-progressive-stepper"
          className={`${onStepStateChange ? 'lg:hidden ' : isEditorStage ? 'hidden lg:block ' : ''}p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900/80 border border-slate-200/80 dark:border-zinc-800 flex items-center gap-1`}
        >
          {renderProgressiveStepper()}
          {!onProjectMenuNodeChange && buildProjectMenuNode()}
        </div>
      )}

      {renderMainBody()}

      {renderModalsAndToasts()}
    </div>
  );
};
