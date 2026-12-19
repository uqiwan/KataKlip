/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type SubtitlePresetId =
  | 'classic_clean'
  | 'studio_bold'
  | 'focus_line'
  | 'card_highlight';

export interface SubtitlePreset {
  id: SubtitlePresetId;
  name: string;
  shortLabel: string;
  badgeTag: string;
  description: string;
  fontFamily: string;
  textColor: string;
  lightTextColor: string;
  highlightColor: string; // Warna penekanan kata kunci pada Dark Mode
  lightHighlightColor: string; // Warna penekanan kata kunci pada Light Mode
  textShadow: string;
  fontWeight: string;
  fontSizeScale: number;
  letterSpacing: string;
  lineHeight: string;
  maxWidthClass: string;
  lineSpacingClass: string;
  floatingLineSpacingClass: string;
  pillBg?: string;
  lightPillBg?: string;
  borderClass?: string;
  lightBorderClass?: string;
  isFocusMode?: boolean;
  isCardStyle?: boolean;
}

export const SUBTITLE_PRESETS: SubtitlePreset[] = [
  {
    id: 'classic_clean',
    name: '1. Klasik Bersih (Clean)',
    shortLabel: 'Klasik Bersih',
    badgeTag: 'Minimalis',
    description: 'Sans-serif bersih, tegas, & spasi lega tanpa dekorasi.',
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    textColor: '#FFFFFF',
    lightTextColor: '#09090B',
    highlightColor: '#A5B4FC',
    lightHighlightColor: '#4338CA',
    textShadow: '0 0 14px rgba(255,255,255,0.45), 0 2px 6px rgba(0,0,0,0.92)',
    fontWeight: '600',
    fontSizeScale: 1,
    letterSpacing: '0.005em',
    lineHeight: '1.75',
    maxWidthClass: 'max-w-2xl',
    lineSpacingClass: 'space-y-6 sm:space-y-7',
    floatingLineSpacingClass: 'space-y-4 sm:space-y-5',
  },
  {
    id: 'studio_bold',
    name: '2. Studio Profesional (Studio)',
    shortLabel: 'Studio',
    badgeTag: 'Jarak Jauh',
    description: 'Huruf super tebal, terang menyala, & kontras tinggi untuk jarak jauh.',
    fontFamily: "'Plus Jakarta Sans', 'Segoe UI', system-ui, -apple-system, sans-serif",
    textColor: '#FFFFFF',
    lightTextColor: '#09090B',
    highlightColor: '#C7D2FE',
    lightHighlightColor: '#3730A3',
    textShadow: '0 0 18px rgba(255,255,255,0.55), 0 2px 10px rgba(0,0,0,0.95)',
    fontWeight: '900',
    fontSizeScale: 1.14,
    letterSpacing: '-0.02em',
    lineHeight: '1.35',
    maxWidthClass: 'max-w-4xl',
    lineSpacingClass: 'space-y-7 sm:space-y-9',
    floatingLineSpacingClass: 'space-y-5 sm:space-y-6',
  },
  {
    id: 'focus_line',
    name: '3. Fokus Baris (Focus Line)',
    shortLabel: 'Fokus Baris',
    badgeTag: 'Ikuti Scroll',
    description: 'Sorot terang baris yang sedang dibaca mengikuti scroll; baris lain diredupkan.',
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    textColor: '#FFFFFF',
    lightTextColor: '#09090B',
    highlightColor: '#C7D2FE',
    lightHighlightColor: '#4338CA',
    textShadow: '0 0 16px rgba(255,255,255,0.48), 0 2px 8px rgba(0,0,0,0.92)',
    fontWeight: '700',
    fontSizeScale: 1.04,
    letterSpacing: '0em',
    lineHeight: '1.65',
    maxWidthClass: 'max-w-3xl',
    lineSpacingClass: 'space-y-3.5 sm:space-y-4',
    floatingLineSpacingClass: 'space-y-2.5 sm:space-y-3',
    pillBg: 'rgba(99, 102, 241, 0.16)',
    lightPillBg: 'rgba(79, 70, 229, 0.09)',
    borderClass: 'border border-indigo-400/28',
    lightBorderClass: 'border border-indigo-500/25',
    isFocusMode: true,
  },
  {
    id: 'card_highlight',
    name: '4. Kartu Naskah (Script Cards)',
    shortLabel: 'Kartu Naskah',
    badgeTag: 'Blok Terpisah',
    description: 'Paragraf dipisah dalam kartu rapi dengan pembatas halus untuk podcast & pidato.',
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    textColor: '#FFFFFF',
    lightTextColor: '#09090B',
    highlightColor: '#A5B4FC',
    lightHighlightColor: '#4338CA',
    textShadow: '0 0 14px rgba(255,255,255,0.45), 0 2px 6px rgba(0,0,0,0.9)',
    fontWeight: '700',
    fontSizeScale: 1,
    letterSpacing: '0.005em',
    lineHeight: '1.6',
    maxWidthClass: 'max-w-3xl',
    lineSpacingClass: 'space-y-5 sm:space-y-6',
    floatingLineSpacingClass: 'space-y-3.5 sm:space-y-4',
    pillBg: 'rgba(24, 24, 27, 0.88)',
    lightPillBg: '#F4F4F5',
    borderClass: 'border border-white/10 shadow-xs',
    lightBorderClass: 'border border-zinc-900/10 shadow-xs',
    isCardStyle: true,
  },
];

export function normalizeSubtitlePresetId(presetId?: string | null): SubtitlePresetId {
  if (presetId === 'neon_pop') {
    return 'focus_line';
  }
  if (presetId === 'editorial_serif') {
    return 'classic_clean';
  }
  if (SUBTITLE_PRESETS.some((p) => p.id === presetId)) {
    return presetId as SubtitlePresetId;
  }
  return 'classic_clean';
}

export function getScaledPresetFontSize(baseFontSize: number, preset: Pick<SubtitlePreset, 'fontSizeScale'>): number {
  const safeBase = Number.isFinite(baseFontSize) ? Math.max(7, baseFontSize) : 18;
  const scale = Number.isFinite(preset.fontSizeScale) && preset.fontSizeScale > 0 ? preset.fontSizeScale : 1;
  return Math.max(7, Math.round(safeBase * scale));
}

export const DEFAULT_PROMPTER_LINE_HEIGHT = 1.55;
export const MIN_PROMPTER_LINE_HEIGHT = 0.9;
export const MAX_PROMPTER_LINE_HEIGHT = 2.5;

/**
 * Menormalkan nilai jarak antar baris teleprompter (0.90x - 2.50x).
 */
export function normalizePrompterLineHeight(value?: number | string | null): number {
  if (value === null || value === undefined || value === '') {
    return DEFAULT_PROMPTER_LINE_HEIGHT;
  }
  const parsed = typeof value === 'string' ? parseFloat(value) : Number(value);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_PROMPTER_LINE_HEIGHT;
  }
  const clamped = Math.min(MAX_PROMPTER_LINE_HEIGHT, Math.max(MIN_PROMPTER_LINE_HEIGHT, parsed));
  return Math.round(clamped * 100) / 100;
}

/**
 * Menghitung jarak vertikal antar paragraf / blok baris secara proporsional
 * terhadap pengaturan Jarak Antar Baris agar user bisa merapatkan atau merenggangkan jumlah baris di layar.
 */
export function getTeleprompterBlockGapPx(
  lineHeight?: number | null,
  fontSize?: number | null,
  isCompact = false
): number {
  const safeLineHeight = normalizePrompterLineHeight(lineHeight);
  const safeFontSize = Number.isFinite(fontSize) ? Math.max(7, Number(fontSize)) : 18;
  const span = MAX_PROMPTER_LINE_HEIGHT - MIN_PROMPTER_LINE_HEIGHT;
  const factor = Math.max(0, Math.min(1, (safeLineHeight - MIN_PROMPTER_LINE_HEIGHT) / span));
  const modeScale = isCompact ? 0.55 : 0.85;
  return Math.max(2, Math.round((2 + factor * safeFontSize * 1.15) * modeScale));
}

export interface FocusRectItem {
  key: string;
  top: number;
  bottom: number;
}

/**
 * Menentukan kunci baris/bagian aktif yang paling dekat dengan garis fokus (targetY).
 * Jika targetY berada di dalam rentang [top, bottom] suatu elemen, elemen tersebut diprioritaskan.
 */
export function findActiveFocusKey(items: FocusRectItem[], targetY: number): string | null {
  if (!Array.isArray(items) || items.length === 0) {
    return null;
  }

  let bestContainingKey: string | null = null;
  let bestContainingDist = Number.POSITIVE_INFINITY;

  let bestNearestKey: string | null = items[0].key;
  let bestNearestDist = Number.POSITIVE_INFINITY;

  for (const item of items) {
    const mid = (item.top + item.bottom) / 2;
    const distToMid = Math.abs(mid - targetY);

    if (targetY >= item.top && targetY <= item.bottom) {
      if (distToMid < bestContainingDist) {
        bestContainingDist = distToMid;
        bestContainingKey = item.key;
      }
    }

    if (distToMid < bestNearestDist) {
      bestNearestDist = distToMid;
      bestNearestKey = item.key;
    }
  }

  return bestContainingKey ?? bestNearestKey;
}

export const TELEPROMPTER_HIGHLIGHT_GLOW_DARK =
  '0 0 14px rgba(165, 180, 252, 0.62), 0 1px 4px rgba(0, 0, 0, 0.92)';

export const TELEPROMPTER_CRISP_TEXT_SHADOW_DARK =
  '0 1px 3px rgba(0, 0, 0, 0.90)';

export const TELEPROMPTER_HIGHLIGHT_CRISP_DARK =
  '0 1px 2px rgba(0, 0, 0, 0.92)';

export interface FloatingDockMetrics {
  btnSize: number;
  iconSize: number;
  heroPlayWidth: number;
  innerGap: number;
  groupGap: number;
  paddingLeft: number;
  paddingRight: number;
  dockHeight: number;
  borderRadius: number;
}

/**
 * Menghitung ukuran tombol dan jarak dock Teleprompter Melayang untuk 3 kelompok (3 + 3 + 2 tombol),
 * tanpa tombol ubah ukuran di dock sehingga ruang pemisah antar kelompok kiri, tengah, dan kanan lebih lebar.
 */
export function computeFloatingDockMetrics(
  innerWidth: number,
  rotation = 0
): FloatingDockMetrics {
  const safeWidth = Number.isFinite(innerWidth) ? Math.max(200, Math.floor(innerWidth)) : 360;
  const paddingLeft = rotation === 270 ? (safeWidth < 270 ? 16 : 24) : safeWidth < 270 ? 8 : 12;
  const paddingRight = rotation === 0 ? (safeWidth < 270 ? 18 : 24) : safeWidth < 270 ? 8 : 12;

  const innerGap =
    safeWidth >= 430 ? 6 : safeWidth >= 350 ? 5 : safeWidth >= 290 ? 4 : 3;
  const groupGap =
    safeWidth >= 470 ? 44 : safeWidth >= 430 ? 36 : safeWidth >= 360 ? 28 : safeWidth >= 300 ? 20 : 14;

  let chosenBtnSize = 18;
  for (let candidate = 40; candidate >= 18; candidate--) {
    const heroW = Math.max(candidate + 4, Math.round(candidate * 1.15));
    const totalUsed =
      paddingLeft +
      paddingRight +
      5 * innerGap +
      2 * groupGap +
      7 * candidate +
      heroW +
      4;
    if (totalUsed <= safeWidth) {
      chosenBtnSize = candidate;
      break;
    }
  }

  const heroPlayWidth = Math.max(chosenBtnSize + 4, Math.round(chosenBtnSize * 1.15));
  const iconSize = Math.max(11, Math.min(18, Math.round(chosenBtnSize * 0.48)));

  return {
    btnSize: chosenBtnSize,
    iconSize,
    heroPlayWidth,
    innerGap,
    groupGap,
    paddingLeft,
    paddingRight,
    dockHeight: chosenBtnSize + 16,
    borderRadius: chosenBtnSize >= 30 ? 10 : 8,
  };
}

