/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { ArrowRight, ChevronRight, FolderKanban, FolderPlus, History, Layers, Package, Sparkles, Trash2 } from 'lucide-react';
import type { SavedProductProfile } from '../types';
import type { PlatformTarget } from '../types/clipcut';
import { GLOBAL_THEME_SURFACES } from '../utils/globalDesignTokens';

export interface ProjectPlatformOption {
  value: PlatformTarget;
  label: string;
}

const AFFILIATE_PLATFORM_OPTIONS: ProjectPlatformOption[] = [
  { value: 'tiktok', label: 'TikTok' },
  { value: 'shopee', label: 'Shopee Video' },
  { value: 'reels', label: 'IG Reels' },
  { value: 'shorts', label: 'YT Shorts' },
  { value: 'universal', label: 'Universal' },
];

const CREATOR_PLATFORM_OPTIONS: ProjectPlatformOption[] = [
  { value: 'tiktok', label: 'TikTok' },
  { value: 'reels', label: 'IG Reels' },
  { value: 'shorts', label: 'YT Shorts' },
  { value: 'universal', label: 'YouTube / Umum' },
];

export function formatPlatformLabel(platform: PlatformTarget): string {
  switch (platform) {
    case 'tiktok':
      return 'TikTok';
    case 'shopee':
      return 'Shopee Video';
    case 'reels':
      return 'Instagram Reels';
    case 'shorts':
      return 'YouTube Shorts';
    case 'universal':
    default:
      return 'Universal 9:16';
  }
}

interface PageOneProjectGateCardProps {
  mode: 'affiliate' | 'creator';
  initialName?: string;
  initialProductName?: string;
  initialPlatform?: PlatformTarget;
  onConfirmProject: (name: string, platform: PlatformTarget, productName?: string) => void;
  savedProducts?: SavedProductProfile[];
  productStatsById?: Record<string, { waveCount?: number; mediaCount?: number; projectName?: string }>;
  onStartNewBatchFromProduct?: (product: SavedProductProfile) => void;
  onDeleteSavedProduct?: (productId: string) => void;
  existingProjects?: Array<{
    id: string;
    title: string;
    subtitle: string;
    onSelect: () => void;
  }>;
  onOpenProjectHub?: () => void;
  historyCount?: number;
  supportingContent?: React.ReactNode;
}

export const PageOneProjectGateCard: React.FC<PageOneProjectGateCardProps> = ({
  mode,
  initialName = '',
  initialProductName = '',
  initialPlatform = 'tiktok',
  onConfirmProject,
  savedProducts = [],
  productStatsById = {},
  onStartNewBatchFromProduct,
  onDeleteSavedProduct,
  existingProjects = [],
  onOpenProjectHub,
  historyCount = 0,
  supportingContent,
}) => {
  const [name, setName] = useState(initialName);
  const [platform, setPlatform] = useState<PlatformTarget>(initialPlatform);

  useEffect(() => {
    if (initialName && !name) {
      setName(initialName);
    }
  }, [initialName]);

  useEffect(() => {
    setPlatform(initialPlatform);
  }, [initialPlatform]);

  const isCreator = mode === 'creator';
  const platformOptions = isCreator ? CREATOR_PLATFORM_OPTIONS : AFFILIATE_PLATFORM_OPTIONS;
  const trimmedName = name.trim();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedName) return;
    onConfirmProject(trimmedName, platform);
  };

  return (
    <div
      data-testid={`${mode}-page1-project-gate`}
      className="w-full min-w-0 max-w-3xl mx-auto flex-1 flex flex-col gap-4"
    >
      {/* Tugas Utama Tunggal Halaman 1: Tentukan / Pilih Proyek Sebelum Input Bahan */}
      <form
        onSubmit={handleSubmit}
        className={`${GLOBAL_THEME_SURFACES.card} p-4 sm:p-6 space-y-4`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              isCreator
                ? 'bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400 border border-violet-200/70 dark:border-violet-800/60'
                : 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-sky-400 border border-blue-200/70 dark:border-sky-800/60'
            }`}
          >
            <FolderPlus className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1 self-center">
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-[#0F1E45] dark:text-white leading-snug">
              {isCreator ? 'Mulai Proyek Konten Baru' : 'Mulai Project Baru'}
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              {isCreator
                ? 'Kelompokkan seri konten & gelombang skrip di bawah satu Project.'
                : 'Cukup masukkan nama Project. Nama Produk akan otomatis mengikuti hasil scan input di tahap berikutnya.'}
            </p>
          </div>
        </div>

        <div className="space-y-3 pt-1">
          <div>
            <label
              htmlFor={`${mode}-project-name-input`}
              className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200 mb-1.5"
            >
              {isCreator ? 'Nama Project / Seri Utama *' : 'Nama Project *'}
            </label>
            <input
              id={`${mode}-project-name-input`}
              data-testid={`${mode}-project-name-input`}
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                isCreator
                  ? 'Contoh: Seri Produktivitas Harian'
                  : 'Contoh: Celana Formal'
              }
              className={`w-full h-11 px-3.5 rounded-xl text-sm ${GLOBAL_THEME_SURFACES.neutralInput}`}
            />
          </div>

          <div>
            <span className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200 mb-1.5">
              Platform Target
            </span>
            <div className={`grid gap-1.5 ${isCreator ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2 sm:grid-cols-5'}`}>
              {platformOptions.map((opt) => {
                const active = platform === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setPlatform(opt.value)}
                    className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                      active
                        ? isCreator
                          ? 'bg-violet-50/90 dark:bg-violet-950/50 border-violet-500 text-violet-900 dark:text-violet-100 ring-1 ring-violet-500/20'
                          : 'bg-blue-50/90 dark:bg-blue-950/50 border-blue-500 text-blue-900 dark:text-sky-100 ring-1 ring-blue-500/20'
                        : 'bg-white dark:bg-zinc-900/70 border-slate-200 dark:border-zinc-700/80 text-slate-700 dark:text-zinc-300 hover:border-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="pt-1 flex justify-end">
          <button
            type="submit"
            data-testid={`${mode}-confirm-project-btn`}
            disabled={!trimmedName}
            className={`interactive-press w-full sm:w-auto min-h-[44px] px-5 rounded-xl text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors ${
              isCreator
                ? 'bg-violet-600 hover:bg-violet-700 shadow-violet-600/20'
                : 'bg-blue-600 hover:bg-blue-700 shadow-blue-600/20'
            }`}
          >
            <span>Mulai Project Ini</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </div>
      </form>

      {/* Pustaka Produk Tersimpan: Buat Gelombang Baru Tanpa Upload Ulang Foto/Footage */}
      {!isCreator && savedProducts.length > 0 && onStartNewBatchFromProduct && (
        <section
          aria-label="Pustaka produk tersimpan"
          data-testid="affiliate-saved-products-library"
          className={`${GLOBAL_THEME_SURFACES.card} p-3.5 sm:p-4 space-y-2.5`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
              <Package className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400 shrink-0" />
              <span>Produk Tersimpan · Mulai Gelombang Baru Tanpa Upload Ulang</span>
            </div>
            <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 tabular-nums">
              {savedProducts.length} produk
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-zinc-800/90">
            {savedProducts.slice(0, 8).map((prod) => {
              const coverPhoto = prod.photos?.[0];
              const thumbSrc = coverPhoto?.base64Data
                ? `data:${coverPhoto.mimeType};base64,${coverPhoto.base64Data}`
                : null;
              const factCount =
                (prod.productBrief?.features?.length || 0) +
                (prod.productBrief?.benefits?.length || 0) +
                (prod.productBrief?.verifiedFacts?.length || 0);
              const stats = productStatsById[prod.productId];
              return (
                <div
                  key={prod.productId}
                  data-testid={`saved-product-row-${prod.productId}`}
                  className="py-2.5 first:pt-1 last:pb-0.5 flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {thumbSrc ? (
                      <img
                        src={thumbSrc}
                        alt={prod.name}
                        className="w-10 h-10 rounded-xl object-cover border border-slate-200 dark:border-zinc-700 shrink-0 bg-slate-100 dark:bg-zinc-800"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200/70 dark:border-sky-800/60 text-blue-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                        <Package className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-white truncate">
                        {stats?.projectName && stats.projectName !== prod.name
                          ? `${stats.projectName} / ${prod.name}`
                          : prod.name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate tabular-nums">
                        {[
                          prod.category || 'Umum',
                          stats?.waveCount ? `${stats.waveCount} Gelombang` : null,
                          stats?.mediaCount ? `Bank Media: ${stats.mediaCount} klip` : null,
                          factCount > 0 ? `${factCount} poin brief` : null,
                          prod.photos?.length ? `${prod.photos.length} foto` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      data-testid={`start-batch-product-${prod.productId}`}
                      onClick={() => onStartNewBatchFromProduct(prod)}
                      className="interactive-btn h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>+ Gelombang</span>
                    </button>
                    {onDeleteSavedProduct && (
                      <button
                        type="button"
                        aria-label={`Hapus produk ${prod.name}`}
                        title="Hapus dari Pustaka Produk"
                        onClick={() => onDeleteSavedProduct(prod.productId)}
                        className="w-8 h-8 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center justify-center cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Menu Pendukung: Proyek / Draf yang Sudah Ada (Ringkas maks 3 terbaru) */}
      {existingProjects.length > 0 && (
        <section
          aria-label="Pilih proyek tersimpan"
          className={`${GLOBAL_THEME_SURFACES.card} w-full min-w-0 p-3.5 sm:p-4 space-y-2.5`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-zinc-300 min-w-0">
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Lanjutkan Proyek Aktif</span>
            </div>
            {onOpenProjectHub && existingProjects.length > 3 && (
              <button
                type="button"
                onClick={onOpenProjectHub}
                className={`text-[11px] font-bold whitespace-nowrap shrink-0 hover:underline cursor-pointer ${
                  isCreator ? 'text-violet-600 dark:text-violet-400' : 'text-blue-600 dark:text-sky-400'
                }`}
              >
                Lihat semua ({existingProjects.length})
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-100 dark:divide-zinc-800/90">
            {existingProjects.slice(0, 3).map((item) => (
              <div
                key={item.id}
                className="py-2 first:pt-0.5 last:pb-0.5 flex items-center justify-between gap-2.5 min-w-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-white truncate">
                    {item.title}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                    {item.subtitle}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={item.onSelect}
                  className={`interactive-btn h-8 px-3 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer shrink-0 ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                >
                  Lanjutkan
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Akses Ringkas ke Pusat Proyek & Riwayat Terpadu */}
      {onOpenProjectHub && (
        <button
          type="button"
          data-testid={`${mode}-open-project-hub-btn`}
          onClick={onOpenProjectHub}
          className={`${GLOBAL_THEME_SURFACES.accordionCard} w-full min-w-0 px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50/80 dark:hover:bg-zinc-900/60 transition-colors cursor-pointer`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <History
              className={`w-4 h-4 shrink-0 ${
                isCreator ? 'text-violet-600 dark:text-violet-400' : 'text-blue-600 dark:text-sky-400'
              }`}
            />
            <span className="text-xs font-bold text-[#0F1E45] dark:text-white truncate">
              Pusat Proyek &amp; Riwayat
            </span>
            {historyCount > 0 && (
              <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 tabular-nums shrink-0">
                ({historyCount})
              </span>
            )}
          </span>
          <span
            className={`inline-flex items-center gap-1 text-[11px] font-bold whitespace-nowrap shrink-0 ${
              isCreator ? 'text-violet-600 dark:text-violet-400' : 'text-blue-600 dark:text-sky-400'
            }`}
          >
            <span>Buka Arsip</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </button>
      )}

      {supportingContent}
    </div>
  );
};

interface PageOneActiveProjectBarProps {
  mode: 'affiliate' | 'creator';
  projectName: string;
  platform: PlatformTarget;
  onChangeProject: () => void;
}

export const PageOneActiveProjectBar: React.FC<PageOneActiveProjectBarProps> = ({
  mode,
  projectName,
  platform,
  onChangeProject,
}) => {
  const isCreator = mode === 'creator';

  return (
    <div
      data-testid={`${mode}-active-project-bar`}
      className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#141A29] border border-slate-200/90 dark:border-zinc-800 shadow-2xs flex items-center justify-between gap-2.5"
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <span
          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
            isCreator
              ? 'bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400'
              : 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-sky-400'
          }`}
        >
          <FolderKanban className="w-4 h-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 leading-none">
            Proyek Aktif · {formatPlatformLabel(platform)}
          </div>
          <div className="text-xs sm:text-sm font-extrabold text-[#0F1E45] dark:text-white truncate mt-0.5">
            {projectName || 'Proyek Tanpa Nama'}
          </div>
        </div>
      </div>

      <button
        type="button"
        data-testid={`${mode}-switch-project-btn`}
        onClick={onChangeProject}
        className={`interactive-btn h-8 px-3 rounded-lg text-[11px] sm:text-xs font-bold whitespace-nowrap cursor-pointer shrink-0 ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
      >
        Ganti / Baru
      </button>
    </div>
  );
};
