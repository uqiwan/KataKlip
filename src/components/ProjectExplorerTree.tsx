/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  FileText,
  Film,
  Folder,
  FolderOpen,
  Layers,
  Loader2,
  Mic,
  MoreHorizontal,
  Package,
  Pin,
  PinOff,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ScriptUnitRecord,
  WaveParityStatus,
  WorkspaceProject,
} from '../../shared/projectHierarchy';
import type { HistorySession, SavedProductProfile } from '../types';
import type { CreatorHistorySession } from '../types/creator';
import type {
  ClipcutSourceOrigin,
  ProjectWithVideosItem,
  QueueJob,
  VideoUnitSummary,
} from '../types/clipcut';
import { clipcutApi } from '../services/clipcutApi';
import { GLOBAL_THEME_SURFACES } from '../utils/globalDesignTokens';

export interface TreeBatchRecord {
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

export interface TreeBatchNode {
  nodeId: string;
  record: TreeBatchRecord;
  waveId: string | null;
  waveCode: string;
  waveNumber: number;
  selectedAngles: string[];
  parityStatus: WaveParityStatus;
  voCount: number;
}

export interface TreeProductNode {
  nodeId: string;
  productId: string | null;
  isWorkspaceProduct: boolean;
  mode: 'affiliate' | 'creator';
  title: string;
  category: string;
  savedProduct: SavedProductProfile | null;
  projectId: string | null;
  mediaCount: number;
  nextWaveNumber: number;
  batches: TreeBatchNode[];
  updatedAtMs: number;
  totalWaves: number;
  totalVideos: number;
  readyCount: number;
  activeRenderCount: number;
  isPinned: boolean;
}

export interface TreeProjectNode {
  nodeId: string;
  projectId: string | null;
  workspaceProject: WorkspaceProject | null;
  mode: 'affiliate' | 'creator' | 'mixed';
  title: string;
  isPinned: boolean;
  updatedAtMs: number;
  products: TreeProductNode[];
  totalProducts: number;
  totalWaves: number;
  totalVideos: number;
  readyCount: number;
  activeRenderCount: number;
}

export interface ProjectExplorerTreeProps {
  tree: TreeProjectNode[];
  allWorkspaceProjects: WorkspaceProject[];
  expandedNodes: Set<string>;
  onToggleNode: (nodeId: string, waveId?: string | null) => void;
  scriptUnitsByWave: Record<string, ScriptUnitRecord[]>;
  loadingWaveIds: Set<string>;
  searchActive: boolean;
  isSelectMode: boolean;
  selectedRecordKeys: Set<string>;
  onToggleSelectRecord: (recKey: string) => void;
  activeJobsByProyek: Map<string, QueueJob>;
  brokenThumbs: Record<string, true>;
  onThumbError: (proyekKey: string) => void;
  renamingKey: string | null;
  renameDraft: string;
  savingRename: boolean;
  onRenameDraftChange: (val: string) => void;
  onCommitRename: (rec: TreeBatchRecord) => void;
  onCancelRename: () => void;
  openMenuKey: string | null;
  onOpenRowMenu: (rec: TreeBatchRecord, triggerEl: HTMLButtonElement) => void;
  onTogglePinProject: (proj: WorkspaceProject) => void;
  onMoveProduct: (productId: string, targetProjectId: string) => void;
  movingProductId: string | null;
  onStartNewBatchFromProduct?: (
    product: SavedProductProfile,
    project?: WorkspaceProject | null
  ) => void;
  onDeleteSavedProduct?: (productId: string) => void;
  onOpenScripts: (rec: TreeBatchRecord) => void;
  onOpenDetailDrawer: (productTitle: string, rec: TreeBatchRecord) => void;
  onOpenClipcutVideo?: (
    campaignId: string,
    videoId: string | null,
    step: 'results' | 'editor',
    sourceOrigin?: string | null
  ) => void;
  onDownloadZip: (rec: TreeBatchRecord) => void;
  downloadingZipId: string | null;
  onDownloadVideo: (campaignId: string, campaignTitle: string, video: VideoUnitSummary) => void;
  downloadingVideoKey: string | null;
  onQuickPlayVideo: (payload: {
    campaignId: string;
    campaignTitle: string;
    sourceOrigin: ClipcutSourceOrigin;
    video: VideoUnitSummary;
  }) => void;
  onRequestDeleteVideo: (payload: {
    campaignId: string;
    campaignTitle: string;
    video: VideoUnitSummary;
  }) => void;
  testIdPrefix: string;
}

const PARITY_DOT_CLASS: Record<WaveParityStatus, string> = {
  complete: 'text-emerald-600 dark:text-emerald-400',
  rendering: 'text-amber-600 dark:text-amber-400',
  video_partial: 'text-sky-600 dark:text-sky-400',
  vo_ready: 'text-indigo-600 dark:text-indigo-400',
  vo_partial: 'text-amber-600 dark:text-amber-400',
  failed: 'text-rose-600 dark:text-rose-400',
  draft: 'text-slate-500 dark:text-zinc-400',
};

function formatRelativeCompact(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const diff = Date.now() - ms;
  if (diff < 60_000) return 'Baru saja';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} mnt`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} jam`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} hr`;
  return new Date(ms).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
  });
}

function buildFallbackProductProfile(prod: TreeProductNode): SavedProductProfile | null {
  if (prod.savedProduct) return prod.savedProduct;
  if (prod.mode === 'creator') return null;
  const firstBatch = prod.batches[0]?.record;
  const sess = firstBatch?.affiliateSession;
  const camp = firstBatch?.campaignItem?.campaign;
  const fallbackId =
    prod.productId ||
    camp?.product_id ||
    sess?.productId ||
    `legacy_${prod.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40)}`;
  return {
    productId: fallbackId,
    projectId: prod.projectId || undefined,
    name: prod.title || 'Produk',
    category: prod.category || '',
    productBrief: sess?.productBrief || {
      name: prod.title || 'Produk',
      category: prod.category || '',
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
      platform: (camp?.platform_target || 'tiktok') as any,
    },
    createdAt: prod.updatedAtMs || Date.now(),
    updatedAt: prod.updatedAtMs || Date.now(),
  };
}

export const ProjectExplorerTree: React.FC<ProjectExplorerTreeProps> = ({
  tree,
  allWorkspaceProjects,
  expandedNodes,
  onToggleNode,
  scriptUnitsByWave,
  loadingWaveIds,
  searchActive,
  isSelectMode,
  selectedRecordKeys,
  onToggleSelectRecord,
  activeJobsByProyek,
  brokenThumbs,
  onThumbError,
  renamingKey,
  renameDraft,
  savingRename,
  onRenameDraftChange,
  onCommitRename,
  onCancelRename,
  openMenuKey,
  onOpenRowMenu,
  onTogglePinProject,
  onMoveProduct,
  movingProductId,
  onStartNewBatchFromProduct,
  onDeleteSavedProduct,
  onOpenScripts,
  onOpenDetailDrawer,
  onOpenClipcutVideo,
  onDownloadZip,
  downloadingZipId,
  onDownloadVideo,
  downloadingVideoKey,
  onQuickPlayVideo,
  onRequestDeleteVideo,
  testIdPrefix,
}) => {
  const isNodeOpen = (nodeId: string) => searchActive || expandedNodes.has(nodeId);

  return (
    <div
      role="tree"
      aria-label="Struktur pohon proyek"
      data-testid={`${testIdPrefix}-explorer-tree`}
      className="rounded-2xl border border-slate-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/65 divide-y divide-slate-100 dark:divide-zinc-800/80 overflow-hidden shadow-2xs"
    >
      {tree.map((proj) => {
        const projOpen = isNodeOpen(proj.nodeId);
        const FolderIcon = projOpen ? FolderOpen : Folder;
        const projIconColor =
          proj.mode === 'creator'
            ? 'text-violet-600 dark:text-violet-400'
            : proj.mode === 'mixed'
              ? 'text-indigo-600 dark:text-indigo-400'
              : 'text-[#1677FF] dark:text-sky-400';

        return (
          <div
            key={proj.nodeId}
            role="treeitem"
            aria-expanded={projOpen}
            aria-level={1}
            data-testid={`${testIdPrefix}-tree-project-${proj.projectId || proj.nodeId}`}
            className="select-none"
          >
            {/* LEVEL 1: PROJECT (Induk) */}
            <div
              onClick={() => onToggleNode(proj.nodeId)}
              className="group flex items-center justify-between gap-2 px-2.5 sm:px-3.5 py-2.5 cursor-pointer hover:bg-slate-50/90 dark:hover:bg-zinc-800/50 transition-colors"
            >
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  aria-label={projOpen ? `Tutup project ${proj.title}` : `Buka project ${proj.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleNode(proj.nodeId);
                  }}
                  className="w-6 h-6 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-200/60 dark:hover:bg-zinc-700/60 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                >
                  {projOpen ? (
                    <ChevronDown className="w-4 h-4" />
                  ) : (
                    <ChevronRight className="w-4 h-4" />
                  )}
                </button>
                <FolderIcon className={`w-4.5 h-4.5 shrink-0 ${projIconColor}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[13px] font-extrabold text-[#0F1E45] dark:text-white truncate">
                      {proj.title}
                    </span>
                    {proj.isPinned && (
                      <Pin className="w-3 h-3 text-amber-500 shrink-0" />
                    )}
                    {proj.activeRenderCount > 0 && (
                      <Loader2 className="w-3 h-3 animate-spin text-amber-500 shrink-0" />
                    )}
                  </div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 tabular-nums truncate">
                    {proj.totalProducts} Produk · {proj.totalWaves} Batch
                    {proj.totalVideos > 0 ? (
                      <>
                        {' · '}
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          {proj.readyCount}/{proj.totalVideos} Video
                        </span>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>

              <div
                className="flex items-center gap-1 shrink-0"
                onClick={(e) => e.stopPropagation()}
              >
                {proj.workspaceProject && (
                  <button
                    type="button"
                    aria-label={proj.isPinned ? 'Lepas pin project' : 'Pin project'}
                    title={proj.isPinned ? 'Lepas sematan' : 'Sematkan project'}
                    onClick={() => onTogglePinProject(proj.workspaceProject!)}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                      proj.isPinned
                        ? 'text-amber-500 bg-amber-50 dark:bg-amber-950/50'
                        : 'text-slate-400 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 hover:text-slate-700 hover:bg-slate-200/70 dark:hover:bg-zinc-700/70'
                    }`}
                  >
                    {proj.isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                  </button>
                )}
              </div>
            </div>

            {/* LEVEL 2: PRODUCTS inside Project */}
            {projOpen && (
              <div
                role="group"
                className="ml-4 sm:ml-5 pl-2.5 sm:pl-3.5 border-l border-slate-200/90 dark:border-zinc-700/80 pb-1.5"
              >
                {proj.products.length === 0 ? (
                  <div className="py-2 pl-2 text-[11px] text-slate-400 dark:text-zinc-500 italic">
                    Belum ada produk di project ini.
                  </div>
                ) : (
                  proj.products.map((prod) => {
                    const prodOpen = isNodeOpen(prod.nodeId);
                    const coverPhoto = prod.savedProduct?.photos?.[0];
                    const thumbSrc = coverPhoto?.base64Data
                      ? `data:${coverPhoto.mimeType};base64,${coverPhoto.base64Data}`
                      : null;
                    const batchTargetProduct = buildFallbackProductProfile(prod);
                    const canMove =
                      prod.isWorkspaceProduct &&
                      prod.productId &&
                      allWorkspaceProjects.length > 1;
                    const isCreatorProd = prod.mode === 'creator';

                    return (
                      <div
                        key={prod.nodeId}
                        role="treeitem"
                        aria-expanded={prodOpen}
                        aria-level={2}
                        data-testid={`${testIdPrefix}-tree-product-${prod.productId || prod.nodeId}`}
                      >
                        {/* Product Row */}
                        <div
                          onClick={() => onToggleNode(prod.nodeId)}
                          className="group flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-2 py-1.5 rounded-lg cursor-pointer hover:bg-slate-50 dark:hover:bg-zinc-800/45 transition-colors"
                        >
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <button
                              type="button"
                              aria-label={prodOpen ? `Tutup ${prod.title}` : `Buka ${prod.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleNode(prod.nodeId);
                              }}
                              className="w-5 h-5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-200/60 dark:hover:bg-zinc-700/60 flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              {prodOpen ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                            </button>

                            {thumbSrc ? (
                              <img
                                src={thumbSrc}
                                alt={prod.title}
                                loading="lazy"
                                className="w-6 h-6 rounded-md object-cover border border-slate-200 dark:border-zinc-700 shrink-0"
                              />
                            ) : (
                              <div
                                className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 ${
                                  isCreatorProd
                                    ? 'bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400'
                                    : 'bg-blue-50 dark:bg-sky-950/60 text-[#1677FF] dark:text-sky-400'
                                }`}
                              >
                                <Package className="w-3.5 h-3.5" />
                              </div>
                            )}

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[12.5px] font-bold text-[#0F1E45] dark:text-zinc-100 truncate">
                                  {prod.title}
                                </span>
                                {isCreatorProd && (
                                  <span className="text-[9.5px] font-bold text-violet-600 dark:text-violet-400 shrink-0">
                                    Topik
                                  </span>
                                )}
                              </div>
                              <div className="text-[10.5px] text-slate-500 dark:text-zinc-400 tabular-nums truncate">
                                {prod.totalWaves} Batch
                                {prod.totalVideos > 0
                                  ? ` · ${prod.readyCount}/${prod.totalVideos} Video`
                                  : ''}
                                {prod.mediaCount > 0 ? ` · ${prod.mediaCount} klip` : ''}
                              </div>
                            </div>
                          </div>

                          <div
                            className="flex items-center gap-1 pl-7 sm:pl-0 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {batchTargetProduct && onStartNewBatchFromProduct && !isCreatorProd && (
                              <button
                                type="button"
                                data-testid={`${testIdPrefix}-new-batch-${batchTargetProduct.productId}`}
                                onClick={() =>
                                  onStartNewBatchFromProduct(
                                    batchTargetProduct,
                                    proj.workspaceProject
                                  )
                                }
                                title="Buat batch / gelombang skrip baru untuk produk ini"
                                className="h-6.5 px-2 rounded-lg bg-blue-50 hover:bg-[#1677FF] dark:bg-sky-950/50 dark:hover:bg-[#1677FF] text-[#1677FF] dark:text-sky-300 hover:text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                              >
                                <Plus className="w-3 h-3" />
                                <span>Batch</span>
                              </button>
                            )}

                            {canMove && (
                              <select
                                aria-label={`Pindahkan ${prod.title} ke project lain`}
                                value={prod.projectId || ''}
                                disabled={movingProductId === prod.productId}
                                onChange={(e) => onMoveProduct(prod.productId!, e.target.value)}
                                className={`h-6.5 px-1.5 rounded-lg text-[10px] font-semibold max-w-[110px] cursor-pointer ${GLOBAL_THEME_SURFACES.neutralInput}`}
                              >
                                {allWorkspaceProjects.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    → {p.name}
                                  </option>
                                ))}
                              </select>
                            )}

                            {prod.savedProduct && onDeleteSavedProduct && prod.batches.length === 0 && (
                              <button
                                type="button"
                                aria-label={`Hapus produk ${prod.title}`}
                                onClick={() => onDeleteSavedProduct(prod.savedProduct!.productId)}
                                className="w-6.5 h-6.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* LEVEL 3: WAVES / BATCHES inside Product */}
                        {prodOpen && (
                          <div
                            role="group"
                            className="ml-3.5 sm:ml-4 pl-2.5 sm:pl-3 border-l border-slate-200/90 dark:border-zinc-700/80 space-y-0.5 py-0.5"
                          >
                            {prod.batches.length === 0 ? (
                              <div className="py-1.5 pl-2 text-[11px] text-slate-400 dark:text-zinc-500 italic">
                                Belum ada batch / skrip.
                              </div>
                            ) : (
                              prod.batches.map((batch) => {
                                const rec = batch.record;
                                const camp = rec.campaignItem?.campaign || null;
                                const batchOpen = isNodeOpen(batch.nodeId);
                                const isSelected = selectedRecordKeys.has(rec.key);
                                const isRenaming = renamingKey === rec.key;
                                const menuOpen = openMenuKey === rec.key;
                                const units = batch.waveId
                                  ? scriptUnitsByWave[batch.waveId] || []
                                  : [];
                                const isLoadingUnits = Boolean(
                                  batch.waveId && loadingWaveIds.has(batch.waveId)
                                );
                                const campVideos = rec.campaignItem?.videos || [];
                                const sessionScripts =
                                  rec.affiliateSession?.scripts ||
                                  (rec.creatorSession?.project?.scriptVersions?.length
                                    ? rec.creatorSession.project.scriptVersions.map((v, i) => ({
                                        id: v.id || `${rec.creatorSession!.id}_v${i + 1}`,
                                        title: v.title || `Versi ${i + 1}`,
                                        angle: rec.creatorSession?.project?.brief?.topicAndCore?.angle,
                                      }))
                                    : rec.creatorSession
                                      ? [
                                          {
                                            id: rec.creatorSession.id,
                                            title: rec.creatorSession.title,
                                            angle: rec.creatorSession.category,
                                          },
                                        ]
                                      : []);

                                const childCount = Math.max(
                                  units.length,
                                  campVideos.length,
                                  sessionScripts.length
                                );
                                const relDate = formatRelativeCompact(rec.updatedAtMs);
                                const parityText =
                                  rec.totalVideos > 0 || batch.voCount > 0
                                    ? `${Math.max(rec.scriptCount, childCount)}S · ${batch.voCount}VO · ${rec.readyCount}V`
                                    : `${Math.max(rec.scriptCount, childCount)} Skrip · Draf`;
                                const parityClass =
                                  rec.activeRenderCount > 0
                                    ? PARITY_DOT_CLASS.rendering
                                    : PARITY_DOT_CLASS[batch.parityStatus];

                                return (
                                  <div
                                    key={batch.nodeId}
                                    role="treeitem"
                                    aria-expanded={batchOpen}
                                    aria-level={3}
                                    data-testid={`${testIdPrefix}-card-${camp?.id || rec.affiliateSession?.id || rec.creatorSession?.id || rec.key}`}
                                  >
                                    {/* Batch / Wave Row */}
                                    <div
                                      onClick={() => {
                                        if (isSelectMode) {
                                          onToggleSelectRecord(rec.key);
                                          return;
                                        }
                                        if (!isRenaming) {
                                          onToggleNode(batch.nodeId, batch.waveId);
                                        }
                                      }}
                                      className={`group flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-2 py-1.5 rounded-lg cursor-pointer transition-colors ${
                                        isSelected
                                          ? 'bg-blue-50/90 dark:bg-sky-950/35 ring-1 ring-[#1677FF]/40'
                                          : 'hover:bg-slate-50 dark:hover:bg-zinc-800/45'
                                      }`}
                                    >
                                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                        {isSelectMode ? (
                                          <input
                                            type="checkbox"
                                            aria-label={`Pilih batch ${rec.title}`}
                                            data-testid={`${testIdPrefix}-select-${rec.key}`}
                                            checked={isSelected}
                                            onChange={() => onToggleSelectRecord(rec.key)}
                                            onClick={(e) => e.stopPropagation()}
                                            className="w-4 h-4 rounded border-slate-300 text-[#1677FF] focus:ring-[#1677FF] cursor-pointer shrink-0"
                                          />
                                        ) : (
                                          <button
                                            type="button"
                                            data-testid={`${testIdPrefix}-expand-tree-${camp?.id || rec.key}`}
                                            aria-label={
                                              batchOpen
                                                ? `Tutup daftar skrip ${rec.title}`
                                                : `Buka daftar skrip ${rec.title}`
                                            }
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              onToggleNode(batch.nodeId, batch.waveId);
                                            }}
                                            className="w-5 h-5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-200/60 dark:hover:bg-zinc-700/60 flex items-center justify-center shrink-0 cursor-pointer"
                                          >
                                            {batchOpen ? (
                                              <ChevronDown className="w-3.5 h-3.5" />
                                            ) : (
                                              <ChevronRight className="w-3.5 h-3.5" />
                                            )}
                                          </button>
                                        )}

                                        <Layers
                                          className={`w-3.5 h-3.5 shrink-0 ${
                                            rec.mode === 'creator'
                                              ? 'text-violet-500 dark:text-violet-400'
                                              : 'text-slate-500 dark:text-zinc-400'
                                          }`}
                                        />

                                        {isRenaming ? (
                                          <div
                                            className="flex items-center gap-1 flex-1 min-w-0"
                                            onClick={(e) => e.stopPropagation()}
                                          >
                                            <input
                                              type="text"
                                              autoFocus
                                              value={renameDraft}
                                              onChange={(e) => onRenameDraftChange(e.target.value)}
                                              onKeyDown={(e) => {
                                                if (e.key === 'Enter') onCommitRename(rec);
                                                if (e.key === 'Escape') onCancelRename();
                                              }}
                                              className={`flex-1 min-w-[100px] h-7 px-2 rounded-md text-xs font-bold ${GLOBAL_THEME_SURFACES.neutralInput}`}
                                            />
                                            <button
                                              type="button"
                                              disabled={savingRename}
                                              onClick={() => onCommitRename(rec)}
                                              className="h-7 px-2 rounded-md bg-emerald-600 text-white cursor-pointer disabled:opacity-50"
                                            >
                                              {savingRename ? (
                                                <Loader2 className="w-3 h-3 animate-spin" />
                                              ) : (
                                                <Check className="w-3 h-3" />
                                              )}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={onCancelRename}
                                              className="h-7 px-1.5 rounded-md bg-slate-100 dark:bg-zinc-800 text-slate-500 cursor-pointer"
                                            >
                                              <X className="w-3 h-3" />
                                            </button>
                                          </div>
                                        ) : (
                                          <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                              <span
                                                className={`text-[10px] font-extrabold tabular-nums shrink-0 ${
                                                  rec.mode === 'creator'
                                                    ? 'text-violet-600 dark:text-violet-400'
                                                    : 'text-[#1677FF] dark:text-sky-400'
                                                }`}
                                              >
                                                {batch.waveCode}
                                              </span>
                                              {rec.isPinned && (
                                                <Pin className="w-2.5 h-2.5 text-amber-500 shrink-0" />
                                              )}
                                              <span className="text-xs font-bold text-[#0F1E45] dark:text-zinc-100 truncate">
                                                {rec.title}
                                              </span>
                                            </div>
                                            <div className="text-[10.5px] text-slate-500 dark:text-zinc-400 tabular-nums truncate flex items-center gap-1.5">
                                              {rec.activeRenderCount > 0 && (
                                                <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-bold">
                                                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                                  <span>{rec.activeRenderCount} render</span>
                                                  <span>·</span>
                                                </span>
                                              )}
                                              <span className={`font-semibold ${parityClass}`}>
                                                {parityText}
                                              </span>
                                              {relDate && (
                                                <>
                                                  <span>·</span>
                                                  <span>{relDate}</span>
                                                </>
                                              )}
                                            </div>
                                          </div>
                                        )}
                                      </div>

                                      {!isRenaming && !isSelectMode && (
                                        <div
                                          className="flex items-center gap-1 pl-6 sm:pl-0 shrink-0"
                                          onClick={(e) => e.stopPropagation()}
                                        >
                                          {(rec.affiliateSession || rec.creatorSession) && (
                                            <button
                                              type="button"
                                              onClick={() => onOpenScripts(rec)}
                                              title="Buka skrip batch ini"
                                              className={`h-6.5 px-2 rounded-md text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                                            >
                                              <FileText className="w-3 h-3" />
                                              <span className="hidden sm:inline">Skrip</span>
                                            </button>
                                          )}
                                          {camp && (
                                            <button
                                              type="button"
                                              data-testid={`${testIdPrefix}-open-project-${camp.id}`}
                                              onClick={() =>
                                                onOpenDetailDrawer(prod.title, rec)
                                              }
                                              title="Lihat detail batch & video"
                                              className="h-6.5 px-2 rounded-md bg-[#1677FF] hover:bg-[#1262D6] text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                            >
                                              <Film className="w-3 h-3" />
                                              <span>Video</span>
                                            </button>
                                          )}
                                          {camp && rec.readyCount > 0 && (
                                            <button
                                              type="button"
                                              disabled={downloadingZipId === camp.id}
                                              onClick={() => onDownloadZip(rec)}
                                              title="Unduh semua video (ZIP)"
                                              className={`h-6.5 px-2 rounded-md text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                                            >
                                              {downloadingZipId === camp.id ? (
                                                <Loader2 className="w-3 h-3 animate-spin" />
                                              ) : (
                                                <Download className="w-3 h-3" />
                                              )}
                                              <span className="hidden md:inline">ZIP</span>
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            data-testid={`${testIdPrefix}-menu-btn-${camp?.id || rec.affiliateSession?.id || rec.creatorSession?.id || rec.key}`}
                                            aria-label={`Opsi batch ${rec.title}`}
                                            aria-expanded={menuOpen}
                                            aria-haspopup="menu"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              onOpenRowMenu(rec, e.currentTarget);
                                            }}
                                            className={`w-6.5 h-6.5 rounded-md border flex items-center justify-center cursor-pointer transition-colors ${
                                              menuOpen
                                                ? 'border-[#1677FF] bg-blue-50 dark:bg-sky-950/60 text-[#1677FF] dark:text-sky-400'
                                                : 'border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                                            }`}
                                          >
                                            <MoreHorizontal className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      )}
                                    </div>

                                    {/* LEVEL 4: SCRIPTS & VIDEO OUTPUTS inside Batch */}
                                    {batchOpen && !isSelectMode && (
                                      <div
                                        role="group"
                                        data-testid={`${testIdPrefix}-tree-children-${camp?.id || rec.key}`}
                                        className="ml-3.5 sm:ml-4 pl-2.5 sm:pl-3 border-l border-slate-200/90 dark:border-zinc-700/80 space-y-1 py-1"
                                      >
                                        {isLoadingUnits && childCount === 0 ? (
                                          <div className="py-1.5 pl-2 text-[11px] text-slate-400 inline-flex items-center gap-1.5">
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                            <span>Memuat skrip...</span>
                                          </div>
                                        ) : (
                                          <BatchLeafRows
                                            record={rec}
                                            units={units}
                                            campVideos={campVideos}
                                            sessionScripts={sessionScripts}
                                            activeJobsByProyek={activeJobsByProyek}
                                            brokenThumbs={brokenThumbs}
                                            onThumbError={onThumbError}
                                            onQuickPlayVideo={onQuickPlayVideo}
                                            onDownloadVideo={onDownloadVideo}
                                            downloadingVideoKey={downloadingVideoKey}
                                            onOpenClipcutVideo={onOpenClipcutVideo}
                                            onRequestDeleteVideo={onRequestDeleteVideo}
                                          />
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

interface BatchLeafRowsProps {
  record: TreeBatchRecord;
  units: ScriptUnitRecord[];
  campVideos: VideoUnitSummary[];
  sessionScripts: Array<{ id?: string; title?: string; angle?: string }>;
  activeJobsByProyek: Map<string, QueueJob>;
  brokenThumbs: Record<string, true>;
  onThumbError: (proyekKey: string) => void;
  onQuickPlayVideo: ProjectExplorerTreeProps['onQuickPlayVideo'];
  onDownloadVideo: ProjectExplorerTreeProps['onDownloadVideo'];
  downloadingVideoKey: string | null;
  onOpenClipcutVideo?: ProjectExplorerTreeProps['onOpenClipcutVideo'];
  onRequestDeleteVideo: ProjectExplorerTreeProps['onRequestDeleteVideo'];
}

const BatchLeafRows: React.FC<BatchLeafRowsProps> = ({
  record,
  units,
  campVideos,
  sessionScripts,
  activeJobsByProyek,
  brokenThumbs,
  onThumbError,
  onQuickPlayVideo,
  onDownloadVideo,
  downloadingVideoKey,
  onOpenClipcutVideo,
  onRequestDeleteVideo,
}) => {
  const camp = record.campaignItem?.campaign || null;

  const rows = useMemo(() => {
    const maxLen = Math.max(campVideos.length, units.length, sessionScripts.length);
    if (maxLen === 0) return [];
    const result: Array<{
      key: string;
      code: string;
      title: string;
      angle: string;
      hasVo: boolean;
      similarityScore?: number;
      video: VideoUnitSummary | null;
    }> = [];

    for (let i = 0; i < maxLen; i++) {
      const order = i + 1;
      const vid =
        campVideos.find((v) => (v.order || 0) === order) || campVideos[i] || null;
      const unit = units.find((u) => u.order === order) || units[i] || null;
      const sc = sessionScripts[i] || null;

      const code =
        unit?.scriptCode || `S${String(vid?.order || order).padStart(2, '0')}`;
      const title =
        vid?.title || unit?.title || sc?.title || `Skrip #${order}`;
      const angle =
        unit?.angleTag || unit?.angle || vid?.strategi_hook || sc?.angle || '';
      const hasVo = Boolean(
        vid?.has_vo || unit?.voStatus === 'cached' || unit?.voStatus === 'synced'
      );

      result.push({
        key: vid?.id || unit?.id || sc?.id || `${record.key}_leaf_${order}`,
        code,
        title,
        angle,
        hasVo,
        similarityScore: unit?.similarityWarning?.score,
        video: vid,
      });
    }
    return result;
  }, [campVideos, units, sessionScripts, record.key]);

  if (rows.length === 0) {
    return (
      <div className="py-1.5 pl-2 text-[11px] text-slate-400 dark:text-zinc-500 italic">
        Belum ada skrip atau video pada batch ini.
      </div>
    );
  }

  return (
    <>
      {rows.map((row) => {
        const vid = row.video;
        const isReady = Boolean(vid?.has_output);
        const isRendering = Boolean(vid && activeJobsByProyek.has(vid.proyek_key));
        const isFailed = Boolean(vid && vid.status === 'perlu_perhatian');
        const thumbBroken = Boolean(vid && brokenThumbs[vid.proyek_key]);
        const verNum =
          vid?.active_version ||
          (vid?.output_versions?.length ? vid.output_versions.length : null);

        return (
          <div
            key={row.key}
            role="treeitem"
            aria-level={4}
            className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-slate-50/70 dark:bg-zinc-950/35 hover:bg-slate-100/80 dark:hover:bg-zinc-800/45 transition-colors"
          >
            {/* Left: Script Info + Mini Video Preview */}
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {vid && camp && isReady ? (
                <button
                  type="button"
                  title="Putar video"
                  onClick={() =>
                    onQuickPlayVideo({
                      campaignId: camp.id,
                      campaignTitle: record.title,
                      sourceOrigin: record.sourceOrigin,
                      video: vid,
                    })
                  }
                  className="relative w-6 h-9 rounded overflow-hidden bg-slate-900 border border-slate-200 dark:border-zinc-700 shrink-0 cursor-pointer"
                >
                  {!thumbBroken ? (
                    <img
                      src={clipcutApi.videoCoverThumbUrl(
                        vid.proyek_key,
                        `${vid.active_version || ''}_${vid.rendered_at || vid.updated_at}`
                      )}
                      alt={row.title}
                      loading="lazy"
                      onError={() => onThumbError(vid.proyek_key)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Film className="w-3 h-3 text-slate-400" />
                    </div>
                  )}
                </button>
              ) : isRendering ? (
                <Loader2 className="w-3.5 h-3.5 text-amber-500 animate-spin shrink-0" />
              ) : isFailed ? (
                <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
              ) : isReady ? (
                <Film className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              ) : (
                <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[10px] font-extrabold text-slate-500 dark:text-zinc-400 tabular-nums shrink-0">
                    {row.code}
                  </span>
                  <span className="text-[11.5px] font-semibold text-[#0F1E45] dark:text-zinc-100 truncate">
                    {row.title}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap text-[10px] text-slate-500 dark:text-zinc-400">
                  {row.angle && <span className="truncate max-w-[140px]">{row.angle}</span>}
                  {row.hasVo && (
                    <span className="inline-flex items-center gap-0.5 text-indigo-600 dark:text-indigo-400 font-semibold">
                      <Mic className="w-2.5 h-2.5" />
                      VO
                    </span>
                  )}
                  {isReady ? (
                    <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                      <CheckCircle2 className="w-2.5 h-2.5" />
                      Video{verNum ? ` V${verNum}` : ''}
                      {vid?.vo_durasi ? ` · ${Math.round(vid.vo_durasi)}d` : ''}
                    </span>
                  ) : isRendering ? (
                    <span className="text-amber-600 dark:text-amber-400 font-semibold">
                      Merender...
                    </span>
                  ) : isFailed ? (
                    <span className="text-rose-600 dark:text-rose-400 font-semibold">
                      Perlu Cek
                    </span>
                  ) : vid ? (
                    <span>Belum dirender</span>
                  ) : (
                    <span>Draf Skrip</span>
                  )}
                  {row.similarityScore !== undefined && (
                    <span
                      title={`Kemiripan hook dengan gelombang sebelumnya: ${Math.round(
                        row.similarityScore * 100
                      )}%`}
                      className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-bold"
                    >
                      <AlertTriangle className="w-2.5 h-2.5" />
                      Mirip {Math.round(row.similarityScore * 100)}%
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Right: Direct Leaf Actions */}
            {vid && camp && (
              <div className="flex items-center gap-1 pl-5 sm:pl-0 shrink-0">
                {isReady && (
                  <>
                    <button
                      type="button"
                      title="Putar video"
                      onClick={() =>
                        onQuickPlayVideo({
                          campaignId: camp.id,
                          campaignTitle: record.title,
                          sourceOrigin: record.sourceOrigin,
                          video: vid,
                        })
                      }
                      className="w-6.5 h-6.5 rounded-md bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center justify-center cursor-pointer"
                    >
                      <Play className="w-3 h-3 fill-current" />
                    </button>
                    <button
                      type="button"
                      title="Unduh MP4"
                      disabled={downloadingVideoKey === vid.proyek_key}
                      onClick={() => onDownloadVideo(camp.id, record.title, vid)}
                      className="w-6.5 h-6.5 rounded-md bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 flex items-center justify-center cursor-pointer disabled:opacity-45"
                    >
                      {downloadingVideoKey === vid.proyek_key ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Download className="w-3 h-3" />
                      )}
                    </button>
                  </>
                )}
                {onOpenClipcutVideo && (
                  <button
                    type="button"
                    title="Edit di Studio Video"
                    onClick={() =>
                      onOpenClipcutVideo(camp.id, vid.id, 'editor', record.sourceOrigin)
                    }
                    className="w-6.5 h-6.5 rounded-md bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-[#1677FF] dark:text-sky-400 hover:bg-blue-50 dark:hover:bg-sky-950/40 flex items-center justify-center cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  title="Hapus video dari batch"
                  onClick={() =>
                    onRequestDeleteVideo({
                      campaignId: camp.id,
                      campaignTitle: record.title,
                      video: vid,
                    })
                  }
                  className="w-6.5 h-6.5 rounded-md bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
};
