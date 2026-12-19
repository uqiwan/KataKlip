/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AppMode } from '../types/creator';
import type { StepNavNumber } from './stepNavState';

export interface StepHeaderCopy {
  stepIndicator: string;
  compactStepIndicator: string;
  title: string;
  titleLead: string;
  titleAccent: string;
  description: string;
}

export interface ModeAccentTokens {
  accentHex: string;
  textAccent: string;
  softSurface: string;
  softBorder: string;
  ringActive: string;
  primaryButton: string;
  activeBadge: string;
  activeTab: string;
}

export const GLOBAL_LAYOUT_IDS = {
  header: 'global-app-header',
  background: 'global-app-background',
  workflowNav: 'global-workflow-nav',
  workflowNavTopbar: 'global-workflow-nav-topbar',
  workflowNavSidebar: 'global-workflow-nav-sidebar',
} as const;

export const GLOBAL_THEME_SURFACES = {
  canvas: 'bg-[#F2F5FB] dark:bg-[#090D16] text-[#0F1E45] dark:text-white',
  card: 'bg-white dark:bg-[#141A29] border border-slate-200/90 dark:border-zinc-800 shadow-[0_4px_20px_-10px_rgba(15,30,69,0.08)] rounded-2xl',
  accordionCard:
    'bg-white dark:bg-[#141A29] border border-slate-200/90 dark:border-zinc-800 shadow-[0_2px_12px_-8px_rgba(15,30,69,0.06)] rounded-2xl',
  neutralInput:
    'bg-white dark:bg-zinc-900/90 border border-slate-200/90 dark:border-zinc-700/80 text-[#0F1E45] dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none transition-colors',
  neutralSubCard:
    'bg-slate-50/75 dark:bg-zinc-900/55 border border-slate-200/85 dark:border-zinc-800 rounded-xl',
  secondaryBtn:
    'bg-slate-900/[0.045] hover:bg-slate-900/[0.085] active:bg-slate-900/[0.12] dark:bg-white/[0.06] dark:hover:bg-white/[0.11] dark:active:bg-white/[0.15] border border-slate-300/65 dark:border-zinc-700/70 text-[#0F1E45] dark:text-zinc-100 backdrop-blur-[2px] transition-colors',
  mutedBtn:
    'bg-slate-900/[0.035] hover:bg-slate-900/[0.075] active:bg-slate-900/[0.11] dark:bg-white/[0.045] dark:hover:bg-white/[0.09] dark:active:bg-white/[0.13] border border-slate-200/75 dark:border-zinc-700/60 text-slate-700 dark:text-zinc-300 transition-colors',
  stickyBottomBar:
    'relative z-10 mt-4 px-3.5 sm:px-4 py-3 rounded-2xl border border-slate-200/90 dark:border-zinc-800 bg-white/95 dark:bg-[#141A29]/95 shadow-[0_6px_20px_-10px_rgba(15,30,69,0.12)] flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5',
} as const;

const AFFILIATE_ACCENTS: ModeAccentTokens = {
  accentHex: '#2563EB',
  textAccent: 'text-blue-600 dark:text-sky-400',
  softSurface: 'bg-blue-50/80 dark:bg-blue-950/35',
  softBorder: 'border-blue-500 dark:border-sky-400',
  ringActive: 'ring-2 ring-blue-500/20',
  primaryButton:
    'bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white shadow-sm shadow-blue-600/20',
  activeBadge: 'bg-blue-600 text-white',
  activeTab:
    'bg-blue-50/90 dark:bg-blue-950/45 border-blue-500 dark:border-sky-400 text-blue-700 dark:text-sky-200',
};

const CREATOR_ACCENTS: ModeAccentTokens = {
  accentHex: '#7C3AED',
  textAccent: 'text-violet-600 dark:text-violet-400',
  softSurface: 'bg-violet-50/80 dark:bg-violet-950/35',
  softBorder: 'border-violet-500 dark:border-violet-400',
  ringActive: 'ring-2 ring-violet-500/20',
  primaryButton:
    'bg-violet-600 hover:bg-violet-700 active:bg-violet-800 text-white shadow-sm shadow-violet-600/20',
  activeBadge: 'bg-violet-600 text-white',
  activeTab:
    'bg-violet-50/90 dark:bg-violet-950/45 border-violet-500 dark:border-violet-400 text-violet-700 dark:text-violet-200',
};

export function getModeAccentTokens(mode?: AppMode | null): ModeAccentTokens {
  return mode === 'creator' ? CREATOR_ACCENTS : AFFILIATE_ACCENTS;
}

export function shouldShowStepHeaderMeta(_mode: AppMode): boolean {
  return false;
}

export function getStepPageHeaderCopy(
  mode: AppMode,
  step: StepNavNumber
): StepHeaderCopy {
  const stepIndicator = `0${step} / 05`;
  const compactStepIndicator = `(0${step}/05)`;

  if (mode === 'creator') {
    switch (step) {
      case 1:
        return {
          stepIndicator,
          compactStepIndicator,
          title: 'Scan Input',
          titleLead: 'Scan',
          titleAccent: 'Input',
          description: 'Masukkan bahan untuk mulai membuat skrip.',
        };
      case 2:
        return {
          stepIndicator,
          compactStepIndicator,
          title: 'Racik Brief',
          titleLead: 'Racik',
          titleAccent: 'Brief',
          description: 'Periksa dan sempurnakan inti brief sebelum menyusun skrip.',
        };
      case 3:
        return {
          stepIndicator,
          compactStepIndicator,
          title: 'Atur Skrip',
          titleLead: 'Atur',
          titleAccent: 'Skrip',
          description: 'Pilih format, durasi, gaya bicara, dan struktur skrip.',
        };
      case 4:
        return {
          stepIndicator,
          compactStepIndicator,
          title: 'Hasil Skrip',
          titleLead: 'Hasil',
          titleAccent: 'Skrip',
          description: 'Skrip siap direkam, diedit, atau diubah menjadi voice over.',
        };
      case 5:
        return {
          stepIndicator,
          compactStepIndicator,
          title: 'Edit Video',
          titleLead: 'Edit',
          titleAccent: 'Video',
          description: 'Rakit video 9:16 otomatis dari skrip, voice over, dan footage Anda.',
        };
    }
  }

  switch (step) {
    case 1:
      return {
        stepIndicator,
        compactStepIndicator,
        title: 'Scan Input',
        titleLead: 'Scan',
        titleAccent: 'Input',
        description: 'Masukkan info produk untuk mulai membuat skrip.',
      };
    case 2:
      return {
        stepIndicator,
        compactStepIndicator,
        title: 'Racik Brief',
        titleLead: 'Racik',
        titleAccent: 'Brief',
        description: 'Verifikasi detail produk, keunggulan, dan promo utama.',
      };
    case 3:
      return {
        stepIndicator,
        compactStepIndicator,
        title: 'Atur Skrip',
        titleLead: 'Atur',
        titleAccent: 'Skrip',
        description: 'Sesuaikan gaya penyampaian, durasi, hook, dan jumlah konsep.',
      };
    case 4:
      return {
        stepIndicator,
        compactStepIndicator,
        title: 'Hasil Skrip',
        titleLead: 'Hasil',
        titleAccent: 'Skrip',
        description: 'Kumpulan konsep skrip affiliate siap pakai dan direkam.',
      };
    case 5:
      return {
        stepIndicator,
        compactStepIndicator,
        title: 'Edit Video',
        titleLead: 'Edit',
        titleAccent: 'Video',
        description: 'Rakit video 9:16 otomatis dari skrip, voice over, dan footage produk.',
      };
  }
}
