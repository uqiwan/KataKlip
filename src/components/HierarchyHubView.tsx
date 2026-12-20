/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Download,
  FileText,
  Film,
  FolderKanban,
  FolderPlus,
  Layers,
  Loader2,
  Mic,
  Package,
  Pin,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  HierarchySnapshot,
  ScriptUnitRecord,
  WaveParityStatus,
  WaveRecord,
  WorkspaceProduct,
  WorkspaceProject,
} from '../../shared/projectHierarchy';
import {
  computeWaveParity,
  formatHierarchyScriptCode,
  formatWaveCode,
} from '../../shared/projectHierarchy';
import {
  buildDownloadVideoStem,
  buildProjectZipFilename,
} from '../../shared/scriptNaming';
import type { HistorySession, SavedProductProfile } from '../types';
import type { CreatorHistorySession } from '../types/creator';
import type { ProjectWithVideosItem } from '../types/clipcut';
import { clipcutApi } from '../services/clipcutApi';
import {
  createOrGetProject,
  listScriptUnitsByWave,
  moveProductToProject,
  saveProject,
} from '../services/hierarchyStore';
import { GLOBAL_THEME_SURFACES } from '../utils/globalDesignTokens';
import { downloadValidatedMedia } from '../utils/mediaDownload';

export interface HierarchyHubViewProps {
  snapshot: HierarchySnapshot;
  clipcutProjects: ProjectWithVideosItem[];
  savedProducts: SavedProductProfile[];
  affiliateHistory: HistorySession[];
  creatorHistory: CreatorHistorySession[];
  onRefreshHierarchy: () => void | Promise<void>;
  onStartNewWaveForProduct?: (product: SavedProductProfile, project: WorkspaceProject | null) => void;
  onStartNewProject?: () => void;
  onOpenAffiliateSession?: (session: HistorySession) => void;
  onOpenCreatorSession?: (session: CreatorHistorySession) => void;
  onOpenClipcutCampaign?: (
    campaignId: string,
    videoId: string | null,
    step: 'results' | 'editor',
    sourceOrigin?: string | null
  ) => void;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'info') => void;
  modeFilter?: 'all' | 'affiliate' | 'creator';
  testIdPrefix?: string;
}

const PARITY_BADGE_META: Record<
  WaveParityStatus,
  { label: string; className: string }
> = {
  complete: {
    label: 'Lengkap',
    className:
      'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70',
  },
  rendering: {
    label: 'Render',
    className:
      'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-sky-300 border border-blue-200/80 dark:border-sky-800/70',
  },
  video_partial: {
    label: 'Video Sebagian',
    className:
      'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800/70',
  },
  vo_ready: {
    label: 'VO Siap',
    className:
      'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70',
  },
  vo_partial: {
    label: 'VO Sebagian',
    className:
      'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/70',
  },
  failed: {
    label: 'Ada Gagal',
    className:
      'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800/70',
  },
  draft: {
    label: 'Draf',
    className:
      'bg-slate-100 dark:bg-zinc-800/80 text-slate-600 dark:text-zinc-300 border border-slate-200/80 dark:border-zinc-700',
  },
};

function fmtDateShort(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '-';
  try {
    return new Date(ms).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '-';
  }
}

export const HierarchyHubView: React.FC<HierarchyHubViewProps> = ({
  snapshot,
  clipcutProjects,
  savedProducts,
  affiliateHistory,
  creatorHistory,
  onRefreshHierarchy,
  onStartNewWaveForProduct,
  onStartNewProject,
  onOpenAffiliateSession,
  onOpenCreatorSession,
  onOpenClipcutCampaign,
  onNotify,
  modeFilter = 'all',
  testIdPrefix = 'hierarchy-hub',
}) => {
  const [projectSearch, setProjectSearch] = useState('');
  const [waveSearch, setWaveSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'complete' | 'in_progress' | 'draft'>('all');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [selectedWaveId, setSelectedWaveId] = useState<string | null>(null);
  const [mobileLevel, setMobileLevel] = useState<'projects' | 'products' | 'wave'>('projects');

  const [newProjectModalOpen, setNewProjectModalOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [creatingProject, setCreatingProject] = useState(false);

  const [waveUnits, setWaveUnits] = useState<ScriptUnitRecord[]>([]);
  const [loadingUnits, setLoadingUnits] = useState(false);
  const [movingProductId, setMovingProductId] = useState<string | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const clipcutByCampaignId = useMemo(() => {
    const map = new Map<string, ProjectWithVideosItem>();
    for (const p of clipcutProjects) {
      map.set(p.campaign.id, p);
    }
    return map;
  }, [clipcutProjects]);

  const savedProductById = useMemo(() => {
    const map = new Map<string, SavedProductProfile>();
    for (const sp of savedProducts) {
      map.set(sp.productId, sp);
    }
    return map;
  }, [savedProducts]);

  // Compute live enriched wave counts merging ClipCut rendered video counts
  const liveWaveStats = useMemo(() => {
    const map = new Map<
      string,
      {
        scriptCount: number;
        voCount: number;
        videoCount: number;
        failedCount: number;
        renderingCount: number;
        parityStatus: WaveParityStatus;
        parityMatched: boolean;
        clipcutProject: ProjectWithVideosItem | null;
      }
    >();

    for (const wave of snapshot.waves) {
      const camp = wave.campaignId ? clipcutByCampaignId.get(wave.campaignId) || null : null;
      const scriptCount = Math.max(
        wave.counts?.scripts || 0,
        camp ? camp.videos.length : 0
      );
      const voCount = camp
        ? Math.max(wave.counts?.voReady || 0, camp.videos.filter((v) => v.has_vo).length)
        : wave.counts?.voReady || 0;
      const videoCount = camp
        ? Math.max(
            wave.counts?.videoRendered || 0,
            camp.videos.filter((v) => v.has_output || v.status === 'selesai').length
          )
        : wave.counts?.videoRendered || 0;
      const failedCount = camp
        ? camp.videos.filter((v) => v.status === 'perlu_perhatian').length
        : wave.counts?.videoFailed || 0;
      const renderingCount = camp
        ? camp.videos.filter((v) => v.status === 'siap_proses').length
        : 0;
      const parity = computeWaveParity({
        scripts: scriptCount,
        voReady: voCount,
        videoPlanned: camp ? camp.videos.length : wave.counts?.videoPlanned || 0,
        videoRendered: videoCount,
        videoFailed: failedCount,
        renderingCount,
      });
      map.set(wave.id, {
        scriptCount,
        voCount,
        videoCount,
        failedCount,
        renderingCount,
        parityStatus: parity.status,
        parityMatched: parity.isBalanced && parity.isComplete,
        clipcutProject: camp,
      });
    }
    return map;
  }, [snapshot.waves, clipcutByCampaignId]);

  const filteredProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    const list = snapshot.projects.filter((proj) => {
      if (modeFilter !== 'all' && proj.mode !== 'mixed' && proj.mode !== modeFilter) {
        return false;
      }
      if (!q) return true;
      const childProducts = snapshot.products.filter((p) => p.projectId === proj.id);
      return (
        proj.name.toLowerCase().includes(q) ||
        proj.tag.toLowerCase().includes(q) ||
        childProducts.some((p) => p.name.toLowerCase().includes(q))
      );
    });

    return [...list].sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
  }, [snapshot.projects, snapshot.products, projectSearch, modeFilter]);

  useEffect(() => {
    if (!selectedProjectId && filteredProjects.length > 0) {
      setSelectedProjectId(filteredProjects[0].id);
      return;
    }
    if (
      selectedProjectId &&
      !snapshot.projects.some((p) => p.id === selectedProjectId) &&
      filteredProjects.length > 0
    ) {
      setSelectedProjectId(filteredProjects[0].id);
    }
  }, [filteredProjects, selectedProjectId, snapshot.projects]);

  const activeProject = useMemo(
    () => snapshot.projects.find((p) => p.id === selectedProjectId) || null,
    [snapshot.projects, selectedProjectId]
  );

  const projectProducts = useMemo(
    () =>
      activeProject
        ? snapshot.products
            .filter((p) => p.projectId === activeProject.id)
            .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        : [],
    [snapshot.products, activeProject]
  );

  const activeProduct = useMemo(
    () => projectProducts.find((p) => p.id === selectedProductId) || null,
    [projectProducts, selectedProductId]
  );

  const filteredWaves = useMemo(() => {
    if (!activeProject) return [];
    const q = waveSearch.trim().toLowerCase();
    return snapshot.waves
      .filter((w) => {
        if (w.projectId !== activeProject.id) return false;
        if (selectedProductId && w.productId !== selectedProductId) return false;
        if (modeFilter !== 'all' && w.mode !== modeFilter) return false;
        const st = liveWaveStats.get(w.id);
        if (statusFilter === 'complete' && st?.parityStatus !== 'complete') return false;
        if (
          statusFilter === 'in_progress' &&
          (!st || st.parityStatus === 'complete' || st.parityStatus === 'draft')
        ) {
          return false;
        }
        if (statusFilter === 'draft' && st?.parityStatus !== 'draft') return false;
        if (!q) return true;
        const prod = snapshot.products.find((p) => p.id === w.productId);
        return (
          w.waveCode.toLowerCase().includes(q) ||
          (w.title || '').toLowerCase().includes(q) ||
          (prod?.name || '').toLowerCase().includes(q) ||
          (w.selectedAngles || []).some((a) => a.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (a.waveNumber !== b.waveNumber) return b.waveNumber - a.waveNumber;
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });
  }, [activeProject, selectedProductId, snapshot.waves, snapshot.products, waveSearch, statusFilter, modeFilter, liveWaveStats]);

  const activeWave: WaveRecord | null = useMemo(
    () => snapshot.waves.find((w) => w.id === selectedWaveId) || null,
    [snapshot.waves, selectedWaveId]
  );

  useEffect(() => {
    if (!activeWave) {
      setWaveUnits([]);
      return;
    }
    let cancelled = false;
    setLoadingUnits(true);
    listScriptUnitsByWave(activeWave.id)
      .then((rows) => {
        if (!cancelled) setWaveUnits(rows);
      })
      .catch(() => {
        if (!cancelled) setWaveUnits([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingUnits(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeWave?.id, activeWave?.updatedAt]);

  const handleTogglePinProject = async (proj: WorkspaceProject) => {
    try {
      await saveProject({ ...proj, pinned: !proj.pinned, updatedAt: Date.now() });
      await onRefreshHierarchy();
    } catch {
      // ignore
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
      setSelectedProjectId(created.id);
      setSelectedProductId(null);
      setSelectedWaveId(null);
      setMobileLevel('products');
      await onRefreshHierarchy();
      onNotify?.(`Project "${created.name}" siap digunakan.`, 'success');
    } catch (err: any) {
      onNotify?.(err?.message || 'Gagal membuat Project baru.', 'error');
    } finally {
      setCreatingProject(false);
    }
  };

  const handleMoveProduct = async (productId: string, targetProjectId: string) => {
    if (!targetProjectId || movingProductId) return;
    setMovingProductId(productId);
    try {
      await moveProductToProject(productId, targetProjectId);
      await onRefreshHierarchy();
      onNotify?.('Produk berhasil dipindahkan ke Project tujuan.', 'success');
    } catch (err: any) {
      onNotify?.(err?.message || 'Gagal memindahkan produk.', 'error');
    } finally {
      setMovingProductId(null);
    }
  };

  const handleDownloadWaveZip = async (wave: WaveRecord) => {
    const camp = wave.campaignId ? clipcutByCampaignId.get(wave.campaignId) : null;
    if (!camp || downloadingKey) return;
    const proj = snapshot.projects.find((p) => p.id === wave.projectId);
    const prod = snapshot.products.find((p) => p.id === wave.productId);
    setDownloadingKey(`zip:${wave.id}`);
    try {
      const zipName = buildProjectZipFilename(
        proj?.name || prod?.name || camp.campaign.title,
        camp.campaign.id,
        {
          productName: prod?.name || camp.campaign.nama_produk,
          waveNumber: wave.waveNumber,
          waveCode: wave.waveCode,
          batchDate: wave.createdAt,
        }
      );
      const prepared = await clipcutApi.prepareAllZipDownload(camp.campaign.id, zipName);
      await downloadValidatedMedia({
        url: prepared.url,
        filename: prepared.filename,
        expectedKind: 'zip',
      });
      onNotify?.(`Arsip "${prepared.filename}" berhasil diunduh.`, 'success');
    } catch (err: any) {
      onNotify?.(err?.message || 'Gagal mengunduh ZIP gelombang.', 'error');
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleDownloadSingleUnitMp4 = async (
    wave: WaveRecord,
    unitIndex: number,
    unitTitle: string,
    unitAngle?: string,
    proyekKey?: string
  ) => {
    const camp = wave.campaignId ? clipcutByCampaignId.get(wave.campaignId) : null;
    if (!camp) return;
    const video =
      (proyekKey ? camp.videos.find((v) => v.proyek_key === proyekKey) : undefined) ||
      camp.videos.find((v) => (v.order || 0) === unitIndex) ||
      camp.videos[unitIndex - 1];
    if (!video || !video.has_output || downloadingKey) {
      onNotify?.('Video untuk skrip ini belum selesai dirender.', 'info');
      return;
    }
    const proj = snapshot.projects.find((p) => p.id === wave.projectId);
    const prod = snapshot.products.find((p) => p.id === wave.productId);
    setDownloadingKey(`mp4:${video.id}`);
    try {
      const stem = buildDownloadVideoStem({
        projectName: proj?.name || prod?.name || camp.campaign.title,
        productName: prod?.name || camp.campaign.nama_produk,
        waveNumber: wave.waveNumber,
        waveCode: wave.waveCode,
        angle: unitAngle || video.strategi_hook || undefined,
        order: unitIndex,
        rawTitle: unitTitle || video.title,
        batchDate: wave.createdAt,
        fallbackId: video.id,
      });
      await downloadValidatedMedia({
        url: clipcutApi.videoStreamUrl(video.proyek_key, 'final', {
          download: true,
          filename: `${stem}.mp4`,
          version: video.active_version ?? undefined,
          bust: video.rendered_at || Date.now(),
        }),
        filename: `${stem}.mp4`,
        expectedKind: 'mp4',
      });
      onNotify?.(`Video "${stem}.mp4" berhasil diunduh.`, 'success');
    } catch (err: any) {
      onNotify?.(err?.message || 'Gagal mengunduh video MP4.', 'error');
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleTriggerNewWave = (prod: WorkspaceProduct) => {
    const matchedSaved =
      (prod.legacyProductId ? savedProductById.get(prod.legacyProductId) : undefined) ||
      savedProducts.find((sp) => sp.productId === prod.id);
    const proj = snapshot.projects.find((p) => p.id === prod.projectId) || null;
    if (matchedSaved && onStartNewWaveForProduct) {
      onStartNewWaveForProduct(matchedSaved, proj);
      return;
    }
    // Synthesize a lightweight SavedProductProfile from WorkspaceProduct so +Gelombang still works
    if (onStartNewWaveForProduct) {
      onStartNewWaveForProduct(
        {
          productId: prod.legacyProductId || prod.id,
          projectId: prod.projectId,
          productTag: prod.tag,
          nextWaveNumber: prod.nextWaveNumber,
          name: prod.name,
          category: prod.category || 'Umum',
          productBrief: {
            name: prod.name,
            category: prod.category || 'Umum',
            description: prod.briefSummary || prod.name,
            features: [],
            benefits: [],
            audience: '',
            painPoints: [],
            restrictions: [],
            sources: [],
            conflicts: [],
            platform: 'TikTok',
            verifiedFacts: [],
          },
          photos: [],
          createdAt: prod.createdAt,
          updatedAt: prod.updatedAt,
        },
        proj
      );
    }
  };

  const handleOpenWaveScripts = (wave: WaveRecord) => {
    if (wave.mode === 'creator') {
      const sess = creatorHistory.find((s) => s.id === wave.sourceSessionId);
      if (sess && onOpenCreatorSession) {
        onOpenCreatorSession(sess);
        return;
      }
    } else {
      const sess = affiliateHistory.find((s) => s.id === wave.sourceSessionId);
      if (sess && onOpenAffiliateSession) {
        onOpenAffiliateSession(sess);
        return;
      }
    }
    onNotify?.('Skrip gelombang ini tersimpan di arsip. Buka melalui tab Klasik jika perlu.', 'info');
  };

  return (
    <div data-testid={`${testIdPrefix}-root`} className="space-y-3">
      {/* Header utility bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <FolderKanban className="w-4 h-4 text-[#1677FF] dark:text-sky-400 shrink-0" />
          <span className="text-xs font-extrabold text-[#0F1E45] dark:text-white">
            Struktur Hierarki: Project → Produk → Gelombang → Skrip
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid={`${testIdPrefix}-new-project-btn`}
            onClick={() => setNewProjectModalOpen(true)}
            className={`h-8 px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
          >
            <FolderPlus className="w-3.5 h-3.5 text-[#1677FF] dark:text-sky-400" />
            <span>+ Project</span>
          </button>
          {onStartNewProject && (
            <button
              type="button"
              onClick={onStartNewProject}
              className="h-8 px-3 rounded-xl bg-[#1677FF] hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Mulai Baru</span>
            </button>
          )}
        </div>
      </div>

      {/* Create Project Quick Inline Form */}
      {newProjectModalOpen && (
        <form
          onSubmit={handleCreateProject}
          className={`${GLOBAL_THEME_SURFACES.neutralSubCard} p-3 flex flex-wrap items-center gap-2`}
        >
          <input
            type="text"
            autoFocus
            value={newProjectName}
            onChange={(e) => setNewProjectName(e.target.value)}
            placeholder="Nama Project induk (contoh: Celana Formal)"
            className={`flex-1 min-w-[180px] h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
          />
          <button
            type="submit"
            disabled={!newProjectName.trim() || creatingProject}
            className="h-9 px-3.5 rounded-xl bg-[#1677FF] hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-45"
          >
            {creatingProject ? 'Menyimpan...' : 'Buat Project'}
          </button>
          <button
            type="button"
            onClick={() => {
              setNewProjectModalOpen(false);
              setNewProjectName('');
            }}
            className="h-9 px-2.5 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-200/70 dark:hover:bg-zinc-800 cursor-pointer"
          >
            Batal
          </button>
        </form>
      )}

      {/* 2-Panel Desktop / Drill-down Mobile Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        {/* LEFT PANEL: Daftar Project */}
        <aside
          className={`lg:col-span-4 ${GLOBAL_THEME_SURFACES.card} p-3 space-y-2.5 ${
            mobileLevel !== 'projects' ? 'hidden lg:block' : 'block'
          }`}
        >
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={projectSearch}
              onChange={(e) => setProjectSearch(e.target.value)}
              placeholder="Cari Project atau Produk..."
              className={`w-full h-8.5 pl-8 pr-7 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
            />
            {projectSearch && (
              <button
                type="button"
                onClick={() => setProjectSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {filteredProjects.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-zinc-400 space-y-2">
              <FolderKanban className="w-7 h-7 mx-auto opacity-40" />
              <p>Belum ada Project tersimpan.</p>
            </div>
          ) : (
            <div className="space-y-1.5 max-h-[520px] overflow-y-auto pr-0.5">
              {filteredProjects.map((proj) => {
                const isSelected = activeProject?.id === proj.id;
                const projProdCount = snapshot.products.filter((p) => p.projectId === proj.id).length;
                const projWaves = snapshot.waves.filter((w) => w.projectId === proj.id);
                const readyVids = projWaves.reduce(
                  (acc, w) => acc + (liveWaveStats.get(w.id)?.videoCount || 0),
                  0
                );
                return (
                  <div
                    key={proj.id}
                    data-testid={`${testIdPrefix}-project-${proj.id}`}
                    onClick={() => {
                      setSelectedProjectId(proj.id);
                      setSelectedProductId(null);
                      setSelectedWaveId(null);
                      setMobileLevel('products');
                    }}
                    className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-start justify-between gap-2 ${
                      isSelected
                        ? 'bg-blue-50/90 dark:bg-blue-950/45 border-blue-400 dark:border-sky-600/80 ring-1 ring-blue-500/15'
                        : 'bg-white dark:bg-zinc-900/60 border-slate-200/80 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <FolderKanban
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isSelected ? 'text-[#1677FF] dark:text-sky-400' : 'text-slate-400'
                          }`}
                        />
                        <span className="text-xs font-extrabold text-[#0F1E45] dark:text-white truncate">
                          {proj.name}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1 tabular-nums flex items-center gap-2 flex-wrap">
                        <span>{projProdCount} Produk</span>
                        <span>·</span>
                        <span>{projWaves.length} Gel.</span>
                        <span>·</span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          {readyVids} Video
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={proj.pinned ? 'Lepas pin project' : 'Pin project'}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleTogglePinProject(proj);
                      }}
                      className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                        proj.pinned
                          ? 'text-amber-500 bg-amber-50 dark:bg-amber-950/50'
                          : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <Pin className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* RIGHT PANEL: Produk -> Riwayat Gelombang -> Detail Gelombang */}
        <section
          className={`lg:col-span-8 space-y-3 min-w-0 ${
            mobileLevel === 'projects' ? 'hidden lg:block' : 'block'
          }`}
        >
          {!activeProject ? (
            <div className={`${GLOBAL_THEME_SURFACES.card} p-8 text-center text-xs text-slate-500`}>
              Pilih Project di sebelah kiri untuk melihat Produk dan riwayat Gelombang.
            </div>
          ) : activeWave && mobileLevel === 'wave' ? (
            <WaveDetailPanel
              wave={activeWave}
              project={activeProject}
              product={snapshot.products.find((p) => p.id === activeWave.productId) || null}
              stats={liveWaveStats.get(activeWave.id)}
              units={waveUnits}
              loadingUnits={loadingUnits}
              downloadingKey={downloadingKey}
              onBack={() => {
                setSelectedWaveId(null);
                setMobileLevel('products');
              }}
              onOpenScripts={() => handleOpenWaveScripts(activeWave)}
              onOpenClipcut={() => {
                if (activeWave.campaignId && onOpenClipcutCampaign) {
                  onOpenClipcutCampaign(
                    activeWave.campaignId,
                    null,
                    'results',
                    activeWave.mode === 'creator' ? 'gagaswara_creator' : 'gagaswara_affiliate'
                  );
                }
              }}
              onDownloadAllZip={() => void handleDownloadWaveZip(activeWave)}
              onDownloadUnitMp4={(idx, title, angle, proyekKey) =>
                void handleDownloadSingleUnitMp4(activeWave, idx, title, angle, proyekKey)
              }
            />
          ) : (
            <>
              {/* Breadcrumb / Mobile back */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileLevel('projects')}
                    className="lg:hidden h-7 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Project</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedProductId(null)}
                    className={`text-xs font-extrabold inline-flex items-center gap-1 truncate cursor-pointer ${
                      !selectedProductId
                        ? 'text-[#0F1E45] dark:text-white'
                        : 'text-[#1677FF] dark:text-sky-400 hover:underline'
                    }`}
                  >
                    <FolderKanban className="w-4 h-4 shrink-0" />
                    <span className="truncate">{activeProject.name}</span>
                  </button>
                  {activeProduct && (
                    <>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="text-xs font-bold text-slate-700 dark:text-zinc-200 truncate">
                        {activeProduct.name}
                      </span>
                    </>
                  )}
                </div>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 tabular-nums">
                  {projectProducts.length} Produk · {filteredWaves.length} Gelombang
                </span>
              </div>

              {/* Product Cards inside active Project */}
              <div className={`${GLOBAL_THEME_SURFACES.card} p-3 space-y-2.5`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500 dark:text-zinc-400 inline-flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5" />
                    Produk di dalam Project
                  </span>
                  {selectedProductId && (
                    <button
                      type="button"
                      onClick={() => setSelectedProductId(null)}
                      className="text-[11px] font-bold text-[#1677FF] dark:text-sky-400 hover:underline cursor-pointer"
                    >
                      Tampilkan Semua Produk
                    </button>
                  )}
                </div>
                {projectProducts.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-zinc-400 py-2">
                    Belum ada produk di Project ini. Mulai proyek baru atau pindahkan produk dari Project lain.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {projectProducts.map((prod) => {
                      const prodWaves = snapshot.waves.filter((w) => w.productId === prod.id);
                      const isProdSelected = selectedProductId === prod.id;
                      const savedMatch =
                        (prod.legacyProductId ? savedProductById.get(prod.legacyProductId) : undefined) ||
                        savedProducts.find((sp) => sp.productId === prod.id);
                      const coverPhoto = savedMatch?.photos?.[0];
                      const thumbSrc = coverPhoto?.base64Data
                        ? `data:${coverPhoto.mimeType};base64,${coverPhoto.base64Data}`
                        : null;
                      return (
                        <div
                          key={prod.id}
                          onClick={() =>
                            setSelectedProductId((prev) => (prev === prod.id ? null : prod.id))
                          }
                          className={`p-2.5 rounded-xl border transition-all cursor-pointer space-y-2 ${
                            isProdSelected
                              ? 'bg-blue-50/70 dark:bg-blue-950/35 border-blue-400 dark:border-sky-600/70'
                              : 'bg-slate-50/60 dark:bg-zinc-900/50 border-slate-200/80 dark:border-zinc-800 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {thumbSrc ? (
                              <img
                                src={thumbSrc}
                                alt={prod.name}
                                className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-zinc-700 shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-lg bg-blue-100/70 dark:bg-blue-950/60 text-blue-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                                <Package className="w-4 h-4" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-extrabold text-[#0F1E45] dark:text-white truncate">
                                {prod.name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate tabular-nums">
                                {[
                                  `${prodWaves.length} Gelombang`,
                                  prod.mediaCount > 0 ? `Bank Media: ${prod.mediaCount} klip` : null,
                                  `Berikutnya: ${formatWaveCode(prod.nextWaveNumber || prodWaves.length + 1)}`,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            </div>
                          </div>

                          <div
                            className="flex items-center justify-between gap-1.5 flex-wrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {onStartNewWaveForProduct && activeProject.mode !== 'creator' && (
                              <button
                                type="button"
                                data-testid={`${testIdPrefix}-new-wave-${prod.id}`}
                                onClick={() => handleTriggerNewWave(prod)}
                                className="h-7 px-2.5 rounded-lg bg-[#1677FF] hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <Sparkles className="w-3 h-3" />
                                <span>+ Gelombang Baru</span>
                              </button>
                            )}

                            {snapshot.projects.length > 1 && (
                              <select
                                aria-label={`Pindahkan produk ${prod.name} ke Project lain`}
                                value={prod.projectId}
                                disabled={movingProductId === prod.id}
                                onChange={(e) => void handleMoveProduct(prod.id, e.target.value)}
                                className={`h-7 px-2 rounded-lg text-[10px] font-semibold max-w-[140px] cursor-pointer ${GLOBAL_THEME_SURFACES.neutralInput}`}
                              >
                                {snapshot.projects.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    → {p.name}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Wave History Table/List */}
              <div className={`${GLOBAL_THEME_SURFACES.card} p-3 space-y-2.5`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500 dark:text-zinc-400 inline-flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5" />
                    Riwayat Gelombang (Terbaru di Atas)
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <div className="relative">
                      <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={waveSearch}
                        onChange={(e) => setWaveSearch(e.target.value)}
                        placeholder="Cari G02 / angle..."
                        className={`w-36 sm:w-44 h-7.5 pl-7 pr-2 rounded-lg text-[11px] ${GLOBAL_THEME_SURFACES.neutralInput}`}
                      />
                    </div>
                    <select
                      aria-label="Filter status gelombang"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value as any)}
                      className={`h-7.5 px-2 rounded-lg text-[11px] font-semibold cursor-pointer ${GLOBAL_THEME_SURFACES.neutralInput}`}
                    >
                      <option value="all">Semua Status</option>
                      <option value="complete">Lengkap (S=VO=V)</option>
                      <option value="in_progress">Sedang Berjalan</option>
                      <option value="draft">Draf</option>
                    </select>
                  </div>
                </div>

                {filteredWaves.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500 dark:text-zinc-400">
                    Belum ada gelombang yang cocok dengan filter ini.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                    {filteredWaves.map((wave) => {
                      const st = liveWaveStats.get(wave.id);
                      const badge = PARITY_BADGE_META[st?.parityStatus || 'draft'];
                      const prod = snapshot.products.find((p) => p.id === wave.productId);
                      const isExpanded = selectedWaveId === wave.id && mobileLevel !== 'wave';
                      return (
                        <div key={wave.id} className="py-2.5 first:pt-1 last:pb-1 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedWaveId((prev) => (prev === wave.id ? null : wave.id));
                                if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                                  setMobileLevel('wave');
                                }
                              }}
                              className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
                            >
                              <span className="px-2 py-0.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-sky-800/60 text-blue-700 dark:text-sky-300 text-xs font-extrabold tabular-nums shrink-0">
                                {wave.waveCode}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold text-[#0F1E45] dark:text-white truncate group-hover:text-[#1677FF] dark:group-hover:text-sky-400">
                                  {prod?.name || wave.title || 'Produk'}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-zinc-400 flex items-center gap-1.5 flex-wrap">
                                  <span>{fmtDateShort(wave.createdAt)}</span>
                                  {wave.selectedAngles?.length > 0 && (
                                    <>
                                      <span>·</span>
                                      <span className="truncate max-w-[200px]">
                                        {wave.selectedAngles.slice(0, 2).join(', ')}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </button>

                            <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                              <span
                                title="Paritas: Skrip / VO / Video"
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold tabular-nums ${badge.className}`}
                              >
                                {st?.scriptCount ?? wave.counts?.scripts ?? 0}S · {st?.voCount ?? wave.counts?.voReady ?? 0}VO · {st?.videoCount ?? wave.counts?.videoRendered ?? 0}V
                              </span>
                              {wave.sourceSessionId && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenWaveScripts(wave)}
                                  className={`h-7 px-2 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                                >
                                  <FileText className="w-3 h-3" />
                                  <span>Skrip</span>
                                </button>
                              )}
                              {wave.campaignId && onOpenClipcutCampaign && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenClipcutCampaign(
                                      wave.campaignId!,
                                      null,
                                      'results',
                                      wave.mode === 'creator'
                                        ? 'gagaswara_creator'
                                        : 'gagaswara_affiliate'
                                    )
                                  }
                                  className="h-7 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Film className="w-3 h-3" />
                                  <span>Video</span>
                                </button>
                              )}
                              {st && st.videoCount > 0 && wave.campaignId && (
                                <button
                                  type="button"
                                  disabled={downloadingKey === `zip:${wave.id}`}
                                  onClick={() => void handleDownloadWaveZip(wave)}
                                  title="Unduh semua video gelombang ini (ZIP)"
                                  className={`h-7 px-2 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                                >
                                  {downloadingKey === `zip:${wave.id}` ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Download className="w-3 h-3" />
                                  )}
                                  <span>ZIP</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Inline Expanded Wave Detail Matrix on Desktop */}
                          {isExpanded && (
                            <div className="pt-1 hidden lg:block">
                              <WaveDetailPanel
                                wave={wave}
                                project={activeProject}
                                product={prod || null}
                                stats={st}
                                units={waveUnits}
                                loadingUnits={loadingUnits}
                                downloadingKey={downloadingKey}
                                compact
                                onBack={() => setSelectedWaveId(null)}
                                onOpenScripts={() => handleOpenWaveScripts(wave)}
                                onOpenClipcut={() => {
                                  if (wave.campaignId && onOpenClipcutCampaign) {
                                    onOpenClipcutCampaign(
                                      wave.campaignId,
                                      null,
                                      'results',
                                      wave.mode === 'creator'
                                        ? 'gagaswara_creator'
                                        : 'gagaswara_affiliate'
                                    );
                                  }
                                }}
                                onDownloadAllZip={() => void handleDownloadWaveZip(wave)}
                                onDownloadUnitMp4={(idx, title, angle, proyekKey) =>
                                  void handleDownloadSingleUnitMp4(wave, idx, title, angle, proyekKey)
                                }
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};

interface WaveDetailPanelProps {
  wave: WaveRecord;
  project: WorkspaceProject;
  product: WorkspaceProduct | null;
  stats?: {
    scriptCount: number;
    voCount: number;
    videoCount: number;
    failedCount: number;
    parityStatus: WaveParityStatus;
    clipcutProject: ProjectWithVideosItem | null;
  };
  units: ScriptUnitRecord[];
  loadingUnits: boolean;
  downloadingKey: string | null;
  compact?: boolean;
  onBack: () => void;
  onOpenScripts: () => void;
  onOpenClipcut: () => void;
  onDownloadAllZip: () => void;
  onDownloadUnitMp4: (idx: number, title: string, angle?: string, proyekKey?: string) => void;
}

const WaveDetailPanel: React.FC<WaveDetailPanelProps> = ({
  wave,
  project,
  product,
  stats,
  units,
  loadingUnits,
  downloadingKey,
  compact = false,
  onBack,
  onOpenScripts,
  onOpenClipcut,
  onDownloadAllZip,
  onDownloadUnitMp4,
}) => {
  const campVideos = stats?.clipcutProject?.videos || [];
  const rows = useMemo(() => {
    if (units.length > 0) {
      return units.map((u) => {
        const matchedVideo =
          campVideos.find((v) => v.order === u.order) || campVideos[u.order - 1] || null;
        return {
          key: u.id,
          index: u.order,
          code: u.scriptCode || formatHierarchyScriptCode(u.order),
          title: u.title,
          angle: u.angleTag || u.angle,
          hasVo:
            u.voStatus === 'cached' || u.voStatus === 'synced' || Boolean(matchedVideo?.has_vo),
          hasVideo: u.videoStatus === 'ready' || Boolean(matchedVideo?.has_output),
          videoFailed: u.videoStatus === 'failed' || matchedVideo?.status === 'perlu_perhatian',
          similarityWarning: Boolean(u.similarityWarning),
          similarityScore: u.similarityWarning?.score,
          proyekKey: matchedVideo?.proyek_key,
          videoId: matchedVideo?.id,
        };
      });
    }
    return campVideos.map((v, i) => {
      const idx = v.order || i + 1;
      return {
        key: v.id,
        index: idx,
        code: formatHierarchyScriptCode(idx),
        title: v.title,
        angle: v.strategi_hook || 'Umum',
        hasVo: Boolean(v.has_vo),
        hasVideo: Boolean(v.has_output),
        videoFailed: v.status === 'perlu_perhatian',
        similarityWarning: false,
        similarityScore: undefined,
        proyekKey: v.proyek_key,
        videoId: v.id,
      };
    });
  }, [units, campVideos]);

  return (
    <div
      className={`${
        compact
          ? 'rounded-xl border border-slate-200/80 dark:border-zinc-700/80 bg-slate-50/75 dark:bg-zinc-900/60 p-2.5'
          : `${GLOBAL_THEME_SURFACES.card} p-3`
      } space-y-2.5`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {!compact && (
            <button
              type="button"
              onClick={onBack}
              className="h-7 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali</span>
            </button>
          )}
          <span className="text-xs font-extrabold text-[#0F1E45] dark:text-white truncate">
            {project.name} / {product?.name || wave.title} / {wave.waveCode}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {wave.sourceSessionId && (
            <button
              type="button"
              onClick={onOpenScripts}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
            >
              <FileText className="w-3 h-3" />
              <span>Buka Skrip</span>
            </button>
          )}
          {wave.campaignId && (
            <button
              type="button"
              onClick={onOpenClipcut}
              className="h-7 px-2.5 rounded-lg bg-[#1677FF] hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Film className="w-3 h-3" />
              <span>Buka Video</span>
            </button>
          )}
          {(stats?.videoCount || 0) > 0 && wave.campaignId && (
            <button
              type="button"
              disabled={downloadingKey === `zip:${wave.id}`}
              onClick={onDownloadAllZip}
              className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3 h-3" />
              <span>Semua ZIP</span>
            </button>
          )}
        </div>
      </div>

      {loadingUnits ? (
        <div className="py-4 flex items-center justify-center text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
          Memuat status skrip...
        </div>
      ) : rows.length === 0 ? (
        <div className="py-4 text-center text-xs text-slate-500">
          Belum ada rincian skrip tersimpan untuk gelombang ini.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-zinc-700 text-slate-500 dark:text-zinc-400">
                <th className="py-1.5 pr-2 font-bold">Kode</th>
                <th className="py-1.5 pr-2 font-bold">Judul &amp; Angle</th>
                <th className="py-1.5 px-2 font-bold text-center">Skrip</th>
                <th className="py-1.5 px-2 font-bold text-center">VO</th>
                <th className="py-1.5 px-2 font-bold text-center">Video</th>
                <th className="py-1.5 pl-2 font-bold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
              {rows.map((row) => (
                <tr key={row.key} className="hover:bg-white/60 dark:hover:bg-zinc-800/40">
                  <td className="py-1.5 pr-2 font-extrabold text-[#1677FF] dark:text-sky-400 tabular-nums whitespace-nowrap">
                    {row.code}
                  </td>
                  <td className="py-1.5 pr-2 min-w-[140px]">
                    <div className="font-bold text-[#0F1E45] dark:text-white truncate max-w-[260px]">
                      {row.title}
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-zinc-400">
                      <span>{row.angle}</span>
                      {row.similarityWarning && (
                        <span
                          title={`Kemiripan hook dengan gelombang lalu: ${Math.round(
                            (row.similarityScore || 0) * 100
                          )}%`}
                          className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-bold"
                        >
                          <AlertTriangle className="w-3 h-3" />
                          <span>Mirip</span>
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-1.5 px-2 text-center">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 mx-auto" />
                  </td>
                  <td className="py-1.5 px-2 text-center">
                    {row.hasVo ? (
                      <Mic className="w-3.5 h-3.5 text-indigo-500 mx-auto" />
                    ) : (
                      <span className="text-slate-300 dark:text-zinc-600">—</span>
                    )}
                  </td>
                  <td className="py-1.5 px-2 text-center">
                    {row.hasVideo ? (
                      <Film className="w-3.5 h-3.5 text-emerald-500 mx-auto" />
                    ) : row.videoFailed ? (
                      <span className="text-rose-500 font-bold">!</span>
                    ) : (
                      <span className="text-slate-300 dark:text-zinc-600">—</span>
                    )}
                  </td>
                  <td className="py-1.5 pl-2 text-right whitespace-nowrap">
                    {row.hasVideo && (
                      <button
                        type="button"
                        disabled={Boolean(row.videoId && downloadingKey === `mp4:${row.videoId}`)}
                        onClick={() =>
                          onDownloadUnitMp4(row.index, row.title, row.angle, row.proyekKey)
                        }
                        className="h-6 px-2 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Download className="w-2.5 h-2.5" />
                        <span>MP4</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
