/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type TeleprompterThemeId = 'dark_pro' | 'light_clean';

export interface TeleprompterTheme {
  id: TeleprompterThemeId;
  name: string;
  tagline: string;
  backgroundColor: string; // Background canvas prompter
  bgRgb: string; // RGB string untuk opacity dinamis
  textColor: string; // Teks narasi utama
  highlightColor: string; // Penanda teks aktif / penekanan / kapital (Indigo)
  accentColor: string; // Aksen utama tombol & elemen interaktif (Indigo)
  accentText: string; // Warna teks/ikon beraksen Indigo yang kontras di tema ini
  secondaryTextColor: string; // Keterangan waktu / kata / label sekunder
  cardBg: string; // Background kotak judul konsep
  cardBorder: string; // Border kotak judul konsep
  cardTextColor: string; // Warna teks judul konsep
  cardKickerColor: string; // Warna nomor Skrip_XX di kotak judul konsep
  badgeBg: string; // Background lencana durasi / jumlah kata
  badgeText: string; // Teks lencana durasi / jumlah kata
  badgeBorder: string; // Border lencana durasi / jumlah kata
  focusLineColor: string; // Garis panduan tatap mata
  dockBg: string; // Background bottom bar menu
  dockBorder: string; // Border bottom bar
  dockBtnBg: string; // Tombol sekunder dock
  dockBtnText: string; // Ikon/teks tombol sekunder dock
  previewSwatch: {
    bg: string;
    text: string;
    highlight: string;
  };
}

export const TELEPROMPTER_THEMES: Record<TeleprompterThemeId, TeleprompterTheme> = {
  dark_pro: {
    id: 'dark_pro',
    name: 'Dark Mode',
    tagline: 'Latar gelap pekat dengan aksen Indigo yang nyaman di mata (Default)',
    backgroundColor: '#09090B',
    bgRgb: '9, 9, 11',
    textColor: '#FFFFFF',
    highlightColor: '#818CF8', // Indigo 400
    accentColor: '#6366F1', // Indigo 500
    accentText: '#818CF8', // Indigo 400
    secondaryTextColor: '#A1A1AA',
    cardBg: '#18181B', // Abu-abu gelap berlapis (Zinc 900)
    cardBorder: 'rgba(255, 255, 255, 0.10)', // Garis tepi semi-transparan elegan
    cardTextColor: '#FFFFFF',
    cardKickerColor: '#818CF8',
    badgeBg: '#27272A',
    badgeText: '#F4F4F5',
    badgeBorder: 'rgba(255, 255, 255, 0.12)',
    focusLineColor: '#6366F1',
    dockBg: 'rgba(9, 9, 11, 0.96)',
    dockBorder: 'rgba(255, 255, 255, 0.08)',
    dockBtnBg: '#18181B',
    dockBtnText: '#F4F4F5',
    previewSwatch: {
      bg: '#09090B',
      text: '#FFFFFF',
      highlight: '#818CF8',
    },
  },
  light_clean: {
    id: 'light_clean',
    name: 'Light Mode',
    tagline: 'Latar putih bersih dengan abu-abu lembut & aksen Indigo',
    backgroundColor: '#FFFFFF',
    bgRgb: '255, 255, 255',
    textColor: '#09090B',
    highlightColor: '#4F46E5', // Indigo 600
    accentColor: '#4F46E5', // Indigo 600
    accentText: '#4F46E5', // Indigo 600
    secondaryTextColor: '#71717A',
    cardBg: '#F4F4F5', // Abu-abu lembut (Zinc 100)
    cardBorder: 'rgba(24, 24, 27, 0.09)', // Garis tepi semi-transparan elegan
    cardTextColor: '#09090B',
    cardKickerColor: '#4F46E5',
    badgeBg: '#FFFFFF',
    badgeText: '#27272A',
    badgeBorder: 'rgba(24, 24, 27, 0.11)',
    focusLineColor: '#4F46E5',
    dockBg: 'rgba(244, 244, 245, 0.96)',
    dockBorder: 'rgba(24, 24, 27, 0.08)',
    dockBtnBg: '#FFFFFF',
    dockBtnText: '#18181B',
    previewSwatch: {
      bg: '#FFFFFF',
      text: '#09090B',
      highlight: '#4F46E5',
    },
  },
};

const THEME_STORAGE_KEY = 'gagaswara_prompter_theme';

export function normalizePrompterThemeId(themeId?: string | null): TeleprompterThemeId {
  if (themeId === 'light_clean') return 'light_clean';
  return 'dark_pro';
}

export function getStoredPrompterTheme(): TeleprompterTheme {
  try {
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(THEME_STORAGE_KEY);
      return TELEPROMPTER_THEMES[normalizePrompterThemeId(stored)];
    }
  } catch {
    // fallback
  }
  return TELEPROMPTER_THEMES.dark_pro;
}

export function saveStoredPrompterTheme(themeId: TeleprompterThemeId | string): TeleprompterTheme {
  const normalized = normalizePrompterThemeId(themeId);
  const selected = TELEPROMPTER_THEMES[normalized];
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, selected.id);
    }
  } catch {
    // fallback
  }
  return selected;
}
