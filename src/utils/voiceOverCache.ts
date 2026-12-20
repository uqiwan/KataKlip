/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { PresetVoiceId, VoiceOverSettings } from '../types/voiceOver';
import { normalizeVoiceOverPronunciationRules } from './voiceOverPrompts';

export type CachedSrtMethod =
  | 'gemini_audio_align'
  | 'ffmpeg_silence_align'
  | 'client_fallback';

export interface CachedVoiceOverEntry {
  cacheKey: string;
  sourceTextHash: string;
  settingsSignature?: string;
  voText: string;
  audioBlob: Blob;
  voiceUsed: PresetVoiceId;
  modelUsed: string;
  replicationMode: 'preset' | 'audio_analysis_voice_design';
  createdAt: number;
  updatedAt: number;
  lastAccessedAt?: number;
  srtText?: string;
  cueSegmentMap?: number[];
  srtMethod?: CachedSrtMethod;
  srtSourceTextHash?: string;
  srtSettingsSignature?: string;
  srtUpdatedAt?: number;
  isManualUnique?: boolean;
  waveId?: string;
  pinned?: boolean;
}

export interface VoiceOverCacheKeyInput {
  scriptId?: string;
  scriptNumber?: number;
  productName?: string;
  sourceText: string;
}

const DB_NAME = 'gagaswara_voice_over_db';
const DB_VERSION = 1;
const STORE_NAME = 'generated_voice_overs';
const MAX_CACHED_ENTRIES = 300;
const LRU_TOUCH_INTERVAL_MS = 6 * 60 * 60 * 1000;

const memoryCache = new Map<string, CachedVoiceOverEntry>();

export function normalizeVoiceOverSourceText(text: string): string {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export function hashVoiceOverText(text: string): string {
  const normalized = normalizeVoiceOverSourceText(text);
  let h1 = 0xdeadbeef ^ normalized.length;
  let h2 = 0x41c6ce57 ^ normalized.length;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function buildVoiceOverCacheKey(input: VoiceOverCacheKeyInput): string {
  const cleanId = (input.scriptId || '').trim();
  if (cleanId) {
    return `script:${cleanId}`;
  }
  const prod = normalizeVoiceOverSourceText(input.productName || '');
  const src = normalizeVoiceOverSourceText(input.sourceText || '');
  return `concept:${input.scriptNumber ?? 0}:${hashVoiceOverText(`${prod}::${src}`)}`;
}

export function buildVoiceOverSettingsSignature(
  settings: Partial<VoiceOverSettings>
): string {
  const rulesSig = normalizeVoiceOverPronunciationRules(settings.pronunciationRules)
    .map((r) => `${r.term.toLowerCase()}=${r.spokenAs.toLowerCase()}`)
    .sort()
    .join(',');
  return [
    settings.voiceMode || 'preset',
    settings.selectedPresetVoice || 'Puck',
    settings.voiceMode === 'personal' ? settings.selectedPersonalProfileId || '' : '',
    settings.style || 'review_jujur_ekspresif',
    settings.pace || 'normal_natural',
    settings.accent || 'netral_indonesia',
    rulesSig,
  ].join('|');
}

export function shouldUseCachedVoiceOver(
  entry: CachedVoiceOverEntry | null | undefined,
  sourceText: string,
  expectedSettingsSignature?: string
): boolean {
  if (!entry || !entry.audioBlob || entry.audioBlob.size <= 0) {
    return false;
  }
  if (entry.sourceTextHash !== hashVoiceOverText(sourceText)) {
    return false;
  }
  if (entry.isManualUnique) {
    return true;
  }
  if (
    expectedSettingsSignature &&
    entry.settingsSignature &&
    entry.settingsSignature !== expectedSettingsSignature
  ) {
    return false;
  }
  return true;
}

export function shouldUseCachedSrt(
  entry: CachedVoiceOverEntry | null | undefined,
  sourceText: string,
  expectedSettingsSignature?: string,
  options?: { allowClientFallback?: boolean }
): boolean {
  if (!entry || !entry.srtText || !entry.srtText.trim()) {
    return false;
  }
  const expectedHash = hashVoiceOverText(sourceText);
  const entryTextHash = entry.srtSourceTextHash || entry.sourceTextHash;
  if (entryTextHash !== expectedHash) {
    return false;
  }
  if (!options?.allowClientFallback && entry.srtMethod === 'client_fallback') {
    return false;
  }
  if (entry.isManualUnique) {
    return true;
  }
  const entrySig = entry.srtSettingsSignature || entry.settingsSignature;
  if (expectedSettingsSignature && entrySig && entrySig !== expectedSettingsSignature) {
    return false;
  }
  return true;
}

export async function estimateWavBlobDurationSeconds(blob: Blob): Promise<number> {
  try {
    if (!blob || blob.size < 44) return 0;
    const headerSlice = blob.slice(0, Math.min(blob.size, 4096));
    const buf = await headerSlice.arrayBuffer();
    if (buf.byteLength < 44) return 0;
    const view = new DataView(buf);
    const readTag = (offset: number) =>
      String.fromCharCode(
        view.getUint8(offset),
        view.getUint8(offset + 1),
        view.getUint8(offset + 2),
        view.getUint8(offset + 3)
      );
    if (readTag(0) !== 'RIFF' || readTag(8) !== 'WAVE') {
      return 0;
    }

    let byteRate = view.getUint32(28, true);
    let dataSize = Math.max(0, blob.size - 44);
    let offset = 12;
    while (offset + 8 <= buf.byteLength) {
      const chunkId = readTag(offset);
      const chunkSize = view.getUint32(offset + 4, true);
      if (chunkId === 'fmt ' && offset + 20 <= buf.byteLength) {
        const fmtByteRate = view.getUint32(offset + 16, true);
        if (fmtByteRate > 0) byteRate = fmtByteRate;
      } else if (chunkId === 'data') {
        if (chunkSize > 0) dataSize = chunkSize;
        break;
      }
      offset += 8 + chunkSize + (chunkSize % 2);
    }

    if (byteRate <= 0 || dataSize <= 0) return 0;
    return dataSize / byteRate;
  } catch {
    return 0;
  }
}

function openVoiceOverDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'cacheKey' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function pruneOldEntries(db: IDBDatabase): Promise<void> {
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const allReq = store.getAll();
    await new Promise<void>((resolve) => {
      allReq.onsuccess = () => {
        const items = (allReq.result || []) as CachedVoiceOverEntry[];
        if (items.length > MAX_CACHED_ENTRIES) {
          const evictable = items
            .filter((item) => !item.pinned && !item.waveId)
            .sort(
              (a, b) =>
                (b.lastAccessedAt || b.updatedAt || b.createdAt || 0) -
                (a.lastAccessedAt || a.updatedAt || a.createdAt || 0)
            );
          const protectedCount = items.length - evictable.length;
          const allowedEvictable = Math.max(0, MAX_CACHED_ENTRIES - protectedCount);
          for (const stale of evictable.slice(allowedEvictable)) {
            store.delete(stale.cacheKey);
            memoryCache.delete(stale.cacheKey);
          }
        }
        resolve();
      };
      allReq.onerror = () => resolve();
    });
  } catch {
    // Ignore prune errors silently
  }
}

export async function saveCachedVoiceOver(entry: CachedVoiceOverEntry): Promise<void> {
  memoryCache.set(entry.cacheKey, entry);

  // Enforce memory cache limit (never evict pinned/wave-protected entries)
  if (memoryCache.size > MAX_CACHED_ENTRIES) {
    const oldestEvictable = [...memoryCache.values()]
      .filter((e) => !e.pinned && !e.waveId)
      .sort(
        (a, b) =>
          (a.lastAccessedAt || a.updatedAt || a.createdAt || 0) -
          (b.lastAccessedAt || b.updatedAt || b.createdAt || 0)
      );
    const excess = memoryCache.size - MAX_CACHED_ENTRIES;
    for (const stale of oldestEvictable.slice(0, excess)) {
      memoryCache.delete(stale.cacheKey);
    }
  }

  const db = await openVoiceOverDb();
  if (!db) return;

  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
    await pruneOldEntries(db);
  } catch {
    // Fallback remains in memoryCache
  } finally {
    try {
      db.close();
    } catch {}
  }
}

export async function saveCachedVoiceOverSrt(params: {
  cacheKey: string;
  sourceText: string;
  settingsSignature?: string;
  srtText: string;
  cueSegmentMap?: number[];
  srtMethod: CachedSrtMethod;
}): Promise<CachedVoiceOverEntry | null> {
  const rawSrt = String(params.srtText || '');
  if (!params.cacheKey || !rawSrt.trim()) return null;

  const existing = await loadCachedVoiceOver(params.cacheKey);
  if (!existing) return null;

  const now = Date.now();
  const updated: CachedVoiceOverEntry = {
    ...existing,
    srtText: rawSrt,
    ...(params.cueSegmentMap && params.cueSegmentMap.length > 0
      ? { cueSegmentMap: params.cueSegmentMap }
      : { cueSegmentMap: undefined }),
    srtMethod: params.srtMethod,
    srtSourceTextHash: hashVoiceOverText(params.sourceText),
    ...(params.settingsSignature
      ? { srtSettingsSignature: params.settingsSignature }
      : existing.settingsSignature
        ? { srtSettingsSignature: existing.settingsSignature }
        : {}),
    srtUpdatedAt: now,
    lastAccessedAt: now,
  };
  await saveCachedVoiceOver(updated);
  return updated;
}

export async function loadCachedVoiceOver(
  cacheKey: string
): Promise<CachedVoiceOverEntry | null> {
  const now = Date.now();
  const memHit = memoryCache.get(cacheKey);
  if (memHit && memHit.audioBlob && memHit.audioBlob.size > 0) {
    const lastSeen = memHit.lastAccessedAt || memHit.updatedAt || memHit.createdAt || 0;
    if (now - lastSeen > LRU_TOUCH_INTERVAL_MS) {
      const touched = { ...memHit, lastAccessedAt: now };
      memoryCache.set(cacheKey, touched);
      void saveCachedVoiceOver(touched);
      return touched;
    }
    return memHit;
  }

  const db = await openVoiceOverDb();
  if (!db) return null;

  try {
    const result = await new Promise<CachedVoiceOverEntry | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(cacheKey);
      req.onsuccess = () => {
        const val = req.result as CachedVoiceOverEntry | undefined;
        if (val && val.audioBlob && val.audioBlob.size > 0) {
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
    if (result) {
      const lastSeen = result.lastAccessedAt || result.updatedAt || result.createdAt || 0;
      if (now - lastSeen > LRU_TOUCH_INTERVAL_MS) {
        const touched = { ...result, lastAccessedAt: now };
        memoryCache.set(cacheKey, touched);
        void saveCachedVoiceOver(touched);
        return touched;
      }
      memoryCache.set(cacheKey, result);
    }
    return result;
  } catch {
    return null;
  } finally {
    try {
      db.close();
    } catch {}
  }
}

export async function clearVoiceOverCache(): Promise<void> {
  memoryCache.clear();
  const db = await openVoiceOverDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  } finally {
    try {
      db.close();
    } catch {}
  }
}
