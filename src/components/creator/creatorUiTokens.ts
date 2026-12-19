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
 * Palet garis tepi warna-warni semi-transparan dengan warna teks senada
 * untuk dipasangkan dengan background biru semi-transparan yang seragam.
 */
export const COLORFUL_CHOICE_THEMES: readonly ColorfulChoiceTheme[] = [
  {
    id: 'sky',
    border: 'border-sky-400/65 dark:border-sky-400/55',
    text: 'text-sky-700 dark:text-sky-300',
    activeText: 'text-sky-800 dark:text-sky-200',
    chipBorder: 'border-sky-400/60',
    checkBg: 'bg-sky-600 text-white',
  },
  {
    id: 'emerald',
    border: 'border-emerald-400/65 dark:border-emerald-400/55',
    text: 'text-emerald-700 dark:text-emerald-300',
    activeText: 'text-emerald-800 dark:text-emerald-200',
    chipBorder: 'border-emerald-400/60',
    checkBg: 'bg-emerald-600 text-white',
  },
  {
    id: 'violet',
    border: 'border-violet-400/65 dark:border-violet-400/55',
    text: 'text-violet-700 dark:text-violet-300',
    activeText: 'text-violet-800 dark:text-violet-200',
    chipBorder: 'border-violet-400/60',
    checkBg: 'bg-violet-600 text-white',
  },
  {
    id: 'amber',
    border: 'border-amber-400/65 dark:border-amber-400/55',
    text: 'text-amber-700 dark:text-amber-300',
    activeText: 'text-amber-800 dark:text-amber-200',
    chipBorder: 'border-amber-400/60',
    checkBg: 'bg-amber-600 text-white',
  },
  {
    id: 'rose',
    border: 'border-rose-400/65 dark:border-rose-400/55',
    text: 'text-rose-700 dark:text-rose-300',
    activeText: 'text-rose-800 dark:text-rose-200',
    chipBorder: 'border-rose-400/60',
    checkBg: 'bg-rose-600 text-white',
  },
  {
    id: 'teal',
    border: 'border-teal-400/65 dark:border-teal-400/55',
    text: 'text-teal-700 dark:text-teal-300',
    activeText: 'text-teal-800 dark:text-teal-200',
    chipBorder: 'border-teal-400/60',
    checkBg: 'bg-teal-600 text-white',
  },
  {
    id: 'indigo',
    border: 'border-indigo-400/65 dark:border-indigo-400/55',
    text: 'text-indigo-700 dark:text-indigo-300',
    activeText: 'text-indigo-800 dark:text-indigo-200',
    chipBorder: 'border-indigo-400/60',
    checkBg: 'bg-indigo-600 text-white',
  },
  {
    id: 'orange',
    border: 'border-orange-400/65 dark:border-orange-400/55',
    text: 'text-orange-700 dark:text-orange-300',
    activeText: 'text-orange-800 dark:text-orange-200',
    chipBorder: 'border-orange-400/60',
    checkBg: 'bg-orange-600 text-white',
  },
];

export const UNIFIED_BLUE_BG_INACTIVE =
  'bg-blue-500/12 dark:bg-blue-500/16 hover:bg-blue-500/20 dark:hover:bg-blue-500/24';

export const UNIFIED_BLUE_BG_ACTIVE =
  'bg-blue-500/24 dark:bg-blue-500/32 shadow-xs';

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
 * Garis tepi berwarna-warni semi-transparan yang lembut & elegan
 * agar setiap tombol mudah dibedakan tanpa terlihat norak atau ramai.
 */
export const ELEGANT_BUTTON_BORDERS: readonly ElegantButtonBorderToken[] = [
  {
    id: 'sky',
    inactiveBorder:
      'border-sky-400/50 dark:border-sky-400/45 hover:border-sky-500/75 dark:hover:border-sky-400/70',
    activeSurface:
      'bg-sky-50/90 dark:bg-sky-950/60 border-sky-500/80 dark:border-sky-400/75 text-[#0F3D8A] dark:text-sky-100 shadow-2xs',
    checkBg: 'bg-sky-600 text-white',
  },
  {
    id: 'violet',
    inactiveBorder:
      'border-violet-400/50 dark:border-violet-400/45 hover:border-violet-500/75 dark:hover:border-violet-400/70',
    activeSurface:
      'bg-violet-50/90 dark:bg-violet-950/60 border-violet-500/80 dark:border-violet-400/75 text-violet-900 dark:text-violet-100 shadow-2xs',
    checkBg: 'bg-violet-600 text-white',
  },
  {
    id: 'emerald',
    inactiveBorder:
      'border-emerald-400/50 dark:border-emerald-400/45 hover:border-emerald-500/75 dark:hover:border-emerald-400/70',
    activeSurface:
      'bg-emerald-50/90 dark:bg-emerald-950/60 border-emerald-500/80 dark:border-emerald-400/75 text-emerald-900 dark:text-emerald-100 shadow-2xs',
    checkBg: 'bg-emerald-600 text-white',
  },
  {
    id: 'amber',
    inactiveBorder:
      'border-amber-400/55 dark:border-amber-400/45 hover:border-amber-500/80 dark:hover:border-amber-400/70',
    activeSurface:
      'bg-amber-50/90 dark:bg-amber-950/60 border-amber-500/80 dark:border-amber-400/75 text-amber-900 dark:text-amber-100 shadow-2xs',
    checkBg: 'bg-amber-600 text-white',
  },
  {
    id: 'rose',
    inactiveBorder:
      'border-rose-400/50 dark:border-rose-400/45 hover:border-rose-500/75 dark:hover:border-rose-400/70',
    activeSurface:
      'bg-rose-50/90 dark:bg-rose-950/60 border-rose-500/80 dark:border-rose-400/75 text-rose-900 dark:text-rose-100 shadow-2xs',
    checkBg: 'bg-rose-600 text-white',
  },
  {
    id: 'teal',
    inactiveBorder:
      'border-teal-400/50 dark:border-teal-400/45 hover:border-teal-500/75 dark:hover:border-teal-400/70',
    activeSurface:
      'bg-teal-50/90 dark:bg-teal-950/60 border-teal-500/80 dark:border-teal-400/75 text-teal-900 dark:text-teal-100 shadow-2xs',
    checkBg: 'bg-teal-600 text-white',
  },
  {
    id: 'indigo',
    inactiveBorder:
      'border-indigo-400/50 dark:border-indigo-400/45 hover:border-indigo-500/75 dark:hover:border-indigo-400/70',
    activeSurface:
      'bg-indigo-50/90 dark:bg-indigo-950/60 border-indigo-500/80 dark:border-indigo-400/75 text-indigo-900 dark:text-indigo-100 shadow-2xs',
    checkBg: 'bg-indigo-600 text-white',
  },
  {
    id: 'cyan',
    inactiveBorder:
      'border-cyan-500/45 dark:border-cyan-400/45 hover:border-cyan-500/75 dark:hover:border-cyan-400/70',
    activeSurface:
      'bg-cyan-50/90 dark:bg-cyan-950/60 border-cyan-500/80 dark:border-cyan-400/75 text-cyan-900 dark:text-cyan-100 shadow-2xs',
    checkBg: 'bg-cyan-600 text-white',
  },
];

export function getElegantButtonBorder(index: number): ElegantButtonBorderToken {
  const safeIndex = Math.abs(Math.trunc(index)) % ELEGANT_BUTTON_BORDERS.length;
  return ELEGANT_BUTTON_BORDERS[safeIndex];
}

