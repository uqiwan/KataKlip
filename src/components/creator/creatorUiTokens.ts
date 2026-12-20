/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ColorfulChoiceTheme {
  id: 'sky' | 'emerald' | 'violet' | 'amber' | 'rose' | 'teal' | 'indigo' | 'orange';
  border: string;
  text: string;
  activeText: string;
  chipBorder: string;
  checkBg: string;
}

/**
 * Token pilihan seragam yang tenang: netral saat tidak aktif dan aksen violet saat aktif,
 * selaras dengan tema bersih halaman lain tanpa garis tepi warna-warni.
 */
const UNIFIED_CREATOR_CHOICE_BASE = {
  border: 'border-slate-200/90 dark:border-zinc-700/80 hover:border-violet-400/75 dark:hover:border-violet-500/60',
  text: 'text-[#0F1E45] dark:text-zinc-200',
  activeText: 'text-violet-900 dark:text-violet-100',
  chipBorder: 'border-slate-200/90 dark:border-zinc-700/80',
  checkBg: 'bg-violet-600 text-white',
} as const;

export const COLORFUL_CHOICE_THEMES: readonly ColorfulChoiceTheme[] = [
  { id: 'sky', ...UNIFIED_CREATOR_CHOICE_BASE },
  { id: 'emerald', ...UNIFIED_CREATOR_CHOICE_BASE },
  { id: 'violet', ...UNIFIED_CREATOR_CHOICE_BASE },
  { id: 'amber', ...UNIFIED_CREATOR_CHOICE_BASE },
  { id: 'rose', ...UNIFIED_CREATOR_CHOICE_BASE },
  { id: 'teal', ...UNIFIED_CREATOR_CHOICE_BASE },
  { id: 'indigo', ...UNIFIED_CREATOR_CHOICE_BASE },
  { id: 'orange', ...UNIFIED_CREATOR_CHOICE_BASE },
];

export const UNIFIED_BLUE_BG_INACTIVE =
  'bg-white dark:bg-[#141A29] hover:bg-slate-50/90 dark:hover:bg-zinc-800/75';

export const UNIFIED_BLUE_BG_ACTIVE =
  'bg-violet-50/90 dark:bg-violet-950/45 border-violet-500/75 dark:border-violet-400/70 shadow-2xs';

export function getColorfulChoiceTheme(index: number): ColorfulChoiceTheme {
  const safeIndex = Math.abs(Math.trunc(index)) % COLORFUL_CHOICE_THEMES.length;
  return COLORFUL_CHOICE_THEMES[safeIndex];
}

export function getThemeByKey(key: ColorfulChoiceTheme['id']): ColorfulChoiceTheme {
  return COLORFUL_CHOICE_THEMES.find((t) => t.id === key) || COLORFUL_CHOICE_THEMES[0];
}

export interface ElegantButtonBorderToken {
  id: 'sky' | 'violet' | 'emerald' | 'amber' | 'rose' | 'teal' | 'indigo' | 'cyan';
  inactiveBorder: string;
  activeSurface: string;
  checkBg: string;
}

/**
 * Garis tepi tombol pilihan yang seragam & tenang mengikuti sistem desain utama.
 */
const UNIFIED_CREATOR_BUTTON_BASE = {
  inactiveBorder:
    'border-slate-200/90 dark:border-zinc-700/80 hover:border-violet-400/75 dark:hover:border-violet-500/60',
  activeSurface:
    'bg-violet-50/90 dark:bg-violet-950/50 border-violet-500/80 dark:border-violet-400/75 text-violet-900 dark:text-violet-100 shadow-2xs',
  checkBg: 'bg-violet-600 text-white',
} as const;

export const ELEGANT_BUTTON_BORDERS: readonly ElegantButtonBorderToken[] = [
  { id: 'sky', ...UNIFIED_CREATOR_BUTTON_BASE },
  { id: 'violet', ...UNIFIED_CREATOR_BUTTON_BASE },
  { id: 'emerald', ...UNIFIED_CREATOR_BUTTON_BASE },
  { id: 'amber', ...UNIFIED_CREATOR_BUTTON_BASE },
  { id: 'rose', ...UNIFIED_CREATOR_BUTTON_BASE },
  { id: 'teal', ...UNIFIED_CREATOR_BUTTON_BASE },
  { id: 'indigo', ...UNIFIED_CREATOR_BUTTON_BASE },
  { id: 'cyan', ...UNIFIED_CREATOR_BUTTON_BASE },
];

export function getElegantButtonBorder(index: number): ElegantButtonBorderToken {
  const safeIndex = Math.abs(Math.trunc(index)) % ELEGANT_BUTTON_BORDERS.length;
  return ELEGANT_BUTTON_BORDERS[safeIndex];
}

