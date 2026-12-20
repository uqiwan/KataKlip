/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArchiveRestore,
  ArrowRight,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Edit3,
  FileText,
  Film,
  FolderKanban,
  HardDrive,
  Layers,
  Loader2,
  MoreHorizontal,
  Package,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import type { HierarchySnapshot, WorkspaceProject } from '../../shared/projectHierarchy';
import type { HistorySession, SavedProductProfile } from '../types';
import type { AppMode, CreatorHistorySession, CreatorProject } from '../types/creator';
import type {
  ClipcutSourceOrigin,
  PlatformTarget,
  ProjectWithVideosItem,
  QueueJob,
  VideoUnitSummary,
} from '../types/clipcut';
import { clipcutApi, subscribeLocalQueue } from '../services/clipcutApi';
import { loadHierarchySnapshot } from '../services/hierarchyStore';
import { isLocalClipcutMode } from '../services/clipcutLocalMode';
import { normalizeProductLookupKey } from '../services/productLibraryService';
import { buildDownloadVideoStem, buildProjectZipFilename } from '../../shared/scriptNaming';
import { GLOBAL_THEME_SURFACES } from '../utils/globalDesignTokens';
import { downloadValidatedMedia, fetchValidatedMediaBlobUrl } from '../utils/mediaDownload';
import { ConfirmModal } from './clipcut/ClipCutUiPrimitives';
import { ProjectDetailDrawer } from './clipcut/ProjectDetailDrawer';
import { HierarchyHubView } from './HierarchyHubView';

export type ProjectHubModeFilter = 'all' | 'affiliate' | 'creator';
export type ProjectHubStatusFilter = 'all' | 'ready' | 'draft';
export type ProjectHubSortOption = 'newest' | 'oldest' | 'name_asc' | 'videos_desc';

export interface HubResumeAffiliate {
  title: string;
  subtitle: string;
}

export interface UnifiedProjectHubProps {
  modeFilter: ProjectHubModeFilter;
  onModeFilterChange?: (mode: ProjectHubModeFilter) => void;
  showModeTabs?: boolean;
  affiliateHistory: HistorySession[];
  creatorHistory: CreatorHistorySession[];
  pinnedAffiliateIds?: string[];
  pinnedCreatorIds?: string[];
  affiliateResume?: HubResumeAffiliate | null;
  onResumeAffiliate?: () => void;
  recentCreatorProjects?: CreatorProject[];
  onResumeCreatorProject?: (projectId: string) => void;
  onTogglePinAffiliate?: (id: string) => void;
  onTogglePinCreator?: (id: string) => void;
  onRenameAffiliate?: (id: string, newTitle: string) => void;
  onRenameCreator?: (id: string, newTitle: string) => void;
  onCopyAffiliate?: (session: HistorySession) => void;
  onCopyCreator?: (session: CreatorHistorySession) => void;
  onDuplicateAffiliate?: (session: HistorySession) => void;
  onDuplicateCreator?: (session: CreatorHistorySession) => void;
  onLoadAffiliate?: (session: HistorySession) => void;
  onLoadCreator?: (session: CreatorHistorySession) => void;
  onDeleteAffiliate?: (id: string) => void;
  onDeleteAffiliates?: (ids: string[]) => void;
  onDeleteCreator?: (id: string) => void;
  onDeleteCreators?: (ids: string[]) => void;
  onOpenFreshReset?: () => void;
  onOpenClipcutVideo?: (
    campaignId: string,
    videoId: string | null,
    step: 'results' | 'editor',
    sourceOrigin?: string | null
  ) => void;
  onCampaignDeleted?: (campaignId: string) => void;
  onCloseOverlay?: () => void;
  onEnterModeStudio?: (mode: AppMode) => void;
  hasUnsavedAffiliateDraft?: boolean;
  hasUnsavedCreatorDraft?: boolean;
  activeClipcutCampaignIds?: string[];
  refreshToken?: number;
  savedProducts?: SavedProductProfile[];
  onStartNewBatchFromProduct?: (product: SavedProductProfile, project?: WorkspaceProject | null) => void;
  onStartNewProject?: () => void;
  onDeleteSavedProduct?: (productId: string) => void;
  hierarchySnapshot?: HierarchySnapshot | null;
  onRefreshHierarchy?: () => void | Promise<void>;
  testIdPrefix?: string;
}

interface UnifiedProjectRecord {
  key: string;
  mode: 'affiliate' | 'creator';
  sourceOrigin: ClipcutSourceOrigin;
  title: string;
  subtitle: string;
  updatedAtMs: number;
  scriptCount: number;
  isPinned: boolean;
  campaignItem: ProjectWithVideosItem | null;
  affiliateSession: HistorySession | null;
  creatorSession: CreatorHistorySession | null;
  readyCount: number;
  draftCount: number;
  totalVideos: number;
  totalSizeBytes: number;
  activeRenderCount: number;
}

interface PendingDraftAction {
  title: string;
  actionLabel: string;
  onConfirm: () => void;
}

interface PendingDeleteProject {
  record: UnifiedProjectRecord;
  alsoDeleteScripts: boolean;
}

interface PendingDeleteVideo {
  campaignId: string;
  campaignTitle: string;
  video: VideoUnitSummary;
}

const PINNED_CAMPAIGNS_STORAGE_KEY = 'kataklip_pinned_campaigns_v1';

function loadPinnedCampaignIds(): string[] {
  try {
    const raw = localStorage.getItem(PINNED_CAMPAIGNS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function savePinnedCampaignIds(ids: string[]): void {
  try {
    localStorage.setItem(PINNED_CAMPAIGNS_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage limits
  }
}

function slugifyProjectKey(text: string): string {
  return (text || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1) {
    const kb = Math.max(1, Math.round(bytes / 1024));
    return `${kb} KB`;
  }
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(1)} GB`;
  }
  return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`;
}

function formatRelativeDate(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const diff = Date.now() - ms;
  if (diff < 60_000) return 'Baru saja';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} mnt lalu`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} jam lalu`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} hr lalu`;
  return new Date(ms).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function parseTimeMs(val?: string | number | null): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const parsed = Date.parse(val);
  return Number.isFinite(parsed) ? parsed : 0;
}

export const UnifiedProjectHub: React.FC<UnifiedProjectHubProps> = ({
  modeFilter,
  onModeFilterChange,
  showModeTabs = true,
  affiliateHistory,
  creatorHistory,
  pinnedAffiliateIds = [],
  pinnedCreatorIds = [],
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
  onOpenFreshReset,
  onOpenClipcutVideo,
  onCampaignDeleted,
  onCloseOverlay,
  onEnterModeStudio,
  hasUnsavedAffiliateDraft = false,
  hasUnsavedCreatorDraft = false,
  activeClipcutCampaignIds = [],
  refreshToken = 0,
  savedProducts = [],
  onStartNewBatchFromProduct,
  onStartNewProject,
  onDeleteSavedProduct,
  hierarchySnapshot: externalHierarchySnapshot = null,
  onRefreshHierarchy,
  testIdPrefix = 'project-hub',
}) => {
  const [projects, setProjects] = useState<ProjectWithVideosItem[]>([]);
  const [internalHierarchySnapshot, setInternalHierarchySnapshot] = useState<HierarchySnapshot | null>(null);
  const [viewMode, setViewMode] = useState<'hierarki' | 'klasik'>(() => {
    try {
      const saved = localStorage.getItem('kataklip_hub_view_mode');
      return saved === 'klasik' ? 'klasik' : 'hierarki';
    } catch {
      return 'hierarki';
    }
  });
  const [totalStorageBytes, setTotalStorageBytes] = useState<number>(0);
  const [emptyDraftCount, setEmptyDraftCount] = useState<number>(0);
  const [loadingProjects, setLoadingProjects] = useState<boolean>(true);
  const [queueJobs, setQueueJobs] = useState<QueueJob[]>([]);

  const reloadLocalHierarchy = useCallback(async () => {
    try {
      if (onRefreshHierarchy) {
        await onRefreshHierarchy();
      }
      const snap = await loadHierarchySnapshot();
      setInternalHierarchySnapshot(snap);
    } catch {
      // ignore non-fatal snapshot read errors
    }
  }, [onRefreshHierarchy]);

  useEffect(() => {
    if (externalHierarchySnapshot) return;
    let active = true;
    loadHierarchySnapshot()
      .then((snap) => {
        if (active) setInternalHierarchySnapshot(snap);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [externalHierarchySnapshot, refreshToken, affiliateHistory.length, creatorHistory.length]);

  const activeHierarchySnapshot = externalHierarchySnapshot || internalHierarchySnapshot;

  const [statusFilter, setStatusFilter] = useState<ProjectHubStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<ProjectHubSortOption>('newest');
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, true>>({});

  const [pinnedCampaignIds, setPinnedCampaignIds] = useState<string[]>(() =>
    loadPinnedCampaignIds()
  );

  // Rename state
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [savingRename, setSavingRename] = useState(false);

  // Video preview & downloads
  const [quickPlay, setQuickPlay] = useState<{
    campaignId: string;
    campaignTitle: string;
    sourceOrigin: ClipcutSourceOrigin;
    video: VideoUnitSummary;
  } | null>(null);
  const [quickPlayUrl, setQuickPlayUrl] = useState<string | null>(null);
  const [quickPlayLoading, setQuickPlayLoading] = useState(false);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [downloadingZipId, setDownloadingZipId] = useState<string | null>(null);

  // Confirmation modals & feedback
  const [pendingDraftConfirm, setPendingDraftConfirm] = useState<PendingDraftAction | null>(null);
  const [pendingDeleteProject, setPendingDeleteProject] = useState<PendingDeleteProject | null>(
    null
  );
  const [deletingProjectBusy, setDeletingProjectBusy] = useState(false);
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedRecordKeys, setSelectedRecordKeys] = useState<Set<string>>(() => new Set());
  const [pendingBulkDelete, setPendingBulkDelete] = useState<{
    records: UnifiedProjectRecord[];
    alsoDeleteScripts: boolean;
  } | null>(null);
  const [bulkDeletingBusy, setBulkDeletingBusy] = useState(false);
  const [pendingDeleteVideo, setPendingDeleteVideo] = useState<PendingDeleteVideo | null>(null);
  const [deletingVideoBusy, setDeletingVideoBusy] = useState(false);
  const [cleanupConfirmOpen, setCleanupConfirmOpen] = useState(false);
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [storageModalOpen, setStorageModalOpen] = useState(false);
  const [openMenuState, setOpenMenuState] = useState<{
    rec: UnifiedProjectRecord;
    rect: { top: number; bottom: number; right: number; left: number };
    triggerEl: HTMLElement | null;
  } | null>(null);
  const [menuCoords, setMenuCoords] = useState<{
    top: number;
    left: number;
    maxHeight: number;
  } | null>(null);
  const [detailTarget, setDetailTarget] = useState<{
    productTitle: string;
    record: UnifiedProjectRecord;
  } | null>(null);
  const [hubMessage, setHubMessage] = useState<{
    text: string;
    type: 'success' | 'error' | 'info';
  } | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const isFetchingRef = useRef(false);
  const quickPlayVideoRef = useRef<HTMLVideoElement | null>(null);
  const menuPanelRef = useRef<HTMLDivElement | null>(null);

  const closeRowMenu = useCallback(() => {
    setOpenMenuState(null);
    setMenuCoords(null);
  }, []);

  useLayoutEffect(() => {
    if (!openMenuState || typeof window === 'undefined') {
      setMenuCoords(null);
      return;
    }
    const margin = 12;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const panelRect = menuPanelRef.current?.getBoundingClientRect();
    const menuWidth = Math.min(220, vw - margin * 2);
    const measuredHeight = panelRect && panelRect.height > 20 ? panelRect.height : 240;
    const { rect } = openMenuState;
    const left = Math.max(margin, Math.min(vw - menuWidth - margin, rect.right - menuWidth));
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUpward = spaceBelow < measuredHeight && spaceAbove > spaceBelow;

    if (openUpward) {
      const maxHeight = Math.max(120, spaceAbove - 6);
      const usedHeight = Math.min(measuredHeight, maxHeight);
      const top = Math.max(margin, rect.top - usedHeight - 6);
      setMenuCoords({ top, left, maxHeight });
    } else {
      const maxHeight = Math.max(120, spaceBelow - 6);
      const usedHeight = Math.min(measuredHeight, maxHeight);
      const top = Math.max(margin, Math.min(vh - usedHeight - margin, rect.bottom + 6));
      setMenuCoords({ top, left, maxHeight });
    }
  }, [openMenuState]);

  useEffect(() => {
    if (!openMenuState) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        (menuPanelRef.current?.contains(target) || openMenuState.triggerEl?.contains(target))
      ) {
        return;
      }
      closeRowMenu();
    };
    const onScroll = (e: Event) => {
      const target = e.target;
      if (target instanceof Node && menuPanelRef.current?.contains(target)) return;
      closeRowMenu();
    };
    const onResize = () => closeRowMenu();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const trigger = openMenuState.triggerEl;
        closeRowMenu();
        trigger?.focus?.();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [openMenuState, closeRowMenu]);

  const showHubNotice = useCallback(
    (text: string, type: 'success' | 'error' | 'info' = 'info') => {
      setHubMessage({ text, type });
      window.setTimeout(() => {
        setHubMessage((prev) => (prev?.text === text ? null : prev));
      }, 3000);
    },
    []
  );

  const fetchHubData = useCallback(async (isCancelled?: () => boolean) => {
    if (isFetchingRef.current) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    isFetchingRef.current = true;
    try {
      const [projRes, queueRes] = await Promise.all([
        clipcutApi.listProjectsWithVideos().catch(() => null),
        clipcutApi.getQueue().catch(() => null),
      ]);
      if (isCancelled?.()) return;
      if (projRes) {
        setProjects(Array.isArray(projRes.projects) ? projRes.projects : []);
        setTotalStorageBytes(Number(projRes.total_storage_bytes || 0));
        setEmptyDraftCount(Number(projRes.empty_draft_count || 0));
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
      if (hasActive && !isLocalClipcutMode() && !isCancelled?.()) {
        pollTimerRef.current = window.setTimeout(() => {
          pollTimerRef.current = null;
          void fetchHubData(isCancelled);
        }, 4500);
      }
    } finally {
      isFetchingRef.current = false;
      if (!isCancelled?.()) {
        setLoadingProjects(false);
      }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let lastFocusRefreshAt = Date.now();
    const isCancelled = () => cancelled;
    void fetchHubData(isCancelled);

    const onFocus = () => {
      if (Date.now() - lastFocusRefreshAt < 10_000) return;
      lastFocusRefreshAt = Date.now();
      void fetchHubData(isCancelled);
    };
    window.addEventListener('focus', onFocus);

    let unsubLocal: (() => void) | null = null;
    if (isLocalClipcutMode()) {
      unsubLocal = subscribeLocalQueue((q) => {
        if (cancelled) return;
        setQueueJobs(Array.isArray(q?.jobs) ? q.jobs : []);
      });
    }

    return () => {
      cancelled = true;
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      window.removeEventListener('focus', onFocus);
      unsubLocal?.();
    };
  }, [fetchHubData, refreshToken]);

  useEffect(() => {
    const releaseQuickPlayMedia = () => {
      const v = quickPlayVideoRef.current;
      if (v) {
        try {
          v.pause();
          v.removeAttribute('src');
          v.load();
        } catch {
          // ignore
        }
      }
    };

    if (!quickPlay) {
      releaseQuickPlayMedia();
      setQuickPlayUrl((prev) => {
        if (prev && prev.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(prev);
          } catch {}
        }
        return null;
      });
      return;
    }

    let cancelled = false;
    const directSrc = clipcutApi.videoStreamUrl(quickPlay.video.proyek_key, 'final', {
      version: quickPlay.video.active_version ?? undefined,
      bust: Date.now(),
    });
    if (directSrc.startsWith('blob:') || directSrc.startsWith('data:')) {
      setQuickPlayUrl(directSrc);
      setQuickPlayLoading(false);
      return () => {
        cancelled = true;
        releaseQuickPlayMedia();
      };
    }

    setQuickPlayLoading(true);
    setQuickPlayUrl(directSrc);
    void fetchValidatedMediaBlobUrl({
      url: directSrc,
      filename: `${quickPlay.video.id}.mp4`,
      expectedKind: 'mp4',
    })
      .then((res) => {
        if (cancelled) {
          if (res.objectUrl?.startsWith('blob:')) {
            try {
              URL.revokeObjectURL(res.objectUrl);
            } catch {}
          }
          return;
        }
        if (res.objectUrl) {
          setQuickPlayUrl((prev) => {
            if (prev && prev !== res.objectUrl && prev.startsWith('blob:')) {
              try {
                URL.revokeObjectURL(prev);
              } catch {}
            }
            return res.objectUrl;
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setQuickPlayLoading(false);
      });

    return () => {
      cancelled = true;
      releaseQuickPlayMedia();
    };
  }, [quickPlay]);

  const activeJobsByProyek = useMemo(() => {
    const map = new Map<string, QueueJob>();
    for (const j of queueJobs) {
      if ((j.status === 'queued' || j.status === 'running') && j.proyek_key) {
        map.set(j.proyek_key, j);
      }
    }
    return map;
  }, [queueJobs]);

  const unifiedRecords = useMemo<UnifiedProjectRecord[]>(() => {
    const matchedAffIds = new Set<string>();
    const matchedCrIds = new Set<string>();
    const affPinnedSet = new Set(pinnedAffiliateIds);
    const crPinnedSet = new Set(pinnedCreatorIds);
    const campPinnedSet = new Set(pinnedCampaignIds);

    const affByProjectKey = new Map<string, HistorySession>();
    const affBySlugKey = new Map<string, HistorySession>();
    for (const sess of affiliateHistory) {
      affByProjectKey.set(`aff:${sess.id}`, sess);
      const slug = slugifyProjectKey(sess.productName || sess.productBrief?.name || '');
      if (slug && !affBySlugKey.has(`aff:${slug}`)) {
        affBySlugKey.set(`aff:${slug}`, sess);
      }
    }

    const crByProjectKey = new Map<string, CreatorHistorySession>();
    const crBySlugKey = new Map<string, CreatorHistorySession>();
    for (const sess of creatorHistory) {
      crByProjectKey.set(`creator:${sess.id}`, sess);
      const slug = slugifyProjectKey(sess.title || sess.project?.projectName || '');
      if (slug && !crBySlugKey.has(`creator:${slug}`)) {
        crBySlugKey.set(`creator:${slug}`, sess);
      }
    }

    const records: UnifiedProjectRecord[] = [];

    for (const p of projects) {
      const camp = p.campaign;
      const origin: ClipcutSourceOrigin =
        p.source_origin ||
        (camp.gagaswara_project_id?.startsWith('creator:') || camp.id.startsWith('creator')
          ? 'gagaswara_creator'
          : camp.gagaswara_project_id?.startsWith('aff:') || camp.id.startsWith('aff')
            ? 'gagaswara_affiliate'
            : 'manual');
      const mode: 'affiliate' | 'creator' = origin === 'gagaswara_creator' ? 'creator' : 'affiliate';
      const gid = camp.gagaswara_project_id || '';

      let matchedAff: HistorySession | null = null;
      let matchedCr: CreatorHistorySession | null = null;

      if (mode === 'creator') {
        matchedCr =
          crByProjectKey.get(gid) ||
          creatorHistory.find((s) => gid === `creator:${s.id}` || camp.id.includes(s.id)) ||
          crBySlugKey.get(`creator:${slugifyProjectKey(camp.nama_produk || camp.title)}`) ||
          null;
        if (matchedCr) matchedCrIds.add(matchedCr.id);
      } else {
        matchedAff =
          affByProjectKey.get(gid) ||
          affiliateHistory.find((s) => gid === `aff:${s.id}` || camp.id === `aff_${s.id}`) ||
          affBySlugKey.get(gid) ||
          affBySlugKey.get(`aff:${slugifyProjectKey(camp.nama_produk || camp.title)}`) ||
          null;
        if (matchedAff) matchedAffIds.add(matchedAff.id);
      }

      const activeRenderCount = p.videos.filter((v) => activeJobsByProyek.has(v.proyek_key)).length;
      const campUpdated = parseTimeMs(camp.updated_at || camp.created_at);
      const sessUpdated = matchedAff?.timestamp || matchedCr?.timestamp || 0;
      const isPinned =
        (matchedAff ? affPinnedSet.has(matchedAff.id) : false) ||
        (matchedCr ? crPinnedSet.has(matchedCr.id) : false) ||
        campPinnedSet.has(camp.id);

      const scriptCount = matchedAff
        ? matchedAff.scripts.length
        : matchedCr
          ? matchedCr.scriptCount
          : p.videos.length;
      const readyCount = p.videos.filter((v) => v.has_output || v.status === 'selesai').length;
      const draftCount = Math.max(0, p.videos.length - readyCount);

      records.push({
        key: `camp:${camp.id}`,
        mode,
        sourceOrigin: origin,
        title: camp.title || matchedAff?.productName || matchedCr?.title || 'Proyek Video',
        subtitle:
          camp.nama_produk && camp.nama_produk !== camp.title
            ? camp.nama_produk
            : matchedAff?.category ||
              matchedCr?.category ||
              matchedCr?.project?.scriptSettings?.foundation?.format ||
              '',
        updatedAtMs: Math.max(campUpdated, sessUpdated),
        scriptCount,
        isPinned,
        campaignItem: p,
        affiliateSession: matchedAff,
        creatorSession: matchedCr,
        readyCount,
        draftCount,
        totalVideos: p.videos.length,
        totalSizeBytes: Number(p.storage_bytes || 0),
        activeRenderCount,
      });
    }

    for (const sess of affiliateHistory) {
      if (matchedAffIds.has(sess.id)) continue;
      records.push({
        key: `aff:${sess.id}`,
        mode: 'affiliate',
        sourceOrigin: 'gagaswara_affiliate',
        title: sess.productName || 'Proyek Affiliator',
        subtitle: sess.category || '',
        updatedAtMs: sess.timestamp || 0,
        scriptCount: sess.scripts.length,
        isPinned: affPinnedSet.has(sess.id),
        campaignItem: null,
        affiliateSession: sess,
        creatorSession: null,
        readyCount: 0,
        draftCount: 0,
        totalVideos: 0,
        totalSizeBytes: 0,
        activeRenderCount: 0,
      });
    }

    for (const sess of creatorHistory) {
      if (matchedCrIds.has(sess.id)) continue;
      records.push({
        key: `cr:${sess.id}`,
        mode: 'creator',
        sourceOrigin: 'gagaswara_creator',
        title: sess.title || 'Proyek Kreator',
        subtitle: sess.category || sess.project?.scriptSettings?.foundation?.format || '',
        updatedAtMs: sess.timestamp || 0,
        scriptCount: sess.scriptCount,
        isPinned: crPinnedSet.has(sess.id),
        campaignItem: null,
        affiliateSession: null,
        creatorSession: sess,
        readyCount: 0,
        draftCount: 0,
        totalVideos: 0,
        totalSizeBytes: 0,
        activeRenderCount: 0,
      });
    }

    return records;
  }, [
    projects,
    affiliateHistory,
    creatorHistory,
    pinnedAffiliateIds,
    pinnedCreatorIds,
    pinnedCampaignIds,
    activeJobsByProyek,
  ]);

  const counts = useMemo(() => {
    const all = unifiedRecords.length;
    const affiliate = unifiedRecords.filter((r) => r.mode === 'affiliate').length;
    const creator = unifiedRecords.filter((r) => r.mode === 'creator').length;
    const scoped =
      modeFilter === 'all'
        ? unifiedRecords
        : unifiedRecords.filter((r) => r.mode === modeFilter);
    const ready = scoped.filter((r) => r.readyCount > 0).length;
    const draft = scoped.filter((r) => r.readyCount === 0).length;
    return { all, affiliate, creator, scopedTotal: scoped.length, ready, draft };
  }, [unifiedRecords, modeFilter]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = unifiedRecords.filter((rec) => {
      if (modeFilter !== 'all' && rec.mode !== modeFilter) return false;
      if (statusFilter === 'ready' && rec.readyCount === 0) return false;
      if (statusFilter === 'draft' && rec.readyCount > 0) return false;
      if (!q) return true;
      const haystack = [
        rec.title,
        rec.subtitle,
        rec.campaignItem?.campaign.nama_produk,
        ...(rec.campaignItem?.videos.map((v) => v.title) || []),
        ...(rec.affiliateSession?.scripts.map((s) => s.title) || []),
        rec.creatorSession?.project?.brief?.topicAndCore?.mainTopic,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    list.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      switch (sortBy) {
        case 'oldest':
          return a.updatedAtMs - b.updatedAtMs;
        case 'name_asc':
          return a.title.localeCompare(b.title, 'id-ID', { sensitivity: 'base' });
        case 'videos_desc': {
          const vDiff = b.totalVideos - a.totalVideos;
          if (vDiff !== 0) return vDiff;
          return b.updatedAtMs - a.updatedAtMs;
        }
        case 'newest':
        default:
          return b.updatedAtMs - a.updatedAtMs;
      }
    });

    return list;
  }, [unifiedRecords, modeFilter, statusFilter, searchQuery, sortBy]);

  const [collapsedMasterKeys, setCollapsedMasterKeys] = useState<Set<string>>(() => new Set());

  type HubDisplayEntry =
    | {
        kind: 'master_group';
        groupKey: string;
        mode: 'affiliate' | 'creator';
        product: SavedProductProfile | null;
        title: string;
        category: string;
        updatedAtMs: number;
        isPinned: boolean;
        totalVideos: number;
        readyCount: number;
        totalSizeBytes: number;
        activeRenderCount: number;
        batches: UnifiedProjectRecord[];
      }
    | {
        kind: 'single';
        record: UnifiedProjectRecord;
      };

  const displayEntries = useMemo<HubDisplayEntry[]>(() => {
    const productById = new Map<string, SavedProductProfile>();
    const productByNormKey = new Map<string, SavedProductProfile>();
    for (const p of savedProducts) {
      if (!p?.productId) continue;
      productById.set(p.productId, p);
      const nk = normalizeProductLookupKey(p.name);
      if (nk && !productByNormKey.has(nk)) {
        productByNormKey.set(nk, p);
      }
    }

    const groupsMap = new Map<
      string,
      {
        groupKey: string;
        mode: 'affiliate' | 'creator';
        product: SavedProductProfile | null;
        title: string;
        category: string;
        batches: UnifiedProjectRecord[];
      }
    >();
    const entries: HubDisplayEntry[] = [];

    for (const rec of filteredRecords) {
      if (rec.mode === 'creator') {
        const explicitCreatorPid = rec.campaignItem?.campaign.product_id || '';
        const rawCreatorName =
          rec.campaignItem?.campaign.nama_produk || rec.creatorSession?.title || rec.title;
        const normCreatorName = normalizeProductLookupKey(rawCreatorName);
        const groupKey = explicitCreatorPid
          ? `creator-pid:${explicitCreatorPid}`
          : normCreatorName
            ? `creator-name:${normCreatorName}`
            : `creator-rec:${rec.key}`;

        let grp = groupsMap.get(groupKey);
        if (!grp) {
          grp = {
            groupKey,
            mode: 'creator',
            product: null,
            title: rawCreatorName || rec.title,
            category: rec.subtitle || 'Konten Kreator',
            batches: [],
          };
          groupsMap.set(groupKey, grp);
        }
        grp.batches.push(rec);
        continue;
      }

      const explicitPid = rec.campaignItem?.campaign.product_id || rec.affiliateSession?.productId;
      const rawName = rec.campaignItem?.campaign.nama_produk || rec.title;
      const normName = normalizeProductLookupKey(rawName);
      const matchedProduct =
        (explicitPid ? productById.get(explicitPid) : undefined) ||
        (normName ? productByNormKey.get(normName) : undefined) ||
        null;

      const groupKey = matchedProduct
        ? `prod:${matchedProduct.productId}`
        : explicitPid
          ? `pid:${explicitPid}`
          : normName
            ? `name:${normName}`
            : `rec:${rec.key}`;

      let grp = groupsMap.get(groupKey);
      if (!grp) {
        grp = {
          groupKey,
          mode: 'affiliate',
          product: matchedProduct,
          title: matchedProduct?.name || rawName || rec.title,
          category: matchedProduct?.category || rec.subtitle || '',
          batches: [],
        };
        groupsMap.set(groupKey, grp);
      }
      grp.batches.push(rec);
    }

    // Also show SavedProductProfile items with 0 batches yet when browsing all/draft affiliate items
    if (modeFilter !== 'creator' && statusFilter !== 'ready') {
      const q = searchQuery.trim().toLowerCase();
      for (const prod of savedProducts) {
        const gKey = `prod:${prod.productId}`;
        if (groupsMap.has(gKey)) continue;
        if (q) {
          const hay = [prod.name, prod.category, prod.productBrief?.description]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) continue;
        }
        groupsMap.set(gKey, {
          groupKey: gKey,
          mode: 'affiliate',
          product: prod,
          title: prod.name,
          category: prod.category,
          batches: [],
        });
      }
    }

    for (const grp of groupsMap.values()) {
      const maxBatchTs = grp.batches.reduce((mx, b) => Math.max(mx, b.updatedAtMs), 0);
      const updatedAtMs = Math.max(maxBatchTs, grp.product?.updatedAt || 0);
      const isPinned = grp.batches.some((b) => b.isPinned);
      const totalVideos = grp.batches.reduce((acc, b) => acc + b.totalVideos, 0);
      const readyCount = grp.batches.reduce((acc, b) => acc + b.readyCount, 0);
      const totalSizeBytes = grp.batches.reduce((acc, b) => acc + b.totalSizeBytes, 0);
      const activeRenderCount = grp.batches.reduce((acc, b) => acc + b.activeRenderCount, 0);

      entries.push({
        kind: 'master_group',
        groupKey: grp.groupKey,
        mode: grp.mode,
        product: grp.product,
        title: grp.title,
        category: grp.category,
        updatedAtMs,
        isPinned,
        totalVideos,
        readyCount,
        totalSizeBytes,
        activeRenderCount,
        batches: grp.batches,
      });
    }

    entries.sort((a, b) => {
      const aPinned = a.kind === 'master_group' ? a.isPinned : a.record.isPinned;
      const bPinned = b.kind === 'master_group' ? b.isPinned : b.record.isPinned;
      if (aPinned !== bPinned) return aPinned ? -1 : 1;

      const aUpdated = a.kind === 'master_group' ? a.updatedAtMs : a.record.updatedAtMs;
      const bUpdated = b.kind === 'master_group' ? b.updatedAtMs : b.record.updatedAtMs;
      const aTitle = a.kind === 'master_group' ? a.title : a.record.title;
      const bTitle = b.kind === 'master_group' ? b.title : b.record.title;
      const aVideos = a.kind === 'master_group' ? a.totalVideos : a.record.totalVideos;
      const bVideos = b.kind === 'master_group' ? b.totalVideos : b.record.totalVideos;

      switch (sortBy) {
        case 'oldest':
          return aUpdated - bUpdated;
        case 'name_asc':
          return aTitle.localeCompare(bTitle, 'id-ID', { sensitivity: 'base' });
        case 'videos_desc': {
          const vDiff = bVideos - aVideos;
          if (vDiff !== 0) return vDiff;
          return bUpdated - aUpdated;
        }
        case 'newest':
        default:
          return bUpdated - aUpdated;
      }
    });

    return entries;
  }, [filteredRecords, savedProducts, modeFilter, statusFilter, searchQuery, sortBy]);

  const toggleMasterCollapsed = (groupKey: string) => {
    setCollapsedMasterKeys((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };

  const toggleExpanded = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const executeWithDraftGuard = (
    targetMode: AppMode,
    title: string,
    actionLabel: string,
    run: () => void
  ) => {
    const shouldWarn =
      (targetMode === 'affiliate' && hasUnsavedAffiliateDraft) ||
      (targetMode === 'creator' && hasUnsavedCreatorDraft);

    if (!shouldWarn) {
      onCloseOverlay?.();
      run();
      return;
    }

    setPendingDraftConfirm({
      title,
      actionLabel,
      onConfirm: () => {
        setPendingDraftConfirm(null);
        onCloseOverlay?.();
        run();
      },
    });
  };

  const handleTogglePin = (rec: UnifiedProjectRecord) => {
    if (rec.affiliateSession && onTogglePinAffiliate) {
      onTogglePinAffiliate(rec.affiliateSession.id);
    } else if (rec.creatorSession && onTogglePinCreator) {
      onTogglePinCreator(rec.creatorSession.id);
    } else if (rec.campaignItem) {
      const cid = rec.campaignItem.campaign.id;
      setPinnedCampaignIds((prev) => {
        const next = prev.includes(cid) ? prev.filter((x) => x !== cid) : [cid, ...prev];
        savePinnedCampaignIds(next);
        return next;
      });
    }
  };

  const handleCommitRename = async (rec: UnifiedProjectRecord) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenamingKey(null);
      return;
    }
    setSavingRename(true);
    try {
      if (rec.campaignItem) {
        await clipcutApi.updateCampaign(rec.campaignItem.campaign.id, { title: trimmed });
      }
      if (rec.affiliateSession && onRenameAffiliate) {
        onRenameAffiliate(rec.affiliateSession.id, trimmed);
      }
      if (rec.creatorSession && onRenameCreator) {
        onRenameCreator(rec.creatorSession.id, trimmed);
      }
      setRenamingKey(null);
      await fetchHubData();
      showHubNotice('Nama proyek diperbarui.', 'success');
    } catch (err: any) {
      showHubNotice(err?.message || 'Gagal mengganti nama proyek.', 'error');
    } finally {
      setSavingRename(false);
    }
  };

  const handleDownloadVideo = async (
    campaignId: string,
    campaignTitle: string,
    video: VideoUnitSummary
  ) => {
    if (!video.has_output || downloadingKey) return;
    setDownloadingKey(video.proyek_key);
    try {
      const activeVer = video.active_version ?? undefined;
      const stem = buildDownloadVideoStem({
        projectName: campaignTitle || campaignId,
        order: video.order || 1,
        rawTitle: activeVer ? `${video.title}_v${activeVer}` : video.title,
        batchDate: video.rendered_at || Date.now(),
        fallbackId: video.id,
      });
      await downloadValidatedMedia({
        url: clipcutApi.videoStreamUrl(video.proyek_key, 'final', {
          download: true,
          filename: `${stem}.mp4`,
          version: activeVer,
          bust: video.rendered_at || Date.now(),
        }),
        filename: `${stem}.mp4`,
        expectedKind: 'mp4',
      });
    } catch (err: any) {
      showHubNotice(err?.message || 'Gagal mengunduh MP4.', 'error');
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleDownloadProjectZip = async (rec: UnifiedProjectRecord) => {
    const camp = rec.campaignItem?.campaign;
    if (!camp || downloadingZipId) return;
    setDownloadingZipId(camp.id);
    try {
      const zipFilename = buildProjectZipFilename(camp.nama_produk || camp.title || camp.id, camp.id, {
        batchDate: camp.created_at,
      });
      const { url, filename } = await clipcutApi.prepareAllZipDownload(camp.id, zipFilename);
      await downloadValidatedMedia({
        url,
        filename,
        expectedKind: 'zip',
      });
      showHubNotice(`Arsip "${filename}" berhasil diunduh.`, 'success');
    } catch (err: any) {
      showHubNotice(err?.message || 'Gagal mengunduh ZIP proyek.', 'error');
    } finally {
      setDownloadingZipId(null);
    }
  };

  const handleConfirmDeleteProject = async () => {
    if (!pendingDeleteProject || deletingProjectBusy) return;
    const { record, alsoDeleteScripts } = pendingDeleteProject;
    setDeletingProjectBusy(true);
    try {
      if (record.campaignItem) {
        const cid = record.campaignItem.campaign.id;
        await clipcutApi.deleteCampaign(cid, 'delete');
        onCampaignDeleted?.(cid);
      }
      const shouldDeleteScript = alsoDeleteScripts || !record.campaignItem;
      if (shouldDeleteScript) {
        if (record.affiliateSession && onDeleteAffiliate) {
          onDeleteAffiliate(record.affiliateSession.id);
        }
        if (record.creatorSession && onDeleteCreator) {
          onDeleteCreator(record.creatorSession.id);
        }
      }
      setPendingDeleteProject(null);
      await fetchHubData();
      showHubNotice('Proyek berhasil dihapus.', 'info');
    } catch (err: any) {
      showHubNotice(err?.message || 'Gagal menghapus proyek.', 'error');
    } finally {
      setDeletingProjectBusy(false);
    }
  };

  const handleConfirmDeleteVideo = async () => {
    if (!pendingDeleteVideo || deletingVideoBusy) return;
    setDeletingVideoBusy(true);
    try {
      await clipcutApi.deleteOrReleaseVideo(
        pendingDeleteVideo.campaignId,
        pendingDeleteVideo.video.id
      );
      setPendingDeleteVideo(null);
      await fetchHubData();
      showHubNotice('Video berhasil dihapus dari proyek.', 'info');
    } catch (err: any) {
      showHubNotice(err?.message || 'Gagal menghapus video.', 'error');
    } finally {
      setDeletingVideoBusy(false);
    }
  };

  const handleCleanupEmptyDrafts = async () => {
    if (cleanupBusy) return;
    setCleanupBusy(true);
    try {
      const res = await clipcutApi.cleanupEmptyDraftProjects(activeClipcutCampaignIds);
      for (const cid of res.deleted_campaign_ids || []) {
        onCampaignDeleted?.(cid);
      }
      setCleanupConfirmOpen(false);
      await fetchHubData();
      showHubNotice(
        res.deleted_count > 0
          ? `${res.deleted_count} proyek kosong / draf lama dibersihkan.`
          : 'Tidak ada proyek kosong yang perlu dibersihkan.',
        'success'
      );
    } catch (err: any) {
      showHubNotice(err?.message || 'Gagal membersihkan proyek kosong.', 'error');
    } finally {
      setCleanupBusy(false);
    }
  };

  const toggleSelectRecord = (recKey: string) => {
    setSelectedRecordKeys((prev) => {
      const next = new Set(prev);
      if (next.has(recKey)) next.delete(recKey);
      else next.add(recKey);
      return next;
    });
  };

  const selectedRecords = useMemo(
    () => filteredRecords.filter((rec) => selectedRecordKeys.has(rec.key)),
    [filteredRecords, selectedRecordKeys]
  );

  const handleConfirmBulkDelete = async () => {
    if (!pendingBulkDelete || bulkDeletingBusy) return;
    setBulkDeletingBusy(true);
    try {
      const { records, alsoDeleteScripts } = pendingBulkDelete;
      const skippedActive = records.filter((r) => r.activeRenderCount > 0);
      const deletable = records.filter((r) => r.activeRenderCount === 0);

      const campaignIds = deletable
        .map((r) => r.campaignItem?.campaign.id)
        .filter((id): id is string => Boolean(id));

      let deletedCampaignIds = new Set<string>();
      let skippedFromEngine: string[] = [];

      if (campaignIds.length > 0) {
        const res = await clipcutApi.bulkDeleteCampaigns(campaignIds, 'delete');
        deletedCampaignIds = new Set(res.deleted_ids || []);
        skippedFromEngine = res.skipped_running_ids || [];
        for (const cid of deletedCampaignIds) {
          onCampaignDeleted?.(cid);
        }
      }

      const affIds: string[] = [];
      const creatorIds: string[] = [];
      for (const rec of deletable) {
        if (rec.campaignItem && !deletedCampaignIds.has(rec.campaignItem.campaign.id)) {
          continue;
        }
        const shouldDeleteScript = alsoDeleteScripts || !rec.campaignItem;
        if (!shouldDeleteScript) continue;
        if (rec.affiliateSession) affIds.push(rec.affiliateSession.id);
        if (rec.creatorSession) creatorIds.push(rec.creatorSession.id);
      }

      if (affIds.length > 0) {
        if (onDeleteAffiliates) {
          onDeleteAffiliates(affIds);
        } else if (onDeleteAffiliate) {
          for (const id of affIds) onDeleteAffiliate(id);
        }
      }
      if (creatorIds.length > 0) {
        if (onDeleteCreators) {
          onDeleteCreators(creatorIds);
        } else if (onDeleteCreator) {
          for (const id of creatorIds) onDeleteCreator(id);
        }
      }

      const deletedTotalCount =
        deletedCampaignIds.size +
        deletable.filter((r) => !r.campaignItem && (r.affiliateSession || r.creatorSession)).length;
      const skippedTotalCount = skippedActive.length + skippedFromEngine.length;

      setPendingBulkDelete(null);
      setSelectedRecordKeys(new Set());
      setIsSelectMode(false);
      await fetchHubData();

      if (skippedTotalCount > 0) {
        showHubNotice(
          `${deletedTotalCount} proyek dihapus · ${skippedTotalCount} proyek dilewati karena masih dirender.`,
          'info'
        );
      } else {
        showHubNotice(`${deletedTotalCount} proyek berhasil dihapus.`, 'success');
      }
    } catch (err: any) {
      showHubNotice(err?.message || 'Gagal menghapus proyek terpilih.', 'error');
    } finally {
      setBulkDeletingBusy(false);
    }
  };

  const totalVideoCount = useMemo(
    () => projects.reduce((acc, p) => acc + p.videos.length, 0),
    [projects]
  );

  const showAffiliateResume =
    Boolean(affiliateResume && onResumeAffiliate) &&
    (modeFilter === 'all' || modeFilter === 'affiliate');
  const showCreatorResume =
    recentCreatorProjects.length > 0 &&
    Boolean(onResumeCreatorProject) &&
    (modeFilter === 'all' || modeFilter === 'creator');

  return (
    <div data-testid={`${testIdPrefix}-unified-hub`} className="space-y-3 w-full min-w-0">
      {/* Mode Filter Tabs */}
      {showModeTabs && onModeFilterChange && (
        <div
          role="tablist"
          aria-label="Filter mode proyek"
          className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900/80 border border-slate-200/80 dark:border-zinc-800"
        >
          {(
            [
              { id: 'all', label: `Semua (${counts.all})` },
              { id: 'affiliate', label: `Affiliator (${counts.affiliate})` },
              { id: 'creator', label: `Kreator (${counts.creator})` },
            ] as const
          ).map((tab) => {
            const active = modeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`${testIdPrefix}-mode-tab-${tab.id}`}
                onClick={() => onModeFilterChange(tab.id)}
                className={`h-8 px-2 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer truncate ${
                  active
                    ? tab.id === 'creator'
                      ? 'bg-violet-600 text-white shadow-xs'
                      : 'bg-[#1677FF] text-white shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Hierarchy / Classic View Mode Switcher */}
      <div className="flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Mode tampilan daftar proyek"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900/80 border border-slate-200/80 dark:border-zinc-800"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'hierarki'}
            data-testid={`${testIdPrefix}-view-hierarki-btn`}
            onClick={() => {
              setViewMode('hierarki');
              try {
                localStorage.setItem('kataklip_hub_view_mode', 'hierarki');
              } catch {
                // ignore
              }
            }}
            className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              viewMode === 'hierarki'
                ? 'bg-white dark:bg-[#141A29] text-[#0F1E45] dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-[#1677FF] dark:text-sky-400" />
            <span>Hierarki</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'klasik'}
            data-testid={`${testIdPrefix}-view-klasik-btn`}
            onClick={() => {
              setViewMode('klasik');
              try {
                localStorage.setItem('kataklip_hub_view_mode', 'klasik');
              } catch {
                // ignore
              }
            }}
            className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              viewMode === 'klasik'
                ? 'bg-white dark:bg-[#141A29] text-[#0F1E45] dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FolderKanban className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400" />
            <span>Klasik</span>
          </button>
        </div>

        {onOpenFreshReset && viewMode === 'hierarki' && (
          <button
            type="button"
            data-testid={`${testIdPrefix}-fresh-reset-btn`}
            onClick={onOpenFreshReset}
            title="Mulai Fresh / Reset Ruang Kerja"
            className={`h-8 px-2.5 rounded-xl text-[11px] font-bold shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
          >
            <RotateCcw className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="hidden sm:inline">Mulai Fresh</span>
          </button>
        )}
      </div>

      {/* Inline Hub Notice (visible in both modes) */}
      {viewMode === 'hierarki' && hubMessage && (
        <div
          className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            hubMessage.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
              : hubMessage.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                : 'bg-blue-50 dark:bg-sky-950/35 border-blue-200 dark:border-sky-800 text-blue-700 dark:text-sky-300'
          }`}
        >
          <span>{hubMessage.text}</span>
          <button
            type="button"
            onClick={() => setHubMessage(null)}
            className="text-current/70 hover:text-current cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {viewMode === 'hierarki' ? (
        activeHierarchySnapshot ? (
          <HierarchyHubView
            snapshot={activeHierarchySnapshot}
            clipcutProjects={projects}
            savedProducts={savedProducts}
            affiliateHistory={affiliateHistory}
            creatorHistory={creatorHistory}
            onRefreshHierarchy={reloadLocalHierarchy}
            onStartNewWaveForProduct={
              onStartNewBatchFromProduct
                ? (product, project) => {
                    onCloseOverlay?.();
                    onStartNewBatchFromProduct(product, project);
                  }
                : undefined
            }
            onStartNewProject={() => {
              onCloseOverlay?.();
              if (onStartNewProject) {
                onStartNewProject();
              } else {
                onEnterModeStudio?.('affiliate');
              }
            }}
            onOpenAffiliateSession={
              onLoadAffiliate
                ? (sess) => {
                    onCloseOverlay?.();
                    onLoadAffiliate(sess);
                  }
                : undefined
            }
            onOpenCreatorSession={
              onLoadCreator
                ? (sess) => {
                    onCloseOverlay?.();
                    onLoadCreator(sess);
                  }
                : undefined
            }
            onOpenClipcutCampaign={
              onOpenClipcutVideo
                ? (cid, vid, step, orig) => {
                    onCloseOverlay?.();
                    onOpenClipcutVideo(cid, vid, step, orig);
                  }
                : undefined
            }
            onNotify={showHubNotice}
            modeFilter={modeFilter}
            testIdPrefix={`${testIdPrefix}-hier`}
          />
        ) : (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
            <span>Memuat hierarki proyek...</span>
          </div>
        )
      ) : (
        <>
      {/* Search, Status Filter, Sort & Storage Utility Modal Trigger */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
        <div className="relative w-full sm:flex-1 sm:min-w-[140px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari produk, proyek, atau skrip..."
            className={`w-full h-9 pl-8 pr-8 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Hapus pencarian"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <select
            aria-label="Filter status proyek"
            data-testid={`${testIdPrefix}-status-filter`}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'ready' | 'draft')}
            className={`flex-1 sm:flex-none h-9 px-2 rounded-xl text-xs font-semibold shrink-0 cursor-pointer tabular-nums ${GLOBAL_THEME_SURFACES.neutralInput}`}
          >
            <option value="all">Semua ({counts.scopedTotal})</option>
            <option value="ready">Siap ({counts.ready})</option>
            <option value="draft">Draf ({counts.draft})</option>
          </select>
          <select
            aria-label="Urutkan proyek"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as ProjectHubSortOption)}
            className={`flex-1 sm:flex-none h-9 px-2 rounded-xl text-xs font-semibold shrink-0 cursor-pointer ${GLOBAL_THEME_SURFACES.neutralInput}`}
          >
            <option value="newest">Terbaru</option>
            <option value="oldest">Terlama</option>
            <option value="name_asc">A–Z</option>
            <option value="videos_desc">Terbanyak</option>
          </select>
          {filteredRecords.length > 0 && (
            <button
              type="button"
              data-testid={`${testIdPrefix}-select-mode-btn`}
              onClick={() => {
                closeRowMenu();
                setIsSelectMode((prev) => {
                  const next = !prev;
                  if (!next) setSelectedRecordKeys(new Set());
                  return next;
                });
              }}
              className={`h-9 px-2.5 rounded-xl text-xs font-bold shrink-0 inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                isSelectMode
                  ? 'bg-[#1677FF] text-white shadow-xs'
                  : GLOBAL_THEME_SURFACES.secondaryBtn
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5 shrink-0" />
              <span>{isSelectMode ? 'Batal' : 'Pilih'}</span>
            </button>
          )}
          {(projects.length > 0 || totalStorageBytes > 0) && (
            <button
              type="button"
              data-testid={`${testIdPrefix}-storage-btn`}
              onClick={() => setStorageModalOpen(true)}
              title="Kelola penyimpanan & draf kosong"
              aria-label="Kelola penyimpanan"
              className={`relative h-9 w-9 rounded-xl shrink-0 flex items-center justify-center cursor-pointer ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
            >
              <HardDrive className="w-4 h-4 text-slate-600 dark:text-zinc-300" />
              {emptyDraftCount > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-500" />
              )}
            </button>
          )}
          {onOpenFreshReset && (
            <button
              type="button"
              data-testid={`${testIdPrefix}-fresh-reset-btn`}
              onClick={onOpenFreshReset}
              title="Mulai Fresh / Reset Ruang Kerja"
              className={`h-9 px-2.5 rounded-xl text-xs font-bold shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
            >
              <RotateCcw className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="hidden sm:inline">Mulai Fresh</span>
            </button>
          )}
        </div>
      </div>

      {/* Multi-Select Toolbar Bar */}
      {isSelectMode && filteredRecords.length > 0 && (
        <div
          data-testid={`${testIdPrefix}-select-toolbar`}
          className="px-3 py-2 rounded-xl border border-blue-200 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/35 flex items-center justify-between gap-2 text-xs"
        >
          <div className="font-bold text-[#0F1E45] dark:text-white tabular-nums">
            {selectedRecords.length > 0
              ? `${selectedRecords.length} dari ${filteredRecords.length} proyek dipilih`
              : 'Centang proyek yang ingin dihapus sekaligus'}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid={`${testIdPrefix}-select-all-btn`}
              onClick={() => {
                if (selectedRecords.length === filteredRecords.length) {
                  setSelectedRecordKeys(new Set());
                } else {
                  setSelectedRecordKeys(new Set(filteredRecords.map((r) => r.key)));
                }
              }}
              className="text-[11px] font-bold text-[#1677FF] dark:text-sky-400 hover:underline cursor-pointer"
            >
              {selectedRecords.length === filteredRecords.length ? 'Batal Pilih Semua' : 'Pilih Semua'}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsSelectMode(false);
                setSelectedRecordKeys(new Set());
              }}
              className="text-[11px] font-bold text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-white cursor-pointer"
            >
              Selesai
            </button>
          </div>
        </div>
      )}

      {/* Inline Hub Notice */}
      {hubMessage && (
        <div
          className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            hubMessage.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
              : hubMessage.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                : 'bg-blue-50 dark:bg-sky-950/35 border-blue-200 dark:border-sky-800 text-blue-700 dark:text-sky-300'
          }`}
        >
          <span>{hubMessage.text}</span>
          <button
            type="button"
            onClick={() => setHubMessage(null)}
            className="text-current/70 hover:text-current cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Active Unsaved Draft Shortcut Cards */}
      {!searchQuery && statusFilter !== 'ready' && (showAffiliateResume || showCreatorResume) && (
        <div className="space-y-2">
          {showAffiliateResume && affiliateResume && onResumeAffiliate && (
            <button
              type="button"
              onClick={() => {
                onCloseOverlay?.();
                onResumeAffiliate();
              }}
              className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-blue-200 dark:border-sky-800/60 bg-blue-50/70 dark:bg-sky-950/30 hover:border-blue-400 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[10px] font-bold text-[#1677FF] dark:text-sky-400 flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  <span>Sesi Affiliator Aktif</span>
                </div>
                <div className="text-xs font-extrabold text-[#0F1E45] dark:text-white truncate">
                  {affiliateResume.title}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                  {affiliateResume.subtitle}
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#1677FF] dark:text-sky-400 shrink-0" />
            </button>
          )}

          {showCreatorResume &&
            onResumeCreatorProject &&
            recentCreatorProjects.slice(0, 2).map((proj) => (
              <button
                key={proj.projectId}
                type="button"
                onClick={() => {
                  onCloseOverlay?.();
                  onResumeCreatorProject(proj.projectId);
                }}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-violet-200 dark:border-violet-800/60 bg-violet-50/70 dark:bg-violet-950/30 hover:border-violet-400 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-[10px] font-bold text-violet-700 dark:text-violet-400 flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    <span>Draf Kreator Aktif</span>
                  </div>
                  <div className="text-xs font-extrabold text-[#0F1E45] dark:text-white truncate">
                    {proj.projectName || 'Proyek Kreator'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                    {proj.scriptVersions.length} naskah · Tahap {proj.currentStep || 1}/5
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
              </button>
            ))}
        </div>
      )}

      {/* Unified Project List */}
      {loadingProjects && unifiedRecords.length === 0 && savedProducts.length === 0 ? (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
          <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
          <span>Memuat proyek &amp; video...</span>
        </div>
      ) : displayEntries.length === 0 ? (
        <div className="py-10 px-4 text-center space-y-3 rounded-2xl border border-dashed border-slate-200 dark:border-zinc-800">
          <FolderKanban className="w-8 h-8 mx-auto text-slate-400" />
          <div className="space-y-1">
            <p className="text-xs sm:text-sm font-bold text-slate-700 dark:text-zinc-200">
              {searchQuery
                ? 'Proyek tidak ditemukan'
                : statusFilter === 'ready'
                  ? 'Belum ada proyek dengan video siap tayang'
                  : 'Belum ada proyek tersimpan'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
              {searchQuery
                ? 'Coba kata kunci atau filter status yang lain.'
                : 'Buat skrip atau gabungkan footage di studio untuk memulai proyek pertama Anda.'}
            </p>
          </div>
          {!searchQuery && onEnterModeStudio && modeFilter !== 'all' && (
            <button
              type="button"
              onClick={() => {
                onCloseOverlay?.();
                onEnterModeStudio(modeFilter);
              }}
              className={`min-h-[38px] px-4 rounded-xl text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                modeFilter === 'creator'
                  ? 'bg-violet-600 hover:bg-violet-700'
                  : 'bg-[#1677FF] hover:bg-[#1262D6]'
              }`}
            >
              <span>{modeFilter === 'creator' ? 'Masuk Studio Kreator' : 'Masuk Studio Affiliator'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {(() => {
            const renderRecordCard = (
              rec: UnifiedProjectRecord,
              nestedInMaster = false,
              masterTitle?: string,
              batchIndexLabel?: string
            ) => {
              const isCreator = rec.mode === 'creator';
              const camp = rec.campaignItem?.campaign || null;
              const isRenaming = renamingKey === rec.key;
              const menuOpen = openMenuState?.rec.key === rec.key;

              const metaParts: string[] = [];
              if (rec.scriptCount > 0) metaParts.push(`${rec.scriptCount} Skrip`);
              if (rec.totalVideos > 0) {
                metaParts.push(
                  rec.readyCount > 0
                    ? `${rec.readyCount}/${rec.totalVideos} Video Siap`
                    : `${rec.totalVideos} Video`
                );
              } else {
                metaParts.push('Draf Skrip');
              }
              if (rec.updatedAtMs > 0) {
                metaParts.push(formatRelativeDate(rec.updatedAtMs));
              }

              const handlePrimaryOpen = () => {
                if (camp) {
                  setDetailTarget({
                    productTitle: masterTitle || camp.nama_produk || rec.subtitle || 'Produk',
                    record: rec,
                  });
                  return;
                }
                if (rec.affiliateSession && onLoadAffiliate) {
                  const sess = rec.affiliateSession;
                  executeWithDraftGuard('affiliate', sess.productName, 'Buka Skrip', () =>
                    onLoadAffiliate(sess)
                  );
                  return;
                }
                if (rec.creatorSession && onLoadCreator) {
                  const sess = rec.creatorSession;
                  executeWithDraftGuard('creator', sess.title, 'Buka Skrip', () =>
                    onLoadCreator(sess)
                  );
                }
              };

              const isSelected = selectedRecordKeys.has(rec.key);
              const isProjectExpanded = expandedKeys.has(rec.key);
              const campVideos = rec.campaignItem?.videos || [];
              const sessionScripts =
                rec.affiliateSession?.scripts ||
                (rec.creatorSession
                  ? [
                      {
                        id: rec.creatorSession.id,
                        title: rec.creatorSession.title,
                      },
                    ]
                  : []);
              const canExpandTree = campVideos.length > 0 || sessionScripts.length > 0;

              return (
                <article
                  key={rec.key}
                  data-testid={`${testIdPrefix}-card-${camp?.id || rec.affiliateSession?.id || rec.creatorSession?.id || rec.key}`}
                  onClick={isSelectMode ? () => toggleSelectRecord(rec.key) : undefined}
                  className={`${
                    nestedInMaster
                      ? `py-2 first:pt-1 last:pb-0.5 ${isSelected ? 'bg-blue-50/50 dark:bg-sky-950/25 rounded-xl px-2 -mx-2' : ''}`
                      : `rounded-2xl border p-3 sm:p-3.5 shadow-2xs ${
                          isSelected
                            ? 'border-[#1677FF] dark:border-sky-500 bg-blue-50/45 dark:bg-sky-950/25'
                            : 'border-slate-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/55'
                        }`
                  } ${isSelectMode ? 'cursor-pointer transition-colors' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    {isSelectMode && (
                      <input
                        type="checkbox"
                        aria-label={`Pilih proyek ${rec.title}`}
                        data-testid={`${testIdPrefix}-select-${rec.key}`}
                        checked={isSelected}
                        onChange={() => toggleSelectRecord(rec.key)}
                        onClick={(e) => e.stopPropagation()}
                        className="w-4 h-4 rounded border-slate-300 text-[#1677FF] focus:ring-[#1677FF] cursor-pointer shrink-0"
                      />
                    )}
                    {!isSelectMode && canExpandTree && (
                      <button
                        type="button"
                        data-testid={`${testIdPrefix}-expand-tree-${camp?.id || rec.key}`}
                        aria-label={isProjectExpanded ? 'Tutup daftar skrip & video' : 'Buka daftar skrip & video'}
                        aria-expanded={isProjectExpanded}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleExpanded(rec.key);
                        }}
                        className="w-7 h-7 rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                      >
                        {isProjectExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    <div className="min-w-0 flex-1">
                      {isRenaming ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            autoFocus
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleCommitRename(rec);
                              if (e.key === 'Escape') setRenamingKey(null);
                            }}
                            className={`flex-1 h-8 px-2.5 rounded-lg text-xs font-bold ${GLOBAL_THEME_SURFACES.neutralInput}`}
                          />
                          <button
                            type="button"
                            disabled={savingRename}
                            onClick={() => void handleCommitRename(rec)}
                            className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            {savingRename ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingKey(null)}
                            className="h-8 px-2 rounded-lg bg-slate-100 dark:bg-zinc-800 text-slate-500 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-1.5 min-w-0">
                            <FolderKanban
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isCreator
                                  ? 'text-violet-600 dark:text-violet-400'
                                  : 'text-[#1677FF] dark:text-sky-400'
                              }`}
                            />
                            {rec.isPinned && (
                              <Pin className="w-3 h-3 text-[#1677FF] dark:text-sky-400 shrink-0" />
                            )}
                            {batchIndexLabel && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wide shrink-0 tabular-nums ${
                                  isCreator
                                    ? 'bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300'
                                    : 'bg-blue-50 dark:bg-sky-950/60 text-[#1677FF] dark:text-sky-300'
                                }`}
                              >
                                {batchIndexLabel}
                              </span>
                            )}
                            <h4 className="text-xs sm:text-[13px] font-extrabold text-[#0F1E45] dark:text-white leading-snug truncate">
                              {rec.title}
                            </h4>
                            <span className="hidden sm:inline-flex px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-[9px] font-bold uppercase tracking-wide text-slate-500 dark:text-zinc-400 shrink-0">
                              Project
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-zinc-400 tabular-nums truncate flex items-center gap-1.5">
                            {rec.activeRenderCount > 0 ? (
                              <span className="inline-flex items-center gap-1 font-bold text-amber-600 dark:text-amber-400">
                                <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                                <span>{rec.activeRenderCount} merender</span>
                                <span aria-hidden="true">·</span>
                              </span>
                            ) : rec.readyCount > 0 ? (
                              <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            ) : null}
                            <span className="truncate">{metaParts.join(' · ')}</span>
                          </div>
                        </>
                      )}
                    </div>

                    {!isRenaming && !isSelectMode && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          data-testid={`${testIdPrefix}-open-project-${camp?.id || rec.key}`}
                          onClick={handlePrimaryOpen}
                          className={`h-8 px-3 rounded-lg text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                            isCreator
                              ? 'bg-violet-600 hover:bg-violet-700'
                              : 'bg-[#1677FF] hover:bg-[#1262D6]'
                          }`}
                        >
                          <span>{camp ? 'Buka' : 'Buka Skrip'}</span>
                        </button>

                        <button
                          type="button"
                          data-testid={`${testIdPrefix}-menu-btn-${camp?.id || rec.affiliateSession?.id || rec.creatorSession?.id || rec.key}`}
                          aria-label={`Opsi proyek ${rec.title}`}
                          aria-expanded={menuOpen}
                          aria-haspopup="menu"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (menuOpen) {
                              closeRowMenu();
                              return;
                            }
                            const btn = e.currentTarget;
                            const r = btn.getBoundingClientRect();
                            setMenuCoords(null);
                            setOpenMenuState({
                              rec,
                              rect: { top: r.top, bottom: r.bottom, right: r.right, left: r.left },
                              triggerEl: btn,
                            });
                          }}
                          className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                            menuOpen
                              ? 'border-[#1677FF] bg-blue-50 dark:bg-sky-950/60 text-[#1677FF] dark:text-sky-400'
                              : 'border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                          }`}
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Level 3 (Script) → Level 4 (Video) Explorer Sub-Tree */}
                  {!isSelectMode && isProjectExpanded && canExpandTree && (
                    <div
                      data-testid={`${testIdPrefix}-tree-children-${camp?.id || rec.key}`}
                      className="mt-2 ml-3.5 pl-3 border-l-2 border-slate-200/80 dark:border-zinc-700/80 space-y-2"
                    >
                      {campVideos.length > 0
                        ? campVideos.map((vid, vIdx) => {
                            const orderLabel = `S${String(vid.order || vIdx + 1).padStart(2, '0')}`;
                            const isVideoReady = Boolean(vid.has_output);
                            const isVideoActive = activeJobsByProyek.has(vid.proyek_key);
                            const thumbBroken = Boolean(brokenThumbs[vid.proyek_key]);
                            const verNum = vid.active_version || (vid.output_versions?.length ? vid.output_versions.length : null);
                            return (
                              <div
                                key={vid.id}
                                className="rounded-xl border border-slate-100 dark:border-zinc-800/90 bg-slate-50/70 dark:bg-zinc-950/45 p-2 space-y-1.5"
                              >
                                {/* Level 3: Script Node */}
                                <div className="flex items-center justify-between gap-2 min-w-0">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <FileText className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400 shrink-0" />
                                    <span className="px-1.5 py-0.5 rounded bg-white dark:bg-zinc-800 border border-slate-200/80 dark:border-zinc-700 text-[9.5px] font-extrabold text-slate-700 dark:text-zinc-200 tabular-nums shrink-0">
                                      {orderLabel}
                                    </span>
                                    <span className="text-[11px] font-bold text-[#0F1E45] dark:text-zinc-100 truncate">
                                      {vid.title}
                                    </span>
                                  </div>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold shrink-0 ${
                                      isVideoReady
                                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                        : isVideoActive
                                          ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                                          : 'bg-slate-200/70 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400'
                                    }`}
                                  >
                                    {isVideoReady ? 'Siap' : isVideoActive ? 'Merender' : 'Menunggu'}
                                  </span>
                                </div>

                                {/* Level 4: Video Output Leaf */}
                                <div className="ml-2 pl-2.5 border-l border-slate-300/80 dark:border-zinc-700 flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <button
                                      type="button"
                                      disabled={!isVideoReady}
                                      onClick={() =>
                                        setQuickPlay({
                                          campaignId: camp!.id,
                                          campaignTitle: rec.title,
                                          sourceOrigin: rec.sourceOrigin,
                                          video: vid,
                                        })
                                      }
                                      className="relative w-7 h-11 rounded-md overflow-hidden bg-slate-900 border border-slate-200/70 dark:border-zinc-700 shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                                    >
                                      {isVideoReady && !thumbBroken ? (
                                        <img
                                          src={clipcutApi.videoCoverThumbUrl(
                                            vid.proyek_key,
                                            `${vid.active_version || ''}_${vid.rendered_at || vid.updated_at}`
                                          )}
                                          alt={vid.title}
                                          loading="lazy"
                                          onError={() =>
                                            setBrokenThumbs((prev) => ({ ...prev, [vid.proyek_key]: true }))
                                          }
                                          className="w-full h-full object-cover"
                                        />
                                      ) : (
                                        <div className="w-full h-full flex items-center justify-center">
                                          <Film className="w-3 h-3 text-slate-500" />
                                        </div>
                                      )}
                                    </button>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5 text-[10.5px] font-semibold text-slate-700 dark:text-zinc-200 truncate">
                                        <Video className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                        <span className="truncate">
                                          {isVideoReady ? `Video Output${verNum ? ` · V${verNum}` : ''}` : 'Belum dirender'}
                                        </span>
                                      </div>
                                      <p className="text-[10px] text-slate-500 dark:text-zinc-400 tabular-nums truncate">
                                        {vid.vo_durasi ? `${Math.round(vid.vo_durasi)} dtk` : 'Durasi otomatis'}
                                        {(vid.output_versions?.length || 0) > 1
                                          ? ` · ${vid.output_versions!.length} versi`
                                          : ''}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {isVideoReady && (
                                      <>
                                        <button
                                          type="button"
                                          title="Putar video"
                                          onClick={() =>
                                            setQuickPlay({
                                              campaignId: camp!.id,
                                              campaignTitle: rec.title,
                                              sourceOrigin: rec.sourceOrigin,
                                              video: vid,
                                            })
                                          }
                                          className="w-7 h-7 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center justify-center cursor-pointer"
                                        >
                                          <Play className="w-3 h-3 fill-current" />
                                        </button>
                                        <button
                                          type="button"
                                          title="Unduh MP4"
                                          disabled={downloadingKey === vid.proyek_key}
                                          onClick={() => void handleDownloadVideo(camp!.id, rec.title, vid)}
                                          className="w-7 h-7 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center justify-center cursor-pointer disabled:opacity-45"
                                        >
                                          {downloadingKey === vid.proyek_key ? (
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                          ) : (
                                            <Download className="w-3 h-3" />
                                          )}
                                        </button>
                                      </>
                                    )}
                                    {onOpenClipcutVideo && camp && (
                                      <button
                                        type="button"
                                        title="Edit di Studio Video"
                                        onClick={() => {
                                          onCloseOverlay?.();
                                          onOpenClipcutVideo(camp.id, vid.id, 'editor', rec.sourceOrigin);
                                        }}
                                        className="w-7 h-7 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-[#1677FF] dark:text-sky-400 hover:bg-blue-50 dark:hover:bg-sky-950/40 flex items-center justify-center cursor-pointer"
                                      >
                                        <Edit3 className="w-3 h-3" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })
                        : sessionScripts.map((sc, sIdx) => (
                            <div
                              key={sc.id || sIdx}
                              className="rounded-lg border border-slate-100 dark:border-zinc-800/80 bg-slate-50/70 dark:bg-zinc-950/40 px-2.5 py-1.5 flex items-center justify-between gap-2"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span className="text-[10px] font-bold text-slate-500 tabular-nums shrink-0">
                                  S{String(sIdx + 1).padStart(2, '0')}
                                </span>
                                <span className="text-[11px] font-semibold text-slate-700 dark:text-zinc-200 truncate">
                                  {sc.title || `Skrip ${sIdx + 1}`}
                                </span>
                              </div>
                              <span className="text-[9.5px] font-semibold text-slate-400 shrink-0">
                                Draf Skrip
                              </span>
                            </div>
                          ))}
                    </div>
                  )}
                </article>
              );
            };

            return displayEntries.map((entry) => {
              if (entry.kind === 'single') {
                return renderRecordCard(entry.record, false);
              }
              const coverPhoto = entry.product?.photos?.[0];
              const thumbSrc = coverPhoto?.base64Data
                ? `data:${coverPhoto.mimeType};base64,${coverPhoto.base64Data}`
                : null;
              const isCollapsed = collapsedMasterKeys.has(entry.groupKey);
              const isCreatorGroup = entry.mode === 'creator';
              const totalScripts = entry.batches.reduce((acc, b) => acc + Math.max(b.scriptCount, b.totalVideos), 0);
              const productMeta = [
                `${entry.batches.length} Batch`,
                totalScripts > 0 ? `${totalScripts} Skrip` : null,
                entry.totalVideos > 0 ? `${entry.readyCount}/${entry.totalVideos} Video` : null,
                entry.updatedAtMs > 0 ? formatRelativeDate(entry.updatedAtMs) : null,
              ]
                .filter(Boolean)
                .join(' · ');

              const buildSafeProductProfile = (): SavedProductProfile | null => {
                if (entry.product) return entry.product;
                if (isCreatorGroup || entry.batches.length === 0) return null;
                const latestBatch = entry.batches[0];
                const camp = latestBatch.campaignItem?.campaign;
                const sess = latestBatch.affiliateSession;
                const fallbackProductId =
                  camp?.product_id ||
                  sess?.productId ||
                  `legacy_${slugifyProjectKey(entry.title || entry.groupKey)}`;
                return {
                  productId: fallbackProductId,
                  name: entry.title || camp?.nama_produk || sess?.productName || 'Produk',
                  category: entry.category || '',
                  productBrief: sess?.productBrief || {
                    name: entry.title || 'Produk',
                    category: entry.category || '',
                    description: '',
                    features: [],
                    benefits: [],
                    audience: '',
                    painPoints: [],
                    restrictions: [],
                    sources: [],
                    conflicts: [],
                    verifiedFacts: [],
                    platform: 'TikTok',
                  },
                  photos: [],
                  defaultSettings: {
                    platform: (camp?.platform_target || 'tiktok') as PlatformTarget,
                  },
                  createdAt: latestBatch.updatedAtMs || Date.now(),
                  updatedAt: entry.updatedAtMs || Date.now(),
                };
              };

              const batchTargetProduct = buildSafeProductProfile();
              const chronologicalOrder = [...entry.batches]
                .sort((a, b) => a.updatedAtMs - b.updatedAtMs)
                .reduce((map, rec, idx) => {
                  map.set(rec.key, idx + 1);
                  return map;
                }, new Map<string, number>());

              return (
                <section
                  key={entry.groupKey}
                  data-testid={`${testIdPrefix}-master-product-${entry.product?.productId || entry.groupKey}`}
                  className="rounded-2xl border border-slate-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/65 p-3 sm:p-3.5 space-y-2.5 shadow-2xs"
                >
                  {/* Level 1: Product / Topic Root Node */}
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {thumbSrc ? (
                        <img
                          src={thumbSrc}
                          alt={entry.title}
                          loading="lazy"
                          className="w-10 h-10 rounded-xl object-cover border border-slate-200 dark:border-zinc-700 shrink-0 bg-slate-100 dark:bg-zinc-800"
                        />
                      ) : (
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            isCreatorGroup
                              ? 'bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400'
                              : 'bg-blue-50 dark:bg-sky-950/60 text-[#1677FF] dark:text-sky-400'
                          }`}
                        >
                          <Package className="w-4.5 h-4.5" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <h3 className="text-xs sm:text-sm font-extrabold text-[#0F1E45] dark:text-white leading-snug truncate">
                            {entry.title}
                          </h3>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wide shrink-0 ${
                              isCreatorGroup
                                ? 'bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300'
                                : 'bg-blue-50 dark:bg-sky-950/60 text-[#1677FF] dark:text-sky-300'
                            }`}
                          >
                            {isCreatorGroup ? 'Topik' : 'Produk'}
                          </span>
                        </div>
                        <p className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 tabular-nums truncate mt-0.5">
                          {productMeta}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {batchTargetProduct && onStartNewBatchFromProduct && (
                        <button
                          type="button"
                          data-testid={`${testIdPrefix}-new-batch-${batchTargetProduct.productId}`}
                          onClick={() => {
                            onCloseOverlay?.();
                            onStartNewBatchFromProduct(batchTargetProduct);
                          }}
                          className="h-8 px-2.5 rounded-lg bg-[#1677FF] hover:bg-[#1262D6] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5 shrink-0" />
                          <span>Buat Batch Baru</span>
                        </button>
                      )}
                      {entry.batches.length > 0 && (
                        <button
                          type="button"
                          aria-label={isCollapsed ? 'Tampilkan batch' : 'Sembunyikan batch'}
                          onClick={() => toggleMasterCollapsed(entry.groupKey)}
                          className="w-8 h-8 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 flex items-center justify-center cursor-pointer hover:bg-slate-50"
                        >
                          {isCollapsed ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronUp className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                      {entry.product && onDeleteSavedProduct && entry.batches.length === 0 && (
                        <button
                          type="button"
                          aria-label={`Hapus produk ${entry.title}`}
                          onClick={() => onDeleteSavedProduct(entry.product!.productId)}
                          className="w-8 h-8 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Level 2: Clean Divider List of Batches under Product/Topic */}
                  {!isCollapsed && entry.batches.length > 0 && (
                    <div className="pt-1.5 border-t border-slate-100 dark:border-zinc-800 divide-y divide-slate-100 dark:divide-zinc-800/80">
                      {entry.batches.map((b) => {
                        const batchNum = chronologicalOrder.get(b.key) || 1;
                        return renderRecordCard(b, true, entry.title, `Batch ${batchNum}`);
                      })}
                    </div>
                  )}
                </section>
              );
            });
          })()}
        </div>
      )}

      {/* Sticky Bottom Bulk Action Bar */}
      {isSelectMode && selectedRecords.length > 0 && (
        <div
          data-testid={`${testIdPrefix}-bulk-action-bar`}
          className="sticky bottom-2 z-20 rounded-2xl border border-slate-200 dark:border-zinc-700 bg-white/95 dark:bg-[#141A29]/95 backdrop-blur-md shadow-xl px-3.5 py-2.5 flex items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-[#0F1E45] dark:text-white tabular-nums truncate">
              {selectedRecords.length} proyek dipilih
            </p>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums truncate">
              {selectedRecords.reduce((acc, r) => acc + r.totalVideos, 0)} video terkait
            </p>
          </div>
          <button
            type="button"
            data-testid={`${testIdPrefix}-bulk-delete-trigger`}
            onClick={() =>
              setPendingBulkDelete({
                records: selectedRecords,
                alsoDeleteScripts: true,
              })
            }
            className="h-9 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Hapus Terpilih ({selectedRecords.length})</span>
          </button>
        </div>
      )}
        </>
      )}

      {/* Unsaved Draft Confirmation Overlay */}
      {pendingDraftConfirm &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[1300] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
            onClick={() => setPendingDraftConfirm(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Konfirmasi Ganti Draf Aktif"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xs rounded-2xl bg-white dark:bg-[#1C1C1E] border border-slate-200 dark:border-zinc-800 shadow-2xl p-4 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="space-y-1 min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                    Ganti Draf yang Sedang Diedit?
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                    Anda memiliki brief yang belum dibuatkan skrip. Membuka{' '}
                    <strong className="text-slate-700 dark:text-zinc-200">
                      “{pendingDraftConfirm.title}”
                    </strong>{' '}
                    akan menggantikan tampilan brief aktif saat ini.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingDraftConfirm(null)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-zinc-300 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={pendingDraftConfirm.onConfirm}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 cursor-pointer"
                >
                  {pendingDraftConfirm.actionLabel}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Delete Project Confirmation Modal (Cascade Optional) */}
      {pendingDeleteProject &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[1300] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
            onClick={() => !deletingProjectBusy && setPendingDeleteProject(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Hapus Proyek"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#141A29] border border-slate-200 dark:border-zinc-800 shadow-2xl p-5 space-y-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <Trash2 className="w-4.5 h-4.5" />
                </div>
                <div className="space-y-1 min-w-0">
                  <h3 className="text-sm font-extrabold text-[#0F1E45] dark:text-white">
                    Hapus Proyek Permanen?
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                    Proyek{' '}
                    <strong className="text-slate-700 dark:text-zinc-200">
                      “{pendingDeleteProject.record.title}”
                    </strong>{' '}
                    {pendingDeleteProject.record.totalVideos > 0
                      ? `beserta ${pendingDeleteProject.record.totalVideos} video di dalamnya akan dihapus permanen dari perangkat.`
                      : 'akan dihapus permanen dari daftar riwayat.'}
                  </p>
                </div>
              </div>

              {pendingDeleteProject.record.campaignItem &&
                (pendingDeleteProject.record.affiliateSession ||
                  pendingDeleteProject.record.creatorSession) && (
                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pendingDeleteProject.alsoDeleteScripts}
                      onChange={(e) =>
                        setPendingDeleteProject((prev) =>
                          prev ? { ...prev, alsoDeleteScripts: e.target.checked } : null
                        )
                      }
                      className="mt-0.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                    />
                    <span className="text-xs font-semibold text-slate-700 dark:text-zinc-200 leading-snug">
                      Hapus sekalian riwayat skrip &amp; draf terkait
                    </span>
                  </label>
                )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={deletingProjectBusy}
                  onClick={() => setPendingDeleteProject(null)}
                  className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold text-slate-700 dark:text-zinc-200 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  data-testid={`${testIdPrefix}-confirm-delete-project-btn`}
                  disabled={deletingProjectBusy}
                  onClick={() => void handleConfirmDeleteProject()}
                  className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {deletingProjectBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Hapus Permanen</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Bulk Delete Projects Confirmation Modal */}
      {pendingBulkDelete &&
        typeof document !== 'undefined' &&
        (() => {
          const totalProj = pendingBulkDelete.records.length;
          const totalVids = pendingBulkDelete.records.reduce((acc, r) => acc + r.totalVideos, 0);
          const activeRenderProjects = pendingBulkDelete.records.filter(
            (r) => r.activeRenderCount > 0
          );
          const deletableCount = totalProj - activeRenderProjects.length;
          const hasAnyLinkedScripts = pendingBulkDelete.records.some(
            (r) => r.campaignItem && (r.affiliateSession || r.creatorSession)
          );

          return createPortal(
            <div
              className="fixed inset-0 z-[1300] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
              onClick={() => !bulkDeletingBusy && setPendingBulkDelete(null)}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Hapus Banyak Proyek"
                data-testid={`${testIdPrefix}-bulk-delete-modal`}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#141A29] border border-slate-200 dark:border-zinc-800 shadow-2xl p-5 space-y-4"
              >
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                    <Trash2 className="w-4.5 h-4.5" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-sm font-extrabold text-[#0F1E45] dark:text-white">
                      Hapus {totalProj} Proyek Sekaligus?
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                      {totalVids > 0
                        ? `Total ${deletableCount} proyek beserta sekitar ${totalVids} video & bahan terkait akan dihapus permanen.`
                        : `Total ${deletableCount} proyek terpilih akan dihapus permanen dari perangkat.`}
                    </p>
                  </div>
                </div>

                {activeRenderProjects.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 text-[11px] font-semibold text-amber-800 dark:text-amber-300 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      {activeRenderProjects.length} proyek sedang aktif dirender dan akan dilewati otomatis agar proses render tetap aman.
                    </span>
                  </div>
                )}

                {hasAnyLinkedScripts && (
                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200 dark:border-zinc-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pendingBulkDelete.alsoDeleteScripts}
                      onChange={(e) =>
                        setPendingBulkDelete((prev) =>
                          prev ? { ...prev, alsoDeleteScripts: e.target.checked } : null
                        )
                      }
                      className="mt-0.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                    />
                    <span className="text-xs font-semibold text-slate-700 dark:text-zinc-200 leading-snug">
                      Hapus sekalian riwayat skrip &amp; draf terkait
                    </span>
                  </label>
                )}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={bulkDeletingBusy}
                    onClick={() => setPendingBulkDelete(null)}
                    className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold text-slate-700 dark:text-zinc-200 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    data-testid={`${testIdPrefix}-confirm-bulk-delete-btn`}
                    disabled={bulkDeletingBusy || deletableCount === 0}
                    onClick={() => void handleConfirmBulkDelete()}
                    className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {bulkDeletingBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Hapus ({deletableCount})</span>
                  </button>
                </div>
              </div>
            </div>,
            document.body
          );
        })()}

      {/* Delete Single Video Confirmation */}
      <ConfirmModal
        open={Boolean(pendingDeleteVideo)}
        title="Hapus Video Ini?"
        message={
          pendingDeleteVideo
            ? `Video "${pendingDeleteVideo.video.title}" akan dihapus dari proyek "${pendingDeleteVideo.campaignTitle}". Klip footage yang masih berstatus cadangan akan dikembalikan ke stok.`
            : ''
        }
        confirmLabel={deletingVideoBusy ? 'Menghapus...' : 'Hapus Video'}
        danger={true}
        onConfirm={() => void handleConfirmDeleteVideo()}
        onCancel={() => !deletingVideoBusy && setPendingDeleteVideo(null)}
      />

      {/* Cleanup Empty Drafts Confirmation */}
      <ConfirmModal
        open={cleanupConfirmOpen}
        title="Bersihkan Proyek Kosong?"
        message={`Ada ${emptyDraftCount} proyek kosong atau draf lama yang belum memiliki video jadi. Proyek yang sedang aktif dibuka tidak akan ikut terhapus.`}
        confirmLabel={cleanupBusy ? 'Membersihkan...' : 'Bersihkan Sekarang'}
        danger={false}
        onConfirm={() => void handleCleanupEmptyDrafts()}
        onCancel={() => !cleanupBusy && setCleanupConfirmOpen(false)}
      />

      {/* Quick 9:16 Video Player Modal */}
      {quickPlay &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[1350] bg-black/85 backdrop-blur-xs flex flex-col items-center justify-center p-4"
            onClick={() => setQuickPlay(null)}
          >
            <div
              className="w-full max-w-sm rounded-2xl bg-slate-950 border border-white/15 overflow-hidden shadow-2xl flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-3.5 py-2.5 bg-slate-900 border-b border-white/10 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white truncate">{quickPlay.video.title}</p>
                  <p className="text-[10px] text-zinc-400 truncate">{quickPlay.campaignTitle}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setQuickPlay(null)}
                  className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="relative aspect-[9/16] w-full max-h-[70dvh] bg-black flex items-center justify-center">
                {quickPlayUrl ? (
                  <video
                    ref={quickPlayVideoRef}
                    src={quickPlayUrl}
                    controls
                    autoPlay
                    playsInline
                    className="w-full h-full object-contain bg-black"
                  />
                ) : (
                  <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                )}
                {quickPlayLoading && quickPlayUrl && (
                  <div className="pointer-events-none absolute top-2 right-2 px-2 py-1 rounded bg-black/70 text-[10px] text-white inline-flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Memuat...</span>
                  </div>
                )}
              </div>
              <div className="px-3.5 py-2.5 bg-slate-900 border-t border-white/10 flex items-center gap-2">
                <button
                  type="button"
                  disabled={Boolean(downloadingKey)}
                  onClick={() =>
                    void handleDownloadVideo(
                      quickPlay.campaignId,
                      quickPlay.campaignTitle,
                      quickPlay.video
                    )
                  }
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  <span>Unduh MP4</span>
                </button>
                {onOpenClipcutVideo && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = quickPlay;
                      setQuickPlay(null);
                      onCloseOverlay?.();
                      onOpenClipcutVideo(
                        target.campaignId,
                        target.video.id,
                        'editor',
                        target.sourceOrigin
                      );
                    }}
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-4 h-4" />
                    <span>Edit Video</span>
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Storage & Cleanup Utility Modal */}
      {storageModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[1300] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
            onClick={() => setStorageModalOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Kelola Penyimpanan"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xs rounded-2xl bg-white dark:bg-[#141A29] border border-slate-200 dark:border-zinc-800 shadow-2xl p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-[#0F1E45] dark:text-white">
                  Penyimpanan Lokal
                </h3>
                <button
                  type="button"
                  onClick={() => setStorageModalOpen(false)}
                  className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-zinc-800 text-slate-500 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/80 dark:border-zinc-800 space-y-1 text-xs tabular-nums">
                <div className="flex justify-between">
                  <span className="text-slate-500">Total Proyek</span>
                  <span className="font-bold text-[#0F1E45] dark:text-white">{projects.length}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Total Video</span>
                  <span className="font-bold text-[#0F1E45] dark:text-white">{totalVideoCount}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Pemakaian</span>
                  <span className="font-bold text-[#0F1E45] dark:text-white">
                    ~{formatBytesCompact(totalStorageBytes)}
                  </span>
                </div>
              </div>
              {emptyDraftCount > 0 ? (
                <button
                  type="button"
                  data-testid={`${testIdPrefix}-cleanup-drafts-btn`}
                  onClick={() => {
                    setStorageModalOpen(false);
                    setCleanupConfirmOpen(true);
                  }}
                  className="w-full h-9 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArchiveRestore className="w-3.5 h-3.5" />
                  <span>Bersihkan Draf Kosong ({emptyDraftCount})</span>
                </button>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 text-center">
                  Tidak ada proyek draf kosong yang perlu dibersihkan.
                </p>
              )}
              {onOpenFreshReset && (
                <button
                  type="button"
                  onClick={() => {
                    setStorageModalOpen(false);
                    onOpenFreshReset();
                  }}
                  className="w-full h-9 px-3 rounded-xl border border-rose-200 dark:border-rose-800/80 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Mulai Fresh / Reset Total</span>
                </button>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* Viewport-Aware Floating Action Menu (Portal — never clipped inside scroll containers) */}
      {openMenuState &&
        typeof document !== 'undefined' &&
        (() => {
          const rec = openMenuState.rec;
          const camp = rec.campaignItem?.campaign || null;
          const canDelete = Boolean(
            camp ||
              (rec.affiliateSession && onDeleteAffiliate) ||
              (rec.creatorSession && onDeleteCreator)
          );
          const canRename = Boolean(
            camp ||
              (rec.affiliateSession && onRenameAffiliate) ||
              (rec.creatorSession && onRenameCreator)
          );
          const canPin = Boolean(
            camp ||
              (rec.affiliateSession && onTogglePinAffiliate) ||
              (rec.creatorSession && onTogglePinCreator)
          );
          return createPortal(
            <div
              ref={menuPanelRef}
              role="menu"
              data-testid={`${testIdPrefix}-floating-menu`}
              aria-label={`Aksi proyek ${rec.title}`}
              style={{
                top: menuCoords
                  ? `${menuCoords.top}px`
                  : `${Math.max(12, openMenuState.rect.bottom + 6)}px`,
                left: menuCoords
                  ? `${menuCoords.left}px`
                  : `${Math.max(12, openMenuState.rect.right - 208)}px`,
                maxHeight: menuCoords ? `${menuCoords.maxHeight}px` : '65dvh',
                visibility: menuCoords ? 'visible' : 'hidden',
              }}
              onClick={(e) => e.stopPropagation()}
              className="fixed z-[1260] w-52 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#141A29] shadow-2xl p-1.5 space-y-0.5 text-xs"
            >
              {camp && onOpenClipcutVideo && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid={`${testIdPrefix}-open-studio-${camp.id}`}
                  onClick={() => {
                    closeRowMenu();
                    onCloseOverlay?.();
                    onOpenClipcutVideo(camp.id, null, 'results', rec.sourceOrigin);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-left font-bold text-[#0F1E45] dark:text-white flex items-center gap-2 cursor-pointer"
                >
                  <Video className="w-3.5 h-3.5 text-[#1677FF] dark:text-sky-400 shrink-0" />
                  <span>Buka Studio Video</span>
                </button>
              )}
              {camp && rec.readyCount > 0 && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={downloadingZipId === camp.id}
                  onClick={() => {
                    closeRowMenu();
                    void handleDownloadProjectZip(rec);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-left font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>Unduh Semua ZIP</span>
                </button>
              )}
              {((rec.affiliateSession && onLoadAffiliate) ||
                (rec.creatorSession && onLoadCreator)) && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeRowMenu();
                    if (rec.affiliateSession && onLoadAffiliate) {
                      const sess = rec.affiliateSession;
                      executeWithDraftGuard('affiliate', sess.productName, 'Buka Skrip', () =>
                        onLoadAffiliate(sess)
                      );
                    } else if (rec.creatorSession && onLoadCreator) {
                      const sess = rec.creatorSession;
                      executeWithDraftGuard('creator', sess.title, 'Buka Skrip', () =>
                        onLoadCreator(sess)
                      );
                    }
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-left font-semibold text-slate-700 dark:text-zinc-200 flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Buka Skrip</span>
                </button>
              )}
              {canPin && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeRowMenu();
                    handleTogglePin(rec);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-left font-semibold text-slate-700 dark:text-zinc-200 flex items-center gap-2 cursor-pointer"
                >
                  {rec.isPinned ? (
                    <PinOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  ) : (
                    <Pin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                  <span>{rec.isPinned ? 'Lepas Sematan' : 'Sematkan'}</span>
                </button>
              )}
              {canRename && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeRowMenu();
                    setRenamingKey(rec.key);
                    setRenameDraft(rec.title);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-left font-semibold text-slate-700 dark:text-zinc-200 flex items-center gap-2 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Ganti Nama</span>
                </button>
              )}
              {((rec.affiliateSession && onCopyAffiliate) ||
                (rec.creatorSession && onCopyCreator)) && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeRowMenu();
                    if (rec.affiliateSession && onCopyAffiliate) {
                      onCopyAffiliate(rec.affiliateSession);
                    } else if (rec.creatorSession && onCopyCreator) {
                      onCopyCreator(rec.creatorSession);
                    }
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-left font-semibold text-slate-700 dark:text-zinc-200 flex items-center gap-2 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Salin Skrip</span>
                </button>
              )}
              {((rec.affiliateSession && onDuplicateAffiliate && !camp) ||
                (rec.creatorSession && onDuplicateCreator && !camp)) && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeRowMenu();
                    if (rec.affiliateSession && onDuplicateAffiliate) {
                      const sess = rec.affiliateSession;
                      executeWithDraftGuard(
                        'affiliate',
                        sess.productName,
                        'Duplikat ke Draf Baru',
                        () => onDuplicateAffiliate(sess)
                      );
                    } else if (rec.creatorSession && onDuplicateCreator) {
                      const sess = rec.creatorSession;
                      executeWithDraftGuard(
                        'creator',
                        sess.title,
                        'Duplikat ke Draf Baru',
                        () => onDuplicateCreator(sess)
                      );
                    }
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-left font-semibold text-slate-700 dark:text-zinc-200 flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Duplikat</span>
                </button>
              )}
              {canDelete && (
                <>
                  <div className="my-1 border-t border-slate-100 dark:border-zinc-800" />
                  <button
                    type="button"
                    role="menuitem"
                    data-testid={`${testIdPrefix}-delete-project-${camp?.id || rec.affiliateSession?.id || rec.creatorSession?.id || rec.key}`}
                    onClick={() => {
                      closeRowMenu();
                      setPendingDeleteProject({
                        record: rec,
                        alsoDeleteScripts: true,
                      });
                    }}
                    className="w-full px-2.5 py-2 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/35 text-left font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Hapus Proyek</span>
                  </button>
                </>
              )}
            </div>,
            document.body
          );
        })()}

      {/* 5-Level Project Detail Drill-Down Drawer (Scripts · Footage · Video Hasil) */}
      {detailTarget?.record.campaignItem && (
        <ProjectDetailDrawer
          open={Boolean(detailTarget)}
          onClose={() => setDetailTarget(null)}
          productTitle={detailTarget.productTitle}
          campaignId={detailTarget.record.campaignItem.campaign.id}
          sourceOrigin={detailTarget.record.sourceOrigin}
          affiliateSession={detailTarget.record.affiliateSession}
          creatorSession={detailTarget.record.creatorSession}
          onOpenStudio={(cid, vid, step, orig) => {
            onCloseOverlay?.();
            onOpenClipcutVideo?.(cid, vid, step, orig);
          }}
          onLoadAffiliate={(sess) => {
            onCloseOverlay?.();
            onLoadAffiliate?.(sess);
          }}
          onLoadCreator={(sess) => {
            onCloseOverlay?.();
            onLoadCreator?.(sess);
          }}
          onPlayVideo={(payload) => setQuickPlay(payload)}
          notify={showHubNotice}
          onMutated={() => void fetchHubData()}
        />
      )}
    </div>
  );
};
