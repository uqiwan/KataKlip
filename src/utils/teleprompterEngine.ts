/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  FocusRectItem,
  SubtitlePresetId,
  TELEPROMPTER_CRISP_TEXT_SHADOW_DARK,
  TELEPROMPTER_HIGHLIGHT_CRISP_DARK,
  TELEPROMPTER_HIGHLIGHT_GLOW_DARK,
  findActiveFocusKey,
} from './teleprompterPresets';
import { TeleprompterTheme } from './teleprompterThemes';

export type PrompterReadingWidth = 'narrow' | 'medium' | 'wide';

export function normalizePrompterReadingWidth(value?: string | null): PrompterReadingWidth {
  if (value === 'narrow') return 'narrow';
  if (value === 'wide') return 'wide';
  return 'medium';
}

export function getReadingWidthMaxStyle(width: PrompterReadingWidth): string {
  switch (width) {
    case 'narrow':
      return '28ch';
    case 'wide':
      return '52ch';
    case 'medium':
    default:
      return '38ch';
  }
}

// Kurva kecepatan dasar (Speed 1 = 2.5 px/detik, Speed 10 = 72 px/detik)
export const TELEPROMPTER_SPEED_CURVE = [2.5, 4.5, 7.5, 11, 16, 23, 32, 43, 56, 72];

export function normalizePrompterSpeed(value?: number | string | null): number {
  const parsed = typeof value === 'string' ? parseFloat(value) : Number(value);
  if (!Number.isFinite(parsed)) return 3;
  const clamped = Math.min(10, Math.max(1, parsed));
  return Math.round(clamped * 2) / 2;
}

export function interpolateSpeedPxPerSec(speed: number): number {
  const s = normalizePrompterSpeed(speed);
  const idx = s - 1;
  const low = Math.floor(idx);
  const high = Math.min(TELEPROMPTER_SPEED_CURVE.length - 1, Math.ceil(idx));
  if (low === high) return TELEPROMPTER_SPEED_CURVE[low];
  const frac = idx - low;
  return (
    TELEPROMPTER_SPEED_CURVE[low] +
    (TELEPROMPTER_SPEED_CURVE[high] - TELEPROMPTER_SPEED_CURVE[low]) * frac
  );
}

/**
 * Menghitung kecepatan gulir efektif (px/detik).
 * Saat `wpmCalibrated` aktif, laju gulir menyesuaikan ukuran font secara proporsional
 * sehingga kecepatan baca (kata per menit) terasa konsisten baik di huruf 16px maupun 38px.
 */
export function computeEffectiveSpeedPxPerSec(
  speed: number,
  fontSize: number,
  wpmCalibrated = true
): number {
  const basePx = interpolateSpeedPxPerSec(speed);
  if (!wpmCalibrated) return basePx;
  const safeFont = Number.isFinite(fontSize) ? Math.max(7, fontSize) : 20;
  const fontScale = Math.max(0.55, Math.min(2.2, safeFont / 20));
  return basePx * fontScale;
}

/**
 * Batasi deltaTime antar frame maksimal 50ms agar teks tidak meloncat jauh saat tab kembali aktif.
 */
export function clampScrollDeltaMs(deltaMs: number, maxDeltaMs = 50): number {
  if (!Number.isFinite(deltaMs) || deltaMs <= 0) return 0;
  return Math.min(maxDeltaMs, deltaMs);
}

/**
 * Kurva akselerasi lembut (ease-out cubic) selama 300ms saat memulai gulir
 * agar mata langsung nyaman mengikuti baris pertama tanpa sentakan.
 */
export function computeRampUpMultiplier(elapsedPlayMs: number, rampDurationMs = 300): number {
  if (!Number.isFinite(elapsedPlayMs) || elapsedPlayMs <= 0) return 0;
  if (elapsedPlayMs >= rampDurationMs) return 1;
  const t = elapsedPlayMs / rampDurationMs;
  return 1 - Math.pow(1 - t, 3);
}

export interface SubPixelStepResult {
  nextVirtualTop: number;
  scrollTopInt: number;
  subPixelOffset: number;
  reachedEnd: boolean;
}

/**
 * Menghitung posisi scroll sub-piksel kontinu.
 * Bagian integer diterapkan ke `scrollTop`, sedangkan sisa pecahan (0..<1px)
 * diterapkan via `translate3d(0, -subPixelOffset, 0)` pada wrapper konten GPU.
 */
export function stepVirtualScroll(
  currentVirtualTop: number,
  moveDistancePx: number,
  maxScroll: number
): SubPixelStepResult {
  const safeMax = Math.max(0, Number.isFinite(maxScroll) ? maxScroll : 0);
  const safeCurrent = Math.max(0, Number.isFinite(currentVirtualTop) ? currentVirtualTop : 0);
  const safeDelta = Math.max(0, Number.isFinite(moveDistancePx) ? moveDistancePx : 0);
  const rawNext = safeCurrent + safeDelta;
  const clamped = safeMax > 0 ? Math.min(safeMax, rawNext) : 0;
  const scrollTopInt = Math.floor(clamped);
  const subPixelOffset = clamped - scrollTopInt;
  const reachedEnd = safeMax > 0 && clamped >= safeMax - 1.5;
  return {
    nextVirtualTop: clamped,
    scrollTopInt,
    subPixelOffset,
    reachedEnd,
  };
}

/**
 * Mengukur offset layout relatif terhadap scrollContainer tanpa getBoundingClientRect()
 * di dalam loop scroll, dan tetap akurat pada rotasi 0° / 90° / 180° / 270°.
 */
export function measureLayoutFocusItems(
  container: HTMLElement,
  elements: Map<string, HTMLElement>
): FocusRectItem[] {
  const items: FocusRectItem[] = [];
  elements.forEach((el, key) => {
    if (!el.isConnected) return;
    let top = 0;
    let cur: HTMLElement | null = el;
    let reached = false;
    while (cur && cur !== container) {
      top += cur.offsetTop;
      cur = cur.offsetParent as HTMLElement | null;
      if (cur === container) {
        reached = true;
        break;
      }
    }
    if (!reached) {
      // Fallback jika offsetParent melewati container (mis. container belum positioned)
      top = Math.max(0, el.offsetTop - container.offsetTop);
    }
    items.push({
      key,
      top,
      bottom: top + el.offsetHeight,
    });
  });
  items.sort((a, b) => a.top - b.top);
  return items;
}

/**
 * Binary-search O(log N) untuk menemukan blok aktif pada posisi scrollTop + focusGuidePercent.
 */
export function findActiveFocusKeyByScrollTop(
  sortedItems: FocusRectItem[],
  scrollTop: number,
  clientHeight: number,
  focusPercent: number
): string | null {
  if (!Array.isArray(sortedItems) || sortedItems.length === 0) return null;
  const safeHeight = Math.max(0, clientHeight);
  const targetY = Math.max(0, scrollTop) + safeHeight * (Math.min(90, Math.max(5, focusPercent)) / 100);

  if (sortedItems.length <= 16) {
    return findActiveFocusKey(sortedItems, targetY);
  }

  let lo = 0;
  let hi = sortedItems.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedItems[mid].bottom < targetY) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }

  const start = Math.max(0, lo - 2);
  const end = Math.min(sortedItems.length, lo + 3);
  return findActiveFocusKey(sortedItems.slice(start, end), targetY);
}

/**
 * Rasio progres baca (0..1) untuk menjaga posisi teks saat font/rotasi/mode berubah.
 */
export function computeScrollProgressRatio(scrollTop: number, maxScroll: number): number {
  if (!Number.isFinite(maxScroll) || maxScroll <= 0) return 0;
  return Math.min(1, Math.max(0, scrollTop / maxScroll));
}

export function resolveScrollTopFromRatio(ratio: number, maxScroll: number): number {
  if (!Number.isFinite(maxScroll) || maxScroll <= 0) return 0;
  const clamped = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  return Math.round(clamped * maxScroll);
}

const SESSION_PROGRESS_PREFIX = 'gagaswara_prompter_progress_';
const memoryProgressCache = new Map<string, { ratio: number; conceptIndex: number }>();

export function buildScriptProgressKey(
  concepts: Array<{ id?: string; title?: string }>
): string {
  if (!Array.isArray(concepts) || concepts.length === 0) return 'default';
  const raw = concepts.map((c) => `${c.id || ''}:${c.title || ''}`).join('|');
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `s_${(hash >>> 0).toString(36)}_${concepts.length}`;
}

export function savePrompterSessionProgress(
  scriptKey: string,
  ratio: number,
  conceptIndex = -1
): void {
  const normalized = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  const payload = { ratio: normalized, conceptIndex };
  memoryProgressCache.set(scriptKey, payload);
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(`${SESSION_PROGRESS_PREFIX}${scriptKey}`, JSON.stringify(payload));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function loadPrompterSessionProgress(
  scriptKey: string
): { ratio: number; conceptIndex: number } | null {
  const cached = memoryProgressCache.get(scriptKey);
  if (cached) return cached;
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(`${SESSION_PROGRESS_PREFIX}${scriptKey}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.ratio === 'number') {
          const val = {
            ratio: Math.min(1, Math.max(0, parsed.ratio)),
            conceptIndex: typeof parsed.conceptIndex === 'number' ? parsed.conceptIndex : -1,
          };
          memoryProgressCache.set(scriptKey, val);
          return val;
        }
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export function getCrispBodyTextShadow(
  isLightTheme: boolean,
  textGlowEnabled: boolean,
  presetShadow: string
): string {
  if (isLightTheme) return 'none';
  return textGlowEnabled ? presetShadow : TELEPROMPTER_CRISP_TEXT_SHADOW_DARK;
}

export function getCrispHighlightTextShadow(
  isLightTheme: boolean,
  textGlowEnabled: boolean
): string {
  if (isLightTheme) return 'none';
  return textGlowEnabled ? TELEPROMPTER_HIGHLIGHT_GLOW_DARK : TELEPROMPTER_HIGHLIGHT_CRISP_DARK;
}

export interface EffectiveSurfaceTheme {
  backgroundColor: string;
  bgRgb: string;
  dockBg: string;
  cardBg: string;
  textColor: string;
}

export function getEffectiveSurfaceTheme(
  theme: TeleprompterTheme,
  oledBlack: boolean
): EffectiveSurfaceTheme {
  const isLight = theme.id === 'light_clean';
  if (!isLight && oledBlack) {
    return {
      backgroundColor: '#000000',
      bgRgb: '0, 0, 0',
      dockBg: 'rgba(0, 0, 0, 0.94)',
      cardBg: '#09090B',
      textColor: '#FFFFFF',
    };
  }
  return {
    backgroundColor: theme.backgroundColor,
    bgRgb: theme.bgRgb,
    dockBg: theme.dockBg,
    cardBg: theme.cardBg,
    textColor: theme.textColor,
  };
}

export function computePinchFontSize(
  startFontSize: number,
  startDistance: number,
  currentDistance: number,
  minFont = 7,
  maxFont = 64
): number {
  if (!Number.isFinite(startDistance) || startDistance <= 10 || !Number.isFinite(currentDistance)) {
    return startFontSize;
  }
  const scale = currentDistance / startDistance;
  const next = Math.round(startFontSize * scale);
  return Math.min(maxFont, Math.max(minFont, next));
}

export interface TeleprompterProfileSnapshot {
  fontSize: number;
  lineHeight: number;
  speed: number;
  readingWidth: PrompterReadingWidth;
  isMirrored: boolean;
  showFocusGuide: boolean;
  focusGuidePercent: number;
  oledBlack: boolean;
  wpmCalibrated: boolean;
  textGlowEnabled: boolean;
  opacity: number;
  presetId: SubtitlePresetId;
}

export interface TeleprompterSavedProfile {
  id: string;
  name: string;
  tagline: string;
  isBuiltIn?: boolean;
  settings: TeleprompterProfileSnapshot;
}

export const BUILTIN_TELEPROMPTER_PROFILES: TeleprompterSavedProfile[] = [
  {
    id: 'selfie_hp',
    name: 'Selfie HP',
    tagline: 'Huruf sedang, kolom sempit dekat kamera depan',
    isBuiltIn: true,
    settings: {
      fontSize: 22,
      lineHeight: 1.5,
      speed: 3,
      readingWidth: 'narrow',
      isMirrored: false,
      showFocusGuide: true,
      focusGuidePercent: 14,
      oledBlack: false,
      wpmCalibrated: true,
      textGlowEnabled: false,
      opacity: 92,
      presetId: 'classic_clean',
    },
  },
  {
    id: 'tripod_studio',
    name: 'Tripod Studio',
    tagline: 'Huruf besar tebal untuk jarak 1–2 meter',
    isBuiltIn: true,
    settings: {
      fontSize: 34,
      lineHeight: 1.4,
      speed: 3.5,
      readingWidth: 'medium',
      isMirrored: false,
      showFocusGuide: true,
      focusGuidePercent: 18,
      oledBlack: true,
      wpmCalibrated: true,
      textGlowEnabled: false,
      opacity: 98,
      presetId: 'studio_bold',
    },
  },
  {
    id: 'mirror_rig',
    name: 'Rig Kaca',
    tagline: 'Cermin aktif, OLED hitam pekat kontras tinggi',
    isBuiltIn: true,
    settings: {
      fontSize: 30,
      lineHeight: 1.45,
      speed: 3.5,
      readingWidth: 'medium',
      isMirrored: true,
      showFocusGuide: true,
      focusGuidePercent: 22,
      oledBlack: true,
      wpmCalibrated: true,
      textGlowEnabled: false,
      opacity: 100,
      presetId: 'focus_line',
    },
  },
];

const CUSTOM_PROFILES_KEY = 'gagaswara_teleprompter_custom_profiles';

export function loadCustomTeleprompterProfiles(): TeleprompterSavedProfile[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CUSTOM_PROFILES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && p.settings);
        }
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveCustomTeleprompterProfile(
  name: string,
  settings: TeleprompterProfileSnapshot
): TeleprompterSavedProfile[] {
  const cleanName = name.trim() || `Profil ${new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`;
  const existing = loadCustomTeleprompterProfiles();
  const newProfile: TeleprompterSavedProfile = {
    id: `custom_${Date.now().toString(36)}`,
    name: cleanName,
    tagline: `${settings.fontSize}px · ${settings.speed}x · ${settings.readingWidth === 'narrow' ? 'Sempit' : settings.readingWidth === 'wide' ? 'Lebar' : 'Sedang'}`,
    isBuiltIn: false,
    settings: { ...settings },
  };
  const next = [newProfile, ...existing].slice(0, 6);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CUSTOM_PROFILES_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
  return next;
}

export function deleteCustomTeleprompterProfile(profileId: string): TeleprompterSavedProfile[] {
  const next = loadCustomTeleprompterProfiles().filter((p) => p.id !== profileId);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CUSTOM_PROFILES_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
  return next;
}
