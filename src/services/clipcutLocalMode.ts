/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { hasCustomBackendUrl, isBackendUnavailableError, isMobileApp } from '../utils/api';

const FORCE_LOCAL_CLIPCUT_KEY = 'gagaswara_clipcut_force_local';

let runtimeLocalFallbackReason: string | null = null;
const runtimeFallbackListeners = new Set<() => void>();

function notifyRuntimeFallbackListeners(): void {
  runtimeFallbackListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
}

/**
 * Determines whether ClipCut should run using the local device engine (IndexedDB + WebCodecs/Canvas)
 * instead of calling an external Node.js + FFmpeg backend.
 *
 * - On Android Capacitor APK without a user-configured public backend URL: always true.
 * - Or when explicitly activated / auto-activated after backend FFmpeg/connection failure.
 */
export function isLocalClipcutMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (localStorage.getItem(FORCE_LOCAL_CLIPCUT_KEY) === '1') {
      return true;
    }
  } catch {
    // ignore storage access issues
  }
  if (runtimeLocalFallbackReason) {
    return true;
  }
  return isMobileApp() && !hasCustomBackendUrl();
}

export function getRuntimeLocalFallbackReason(): string | null {
  return runtimeLocalFallbackReason;
}

export function isLoopbackDesktopHost(): boolean {
  if (typeof window === 'undefined' || isMobileApp()) return false;
  const host = String(window.location?.hostname || '').toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

export interface ClipcutActiveEngineInfo {
  mode: 'server' | 'local';
  reason: 'server_active' | 'forced' | 'mobile_standalone' | 'fallback';
  label: string;
  description: string;
}

export function getActiveClipcutEngineInfo(): ClipcutActiveEngineInfo {
  if (isLocalClipcutForced()) {
    return {
      mode: 'local',
      reason: 'forced',
      label: 'Mode Lokal Browser (Paksa)',
      description: 'Dipaksa melalui Pengaturan. Matikan di Pengaturan untuk memakai Server FFmpeg + AI.',
    };
  }
  if (runtimeLocalFallbackReason) {
    return {
      mode: 'local',
      reason: 'fallback',
      label: 'Mode Lokal Browser (Fallback)',
      description: runtimeLocalFallbackReason,
    };
  }
  if (isMobileApp() && !hasCustomBackendUrl()) {
    return {
      mode: 'local',
      reason: 'mobile_standalone',
      label: 'Mode Lokal Perangkat (APK)',
      description: 'Berjalan mandiri di perangkat. Hubungkan URL Server MacBook di Pengaturan untuk FFmpeg penuh.',
    };
  }
  return {
    mode: 'server',
    reason: 'server_active',
    label: 'Server FFmpeg + AI',
    description: 'Menggunakan mesin penuh Node.js + FFmpeg + AI Temporal Video di server.',
  };
}

export function setRuntimeLocalFallback(reason: string | null): void {
  const normalized = reason ? String(reason).trim() : null;
  // Prevent silent downgrade to browser Canvas mode on desktop localhost unless FFmpeg itself is missing
  if (
    normalized &&
    isLoopbackDesktopHost() &&
    !/ffmpeg/i.test(normalized)
  ) {
    return;
  }
  if (runtimeLocalFallbackReason === normalized) return;
  runtimeLocalFallbackReason = normalized;
  notifyRuntimeFallbackListeners();
}

export function subscribeRuntimeLocalFallback(cb: () => void): () => void {
  runtimeFallbackListeners.add(cb);
  return () => {
    runtimeFallbackListeners.delete(cb);
  };
}

export function isLocalClipcutForced(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(FORCE_LOCAL_CLIPCUT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setForceLocalClipcutMode(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (enabled) {
      localStorage.setItem(FORCE_LOCAL_CLIPCUT_KEY, '1');
    } else {
      localStorage.removeItem(FORCE_LOCAL_CLIPCUT_KEY);
    }
  } catch {
    // ignore storage errors
  }
  if (!enabled) {
    setRuntimeLocalFallback(null);
  }
}

export function isFfmpegMissingError(err: any): boolean {
  if (!err) return false;
  if (err?.code === 'FFMPEG_NOT_AVAILABLE' || err?.status === 503) return true;
  const msg = String(err?.message || err || '');
  return /FFMPEG_NOT_AVAILABLE|spawn\s+(?:ffmpeg|ffprobe)\s+ENOENT|ENOENT.*(?:ffmpeg|ffprobe)/i.test(msg);
}

export function isNetworkOrFetchFailure(err: any): boolean {
  if (!err) return false;
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    isBackendUnavailableError(err) ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('network request failed') ||
    msg.includes('err_connection') ||
    msg.includes('err_name_not_resolved')
  );
}
