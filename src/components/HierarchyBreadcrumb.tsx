/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ChevronRight, FolderKanban, Layers, Package, Plus } from 'lucide-react';
import { formatWaveCode } from '../../shared/scriptNaming';
import { GLOBAL_THEME_SURFACES } from '../utils/globalDesignTokens';

export interface HierarchyBreadcrumbProps {
  mode: 'affiliate' | 'creator';
  projectName?: string | null;
  productName?: string | null;
  waveCode?: string | null;
  waveNumber?: number | null;
  scriptCount?: number | null;
  onClickProject?: () => void;
  onClickProduct?: () => void;
  onClickWave?: () => void;
  onNewWave?: () => void;
  /** G18: menu ringkas tahap 5 (setelan proyek/mesin) menempel di baris explorer ini. */
  trailing?: React.ReactNode;
  className?: string;
}

/**
 * Satu level breadcrumb. Tanpa handler ia teks biasa (bukan tombol nonaktif),
 * supaya hanya level yang benar-benar membuka sesuatu yang terlihat bisa diklik.
 */
const BreadcrumbCrumb: React.FC<{
  onClick?: () => void;
  title?: string;
  className: string;
  children: React.ReactNode;
}> = ({ onClick, title, className, children }) => {
  if (!onClick) {
    return (
      <span title={title} className={className}>
        {children}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`${className} hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer`}
    >
      {children}
    </button>
  );
};

export const HierarchyBreadcrumb: React.FC<HierarchyBreadcrumbProps> = ({
  mode,
  projectName,
  productName,
  waveCode,
  waveNumber,
  scriptCount,
  onClickProject,
  onClickProduct,
  onClickWave,
  onNewWave,
  trailing,
  className = '',
}) => {
  const cleanProject = String(projectName || '').trim();
  const cleanProduct = String(productName || '').trim();
  const resolvedWaveCode =
    waveCode?.trim() || (typeof waveNumber === 'number' && waveNumber > 0 ? formatWaveCode(waveNumber) : '');

  if (!cleanProject && !cleanProduct && !resolvedWaveCode) {
    return null;
  }

  const isCreator = mode === 'creator';
  const accentText = isCreator
    ? 'text-violet-600 dark:text-violet-400'
    : 'text-blue-600 dark:text-sky-400';
  const newWaveBtnClass = isCreator
    ? 'bg-violet-50 hover:bg-violet-100 dark:bg-violet-950/50 dark:hover:bg-violet-900/60 text-violet-700 dark:text-violet-300 border border-violet-200/80 dark:border-violet-800/70'
    : 'bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 dark:hover:bg-blue-900/60 text-blue-700 dark:text-sky-300 border border-blue-200/80 dark:border-sky-800/70';

  const showSeparateProduct =
    Boolean(cleanProduct) &&
    cleanProduct.toLowerCase() !== cleanProject.toLowerCase();

  return (
    <nav
      aria-label="Jalur hierarki proyek"
      data-testid="hierarchy-breadcrumb-bar"
      className={`${GLOBAL_THEME_SURFACES.card} px-3 py-1.5 flex items-center justify-between gap-2 min-w-0 ${className}`}
    >
      <div className="flex items-center gap-1 min-w-0 overflow-x-auto no-scrollbar text-[11px] sm:text-xs font-semibold">
        {cleanProject && (
          <BreadcrumbCrumb
            onClick={onClickProject}
            title={
              onClickProject
                ? `Buka Pusat Proyek · ${cleanProject}`
                : `Proyek: ${cleanProject}`
            }
            className="inline-flex items-center gap-1 min-w-0 max-w-[160px] px-1.5 py-0.5 rounded-lg transition-colors text-[#0F1E45] dark:text-white font-bold"
          >
            <FolderKanban className={`w-3.5 h-3.5 shrink-0 ${accentText}`} />
            <span className="truncate">{cleanProject}</span>
          </BreadcrumbCrumb>
        )}

        {showSeparateProduct && (
          <>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <BreadcrumbCrumb
              onClick={onClickProduct}
              title={onClickProduct ? `Ke Ide/Produk · ${cleanProduct}` : `Produk: ${cleanProduct}`}
              className="inline-flex items-center gap-1 min-w-0 max-w-[190px] px-1.5 py-0.5 rounded-lg transition-colors text-slate-700 dark:text-zinc-200"
            >
              <Package className="w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-zinc-500" />
              <span className="truncate">{cleanProduct}</span>
            </BreadcrumbCrumb>
          </>
        )}

        {resolvedWaveCode && (
          <>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <BreadcrumbCrumb
              onClick={onClickWave}
              title={onClickWave ? 'Ke skrip & suara gelombang ini' : undefined}
              className={`inline-flex items-center gap-1 shrink-0 px-1.5 py-0.5 rounded-lg tabular-nums transition-colors ${accentText} font-extrabold`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>
                {resolvedWaveCode}
                {typeof scriptCount === 'number' && scriptCount > 0 ? ` · ${scriptCount} Skrip` : ''}
              </span>
            </BreadcrumbCrumb>
          </>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {trailing}
        {onNewWave && (
        <button
          type="button"
          data-testid="breadcrumb-new-wave-btn"
          onClick={onNewWave}
          className={`shrink-0 h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${newWaveBtnClass}`}
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Gelombang Baru</span>
          <span className="sm:hidden">Baru</span>
        </button>
        )}
      </div>
    </nav>
  );
};
