/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  TeleprompterThemeId,
  getStoredPrompterTheme,
  normalizePrompterThemeId,
  TELEPROMPTER_THEMES,
} from './teleprompterThemes';
import {
  DEFAULT_PROMPTER_LINE_HEIGHT,
  normalizePrompterLineHeight,
  normalizeSubtitlePresetId,
} from './teleprompterPresets';
import {
  PrompterReadingWidth,
  normalizePrompterReadingWidth,
  normalizePrompterSpeed,
} from './teleprompterEngine';

export type PrompterTextFormat = 'original' | 'intonation' | 'keywords';

export function normalizePrompterTextFormat(value?: string | null): PrompterTextFormat {
  if (value === 'original') return 'original';
  if (value === 'keywords') return 'keywords';
  return 'intonation';
}

export interface AndroidPrompterConfig {
  speed: number; // 1 - 10 (step 0.5)
  fontSize: number; // 7 - 48 / 64
  lineHeight: number; // 0.90 - 2.50
  opacity: number; // 10 - 100
  textColorHex: string; // Hex color code
  presetId?: string; // SubtitlePresetId
  textFormat?: PrompterTextFormat; // 'original' | 'intonation' | 'keywords'
  showVisualCues?: boolean; // Tampilkan Petunjuk Visual di mode Kata Kunci
  themeId?: TeleprompterThemeId; // 'dark_pro' | 'light_clean'
  backgroundColorHex?: string;
  highlightColorHex?: string;
  rotation?: number; // 0, 90, 180, 270
  isMirrored: boolean;
  showFocusGuide: boolean;
  focusGuidePercent: number; // 5 - 75%
  countdownSec: number; // 0 (langsung), 3, 5, 10
  windowWidth: number; // default 650
  windowHeight: number; // default 720
  readingWidth?: PrompterReadingWidth; // 'narrow' | 'medium' | 'wide'
  textGlowEnabled?: boolean; // default false (teks tajam tanpa halation)
  oledBlack?: boolean; // default false (mode #000000 pekat)
  zenAutoHide?: boolean; // default true (sembunyikan kontrol saat berjalan)
  compactHeader?: boolean; // default true (header konsep 1 baris ringkas)
  wpmCalibrated?: boolean; // default true (kecepatan selaras ukuran font)
}

export const DEFAULT_ANDROID_PROMPTER_CONFIG: AndroidPrompterConfig = {
  speed: 3,
  fontSize: 18,
  lineHeight: DEFAULT_PROMPTER_LINE_HEIGHT,
  opacity: 85,
  textColorHex: '#FAFAFA',
  presetId: 'classic_clean',
  textFormat: 'intonation',
  showVisualCues: true,
  themeId: 'dark_pro',
  backgroundColorHex: '#09090B',
  highlightColorHex: '#818CF8',
  rotation: 0,
  isMirrored: false,
  showFocusGuide: true,
  focusGuidePercent: 12,
  countdownSec: 3,
  windowWidth: 650,
  windowHeight: 720,
  readingWidth: 'medium',
  textGlowEnabled: false,
  oledBlack: false,
  zenAutoHide: true,
  compactHeader: true,
  wpmCalibrated: true,
};

const STORAGE_KEY = 'gagaswara_android_prompter_settings';

let pendingSaveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSaveConfig: AndroidPrompterConfig | null = null;

function normalizeConfigValues(config: AndroidPrompterConfig): AndroidPrompterConfig {
  const effectiveThemeId = normalizePrompterThemeId(config.themeId);
  const effectiveTheme = TELEPROMPTER_THEMES[effectiveThemeId];
  const oledBlack = Boolean(config.oledBlack);
  const effectiveBg =
    effectiveThemeId !== 'light_clean' && oledBlack ? '#000000' : effectiveTheme.backgroundColor;

  return {
    ...config,
    speed: normalizePrompterSpeed(config.speed),
    themeId: effectiveTheme.id,
    backgroundColorHex: effectiveBg,
    highlightColorHex: effectiveTheme.highlightColor,
    textColorHex: effectiveTheme.textColor,
    presetId: normalizeSubtitlePresetId(config.presetId),
    textFormat: normalizePrompterTextFormat(config.textFormat),
    lineHeight: normalizePrompterLineHeight(config.lineHeight),
    showVisualCues: config.showVisualCues !== false,
    readingWidth: normalizePrompterReadingWidth(config.readingWidth),
    textGlowEnabled: Boolean(config.textGlowEnabled),
    oledBlack,
    zenAutoHide: config.zenAutoHide !== false,
    compactHeader: config.compactHeader !== false,
    wpmCalibrated: config.wpmCalibrated !== false,
  };
}

export function loadAndroidPrompterConfig(): AndroidPrompterConfig {
  let baseConfig = { ...DEFAULT_ANDROID_PROMPTER_CONFIG };

  // 1. Muat dari localStorage
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        baseConfig = {
          ...baseConfig,
          ...parsed,
        };
      }
    }
  } catch (e) {
    console.warn('Failed to load local prompter settings:', e);
  }

  // 2. Ambil dari native Android SharedPreferences jika berjalan di Android APK (Prioritas Tertinggi di Native)
  if (typeof window !== 'undefined' && (window as any).AndroidFloatingBridge?.getSavedFloatingPrompterSettings) {
    try {
      const nativeJson = (window as any).AndroidFloatingBridge.getSavedFloatingPrompterSettings();
      if (nativeJson && typeof nativeJson === 'string' && nativeJson.trim().length > 2) {
        const nativeParsed = JSON.parse(nativeJson);
        baseConfig = { ...baseConfig, ...nativeParsed };
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(baseConfig));
          if (nativeParsed.themeId) {
            localStorage.setItem('gagaswara_prompter_theme', normalizePrompterThemeId(nativeParsed.themeId));
          }
        }
      }
    } catch (e) {
      console.warn('Failed to parse native prompter settings:', e);
    }
  }

  return normalizeConfigValues(baseConfig);
}

export function saveAndroidPrompterConfig(config: AndroidPrompterConfig): void {
  const normalizedConfig = normalizeConfigValues(config);

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizedConfig));
      if (normalizedConfig.themeId) {
        localStorage.setItem('gagaswara_prompter_theme', normalizedConfig.themeId);
      }
    }
  } catch (e) {
    console.warn('Failed to save Android prompter settings:', e);
  }

  // Sinkronkan ke native Android SharedPreferences
  if (typeof window !== 'undefined' && (window as any).AndroidFloatingBridge?.saveFloatingPrompterSettings) {
    try {
      (window as any).AndroidFloatingBridge.saveFloatingPrompterSettings(JSON.stringify(normalizedConfig));
    } catch (e) {
      console.warn('Failed to sync settings to native SharedPreferences:', e);
    }
  }
}

/**
 * Menyimpan pengaturan dengan debounce agar slider tidak memicu bridge/storage setiap milidetik.
 */
export function saveAndroidPrompterConfigDebounced(
  config: AndroidPrompterConfig,
  delayMs = 240
): void {
  pendingSaveConfig = config;
  if (pendingSaveTimer) {
    clearTimeout(pendingSaveTimer);
  }
  pendingSaveTimer = setTimeout(() => {
    pendingSaveTimer = null;
    if (pendingSaveConfig) {
      const toSave = pendingSaveConfig;
      pendingSaveConfig = null;
      saveAndroidPrompterConfig(toSave);
    }
  }, delayMs);
}

export function flushAndroidPrompterConfig(): void {
  if (pendingSaveTimer) {
    clearTimeout(pendingSaveTimer);
    pendingSaveTimer = null;
  }
  if (pendingSaveConfig) {
    const toSave = pendingSaveConfig;
    pendingSaveConfig = null;
    saveAndroidPrompterConfig(toSave);
  }
}

/**
 * Memulai Teleprompter Melayang di Android native via AndroidFloatingBridge.
 */
export function launchAndroidFloatingPrompter(
  scriptText: string,
  overrides?: Partial<AndroidPrompterConfig>,
  structuredConcepts?: any[]
): boolean {
  if (typeof window === 'undefined') return false;

  const bridge = (window as any).AndroidFloatingBridge;
  if (!bridge) return false;

  flushAndroidPrompterConfig();
  const config = normalizeConfigValues({
    ...loadAndroidPrompterConfig(),
    ...overrides,
  });

  saveAndroidPrompterConfig(config);

  const storedTheme = getStoredPrompterTheme();
  const effectiveThemeId = normalizePrompterThemeId(config.themeId || storedTheme.id);
  const activeTheme = TELEPROMPTER_THEMES[effectiveThemeId];

  try {
    const payload = {
      scriptText,
      conceptsJson: structuredConcepts ? JSON.stringify(structuredConcepts) : '',
      speed: config.speed,
      fontSize: config.fontSize,
      lineHeight: normalizePrompterLineHeight(config.lineHeight),
      opacity: config.opacity,
      textColorHex: config.textColorHex || activeTheme.textColor,
      presetId: normalizeSubtitlePresetId(config.presetId),
      textFormat: normalizePrompterTextFormat(config.textFormat),
      showVisualCues: config.showVisualCues !== false,
      themeId: activeTheme.id,
      backgroundColorHex: config.backgroundColorHex || activeTheme.backgroundColor,
      highlightColorHex: config.highlightColorHex || activeTheme.highlightColor,
      rotation: config.rotation || 0,
      isMirrored: Boolean(config.isMirrored),
      showFocusGuide: Boolean(config.showFocusGuide),
      focusGuidePercent: config.focusGuidePercent,
      countdownSec: config.countdownSec,
      windowWidth: config.windowWidth,
      windowHeight: config.windowHeight,
      readingWidth: normalizePrompterReadingWidth(config.readingWidth),
      textGlowEnabled: Boolean(config.textGlowEnabled),
      oledBlack: Boolean(config.oledBlack),
      zenAutoHide: config.zenAutoHide !== false,
      compactHeader: config.compactHeader !== false,
      wpmCalibrated: config.wpmCalibrated !== false,
    };

    if (typeof bridge.startFloatingServiceWithJson === 'function') {
      bridge.startFloatingServiceWithJson(JSON.stringify(payload));
      return true;
    } else if (typeof bridge.startFloatingServiceDetailed === 'function') {
      bridge.startFloatingServiceDetailed(
        scriptText,
        Math.round(config.speed),
        config.fontSize,
        config.opacity,
        payload.textColorHex,
        config.isMirrored,
        config.showFocusGuide,
        config.focusGuidePercent,
        config.countdownSec,
        config.windowWidth,
        config.windowHeight
      );
      return true;
    } else if (typeof bridge.startFloatingService === 'function') {
      bridge.startFloatingService(scriptText, Math.round(config.speed), config.fontSize);
      return true;
    }
  } catch (err) {
    console.error('Failed to launch Android floating prompter:', err);
  }

  return false;
}

export function stopAndroidFloatingPrompter(): void {
  if (typeof window !== 'undefined' && (window as any).AndroidFloatingBridge) {
    try {
      (window as any).AndroidFloatingBridge.stopFloatingService?.();
    } catch (e) {
      console.warn('Failed to stop Android floating prompter:', e);
    }
  }
}

export function minimizeAndroidApp(): void {
  if (typeof window !== 'undefined' && (window as any).AndroidFloatingBridge) {
    try {
      (window as any).AndroidFloatingBridge.minimizeApp?.();
    } catch (e) {
      console.warn('Failed to minimize app:', e);
    }
  }
}

export function openAndroidAppDetails(): void {
  if (typeof window !== 'undefined' && (window as any).AndroidFloatingBridge) {
    try {
      (window as any).AndroidFloatingBridge.openAppDetailsSettings?.();
    } catch (e) {
      console.warn('Failed to open app details:', e);
    }
  }
}
