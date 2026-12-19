/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Cloud,
  FolderKanban,
  HardDrive,
  X,
} from 'lucide-react';
import type { HistorySession, SavedProductProfile } from '../types';
import type { AppMode, CreatorHistorySession, CreatorProject } from '../types/creator';
import {
  type HubResumeAffiliate,
  type ProjectHubModeFilter,
  UnifiedProjectHub,
} from './UnifiedProjectHub';

interface GlobalHistoryDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeMode: AppMode | null;
  isCloudSynced?: boolean;
  affiliateHistory: HistorySession[];
  creatorHistory: CreatorHistorySession[];
  pinnedAffiliateIds: string[];
  pinnedCreatorIds: string[];
  affiliateResume?: HubResumeAffiliate | null;
  onResumeAffiliate?: () => void;
  recentCreatorProjects?: CreatorProject[];
  onResumeCreatorProject?: (projectId: string) => void;
  onTogglePinAffiliate: (id: string) => void;
  onTogglePinCreator: (id: string) => void;
  onRenameAffiliate: (id: string, newTitle: string) => void;
  onRenameCreator: (id: string, newTitle: string) => void;
  onCopyAffiliate: (session: HistorySession) => void;
  onCopyCreator: (session: CreatorHistorySession) => void;
  onDuplicateAffiliate: (session: HistorySession) => void;
  onDuplicateCreator: (session: CreatorHistorySession) => void;
  onLoadAffiliate: (session: HistorySession) => void;
  onLoadCreator: (session: CreatorHistorySession) => void;
  onDeleteAffiliate: (id: string) => void;
  onDeleteAffiliates?: (ids: string[]) => void;
  onClearAffiliate?: () => void;
  onDeleteCreator: (id: string) => void;
  onDeleteCreators?: (ids: string[]) => void;
  onClearCreator?: () => void;
  onOpenClipcutVideo?: (
    campaignId: string,
    videoId: string | null,
    step: 'results' | 'editor',
    sourceOrigin?: string | null
  ) => void;
  onClipcutCampaignDeleted?: (campaignId: string) => void;
  activeClipcutCampaignIds?: string[];
  hasUnsavedAffiliateDraft?: boolean;
  hasUnsavedCreatorDraft?: boolean;
  savedProducts?: SavedProductProfile[];
  onStartNewBatchFromProduct?: (product: SavedProductProfile) => void;
  onDeleteSavedProduct?: (productId: string) => void;
  onOpenFreshReset?: () => void;
}

export const GlobalHistoryDrawer: React.FC<GlobalHistoryDrawerProps> = ({
  isOpen,
  onClose,
  activeMode,
  isCloudSynced = false,
  affiliateHistory,
  creatorHistory,
  pinnedAffiliateIds,
  pinnedCreatorIds,
  affiliateResume,
  onResumeAffiliate,
  recentCreatorProjects = [],
  onResumeCreatorProject,
  onTogglePinAffiliate,
  onTogglePinCreator,
  onRenameAffiliate,
  onRenameCreator,
  onCopyAffiliate,
  onCopyCreator,
  onDuplicateAffiliate,
  onDuplicateCreator,
  onLoadAffiliate,
  onLoadCreator,
  onDeleteAffiliate,
  onDeleteAffiliates,
  onDeleteCreator,
  onDeleteCreators,
  onOpenClipcutVideo,
  onClipcutCampaignDeleted,
  activeClipcutCampaignIds = [],
  hasUnsavedAffiliateDraft = false,
  hasUnsavedCreatorDraft = false,
  savedProducts = [],
  onStartNewBatchFromProduct,
  onDeleteSavedProduct,
  onOpenFreshReset,
}) => {
  const [activeTab, setActiveTab] = useState<ProjectHubModeFilter>('all');
  const [refreshToken, setRefreshToken] = useState(0);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 639px)').matches : false
  );
  const [sheetDragY, setSheetDragY] = useState(0);
  const [isDraggingSheet, setIsDraggingSheet] = useState(false);
  const dragStartYRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    mq.addListener(sync);
    return () => mq.removeListener(sync);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setSheetDragY(0);
      setIsDraggingSheet(false);
      dragStartYRef.current = null;
      return;
    }

    if (activeMode === 'affiliate') {
      setActiveTab('affiliate');
    } else if (activeMode === 'creator') {
      setActiveTab('creator');
    } else {
      setActiveTab('all');
    }
    setRefreshToken((t) => t + 1);
  }, [isOpen, activeMode]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const rafId = window.requestAnimationFrame(() => {
      document.body.style.overflow = 'hidden';
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow === 'hidden' ? '' : prevOverflow;
    };
  }, [isOpen, onClose]);

  const handleSheetTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    dragStartYRef.current = e.touches[0].clientY;
    setIsDraggingSheet(true);
  };

  const handleSheetTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null || e.touches.length !== 1) return;
    const deltaY = e.touches[0].clientY - dragStartYRef.current;
    setSheetDragY(deltaY > 0 ? Math.min(deltaY, 260) : 0);
  };

  const handleSheetTouchEnd = () => {
    if (dragStartYRef.current === null) return;
    dragStartYRef.current = null;
    setIsDraggingSheet(false);
    if (sheetDragY > 72) {
      onClose();
    } else {
      setSheetDragY(0);
    }
  };

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  const drawerContent = (
    <>
      {/* Drawer Header */}
      <div className="px-4 py-3.5 border-b border-slate-200/80 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-sky-400 flex items-center justify-center shrink-0">
            <FolderKanban className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-[#0F1E45] dark:text-white tracking-tight truncate">
              Pusat Proyek &amp; Hasil Video
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400 flex items-center gap-1.5 mt-0.5 truncate">
              {isCloudSynced ? (
                <>
                  <Cloud className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Skrip tersinkron ke Cloud · Video tersimpan di perangkat</span>
                </>
              ) : (
                <>
                  <HardDrive className="w-3 h-3 text-slate-400 dark:text-zinc-500 shrink-0" />
                  <span>Tersimpan lokal di perangkat ini</span>
                </>
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          data-testid="global-history-close-btn"
          aria-label="Tutup pusat proyek"
          className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-600 dark:text-zinc-300 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Unified Project Hub Body */}
      <div
        style={{
          scrollbarGutter: 'stable',
          ...(isMobileViewport
            ? { paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }
            : {}),
        }}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 pt-3"
      >
        <UnifiedProjectHub
          modeFilter={activeTab}
          onModeFilterChange={setActiveTab}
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
          onRenameAffiliate={onRenameAffiliate}
          onRenameCreator={onRenameCreator}
          onCopyAffiliate={onCopyAffiliate}
          onCopyCreator={onCopyCreator}
          onDuplicateAffiliate={onDuplicateAffiliate}
          onDuplicateCreator={onDuplicateCreator}
          onLoadAffiliate={onLoadAffiliate}
          onLoadCreator={onLoadCreator}
          onDeleteAffiliate={onDeleteAffiliate}
          onDeleteAffiliates={onDeleteAffiliates}
          onDeleteCreator={onDeleteCreator}
          onDeleteCreators={onDeleteCreators}
          onOpenFreshReset={onOpenFreshReset}
          onOpenClipcutVideo={onOpenClipcutVideo}
          onCampaignDeleted={onClipcutCampaignDeleted}
          onCloseOverlay={onClose}
          hasUnsavedAffiliateDraft={hasUnsavedAffiliateDraft}
          hasUnsavedCreatorDraft={hasUnsavedCreatorDraft}
          activeClipcutCampaignIds={activeClipcutCampaignIds}
          refreshToken={refreshToken}
          savedProducts={savedProducts}
          onStartNewBatchFromProduct={onStartNewBatchFromProduct}
          onDeleteSavedProduct={onDeleteSavedProduct}
          testIdPrefix="global-history"
        />
      </div>
    </>
  );

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pusat Proyek & Hasil Video"
      data-testid="global-history-drawer-backdrop"
      className={`fixed inset-0 z-[80] flex bg-slate-950/45 backdrop-blur-[1px] animate-in fade-in duration-150 ${
        isMobileViewport ? 'items-end justify-center' : 'items-stretch justify-end'
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      {isMobileViewport ? (
        <div
          data-testid="global-history-mobile-sheet"
          style={{
            transform: sheetDragY > 0 ? `translateY(${sheetDragY}px)` : undefined,
            transition: isDraggingSheet ? 'none' : 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
          className="relative w-full max-w-md h-[88dvh] max-h-[88dvh] bg-white dark:bg-[#141A29] rounded-t-3xl border-t border-slate-200/85 dark:border-zinc-800 shadow-[0_-12px_40px_-10px_rgba(15,30,69,0.28)] flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 duration-150"
        >
          <div
            onTouchStart={handleSheetTouchStart}
            onTouchMove={handleSheetTouchMove}
            onTouchEnd={handleSheetTouchEnd}
            onTouchCancel={handleSheetTouchEnd}
            className="pt-2.5 pb-1 flex items-center justify-center shrink-0 touch-none cursor-grab active:cursor-grabbing"
            aria-hidden="true"
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
          </div>
          {drawerContent}
        </div>
      ) : (
        <div
          data-testid="global-history-desktop-drawer"
          className="relative w-full max-w-xl h-full bg-white dark:bg-[#141A29] border-l border-slate-200/85 dark:border-zinc-800 shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-right-4 duration-150"
        >
          {drawerContent}
        </div>
      )}
    </div>,
    document.body
  );
};
