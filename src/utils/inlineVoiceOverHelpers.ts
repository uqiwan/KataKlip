/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface InlineVoVisibilityInput {
  hasAudio: boolean;
  isGenerating: boolean;
}

/**
 * Mengembalikan true hanya ketika skrip sudah memiliki audio Voice Over
 * atau sedang dalam proses pembuatan Voice Over.
 */
export function shouldShowInlineVoControls(input: InlineVoVisibilityInput): boolean {
  return Boolean(input.hasAudio || input.isGenerating);
}

export interface InlineVoProgressInput {
  isGenerating: boolean;
  generationProgress: number;
  currentTime: number;
  duration: number;
}

/**
 * Menghitung persentase bar progres inline VO (0 - 100):
 * - Saat generating: mengikuti generationProgress
 * - Saat audio siap/diputar: mengikuti rasio currentTime / duration
 */
export function computeInlineVoProgressPercent(input: InlineVoProgressInput): number {
  if (input.isGenerating) {
    const pct = Number.isFinite(input.generationProgress) ? input.generationProgress : 0;
    return Math.max(0, Math.min(100, Math.round(pct)));
  }
  if (!Number.isFinite(input.duration) || input.duration <= 0) {
    return 0;
  }
  const safeCurrent = Number.isFinite(input.currentTime) ? Math.max(0, input.currentTime) : 0;
  return Math.max(0, Math.min(100, Math.round((safeCurrent / input.duration) * 1000) / 10));
}

export function formatVoTimeShort(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const totalSec = Math.floor(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatVoMmDd(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const totalSec = Math.floor(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatVoSecondsLabel(seconds: number): string {
  return formatVoMmDd(seconds);
}

export function computeVoDurationDisplay(
  currentTime: number,
  duration: number
): {
  currentSec: number;
  totalSec: number;
  currentLabel: string;
  totalLabel: string;
} {
  const totalSec =
    Number.isFinite(duration) && duration > 0 ? Math.max(1, Math.round(duration)) : 0;
  const rawCurrent =
    Number.isFinite(currentTime) && currentTime > 0 ? Math.floor(currentTime) : 0;
  const currentSec = totalSec > 0 ? Math.min(totalSec, rawCurrent) : 0;
  return {
    currentSec,
    totalSec,
    currentLabel: formatVoMmDd(currentSec),
    totalLabel: formatVoMmDd(totalSec),
  };
}

export type InlineVoErrorKind = 'quota' | 'missing_key' | 'generic';

export function classifyVoiceOverError(err: any): {
  kind: InlineVoErrorKind;
  message: string;
} {
  const rawMessage = String(err?.message || '').trim();
  const isQuota =
    Boolean(err?.isQuotaExhausted) ||
    err?.status === 429 ||
    rawMessage.includes('TOKEN_QUOTA_EXHAUSTED') ||
    rawMessage.includes('RESOURCE_EXHAUSTED');
  if (isQuota) {
    return {
      kind: 'quota',
      message: 'Batas kuota API Google AI Studio tercapai. Silakan tambah/ganti API Key atau coba sebentar lagi.',
    };
  }

  const isMissingKey =
    Boolean(err?.isMissingKey) ||
    err?.status === 401 ||
    rawMessage.includes('API Key Google AI Studio belum diatur');
  if (isMissingKey) {
    return {
      kind: 'missing_key',
      message: rawMessage || 'API Key Google AI Studio belum diatur. Silakan atur API Key terlebih dahulu.',
    };
  }

  return {
    kind: 'generic',
    message: rawMessage || 'Gagal membuat audio Voice Over.',
  };
}

// Koordinasi pemutaran audio agar hanya 1 SkripCard yang aktif memutar audio dalam satu waktu
type PauseListener = () => void;
let activePauseHandler: PauseListener | null = null;

export function claimActiveInlineVoPlayer(pauseHandler: PauseListener): void {
  if (activePauseHandler && activePauseHandler !== pauseHandler) {
    try {
      activePauseHandler();
    } catch {
      // Abaikan jika listener sebelumnya sudah unmount
    }
  }
  activePauseHandler = pauseHandler;
}

export function releaseActiveInlineVoPlayer(pauseHandler: PauseListener): void {
  if (activePauseHandler === pauseHandler) {
    activePauseHandler = null;
  }
}

export type ScriptPanelTab = 'info' | 'refine' | 'overlay' | 'caption';

/**
 * Memastikan hanya satu panel bawah header SkripCard yang terbuka pada satu waktu.
 * Mengklik tab yang sedang aktif akan menutupnya; mengklik tab lain langsung beralih ke tab baru.
 */
export function toggleScriptPanel(
  current: ScriptPanelTab | null,
  target: ScriptPanelTab
): ScriptPanelTab | null {
  return current === target ? null : target;
}

/**
 * Mengambil hanya 1 teks overlay terbaik untuk ditampilkan secara ringkas.
 */
export function resolveBestOverlayHook(
  primaryText?: string | null,
  alternatives?: string[] | null
): string {
  const firstAlt = Array.isArray(alternatives)
    ? alternatives.find((item) => typeof item === 'string' && item.trim().length > 0)
    : undefined;
  if (firstAlt) return firstAlt.trim();
  return (primaryText || '').trim();
}

/**
 * Menentukan apakah panel aktif SkripCard tampil di atas "Teks Skrip" (di bawah bar tombol atas).
 * Khusus Jalur Konten Kreator: tombol Teks Overlay & Caption berada di bar atas sehingga dialognya
 * selalu tampil di bawah tombol tersebut dan di atas Teks Skrip, sedangkan Info & Sempurnakan AI
 * tetap di bawah Teks Skrip dekat tombol pemicunya.
 */
export function shouldRenderScriptPanelAboveNarration(
  activePanel: ScriptPanelTab | null,
  isCreatorMode: boolean
): boolean {
  if (!activePanel) return false;
  if (!isCreatorMode) return true;
  return activePanel === 'overlay' || activePanel === 'caption';
}

/**
 * Menentukan jalur tujuan saat pengguna menekan menu "Riwayat" pada Menu Akun & Pengaturan.
 * Selalu mengarah ke halaman Scan Input jalur aktif (atau jalur yang memiliki riwayat saat di ModeSelector).
 */
export function resolveHistoryNavigationMode(
  activeMode: 'affiliate' | 'creator' | null,
  affiliateHistoryCount: number,
  creatorHistoryCount: number
): 'affiliate' | 'creator' {
  if (activeMode === 'creator' || activeMode === 'affiliate') {
    return activeMode;
  }
  if (affiliateHistoryCount > 0 && creatorHistoryCount === 0) {
    return 'affiliate';
  }
  return 'creator';
}

export function getVoGenerationStageLabel(progressPct: number): string {
  if (!Number.isFinite(progressPct) || progressPct < 28) {
    return 'Menyiapkan narasi & intonasi...';
  }
  if (progressPct < 75) {
    return 'Mensintesis vokal AI...';
  }
  return 'Menyempurnakan kualitas audio...';
}

export type InlineVoSyncStatus = 'none' | 'synced' | 'settings_changed' | 'text_changed';

export function evaluateInlineVoSyncStatus(input: {
  hasAudio: boolean;
  audioSettingsSignature?: string;
  currentSettingsSignature?: string;
  audioSourceTextHash?: string;
  currentSourceTextHash?: string;
  hasDifferentTextCached?: boolean;
}): {
  status: InlineVoSyncStatus;
  noticeMessage: string | null;
} {
  if (!input.hasAudio) {
    if (input.hasDifferentTextCached) {
      return {
        status: 'text_changed',
        noticeMessage:
          'Naskah skrip berubah — buat audio baru agar suara sesuai teks terbaru.',
      };
    }
    return { status: 'none', noticeMessage: null };
  }

  if (
    input.audioSourceTextHash &&
    input.currentSourceTextHash &&
    input.audioSourceTextHash !== input.currentSourceTextHash
  ) {
    return {
      status: 'text_changed',
      noticeMessage:
        'Naskah skrip berubah — klik Buat Ulang agar suara sesuai teks terbaru.',
    };
  }

  if (
    input.audioSettingsSignature &&
    input.currentSettingsSignature &&
    input.audioSettingsSignature !== input.currentSettingsSignature
  ) {
    return {
      status: 'settings_changed',
      noticeMessage:
        'Pengaturan suara berubah — klik Buat Ulang untuk memperbarui hasil audio.',
    };
  }

  return { status: 'synced', noticeMessage: null };
}
