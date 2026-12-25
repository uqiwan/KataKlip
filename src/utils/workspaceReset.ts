/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { clipcutApi } from '../services/clipcutApi';
import { clearAllLocalClipcutData } from '../services/clipcutLocalDb';
import { clearAllSavedProducts } from '../services/productLibraryService';
import { clearVoiceOverCache } from './voiceOverCache';

export const ALWAYS_FRESH_SESSION_KEY = 'kataklip_always_fresh_on_new_session';
const FRESH_SESSION_TAB_APPLIED_KEY = 'kataklip_fresh_session_applied_tab_v1';
export const BUILD_RELOAD_GUARD_KEY = 'kataklip_reloaded_build_id';
export const OPEN_FRESH_RESET_MODAL_EVENT = 'kataklip:open-fresh-reset-modal';

const WORKING_SESSION_KEYS = [
  'gagaswara_creator_active_project',
  'gagaswara_active_mode',
];

const SAVED_PROJECT_AND_HISTORY_KEYS = [
  'affiliate_script_lab_history',
  'affiliate_script_lab_pinned_history',
  'gagaswara_creator_history',
  'gagaswara_pinned_creator_history',
  'gagaswara_creator_projects',
  'kataklip_pinned_campaigns_v1',
  'kataklip_product_library_fallback_v1',
  'gagaswara_focusflow_tasks_v1',
  'gagaswara_focusflow_habits_v1',
];

export function getAlwaysFreshPreference(): boolean {
  try {
    return localStorage.getItem(ALWAYS_FRESH_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function setAlwaysFreshPreference(enabled: boolean): void {
  try {
    if (enabled) {
      localStorage.setItem(ALWAYS_FRESH_SESSION_KEY, '1');
    } else {
      localStorage.removeItem(ALWAYS_FRESH_SESSION_KEY);
    }
  } catch {
    // ignore storage limits
  }
}

export function clearBrowserFormAndTempStorage(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      for (const key of WORKING_SESSION_KEYS) {
        try {
          localStorage.removeItem(key);
        } catch {
          // ignore
        }
      }
      try {
        const toRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith('kataklip_upload_ckpt_')) {
            toRemove.push(k);
          }
        }
        for (const k of toRemove) {
          localStorage.removeItem(k);
        }
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore blocked storage
  }
}

export async function clearBrowserProjectsAndMediaStorage(): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') {
      for (const key of SAVED_PROJECT_AND_HISTORY_KEYS) {
        try {
          localStorage.removeItem(key);
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore blocked storage
  }
  await Promise.allSettled([
    clearAllLocalClipcutData(),
    clearAllSavedProducts(),
    clearVoiceOverCache(),
  ]);
}

export async function purgeBrowserCachesAndServiceWorkers(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.allSettled(regs.map((r) => r.unregister()));
    }
  } catch {
    // ignore
  }
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.allSettled(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // ignore
  }
}

/**
 * Dijalankan sekali secara sinkron sebelum inisialisasi state React utama saat aplikasi dibuka.
 * - Jika URL memiliki `?fresh=1` (atau `alwaysFresh` aktif pada tab baru), hapus sesi form aktif
 *   dan checkpoint unggahan sementara tanpa menghapus proyek tersimpan milik pengguna.
 */
export function applyStartupFreshResetIfNeeded(): { applied: boolean; reason: 'url' | 'pref' | null } {
  if (typeof window === 'undefined') return { applied: false, reason: null };

  let reason: 'url' | 'pref' | null = null;
  try {
    const url = new URL(window.location.href);
    const freshParam = url.searchParams.get('fresh');
    if (freshParam === '1' || freshParam === 'true') {
      reason = 'url';
      url.searchParams.delete('fresh');
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(null, '', nextUrl);
    } else if (getAlwaysFreshPreference()) {
      const alreadyAppliedThisTab = sessionStorage.getItem(FRESH_SESSION_TAB_APPLIED_KEY) === '1';
      if (!alreadyAppliedThisTab) {
        reason = 'pref';
      }
    }

    if (reason) {
      clearBrowserFormAndTempStorage();
      sessionStorage.setItem(FRESH_SESSION_TAB_APPLIED_KEY, '1');
      return { applied: true, reason };
    }
  } catch {
    // ignore URL/sessionStorage failures
  }

  return { applied: false, reason: null };
}

export interface WorkspaceFreshResetOptions {
  clearBrowserTemp: boolean;
  clearBrowserProjectsAndMedia: boolean;
  resetServerWorkspace: boolean;
  clearCloudAndSignOut: boolean;
  cloudUid?: string | null;
  onClearCloudHistory?: (uid: string) => Promise<void>;
  onSignOutCloud?: () => Promise<void>;
  serverConnected?: boolean;
}

export interface WorkspaceFreshResetResult {
  clearedServer: boolean;
  clearedBrowserTemp: boolean;
  clearedBrowserProjectsAndMedia: boolean;
  clearedCloud: boolean;
  errors: string[];
}

export async function executeWorkspaceFreshReset(
  opts: WorkspaceFreshResetOptions
): Promise<WorkspaceFreshResetResult> {
  const errors: string[] = [];
  let clearedServer = false;
  let clearedBrowserTemp = false;
  let clearedBrowserProjectsAndMedia = false;
  let clearedCloud = false;

  if (opts.resetServerWorkspace && opts.serverConnected) {
    try {
      await clipcutApi.resetWorkspace();
      clearedServer = true;
    } catch (err: any) {
      errors.push(err?.message || 'Gagal mereset workspace server.');
      return {
        clearedServer,
        clearedBrowserTemp,
        clearedBrowserProjectsAndMedia,
        clearedCloud,
        errors,
      };
    }
  }

  if (opts.clearBrowserTemp) {
    clearBrowserFormAndTempStorage();
    clearedBrowserTemp = true;
  }

  if (opts.clearBrowserProjectsAndMedia) {
    try {
      await clearBrowserProjectsAndMediaStorage();
      clearedBrowserProjectsAndMedia = true;
    } catch (err: any) {
      errors.push(err?.message || 'Sebagian penyimpanan lokal browser gagal dibersihkan.');
    }
  }

  if (opts.clearCloudAndSignOut) {
    if (opts.cloudUid && opts.onClearCloudHistory) {
      try {
        await opts.onClearCloudHistory(opts.cloudUid);
        clearedCloud = true;
      } catch (err: any) {
        errors.push(err?.message || 'Gagal membersihkan riwayat Cloud.');
      }
    }
    if (opts.onSignOutCloud) {
      try {
        await opts.onSignOutCloud();
      } catch (err: any) {
        errors.push(err?.message || 'Gagal keluar dari akun sinkronisasi Cloud.');
      }
    }
  }

  return {
    clearedServer,
    clearedBrowserTemp,
    clearedBrowserProjectsAndMedia,
    clearedCloud,
    errors,
  };
}
