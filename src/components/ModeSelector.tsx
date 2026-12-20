/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  ChevronRight,
  Clapperboard,
  Loader2,
  ShoppingBag,
  X,
} from 'lucide-react';
import type { HistorySession, SavedProductProfile } from '../types';
import type { AppMode, CreatorHistorySession, CreatorProject } from '../types/creator';
import type { ProjectWithVideosItem, QueueJob } from '../types/clipcut';
import { clipcutApi } from '../services/clipcutApi';
import {
  CREATIVE_MODE_CARDS,
  CREATIVE_MODE_HEADER,
  type CreativeModeCardConfig,
} from '../utils/modeSelectorConfig';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import type { ProjectHubModeFilter } from './UnifiedProjectHub';

const UnifiedProjectHub = lazyWithRetry(() =>
  import('./UnifiedProjectHub').then((m) => ({ default: m.UnifiedProjectHub }))
);

export interface StudioResumeItem {
  title: string;
  subtitle: string;
}

interface ModeSelectorProps {
  onSelectMode: (mode: AppMode) => void;
  recentCreatorProjects?: CreatorProject[];
  onResumeCreatorProject?: (projectId: string) => void;
  affiliateResume?: StudioResumeItem | null;
  onResumeAffiliate?: () => void;
  affiliateHistory?: HistorySession[];
  pinnedAffiliateIds?: string[];
  onLoadAffiliateSession?: (session: HistorySession) => void;
  onDeleteAffiliateSession?: (id: string) => void;
  onDeleteAffiliateSessions?: (ids: string[]) => void;
  onClearAffiliateHistory?: () => void;
  onTogglePinAffiliate?: (id: string) => void;
  onRenameAffiliateSession?: (id: string, newTitle: string) => void;
  onCopyAffiliateSession?: (session: HistorySession) => void;
  onDuplicateAffiliateSession?: (session: HistorySession) => void;
  creatorHistory?: CreatorHistorySession[];
  pinnedCreatorIds?: string[];
  onLoadCreatorSession?: (session: CreatorHistorySession) => void;
  onDeleteCreatorSession?: (id: string) => void;
  onDeleteCreatorSessions?: (ids: string[]) => void;
  onClearCreatorHistory?: () => void;
  onTogglePinCreator?: (id: string) => void;
  onRenameCreatorSession?: (id: string, newTitle: string) => void;
  onCopyCreatorSession?: (session: CreatorHistorySession) => void;
  onDuplicateCreatorSession?: (session: CreatorHistorySession) => void;
  onOpenRecentClipcutVideo?: (
    campaignId: string,
    videoId: string | null,
    step: 'results' | 'editor',
    sourceOrigin?: string | null
  ) => void;
  onClipcutCampaignDeleted?: (campaignId: string) => void;
  activeClipcutCampaignIds?: string[];
  initialHubMode?: {
    mode: AppMode;
    tab?: 'videos' | 'history';
    token: number;
  } | null;
  savedProducts?: SavedProductProfile[];
  onStartNewBatchFromProduct?: (product: SavedProductProfile) => void;
  onDeleteSavedProduct?: (productId: string) => void;
  onOpenFreshReset?: () => void;
}

export const ModeSelector: React.FC<ModeSelectorProps> = ({
  onSelectMode,
  recentCreatorProjects = [],
  onResumeCreatorProject,
  affiliateResume,
  onResumeAffiliate,
  affiliateHistory = [],
  pinnedAffiliateIds,
  onLoadAffiliateSession,
  onDeleteAffiliateSession,
  onDeleteAffiliateSessions,
  onClearAffiliateHistory: _onClearAffiliateHistory,
  onTogglePinAffiliate,
  onRenameAffiliateSession,
  onCopyAffiliateSession,
  onDuplicateAffiliateSession,
  creatorHistory = [],
  pinnedCreatorIds,
  onLoadCreatorSession,
  onDeleteCreatorSession,
  onDeleteCreatorSessions,
  onClearCreatorHistory: _onClearCreatorHistory,
  onTogglePinCreator,
  onRenameCreatorSession,
  onCopyCreatorSession,
  onDuplicateCreatorSession,
  onOpenRecentClipcutVideo,
  onClipcutCampaignDeleted,
  activeClipcutCampaignIds = [],
  initialHubMode,
  savedProducts = [],
  onStartNewBatchFromProduct,
  onDeleteSavedProduct,
  onOpenFreshReset,
}) => {
  const [selectedMode, setSelectedMode] = useState<AppMode | null>(null);
  const [projectsSummary, setProjectsSummary] = useState<ProjectWithVideosItem[]>([]);
  const [queueJobs, setQueueJobs] = useState<QueueJob[]>([]);
  const [activeHubMode, setActiveHubMode] = useState<AppMode | null>(null);
  const [hubModeFilter, setHubModeFilter] = useState<ProjectHubModeFilter>('affiliate');
  const [hubRefreshToken, setHubRefreshToken] = useState(0);

  const pollTimerRef = useRef<number | null>(null);
  const isFetchingRef = useRef(false);
  const lastFetchAtRef = useRef(0);
  const activeHubModeRef = useRef<AppMode | null>(null);
  activeHubModeRef.current = activeHubMode;

  const fetchRecentAndQueue = useCallback(
    async (isCancelled?: () => boolean, opts?: { force?: boolean }) => {
      if (isFetchingRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!opts?.force && activeHubModeRef.current !== null) return;
      const now = Date.now();
      if (!opts?.force && now - lastFetchAtRef.current < 2500) return;

      isFetchingRef.current = true;
      lastFetchAtRef.current = now;
      try {
        const [projectsRes, queueRes] = await Promise.all([
          clipcutApi.listProjectsWithVideos().catch(() => null),
          clipcutApi.getQueue().catch(() => null),
        ]);
        if (isCancelled?.()) return;
        if (Array.isArray(projectsRes?.projects)) {
          setProjectsSummary(projectsRes.projects);
        }
        const jobs = Array.isArray(queueRes?.jobs) ? queueRes.jobs : [];
        if (queueRes) {
          setQueueJobs(jobs);
        }

        if (pollTimerRef.current !== null) {
          window.clearTimeout(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        const hasActive = jobs.some((j) => j.status === 'queued' || j.status === 'running');
        if (hasActive && !isCancelled?.() && activeHubModeRef.current === null) {
          pollTimerRef.current = window.setTimeout(() => {
            pollTimerRef.current = null;
            void fetchRecentAndQueue(isCancelled, { force: true });
          }, 4500);
        }
      } catch {
        // Ignore gracefully when backend is unavailable on initial screen
      } finally {
        isFetchingRef.current = false;
      }
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    const isCancelled = () => cancelled;

    void fetchRecentAndQueue(isCancelled, { force: true });
    const onFocus = () => {
      if (Date.now() - lastFetchAtRef.current < 10_000) return;
      void fetchRecentAndQueue(isCancelled);
    };
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      window.removeEventListener('focus', onFocus);
    };
  }, [fetchRecentAndQueue]);

  useEffect(() => {
    if (!initialHubMode) return;
    setActiveHubMode(initialHubMode.mode);
    setHubModeFilter(initialHubMode.mode);
    setHubRefreshToken((t) => t + 1);
  }, [initialHubMode]);

  useEffect(() => {
    if (!activeHubMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveHubMode(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeHubMode]);

  const handleCardSelect = (mode: AppMode) => {
    setSelectedMode(mode);
    onSelectMode(mode);
  };

  const {
    affiliateProjectCount,
    creatorProjectCount,
    affiliateVideoCount,
    creatorVideoCount,
    affiliateActiveCount,
    creatorActiveCount,
  } = useMemo(() => {
    const activeJobs = queueJobs.filter((j) => j.status === 'queued' || j.status === 'running');
    const isCreatorOrigin = (origin?: string | null, campId?: string) =>
      origin === 'gagaswara_creator' || String(campId || '').startsWith('creator');

    let affProjs = 0;
    let crProjs = 0;
    let affVids = 0;
    let crVids = 0;

    for (const p of projectsSummary) {
      if (isCreatorOrigin(p.source_origin, p.campaign.id)) {
        crProjs += 1;
        crVids += p.videos.length;
      } else {
        affProjs += 1;
        affVids += p.videos.length;
      }
    }

    const affActive = activeJobs.filter((j) => !isCreatorOrigin(undefined, j.campaign_id)).length;
    const crActive = activeJobs.filter((j) => isCreatorOrigin(undefined, j.campaign_id)).length;

    return {
      affiliateProjectCount: affProjs,
      creatorProjectCount: crProjs,
      affiliateVideoCount: affVids,
      creatorVideoCount: crVids,
      affiliateActiveCount: affActive,
      creatorActiveCount: crActive,
    };
  }, [queueJobs, projectsSummary]);

  const openModeHub = (mode: AppMode) => {
    setHubModeFilter(mode);
    setActiveHubMode(mode);
    setHubRefreshToken((t) => t + 1);
  };

  const renderCardArtwork = (isBlue: boolean) => {
    if (isBlue) {
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 120 88"
          fill="none"
          className="pointer-events-none absolute right-2 top-1.5 w-16 h-12 sm:w-20 sm:h-14 opacity-60 dark:opacity-30 transition-transform duration-300 group-hover:scale-105"
        >
          <rect
            x="34"
            y="8"
            width="74"
            height="50"
            rx="10"
            className="fill-blue-50 dark:fill-sky-950/60 stroke-blue-200/70 dark:stroke-sky-800/60"
            strokeWidth="1"
          />
          <path
            d="M44 42C55 38 62 24 72 26C81 28 89 16 100 18"
            className="stroke-blue-500/60 dark:stroke-sky-400/70"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="100" cy="18" r="3" className="fill-blue-500 dark:fill-sky-400" />
          <rect x="44" y="48" width="24" height="4" rx="2" className="fill-blue-200 dark:fill-sky-800" />
          <rect x="72" y="48" width="14" height="4" rx="2" className="fill-blue-100 dark:fill-sky-900" />
        </svg>
      );
    }

    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 120 88"
        fill="none"
        className="pointer-events-none absolute right-2 top-1.5 w-16 h-12 sm:w-20 sm:h-14 opacity-60 dark:opacity-30 transition-transform duration-300 group-hover:scale-105"
      >
        <rect
          x="34"
          y="8"
          width="74"
          height="50"
          rx="10"
          className="fill-violet-50 dark:fill-violet-950/60 stroke-violet-200/70 dark:stroke-violet-800/60"
          strokeWidth="1"
        />
        <rect x="46" y="28" width="4" height="16" rx="2" className="fill-violet-300 dark:fill-violet-700" />
        <rect x="54" y="20" width="4" height="24" rx="2" className="fill-violet-500/70 dark:fill-violet-400/70" />
        <rect x="62" y="25" width="4" height="19" rx="2" className="fill-violet-400/70 dark:fill-violet-500/70" />
        <rect x="70" y="16" width="4" height="28" rx="2" className="fill-violet-600/75 dark:fill-violet-400" />
        <rect x="78" y="24" width="4" height="20" rx="2" className="fill-violet-400/70 dark:fill-violet-500/70" />
        <rect x="86" y="21" width="4" height="23" rx="2" className="fill-violet-500/75 dark:fill-violet-400/80" />
        <rect x="94" y="30" width="4" height="14" rx="2" className="fill-violet-300 dark:fill-violet-700" />
      </svg>
    );
  };

  const renderModeColumn = (card: CreativeModeCardConfig) => {
    const isBlue = card.accent === 'blue';
    const isClicked = selectedMode === card.id;
    const ModeIcon = isBlue ? ShoppingBag : Clapperboard;

    const modeProjectCount = card.id === 'affiliate' ? affiliateProjectCount : creatorProjectCount;
    const modeVideoCount = card.id === 'affiliate' ? affiliateVideoCount : creatorVideoCount;
    const modeActiveRenderCount = card.id === 'affiliate' ? affiliateActiveCount : creatorActiveCount;
    const historyCount =
      card.id === 'affiliate'
        ? affiliateHistory.length + (affiliateResume ? 1 : 0)
        : creatorHistory.length + recentCreatorProjects.length;
    const displayProjectCount = Math.max(modeProjectCount, historyCount);

    const statusMetaParts: string[] = [];
    if (displayProjectCount > 0) {
      statusMetaParts.push(`${displayProjectCount} proyek`);
    }
    if (modeVideoCount > 0) {
      statusMetaParts.push(`${modeVideoCount} video`);
    }

    return (
      <article
        key={card.id}
        data-testid={card.cardTestId}
        className={`group relative h-full overflow-hidden rounded-2xl bg-white dark:bg-[#141A29] border transition-all duration-200 ${
          isBlue
            ? 'border-slate-200/95 dark:border-zinc-800 hover:border-blue-400/75 dark:hover:border-sky-500/55 shadow-[0_8px_24px_-12px_rgba(22,119,255,0.2)] hover:shadow-[0_14px_32px_-12px_rgba(22,119,255,0.28)]'
            : 'border-slate-200/95 dark:border-zinc-800 hover:border-violet-400/75 dark:hover:border-violet-500/55 shadow-[0_8px_24px_-12px_rgba(124,58,237,0.2)] hover:shadow-[0_14px_32px_-12px_rgba(124,58,237,0.28)]'
        } ${
          isClicked
            ? isBlue
              ? 'scale-[0.99] ring-2 ring-blue-500/45 border-blue-500'
              : 'scale-[0.99] ring-2 ring-violet-500/45 border-violet-500'
            : ''
        } p-3.5 sm:p-5 flex flex-col gap-2.5 sm:gap-3`}
      >
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -right-12 -top-12 w-32 h-32 rounded-full opacity-0 group-hover:opacity-100 transition-opacity duration-300 ${
            isBlue
              ? 'bg-blue-400/12 dark:bg-sky-500/15'
              : 'bg-violet-400/12 dark:bg-violet-500/15'
          }`}
        />

        {renderCardArtwork(isBlue)}

        {/* Zona Identitas Mode (ringkas agar seluruh layar muat tanpa scroll) */}
        <div
          onClick={() => handleCardSelect(card.id)}
          className="relative z-10 cursor-pointer flex items-center gap-3 pr-14 sm:pr-18"
        >
          <div
            className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
              isBlue
                ? 'bg-blue-50 dark:bg-sky-950/65 text-[#1677FF] dark:text-sky-400'
                : 'bg-violet-50 dark:bg-violet-950/65 text-violet-600 dark:text-violet-400'
            }`}
          >
            <ModeIcon className="w-5 h-5" />
          </div>

          <div className="min-w-0">
            <h3 className="text-base sm:text-xl font-extrabold tracking-tight text-[#0F1E45] dark:text-white leading-tight">
              {card.badgeLabel}
            </h3>
            <p className="text-xs sm:text-sm font-medium text-slate-600 dark:text-zinc-300 mt-0.5 leading-snug">
              {card.description}
            </p>
          </div>
        </div>

        {/* Zona Aksi: Tombol diposisikan lebih ke bawah, berjarak lebar dari judul & lebih dekat ke tautan bawah */}
        <div
          className={`relative z-10 mt-auto flex flex-col gap-1 ${
            isBlue ? 'pt-7 sm:pt-11' : 'pt-5 sm:pt-9'
          }`}
        >
          <button
            type="button"
            data-testid={card.testId}
            onClick={() => handleCardSelect(card.id)}
            className={`w-full h-11 sm:h-12 px-4 sm:px-5 rounded-xl text-white text-sm sm:text-[15px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 whitespace-nowrap ${
              isBlue
                ? 'bg-gradient-to-r from-[#1677FF] to-[#00A6FF] hover:from-[#2684FF] hover:to-[#1AB2FF] border border-[#0D5BD9] border-b-[4px] border-b-[#0A47B5] shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_8px_18px_-4px_rgba(22,119,255,0.55)] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.48),0_10px_22px_-4px_rgba(0,166,255,0.6)] active:translate-y-[2px] active:border-b-[2px] active:shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_3px_8px_-2px_rgba(22,119,255,0.45)] focus-visible:ring-blue-500'
                : 'bg-gradient-to-r from-[#7C3AED] to-[#C026D3] hover:from-[#8B5CF6] hover:to-[#D946EF] border border-[#6D28D9] border-b-[4px] border-b-[#5B21B6] shadow-[inset_0_1px_0_rgba(255,255,255,0.38),0_8px_18px_-4px_rgba(124,58,237,0.55)] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_10px_22px_-4px_rgba(192,38,211,0.58)] active:translate-y-[2px] active:border-b-[2px] active:shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_3px_8px_-2px_rgba(124,58,237,0.45)] focus-visible:ring-violet-500'
            }`}
          >
            <span className="drop-shadow-[0_1px_1px_rgba(0,0,0,0.18)]">{card.ctaLabel}</span>
            <ArrowRight className="w-4 h-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 drop-shadow-[0_1px_1px_rgba(0,0,0,0.18)]" />
          </button>

          <div className="pt-1 border-t border-slate-100 dark:border-zinc-800/80">
            <button
              type="button"
              data-testid={card.id === 'affiliate' ? 'home-affiliate-access-btn' : 'home-creator-access-btn'}
              onClick={(e) => {
                e.stopPropagation();
                openModeHub(card.id);
              }}
              className={`group/link w-full min-h-[32px] sm:min-h-[36px] px-0.5 rounded-lg bg-transparent flex items-center justify-between gap-2 cursor-pointer text-left transition-colors focus:outline-none focus-visible:ring-2 ${
                isBlue
                  ? 'focus-visible:ring-blue-500'
                  : 'focus-visible:ring-violet-500'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 text-[11px] sm:text-[11.5px] font-medium text-slate-500 dark:text-zinc-400 tabular-nums truncate">
                {modeActiveRenderCount > 0 && (
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      isBlue
                        ? 'text-[#1677FF] dark:text-sky-400'
                        : 'text-violet-600 dark:text-violet-400'
                    }`}
                  >
                    <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                    <span>{modeActiveRenderCount} merender</span>
                    {statusMetaParts.length > 0 && (
                      <span aria-hidden="true" className="text-slate-300 dark:text-zinc-600">
                        ·
                      </span>
                    )}
                  </span>
                )}
                <span>
                  {statusMetaParts.length > 0
                    ? statusMetaParts.join(' · ')
                    : modeActiveRenderCount > 0
                      ? ''
                      : 'Belum ada arsip'}
                </span>
              </span>

              <span
                className={`inline-flex items-center gap-1 text-[11.5px] sm:text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                  isBlue
                    ? 'text-[#1677FF] dark:text-sky-400 group-hover/link:text-[#0958D9] dark:group-hover/link:text-sky-300'
                    : 'text-violet-600 dark:text-violet-400 group-hover/link:text-violet-700 dark:group-hover/link:text-violet-300'
                }`}
              >
                <span className="underline decoration-current/45 underline-offset-4 group-hover/link:decoration-current">
                  Video Hasil & Riwayat
                </span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0 transition-transform duration-150 group-hover/link:translate-x-0.5" />
              </span>
            </button>
          </div>
        </div>
      </article>
    );
  };

  const hubIsCreator = hubModeFilter === 'creator';

  return (
    <section
      aria-label="Pilih Mode Studio KataKlip"
      className="relative w-full min-h-[calc(100dvh-6.5rem)] sm:min-h-0 flex-1 pt-2 sm:pt-6 pb-4 sm:pb-6 flex flex-col items-center justify-start"
    >
      <div className="relative z-10 w-full max-w-4xl mx-auto flex flex-col gap-5 sm:gap-9">
        {/* Hook Utama: Tipografi Minimalis 2 Baris dengan Gradien hanya pada "konten apa?" */}
        <header className="w-full flex justify-center px-2 sm:px-4 pt-1 sm:pt-2">
          <div className="inline-flex flex-col items-center text-center max-w-full">
            <h2
              aria-label={CREATIVE_MODE_HEADER.fullTitle}
              className="select-none"
            >
              <span className="block text-sm sm:text-lg font-semibold tracking-tight text-slate-500 dark:text-zinc-400">
                {CREATIVE_MODE_HEADER.titleLine1}
              </span>
              <span className="mt-1 block text-balance text-3xl sm:text-[42px] font-extrabold tracking-[-0.03em] leading-[1.1] text-[#0F1E45] dark:text-white">
                {CREATIVE_MODE_HEADER.titleLine2Words.first}{' '}
                <span className="bg-gradient-to-r from-[#1677FF] to-[#0EA5E9] dark:from-sky-400 dark:to-blue-300 bg-clip-text text-transparent">
                  {CREATIVE_MODE_HEADER.titleLine2Words.second}{' '}
                  {CREATIVE_MODE_HEADER.titleLine2Words.third}
                </span>
              </span>
            </h2>
            <div
              aria-hidden="true"
              className="mt-3 self-start h-[2px] w-24 rounded-full bg-gradient-to-r from-[#1677FF] via-sky-400/70 to-transparent shadow-[0_0_10px_rgba(22,119,255,0.45)]"
            />
          </div>
        </header>

        {/* Two Mode Columns (Ringkas & Terlihat Penuh Tanpa Scroll) */}
        <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-6 items-stretch">
          {CREATIVE_MODE_CARDS.map(renderModeColumn)}
        </div>
      </div>

      {/* Unified Project & Video Hub Modal (Satu Pintu) */}
      {activeHubMode &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-testid="home-mode-hub-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Pusat Proyek & Hasil Video"
            className="fixed inset-0 z-[1150] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setActiveHubMode(null)}
          >
            <div
              className="w-full sm:max-w-2xl max-h-[88dvh] bg-white dark:bg-[#121725] border border-slate-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Mobile Grab Handle */}
              <div className="flex sm:hidden justify-center pt-2.5 pb-1 shrink-0">
                <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
              </div>

              {/* Header */}
              <div className="px-4 py-3 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-extrabold text-[#0F1E45] dark:text-white truncate">
                    {hubIsCreator
                      ? 'Pusat Proyek & Video Kreator'
                      : hubModeFilter === 'affiliate'
                        ? 'Pusat Proyek & Video Affiliator'
                        : 'Pusat Proyek & Hasil Video'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                    Satu pintu untuk skrip, video hasil render, unduh ZIP, dan kelola penyimpanan
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Tutup panel"
                  onClick={() => setActiveHubMode(null)}
                  className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-600 dark:text-zinc-300 flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Scrollable Unified Hub Body */}
              <div
                style={{ scrollbarGutter: 'stable' }}
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-5 pt-3"
              >
                <React.Suspense
                  fallback={
                    <div className="py-12 flex items-center justify-center">
                      <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
                    </div>
                  }
                >
                  <UnifiedProjectHub
                    modeFilter={hubModeFilter}
                    onModeFilterChange={setHubModeFilter}
                    showModeTabs={true}
                    affiliateHistory={affiliateHistory}
                    creatorHistory={creatorHistory}
                    pinnedAffiliateIds={pinnedAffiliateIds}
                    pinnedCreatorIds={pinnedCreatorIds}
                    affiliateResume={affiliateResume}
                    onResumeAffiliate={onResumeAffiliate}
                    recentCreatorProjects={recentCreatorProjects}
                    onResumeCreatorProject={onResumeCreatorProject}
                    onTogglePinAffiliate={onTogglePinAffiliate}
                    onTogglePinCreator={onTogglePinCreator}
                    onRenameAffiliate={onRenameAffiliateSession}
                    onRenameCreator={onRenameCreatorSession}
                    onCopyAffiliate={onCopyAffiliateSession}
                    onCopyCreator={onCopyCreatorSession}
                    onDuplicateAffiliate={onDuplicateAffiliateSession}
                    onDuplicateCreator={onDuplicateCreatorSession}
                    onLoadAffiliate={onLoadAffiliateSession}
                    onLoadCreator={onLoadCreatorSession}
                    onDeleteAffiliate={onDeleteAffiliateSession}
                    onDeleteAffiliates={onDeleteAffiliateSessions}
                    onDeleteCreator={onDeleteCreatorSession}
                    onDeleteCreators={onDeleteCreatorSessions}
                    onOpenFreshReset={onOpenFreshReset}
                    onOpenClipcutVideo={onOpenRecentClipcutVideo}
                    onCampaignDeleted={(cid) => {
                      onClipcutCampaignDeleted?.(cid);
                      void fetchRecentAndQueue();
                    }}
                    onCloseOverlay={() => setActiveHubMode(null)}
                    onEnterModeStudio={(mode) => handleCardSelect(mode)}
                    activeClipcutCampaignIds={activeClipcutCampaignIds}
                    refreshToken={hubRefreshToken}
                    savedProducts={savedProducts}
                    onStartNewBatchFromProduct={onStartNewBatchFromProduct}
                    onDeleteSavedProduct={onDeleteSavedProduct}
                    testIdPrefix="home-hub"
                  />
                </React.Suspense>
              </div>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
};
