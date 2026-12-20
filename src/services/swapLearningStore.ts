/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Persistensi lokal pembelajaran swap manual (Gelombang 3).
 *
 * Menyimpan `SwapLearningState` (shared/swapLearning.ts) di localStorage
 * perangkat. Tanpa UI di sini: pencatatan dipanggil dari jalur swap lokal
 * (`clipcutLocalEngine.gantiKlipSlot`), bias dibaca planner lokal, dan
 * reset/nonaktif tersedia untuk titik sambung UI berikutnya.
 * Storage bisa disuntikkan agar teruji di Node tanpa localStorage.
 */

import {
  emptySwapLearningState,
  recordSwapLearningEvent,
  resetSwapLearning,
  sanitizeSwapLearningState,
  setSwapLearningEnabled,
  type SwapClipDescriptor,
  type SwapLearningState,
  type SwapPattern,
} from '../../shared/swapLearning';

export const SWAP_LEARNING_STORAGE_KEY = 'clipcut_swap_learning_v1';

export interface SwapLearningStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): SwapLearningStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadSwapLearningState(
  storage: SwapLearningStorage | null = defaultStorage()
): SwapLearningState {
  if (!storage) return emptySwapLearningState();
  try {
    const raw = storage.getItem(SWAP_LEARNING_STORAGE_KEY);
    if (!raw) return emptySwapLearningState();
    return sanitizeSwapLearningState(JSON.parse(raw));
  } catch {
    return emptySwapLearningState();
  }
}

export function saveSwapLearningState(
  state: SwapLearningState,
  storage: SwapLearningStorage | null = defaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(SWAP_LEARNING_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // kuota localStorage penuh: pembelajaran swap bersifat opsional
  }
}

/** Mencatat satu swap manual pengguna; mengembalikan state terbaru. */
export function recordSwapLearning(
  input: {
    pattern: SwapPattern;
    preferred: SwapClipDescriptor;
    rejected?: SwapClipDescriptor | null;
  },
  storage: SwapLearningStorage | null = defaultStorage()
): SwapLearningState {
  const next = recordSwapLearningEvent(loadSwapLearningState(storage), input);
  saveSwapLearningState(next, storage);
  return next;
}

/** Menghapus semua pembelajaran swap (status aktif/nonaktif dipertahankan). */
export function resetSwapLearningStore(
  storage: SwapLearningStorage | null = defaultStorage()
): SwapLearningState {
  const next = resetSwapLearning(loadSwapLearningState(storage));
  saveSwapLearningState(next, storage);
  return next;
}

/** Mengaktifkan/menonaktifkan bias swap tanpa menghapus data. */
export function setSwapLearningStoreEnabled(
  enabled: boolean,
  storage: SwapLearningStorage | null = defaultStorage()
): SwapLearningState {
  const next = setSwapLearningEnabled(loadSwapLearningState(storage), enabled);
  saveSwapLearningState(next, storage);
  return next;
}
