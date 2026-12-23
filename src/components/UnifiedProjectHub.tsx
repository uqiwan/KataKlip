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
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  Copy,
  Download,
  Edit3,
  FileText,
  FolderKanban,
  FolderPlus,
  FolderTree,
  HardDrive,
  List,
  Loader2,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import type {
  HierarchySnapshot,
  ScriptUnitRecord,
  WaveRecord,
  WorkspaceProduct,
  WorkspaceProject,
} from '../../shared/projectHierarchy';
import { computeWaveParity, formatWaveCode } from '../../shared/projectHierarchy';
import type { HistorySession, SavedProductProfile } from '../types';
import type { AppMode, CreatorHistorySession, CreatorProject } from '../types/creator';
import type {
  ClipcutSourceOrigin,
  ProjectWithVideosItem,
  QueueJob,
  VideoUnitSummary,
} from '../types/clipcut';
import { clipcutApi, subscribeLocalQueue } from '../services/clipcutApi';
import {
  createOrGetProject,
  listScriptUnitsByWave,
  loadHierarchySnapshot,
  moveProductToProject,
  saveProject,
} from '../services/hierarchyStore';
import { isLocalClipcutMode } from '../services/clipcutLocalMode';
import { normalizeProductLookupKey } from '../services/productLibraryService';
import { buildDownloadVideoStem, buildProjectZipFilename } from '../../shared/scriptNaming';
import { GLOBAL_THEME_SURFACES } from '../utils/globalDesignTokens';
import { downloadValidatedMedia, fetchValidatedMediaBlobUrl } from '../utils/mediaDownload';
import { ConfirmModal } from './clipcut/ClipCutUiPrimitives';
import { ProjectDetailDrawer } from './clipcut/ProjectDetailDrawer';
import {
  ProjectExplorerTree,
  type TreeBatchNode,
  type TreeProductNode,
  type TreeProjectNode,
} from './ProjectExplorerTree';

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

interface FlatProjectRow {
  key: string;
  record: UnifiedProjectRecord | null;
  projectTitle: string;
  productTitle: string;
  waveCode: string;
  savedProduct: SavedProductProfile | null;
  workspaceProject: WorkspaceProject | null;
  updatedAtMs: number;
  isPinned: boolean;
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

export type ProjectHubViewMode = 'flat' | 'tree';

const PROJECT_HUB_VIEW_STORAGE_KEY = 'kataklip_project_hub_view_v1';

/**
 * Tampilan utama hub adalah daftar proyek datar; pohon hierarki lama tetap
 * tersedia sebagai pilihan. Preferensi lama yang tidak dikenal / belum ada
 * jatuh ke daftar datar, dan data proyek lama tidak berubah bentuknya.
 */
function loadProjectHubViewMode(): ProjectHubViewMode {
  try {
    return localStorage.getItem(PROJECT_HUB_VIEW_STORAGE_KEY) === 'tree'
      ? 'tree'
      : 'flat';
  } catch {
    return 'flat';
  }
}

function saveProjectHubViewMode(mode: ProjectHubViewMode): void {
  try {
    localStorage.setItem(PROJECT_HUB_VIEW_STORAGE_KEY, mode);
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
  const [newProjectModalOpen, setNewProjectModalOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [creatingProject, setCreatingProject] = useState(false);
  const [movingProductId, setMovingProductId] = useState<string | null>(null);
  const [scriptUnitsByWave, setScriptUnitsByWave] = useState<Record<string, ScriptUnitRecord[]>>({});
  const [loadingWaveIds, setLoadingWaveIds] = useState<Set<string>>(() => new Set());
  const hasAutoExpandedRef = useRef(false);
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
  const [viewMode, setViewMode] = useState<ProjectHubViewMode>(() =>
    loadProjectHubViewMode()
  );
  const handleViewModeChange = (mode: ProjectHubViewMode) => {
    setViewMode(mode);
    saveProjectHubViewMode(mode);
  };
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(() => new Set());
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

  const treeProjects = useMemo<TreeProjectNode[]>(() => {
    const snap = activeHierarchySnapshot;
    const allWsProjects = snap?.projects || [];
    const allWsProducts = snap?.products || [];
    const allWsWaves = snap?.waves || [];

    const wsProjectById = new Map<string, WorkspaceProject>();
    for (const p of allWsProjects) wsProjectById.set(p.id, p);

    const wsProductById = new Map<string, WorkspaceProduct>();
    const wsProductByLegacyId = new Map<string, WorkspaceProduct>();
    const wsProductByNormName = new Map<string, WorkspaceProduct>();
    for (const pr of allWsProducts) {
      wsProductById.set(pr.id, pr);
      if (pr.legacyProductId) wsProductByLegacyId.set(pr.legacyProductId, pr);
      const nk = normalizeProductLookupKey(pr.name);
      if (nk && !wsProductByNormName.has(nk)) wsProductByNormName.set(nk, pr);
    }

    const waveByCampaignId = new Map<string, WaveRecord>();
    const waveBySessionId = new Map<string, WaveRecord>();
    for (const w of allWsWaves) {
      if (w.campaignId) waveByCampaignId.set(w.campaignId, w);
      if (w.sourceSessionId) waveBySessionId.set(`${w.mode}:${w.sourceSessionId}`, w);
    }

    const savedById = new Map<string, SavedProductProfile>();
    const savedByNormName = new Map<string, SavedProductProfile>();
    for (const sp of savedProducts) {
      if (!sp?.productId) continue;
      savedById.set(sp.productId, sp);
      const nk = normalizeProductLookupKey(sp.name);
      if (nk && !savedByNormName.has(nk)) savedByNormName.set(nk, sp);
    }

    const projectBuckets = new Map<
      string,
      {
        nodeId: string;
        projectId: string | null;
        workspaceProject: WorkspaceProject | null;
        mode: 'affiliate' | 'creator' | 'mixed';
        title: string;
        isPinned: boolean;
        updatedAtMs: number;
        productsMap: Map<string, TreeProductNode>;
      }
    >();

    const ensureProjectBucket = (params: {
      key: string;
      projectId: string | null;
      workspaceProject: WorkspaceProject | null;
      mode: 'affiliate' | 'creator' | 'mixed';
      title: string;
      updatedAtMs: number;
      isPinned: boolean;
    }) => {
      let bucket = projectBuckets.get(params.key);
      if (!bucket) {
        bucket = {
          nodeId: `proj:${params.key}`,
          projectId: params.projectId,
          workspaceProject: params.workspaceProject,
          mode: params.mode,
          title: params.title,
          isPinned: params.isPinned,
          updatedAtMs: params.updatedAtMs,
          productsMap: new Map(),
        };
        projectBuckets.set(params.key, bucket);
      } else {
        if (bucket.mode !== 'mixed' && bucket.mode !== params.mode) {
          bucket.mode = 'mixed';
        }
        bucket.isPinned = bucket.isPinned || params.isPinned;
        bucket.updatedAtMs = Math.max(bucket.updatedAtMs, params.updatedAtMs);
      }
      return bucket;
    };

    const ensureProductInBucket = (
      bucket: ReturnType<typeof ensureProjectBucket>,
      params: {
        key: string;
        productId: string | null;
        isWorkspaceProduct: boolean;
        mode: 'affiliate' | 'creator';
        title: string;
        category: string;
        savedProduct: SavedProductProfile | null;
        mediaCount: number;
        nextWaveNumber: number;
        updatedAtMs: number;
        isPinned: boolean;
      }
    ): TreeProductNode => {
      let prod = bucket.productsMap.get(params.key);
      if (!prod) {
        prod = {
          nodeId: `prod:${bucket.nodeId}:${params.key}`,
          productId: params.productId,
          isWorkspaceProduct: params.isWorkspaceProduct,
          mode: params.mode,
          title: params.title,
          category: params.category,
          savedProduct: params.savedProduct,
          projectId: bucket.projectId,
          mediaCount: params.mediaCount,
          nextWaveNumber: params.nextWaveNumber,
          batches: [],
          updatedAtMs: params.updatedAtMs,
          totalWaves: 0,
          totalVideos: 0,
          readyCount: 0,
          activeRenderCount: 0,
          isPinned: params.isPinned,
        };
        bucket.productsMap.set(params.key, prod);
      } else {
        if (!prod.savedProduct && params.savedProduct) prod.savedProduct = params.savedProduct;
        prod.updatedAtMs = Math.max(prod.updatedAtMs, params.updatedAtMs);
        prod.isPinned = prod.isPinned || params.isPinned;
      }
      return prod;
    };

    const q = searchQuery.trim().toLowerCase();

    // 1) Attach every filtered UnifiedProjectRecord into Project -> Product -> Batch
    for (const rec of filteredRecords) {
      const camp = rec.campaignItem?.campaign || null;
      const matchedWave =
        (camp ? waveByCampaignId.get(camp.id) : undefined) ||
        (rec.affiliateSession
          ? waveBySessionId.get(`affiliate:${rec.affiliateSession.id}`)
          : undefined) ||
        (rec.creatorSession
          ? waveBySessionId.get(`creator:${rec.creatorSession.id}`)
          : undefined) ||
        null;

      const explicitPid = camp?.product_id || rec.affiliateSession?.productId || '';
      const rawProdName =
        camp?.nama_produk || rec.creatorSession?.title || rec.title || 'Produk';
      const normProdName = normalizeProductLookupKey(rawProdName);

      const wsProduct =
        (matchedWave ? wsProductById.get(matchedWave.productId) : undefined) ||
        (explicitPid ? wsProductById.get(explicitPid) || wsProductByLegacyId.get(explicitPid) : undefined) ||
        (normProdName ? wsProductByNormName.get(normProdName) : undefined) ||
        null;

      const savedProd =
        (wsProduct?.legacyProductId ? savedById.get(wsProduct.legacyProductId) : undefined) ||
        (explicitPid ? savedById.get(explicitPid) : undefined) ||
        (wsProduct ? savedById.get(wsProduct.id) : undefined) ||
        (normProdName ? savedByNormName.get(normProdName) : undefined) ||
        null;

      const wsProject =
        (matchedWave ? wsProjectById.get(matchedWave.projectId) : undefined) ||
        (wsProduct ? wsProjectById.get(wsProduct.projectId) : undefined) ||
        (camp?.project_id ? wsProjectById.get(camp.project_id) : undefined) ||
        null;

      const projKey = wsProject
        ? wsProject.id
        : normProdName
          ? `virtual_${rec.mode}_${normProdName}`
          : `virtual_rec_${rec.key}`;

      const projBucket = ensureProjectBucket({
        key: projKey,
        projectId: wsProject?.id || null,
        workspaceProject: wsProject,
        mode: wsProject?.mode || rec.mode,
        title: wsProject?.name || savedProd?.name || rawProdName || rec.title,
        updatedAtMs: Math.max(wsProject?.updatedAt || 0, rec.updatedAtMs),
        isPinned: Boolean(wsProject?.pinned) || rec.isPinned,
      });

      const prodKey = wsProduct
        ? wsProduct.id
        : savedProd
          ? `saved_${savedProd.productId}`
          : normProdName
            ? `name_${rec.mode}_${normProdName}`
            : `rec_${rec.key}`;

      const prodNode = ensureProductInBucket(projBucket, {
        key: prodKey,
        productId: wsProduct?.id || savedProd?.productId || null,
        isWorkspaceProduct: Boolean(wsProduct),
        mode: rec.mode,
        title: wsProduct?.name || savedProd?.name || rawProdName || rec.title,
        category: wsProduct?.category || savedProd?.category || rec.subtitle || '',
        savedProduct: savedProd,
        mediaCount: wsProduct?.mediaCount || 0,
        nextWaveNumber: wsProduct?.nextWaveNumber || 1,
        updatedAtMs: Math.max(wsProduct?.updatedAt || 0, savedProd?.updatedAt || 0, rec.updatedAtMs),
        isPinned: Boolean(wsProduct?.pinned) || rec.isPinned,
      });

      const campVideos = rec.campaignItem?.videos || [];
      const voCount = campVideos.length
        ? Math.max(
            matchedWave?.counts?.voReady || 0,
            campVideos.filter((v) => v.has_vo).length
          )
        : matchedWave?.counts?.voReady || 0;
      const failedCount = campVideos.filter((v) => v.status === 'perlu_perhatian').length;
      const parity = computeWaveParity({
        scripts: Math.max(rec.scriptCount, campVideos.length),
        voReady: voCount,
        videoPlanned: campVideos.length,
        videoRendered: rec.readyCount,
        videoFailed: failedCount,
        renderingCount: rec.activeRenderCount,
      });

      prodNode.batches.push({
        nodeId: `batch:${rec.key}`,
        record: rec,
        waveId: matchedWave?.id || null,
        waveCode: matchedWave?.waveCode || '',
        waveNumber: matchedWave?.waveNumber || 0,
        selectedAngles: matchedWave?.selectedAngles || [],
        parityStatus: parity.status,
        voCount,
      });
    }

    // 2) Also include SavedProductProfile items with 0 batches yet (when not filtering ready-only)
    if (modeFilter !== 'creator' && statusFilter !== 'ready') {
      for (const sp of savedProducts) {
        const wsProduct =
          wsProductByLegacyId.get(sp.productId) ||
          wsProductById.get(sp.productId) ||
          wsProductByNormName.get(normalizeProductLookupKey(sp.name)) ||
          null;
        const wsProject =
          (wsProduct ? wsProjectById.get(wsProduct.projectId) : undefined) ||
          (sp.projectId ? wsProjectById.get(sp.projectId) : undefined) ||
          null;

        if (q) {
          const hay = [wsProject?.name, sp.name, sp.category, sp.productBrief?.description]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) continue;
        }

        const projKey = wsProject
          ? wsProject.id
          : `virtual_affiliate_${normalizeProductLookupKey(sp.name) || sp.productId}`;
        const projBucket = ensureProjectBucket({
          key: projKey,
          projectId: wsProject?.id || null,
          workspaceProject: wsProject,
          mode: wsProject?.mode || 'affiliate',
          title: wsProject?.name || sp.name,
          updatedAtMs: Math.max(wsProject?.updatedAt || 0, sp.updatedAt || 0),
          isPinned: Boolean(wsProject?.pinned),
        });

        const prodKey = wsProduct ? wsProduct.id : `saved_${sp.productId}`;
        ensureProductInBucket(projBucket, {
          key: prodKey,
          productId: wsProduct?.id || sp.productId,
          isWorkspaceProduct: Boolean(wsProduct),
          mode: 'affiliate',
          title: wsProduct?.name || sp.name,
          category: wsProduct?.category || sp.category || '',
          savedProduct: sp,
          mediaCount: wsProduct?.mediaCount || 0,
          nextWaveNumber: wsProduct?.nextWaveNumber || 1,
          updatedAtMs: Math.max(wsProduct?.updatedAt || 0, sp.updatedAt || 0),
          isPinned: Boolean(wsProduct?.pinned),
        });
      }
    }

    // 3) Include empty WorkspaceProjects (newly created by user with "+ Project") when status !== 'ready'
    if (statusFilter !== 'ready') {
      for (const proj of allWsProjects) {
        if (modeFilter !== 'all' && proj.mode !== 'mixed' && proj.mode !== modeFilter) continue;
        if (q && !proj.name.toLowerCase().includes(q)) continue;
        if (projectBuckets.has(proj.id)) continue;
        ensureProjectBucket({
          key: proj.id,
          projectId: proj.id,
          workspaceProject: proj,
          mode: proj.mode,
          title: proj.name,
          updatedAtMs: proj.updatedAt || proj.createdAt || 0,
          isPinned: Boolean(proj.pinned),
        });
      }
    }

    // 4) Finalize wave codes, rollups & sorting at every level
    const result: TreeProjectNode[] = [];
    for (const bucket of projectBuckets.values()) {
      const products: TreeProductNode[] = [];
      for (const prod of bucket.productsMap.values()) {
        // Assign fallback sequential wave codes if no WaveRecord exists yet
        const asc = [...prod.batches].sort((a, b) => a.record.updatedAtMs - b.record.updatedAtMs);
        asc.forEach((b, idx) => {
          if (!b.waveCode) {
            b.waveNumber = b.waveNumber || idx + 1;
            b.waveCode = formatWaveCode(b.waveNumber);
          }
        });

        // Sort batches inside product
        prod.batches.sort((a, b) => {
          if (a.record.isPinned !== b.record.isPinned) return a.record.isPinned ? -1 : 1;
          switch (sortBy) {
            case 'oldest':
              return a.record.updatedAtMs - b.record.updatedAtMs;
            case 'name_asc':
              return a.record.title.localeCompare(b.record.title, 'id-ID', { sensitivity: 'base' });
            case 'videos_desc':
              return (
                b.record.totalVideos - a.record.totalVideos ||
                b.record.updatedAtMs - a.record.updatedAtMs
              );
            case 'newest':
            default:
              return (
                b.record.updatedAtMs - a.record.updatedAtMs ||
                b.waveNumber - a.waveNumber
              );
          }
        });

        prod.totalWaves = prod.batches.length;
        prod.totalVideos = prod.batches.reduce((acc, b) => acc + b.record.totalVideos, 0);
        prod.readyCount = prod.batches.reduce((acc, b) => acc + b.record.readyCount, 0);
        prod.activeRenderCount = prod.batches.reduce(
          (acc, b) => acc + b.record.activeRenderCount,
          0
        );
        products.push(prod);
      }

      products.sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        switch (sortBy) {
          case 'oldest':
            return a.updatedAtMs - b.updatedAtMs;
          case 'name_asc':
            return a.title.localeCompare(b.title, 'id-ID', { sensitivity: 'base' });
          case 'videos_desc':
            return b.totalVideos - a.totalVideos || b.updatedAtMs - a.updatedAtMs;
          case 'newest':
          default:
            return b.updatedAtMs - a.updatedAtMs;
        }
      });

      result.push({
        nodeId: bucket.nodeId,
        projectId: bucket.projectId,
        workspaceProject: bucket.workspaceProject,
        mode: bucket.mode,
        title: bucket.title,
        isPinned: bucket.isPinned,
        updatedAtMs: bucket.updatedAtMs,
        products,
        totalProducts: products.length,
        totalWaves: products.reduce((acc, p) => acc + p.totalWaves, 0),
        totalVideos: products.reduce((acc, p) => acc + p.totalVideos, 0),
        readyCount: products.reduce((acc, p) => acc + p.readyCount, 0),
        activeRenderCount: products.reduce((acc, p) => acc + p.activeRenderCount, 0),
      });
    }

    result.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      switch (sortBy) {
        case 'oldest':
          return a.updatedAtMs - b.updatedAtMs;
        case 'name_asc':
          return a.title.localeCompare(b.title, 'id-ID', { sensitivity: 'base' });
        case 'videos_desc':
          return b.totalVideos - a.totalVideos || b.updatedAtMs - a.updatedAtMs;
        case 'newest':
        default:
          return b.updatedAtMs - a.updatedAtMs;
      }
    });

    return result;
  }, [activeHierarchySnapshot, filteredRecords, savedProducts, modeFilter, statusFilter, searchQuery, sortBy]);

  // Auto-expand the top Project and its first Product once so the tree structure is immediately clear
  useEffect(() => {
    if (hasAutoExpandedRef.current || treeProjects.length === 0) return;
    hasAutoExpandedRef.current = true;
    const initial = new Set<string>();
    const firstProj = treeProjects[0];
    initial.add(firstProj.nodeId);
    if (firstProj.products[0]) {
      initial.add(firstProj.products[0].nodeId);
    }
    setExpandedNodes(initial);
  }, [treeProjects]);

  const ensureWaveUnitsLoaded = useCallback(
    async (waveId: string) => {
      if (!waveId || scriptUnitsByWave[waveId] || loadingWaveIds.has(waveId)) return;
      setLoadingWaveIds((prev) => {
        const next = new Set(prev);
        next.add(waveId);
        return next;
      });
      try {
        const rows = await listScriptUnitsByWave(waveId);
        setScriptUnitsByWave((prev) => ({ ...prev, [waveId]: rows }));
      } catch {
        setScriptUnitsByWave((prev) => ({ ...prev, [waveId]: [] }));
      } finally {
        setLoadingWaveIds((prev) => {
          const next = new Set(prev);
          next.delete(waveId);
          return next;
        });
      }
    },
    [scriptUnitsByWave, loadingWaveIds]
  );

  const handleToggleTreeNode = useCallback(
    (nodeId: string, waveId?: string | null) => {
      setExpandedNodes((prev) => {
        const next = new Set(prev);
        const willOpen = !next.has(nodeId);
        if (willOpen) {
          next.add(nodeId);
          if (waveId) void ensureWaveUnitsLoaded(waveId);
        } else {
          next.delete(nodeId);
        }
        return next;
      });
    },
    [ensureWaveUnitsLoaded]
  );

  const allExpandableNodeIds = useMemo(() => {
    const ids: string[] = [];
    for (const proj of treeProjects) {
      ids.push(proj.nodeId);
      for (const prod of proj.products) {
        ids.push(prod.nodeId);
        for (const batch of prod.batches) {
          ids.push(batch.nodeId);
        }
      }
    }
    return ids;
  }, [treeProjects]);

  const areAllExpanded =
    allExpandableNodeIds.length > 0 &&
    treeProjects.every((proj) => expandedNodes.has(proj.nodeId));

  const handleToggleExpandAll = () => {
    if (areAllExpanded) {
      setExpandedNodes(new Set());
    } else {
      setExpandedNodes(new Set(allExpandableNodeIds));
      for (const proj of treeProjects) {
        for (const prod of proj.products) {
          for (const batch of prod.batches) {
            if (batch.waveId) void ensureWaveUnitsLoaded(batch.waveId);
          }
        }
      }
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newProjectName.trim();
    if (!clean || creatingProject) return;
    setCreatingProject(true);
    try {
      const created = await createOrGetProject({
        name: clean,
        mode: modeFilter === 'creator' ? 'creator' : 'affiliate',
      });
      setNewProjectName('');
      setNewProjectModalOpen(false);
      await reloadLocalHierarchy();
      setExpandedNodes((prev) => new Set(prev).add(`proj:${created.id}`));
      showHubNotice(`Proyek "${created.name}" siap digunakan.`, 'success');
    } catch (err: any) {
      showHubNotice(err?.message || 'Gagal membuat proyek baru.', 'error');
    } finally {
      setCreatingProject(false);
    }
  };

  const handleTogglePinWorkspaceProject = async (proj: WorkspaceProject) => {
    try {
      await saveProject({ ...proj, pinned: !proj.pinned, updatedAt: Date.now() });
      await reloadLocalHierarchy();
    } catch {
      // ignore
    }
  };

  const handleMoveProduct = async (productId: string, targetProjectId: string) => {
    if (!targetProjectId || movingProductId) return;
    setMovingProductId(productId);
    try {
      await moveProductToProject(productId, targetProjectId);
      await reloadLocalHierarchy();
      setExpandedNodes((prev) => new Set(prev).add(`proj:${targetProjectId}`));
      showHubNotice('Produk berhasil dipindahkan ke proyek tujuan.', 'success');
    } catch (err: any) {
      showHubNotice(err?.message || 'Gagal memindahkan produk.', 'error');
    } finally {
      setMovingProductId(null);
    }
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

  /**
   * Daftar datar (tampilan utama): satu baris per proyek/gelombang dengan
   * proyek induk, produk, dan gelombang sebagai atribut — bukan cabang yang
   * harus dibuka berurutan. Diturunkan dari pohon yang sama sehingga data
   * lama (termasuk produk/proyek kosong) tetap terbaca apa adanya.
   */
  const flatRows = useMemo<FlatProjectRow[]>(() => {
    const rows: FlatProjectRow[] = [];
    for (const proj of treeProjects) {
      if (proj.products.length === 0) {
        rows.push({
          key: `flat-empty-project:${proj.nodeId}`,
          record: null,
          projectTitle: proj.title,
          productTitle: '',
          waveCode: '',
          savedProduct: null,
          workspaceProject: proj.workspaceProject,
          updatedAtMs: proj.updatedAtMs,
          isPinned: proj.isPinned,
        });
        continue;
      }
      for (const prod of proj.products) {
        if (prod.batches.length === 0) {
          rows.push({
            key: `flat-empty-product:${prod.nodeId}`,
            record: null,
            projectTitle: proj.title,
            productTitle: prod.title,
            waveCode: '',
            savedProduct: prod.savedProduct,
            workspaceProject: proj.workspaceProject,
            updatedAtMs: prod.updatedAtMs,
            isPinned: prod.isPinned,
          });
          continue;
        }
        for (const batch of prod.batches) {
          rows.push({
            key: `flat:${batch.record.key}`,
            record: batch.record,
            projectTitle: proj.title,
            productTitle: prod.title,
            waveCode: batch.waveCode || '',
            savedProduct: prod.savedProduct,
            workspaceProject: proj.workspaceProject,
            updatedAtMs: batch.record.updatedAtMs,
            isPinned: batch.record.isPinned || proj.isPinned,
          });
        }
      }
    }
    rows.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      switch (sortBy) {
        case 'oldest':
          return a.updatedAtMs - b.updatedAtMs;
        case 'name_asc':
          return (a.record?.title || a.productTitle || a.projectTitle).localeCompare(
            b.record?.title || b.productTitle || b.projectTitle,
            'id-ID',
            { sensitivity: 'base' }
          );
        case 'videos_desc':
          return (
            (b.record?.totalVideos || 0) - (a.record?.totalVideos || 0) ||
            b.updatedAtMs - a.updatedAtMs
          );
        case 'newest':
        default:
          return b.updatedAtMs - a.updatedAtMs;
      }
    });
    return rows;
  }, [treeProjects, sortBy]);

  const flatRowStatus = (
    rec: UnifiedProjectRecord
  ): { label: string; className: string } => {
    if (rec.activeRenderCount > 0) {
      return {
        label: `Merender ${rec.activeRenderCount} video`,
        className:
          'bg-blue-50 dark:bg-sky-950/50 text-blue-700 dark:text-sky-300 border-blue-200 dark:border-sky-800',
      };
    }
    if (rec.readyCount > 0) {
      return {
        label:
          rec.totalVideos > rec.readyCount
            ? `Siap ${rec.readyCount}/${rec.totalVideos} video`
            : `Siap · ${rec.readyCount} video`,
        className:
          'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
      };
    }
    if (rec.totalVideos > 0) {
      return {
        label: `Belum render · ${rec.totalVideos} video`,
        className:
          'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
      };
    }
    return {
      label: rec.scriptCount > 0 ? `Draf · ${rec.scriptCount} skrip` : 'Draf',
      className:
        'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700',
    };
  };

  const openFlatRecord = (rec: UnifiedProjectRecord) => {
    const camp = rec.campaignItem?.campaign;
    if (camp && onOpenClipcutVideo) {
      onCloseOverlay?.();
      onOpenClipcutVideo(camp.id, null, 'results', rec.sourceOrigin);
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

  const renderFlatProjectList = () => (
    <div
      data-testid={`${testIdPrefix}-flat-list`}
      className="divide-y divide-slate-100 dark:divide-zinc-800/90 rounded-2xl border border-slate-200/85 dark:border-zinc-800 bg-white dark:bg-[#141A29] overflow-hidden"
    >
      {flatRows.map((row) => {
        const rec = row.record;
        if (!rec) {
          const title = row.productTitle || row.projectTitle;
          return (
            <div key={row.key} className="px-3 py-2.5 sm:px-4 flex items-center gap-2.5 min-w-0">
              <div className="min-w-0 flex-1">
                <div className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-white truncate">
                  {title}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                  {row.productTitle && row.projectTitle !== row.productTitle
                    ? `${row.projectTitle} · `
                    : ''}
                  Belum ada gelombang
                  {row.updatedAtMs ? ` · ${formatRelativeDate(row.updatedAtMs)}` : ''}
                </div>
              </div>
              <span className="shrink-0 px-1.5 py-0.5 rounded-md border text-[10px] font-bold bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700">
                Draf
              </span>
              {row.savedProduct && onStartNewBatchFromProduct && (
                <button
                  type="button"
                  onClick={() => {
                    onCloseOverlay?.();
                    onStartNewBatchFromProduct(row.savedProduct!, row.workspaceProject);
                  }}
                  className={`interactive-press h-8 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>Gelombang Baru</span>
                </button>
              )}
            </div>
          );
        }

        const status = flatRowStatus(rec);
        const isSelected = selectedRecordKeys.has(rec.key);
        const attributes = [
          row.projectTitle && row.projectTitle !== rec.title ? row.projectTitle : null,
          row.productTitle &&
          row.productTitle !== rec.title &&
          row.productTitle !== row.projectTitle
            ? row.productTitle
            : null,
          row.waveCode ? `Gelombang ${row.waveCode}` : null,
          rec.mode === 'creator' ? 'Kreator' : 'Affiliator',
          rec.scriptCount > 0 ? `${rec.scriptCount} skrip` : null,
          rec.totalVideos > 0 ? `${rec.totalVideos} video` : null,
          rec.updatedAtMs ? formatRelativeDate(rec.updatedAtMs) : null,
        ].filter(Boolean) as string[];

        return (
          <div
            key={row.key}
            data-testid={`${testIdPrefix}-flat-row-${rec.key}`}
            className={`px-3 py-2.5 sm:px-4 flex items-center gap-2.5 min-w-0 ${
              isSelected ? 'bg-blue-50/70 dark:bg-sky-950/30' : ''
            }`}
          >
            {isSelectMode && (
              <button
                type="button"
                aria-label={`Pilih proyek ${rec.title}`}
                aria-pressed={isSelected}
                onClick={() => toggleSelectRecord(rec.key)}
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 cursor-pointer ${
                  isSelected
                    ? 'text-blue-600 dark:text-sky-400 bg-blue-50 dark:bg-sky-950/50'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200'
                }`}
              >
                {isSelected ? (
                  <CheckSquare className="w-4 h-4" />
                ) : (
                  <span className="w-4 h-4 rounded border-2 border-current opacity-60" />
                )}
              </button>
            )}
            <div className="min-w-0 flex-1">
              {renamingKey === rec.key ? (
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
                    aria-label="Nama proyek baru"
                    className={`flex-1 min-w-0 h-8 px-2.5 rounded-lg text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  />
                  <button
                    type="button"
                    disabled={savingRename}
                    onClick={() => void handleCommitRename(rec)}
                    className="h-8 px-2.5 rounded-lg bg-[#1677FF] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    Simpan
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenamingKey(null)}
                    className="h-8 px-2 rounded-lg text-[11px] font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-1.5 min-w-0">
                    {rec.isPinned && (
                      <Pin className="w-3 h-3 text-blue-500 dark:text-sky-400 shrink-0" />
                    )}
                    <span className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-white truncate">
                      {rec.title}
                    </span>
                  </div>
                  {attributes.length > 0 && (
                    <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate tabular-nums">
                      {attributes.join(' · ')}
                    </div>
                  )}
                </>
              )}
            </div>
            <span
              className={`shrink-0 px-1.5 py-0.5 rounded-md border text-[10px] font-bold whitespace-nowrap ${status.className}`}
            >
              {status.label}
            </span>
            {!isSelectMode && renamingKey !== rec.key && (
              <>
                <button
                  type="button"
                  data-testid={`${testIdPrefix}-flat-open-${rec.key}`}
                  onClick={() => openFlatRecord(rec)}
                  className={`interactive-press h-8 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                >
                  <span>Buka</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </button>
                <button
                  type="button"
                  aria-label={`Opsi proyek ${rec.title}`}
                  aria-haspopup="menu"
                  aria-expanded={openMenuState?.rec.key === rec.key}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (openMenuState?.rec.key === rec.key) {
                      closeRowMenu();
                      return;
                    }
                    const r = e.currentTarget.getBoundingClientRect();
                    setMenuCoords(null);
                    setOpenMenuState({
                      rec,
                      rect: { top: r.top, bottom: r.bottom, right: r.right, left: r.left },
                      triggerEl: e.currentTarget,
                    });
                  }}
                  className={`h-8 w-8 rounded-lg flex items-center justify-center cursor-pointer shrink-0 ${GLOBAL_THEME_SURFACES.mutedBtn}`}
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        );
      })}
    </div>
  );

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

      {/* Unified Search, Filter, Sort & Tree Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
        <div className="relative w-full sm:flex-1 sm:min-w-[140px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari proyek, produk, gelombang, atau skrip..."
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
        <div className="flex items-center gap-1.5 shrink-0 flex-wrap sm:flex-nowrap">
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
          <button
            type="button"
            data-testid={`${testIdPrefix}-new-project-btn`}
            onClick={() => setNewProjectModalOpen((prev) => !prev)}
            title="Buat proyek induk baru"
            className={`h-9 px-2.5 rounded-xl text-xs font-bold shrink-0 inline-flex items-center gap-1 cursor-pointer ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
          >
            <FolderPlus className="w-3.5 h-3.5 text-[#1677FF] dark:text-sky-400 shrink-0" />
            <span className="hidden md:inline">Proyek</span>
          </button>
          {viewMode === 'tree' && treeProjects.length > 0 && (
            <button
              type="button"
              onClick={handleToggleExpandAll}
              title={areAllExpanded ? 'Tutup semua cabang' : 'Buka semua cabang'}
              aria-label={areAllExpanded ? 'Tutup semua cabang' : 'Buka semua cabang'}
              className={`h-9 w-9 rounded-xl shrink-0 flex items-center justify-center cursor-pointer ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
            >
              {areAllExpanded ? (
                <ChevronsDownUp className="w-3.5 h-3.5 text-slate-600 dark:text-zinc-300" />
              ) : (
                <ChevronsUpDown className="w-3.5 h-3.5 text-slate-600 dark:text-zinc-300" />
              )}
            </button>
          )}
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
              title={isSelectMode ? 'Batal pilih banyak' : 'Pilih banyak proyek'}
              className={`h-9 px-2.5 rounded-xl text-xs font-bold shrink-0 inline-flex items-center gap-1 cursor-pointer transition-colors ${
                isSelectMode
                  ? 'bg-[#1677FF] text-white shadow-xs'
                  : GLOBAL_THEME_SURFACES.secondaryBtn
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{isSelectMode ? 'Batal' : 'Pilih'}</span>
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
        </div>
      </div>

      {/* Inline Create Proyek Form */}
      {newProjectModalOpen && (
        <form
          onSubmit={(e) => void handleCreateProject(e)}
          className={`${GLOBAL_THEME_SURFACES.neutralSubCard} p-2.5 flex flex-wrap items-center gap-2`}
        >
          <input
            type="text"
            autoFocus
            value={newProjectName}
            onChange={(e) => setNewProjectName(e.target.value)}
            placeholder="Nama proyek induk (contoh: Celana Formal)"
            className={`flex-1 min-w-[180px] h-8.5 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
          />
          <button
            type="submit"
            disabled={!newProjectName.trim() || creatingProject}
            className="h-8.5 px-3.5 rounded-xl bg-[#1677FF] hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-45"
          >
            {creatingProject ? 'Menyimpan...' : 'Buat Proyek'}
          </button>
          <button
            type="button"
            onClick={() => {
              setNewProjectModalOpen(false);
              setNewProjectName('');
            }}
            className="h-8.5 px-2.5 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-200/70 dark:hover:bg-zinc-800 cursor-pointer"
          >
            Batal
          </button>
        </form>
      )}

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
              {selectedRecords.length === filteredRecords.length ? 'Batal Semua' : 'Pilih Semua'}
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

      {/* Daftar proyek datar (utama) atau pohon hierarki lama (pilihan) */}
      {loadingProjects && unifiedRecords.length === 0 && savedProducts.length === 0 && treeProjects.length === 0 ? (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
          <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
          <span>Memuat proyek &amp; video...</span>
        </div>
      ) : treeProjects.length === 0 ? (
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
          {!searchQuery && (onStartNewProject || (onEnterModeStudio && modeFilter !== 'all')) && (
            <button
              type="button"
              onClick={() => {
                onCloseOverlay?.();
                if (onEnterModeStudio && modeFilter !== 'all') {
                  onEnterModeStudio(modeFilter);
                } else if (onStartNewProject) {
                  onStartNewProject();
                }
              }}
              className={`min-h-[38px] px-4 rounded-xl text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                modeFilter === 'creator'
                  ? 'bg-violet-600 hover:bg-violet-700'
                  : 'bg-[#1677FF] hover:bg-[#1262D6]'
              }`}
            >
              <span>
                {modeFilter === 'creator'
                  ? 'Masuk Studio Kreator'
                  : modeFilter === 'affiliate'
                    ? 'Masuk Studio Affiliator'
                    : 'Mulai Proyek Baru'}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-[10.5px] font-semibold text-slate-400 dark:text-zinc-500 tabular-nums truncate">
              {viewMode === 'flat'
                ? `${flatRows.length} proyek`
                : `Proyek → Produk → Gelombang → Skrip & Video · ${treeProjects.length} proyek induk`}
            </span>
            <div
              role="group"
              aria-label="Tampilan daftar proyek"
              className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100/90 dark:bg-zinc-900/80 border border-slate-200/80 dark:border-zinc-800 shrink-0"
            >
              <button
                type="button"
                data-testid={`${testIdPrefix}-view-flat-btn`}
                aria-pressed={viewMode === 'flat'}
                onClick={() => handleViewModeChange('flat')}
                className={`h-6 px-2 rounded-md text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                  viewMode === 'flat'
                    ? 'bg-white dark:bg-zinc-800 text-[#0F1E45] dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-zinc-400'
                }`}
              >
                <List className="w-3 h-3" />
                <span>Daftar</span>
              </button>
              <button
                type="button"
                data-testid={`${testIdPrefix}-view-tree-btn`}
                aria-pressed={viewMode === 'tree'}
                onClick={() => handleViewModeChange('tree')}
                className={`h-6 px-2 rounded-md text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                  viewMode === 'tree'
                    ? 'bg-white dark:bg-zinc-800 text-[#0F1E45] dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-zinc-400'
                }`}
              >
                <FolderTree className="w-3 h-3" />
                <span>Pohon</span>
              </button>
            </div>
          </div>
          {viewMode === 'flat' ? (
            renderFlatProjectList()
          ) : (
          <ProjectExplorerTree
            tree={treeProjects}
            allWorkspaceProjects={activeHierarchySnapshot?.projects || []}
            expandedNodes={expandedNodes}
            onToggleNode={handleToggleTreeNode}
            scriptUnitsByWave={scriptUnitsByWave}
            loadingWaveIds={loadingWaveIds}
            searchActive={Boolean(searchQuery.trim())}
            isSelectMode={isSelectMode}
            selectedRecordKeys={selectedRecordKeys}
            onToggleSelectRecord={toggleSelectRecord}
            activeJobsByProyek={activeJobsByProyek}
            brokenThumbs={brokenThumbs}
            onThumbError={(pk) => setBrokenThumbs((prev) => ({ ...prev, [pk]: true }))}
            renamingKey={renamingKey}
            renameDraft={renameDraft}
            savingRename={savingRename}
            onRenameDraftChange={setRenameDraft}
            onCommitRename={(rec) => void handleCommitRename(rec)}
            onCancelRename={() => setRenamingKey(null)}
            openMenuKey={openMenuState?.rec.key || null}
            onOpenRowMenu={(rec, triggerEl) => {
              if (openMenuState?.rec.key === rec.key) {
                closeRowMenu();
                return;
              }
              const r = triggerEl.getBoundingClientRect();
              setMenuCoords(null);
              setOpenMenuState({
                rec,
                rect: { top: r.top, bottom: r.bottom, right: r.right, left: r.left },
                triggerEl,
              });
            }}
            onTogglePinProject={(proj) => void handleTogglePinWorkspaceProject(proj)}
            onMoveProduct={(pid, targetPid) => void handleMoveProduct(pid, targetPid)}
            movingProductId={movingProductId}
            onStartNewBatchFromProduct={
              onStartNewBatchFromProduct
                ? (product, project) => {
                    onCloseOverlay?.();
                    onStartNewBatchFromProduct(product, project);
                  }
                : undefined
            }
            onDeleteSavedProduct={onDeleteSavedProduct}
            onOpenScripts={(rec) => {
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
            onOpenDetailDrawer={(productTitle, rec) => {
              setDetailTarget({ productTitle, record: rec });
            }}
            onOpenClipcutVideo={
              onOpenClipcutVideo
                ? (cid, vid, step, orig) => {
                    onCloseOverlay?.();
                    onOpenClipcutVideo(cid, vid, step, orig);
                  }
                : undefined
            }
            onDownloadZip={(rec) => void handleDownloadProjectZip(rec)}
            downloadingZipId={downloadingZipId}
            onDownloadVideo={(cid, title, vid) => void handleDownloadVideo(cid, title, vid)}
            downloadingVideoKey={downloadingKey}
            onQuickPlayVideo={(payload) => setQuickPlay(payload)}
            onRequestDeleteVideo={(payload) => setPendingDeleteVideo(payload)}
            testIdPrefix={testIdPrefix}
          />
          )}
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

      {/* Delete Proyek Confirmation Modal (Cascade Optional) */}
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

      {/* Bulk Delete Proyek Confirmation Modal */}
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

      {/* Detail proyek (Skrip · Footage · Video Hasil) */}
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
