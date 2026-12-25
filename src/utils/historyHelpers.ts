/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { HistorySession, ScriptItem } from '../types/index.ts';

export function createHistorySessionId(): string {
  return `session-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Deduplicates scripts within a single session while preserving order.
 */
export function deduplicateSessionScripts(scripts: ScriptItem[]): ScriptItem[] {
  const seenIds = new Set<string>();
  const result: ScriptItem[] = [];

  for (const script of scripts) {
    if (!script) continue;
    const key = script.id ? `id:${script.id}` : `title:${script.title}`;
    if (seenIds.has(key)) continue;
    seenIds.add(key);
    result.push(script);
  }

  return result;
}

/**
 * Inserts or updates a HistorySession in-place by its session ID.
 * Ensures editing, refining, or adding extras to scripts within an active session
 * updates the single existing session instead of spawning duplicate sessions.
 */
export function upsertHistorySession(
  history: HistorySession[],
  incoming: HistorySession,
  maxSessions = 30,
  pinnedIds?: Iterable<string>
): HistorySession[] {
  const cleanScripts = deduplicateSessionScripts(incoming.scripts || []);
  const normalized: HistorySession = {
    ...incoming,
    scriptCount: cleanScripts.length,
    scripts: cleanScripts,
  };

  const withoutDuplicateId = history.filter((s) => s.id !== normalized.id);
  const updated = [normalized, ...withoutDuplicateId];
  updated.sort((a, b) => b.timestamp - a.timestamp);
  if (updated.length <= maxSessions) {
    return updated;
  }

  const pinnedSet = new Set(pinnedIds || []);
  if (pinnedSet.size === 0) {
    return updated.slice(0, maxSessions);
  }

  const pinnedItems = updated.filter((s) => pinnedSet.has(s.id));
  const unpinnedItems = updated.filter((s) => !pinnedSet.has(s.id));
  const remainingSlots = Math.max(0, maxSessions - pinnedItems.length);
  return [...pinnedItems, ...unpinnedItems.slice(0, remainingSlots)].sort(
    (a, b) => b.timestamp - a.timestamp
  );
}

/**
 * Merges cloud and local history sessions without creating duplicate IDs.
 */
export function mergeHistorySessions(
  cloudSessions: HistorySession[],
  localSessions: HistorySession[],
  maxSessions = 30
): HistorySession[] {
  const byId = new Map<string, HistorySession>();

  for (const item of cloudSessions) {
    if (item && item.id) {
      byId.set(item.id, item);
    }
  }
  for (const item of localSessions) {
    if (item && item.id && !byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, maxSessions);
}

export function removeHistorySession(
  history: HistorySession[],
  sessionId: string
): HistorySession[] {
  return history.filter((s) => s.id !== sessionId);
}

export function renameHistorySession(
  history: HistorySession[],
  sessionId: string,
  newName: string
): HistorySession[] {
  const trimmed = newName.trim();
  if (!trimmed) return history;
  return history.map((s) =>
    s.id === sessionId
      ? {
          ...s,
          productName: trimmed,
          productBrief: s.productBrief
            ? { ...s.productBrief, name: trimmed }
            : s.productBrief,
        }
      : s
  );
}

export type HistorySortOption = 'newest' | 'oldest' | 'name_asc' | 'scripts_desc';

export type HistoryTimeGroup = 'Hari Ini' | 'Kemarin' | '7 Hari Terakhir' | 'Lebih Lama';

export function getHistoryTimeGroup(timestamp: number, now = Date.now()): HistoryTimeGroup {
  const target = new Date(timestamp);
  const current = new Date(now);
  const startOfToday = new Date(current.getFullYear(), current.getMonth(), current.getDate()).getTime();
  const startOfTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const diffDays = Math.floor((startOfToday - startOfTarget) / (24 * 60 * 60 * 1000));

  if (diffDays <= 0) return 'Hari Ini';
  if (diffDays === 1) return 'Kemarin';
  if (diffDays <= 7) return '7 Hari Terakhir';
  return 'Lebih Lama';
}

export function formatHistoryRelativeTime(timestamp: number, now = Date.now()): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return 'Baru saja';
  const diffMs = Math.max(0, now - timestamp);
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Baru saja';
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24 && getHistoryTimeGroup(timestamp, now) === 'Hari Ini') {
    return `${diffHours} jam lalu`;
  }
  try {
    const d = new Date(timestamp);
    return d.toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Baru saja';
  }
}

export const AFFILIATE_PINNED_STORAGE_KEY = 'gagaswara_pinned_affiliate_history';

export function loadPinnedHistoryIds(storageKey: string): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function savePinnedHistoryIds(storageKey: string, ids: string[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(storageKey, JSON.stringify(Array.from(new Set(ids))));
  } catch {
    // ignore storage errors
  }
}

export function togglePinnedHistoryId(ids: string[], sessionId: string): string[] {
  return ids.includes(sessionId) ? ids.filter((id) => id !== sessionId) : [sessionId, ...ids];
}

export function formatHistoryScriptCount(count: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  return `${String(safe).padStart(2, '0')} Skrip`;
}

export function filterAndSortHistory(
  history: HistorySession[],
  query: string,
  sortBy: HistorySortOption = 'newest'
): HistorySession[] {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? history.filter(
        (item) =>
          item.productName.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          (item.productBrief?.platform || '').toLowerCase().includes(q) ||
          item.scripts.some(
            (s) =>
              s.title.toLowerCase().includes(q) ||
              s.angle.toLowerCase().includes(q) ||
              (s.voiceoverOnly || '').toLowerCase().includes(q)
          )
      )
    : [...history];

  filtered.sort((a, b) => {
    switch (sortBy) {
      case 'oldest':
        return a.timestamp - b.timestamp;
      case 'name_asc':
        return a.productName.localeCompare(b.productName, 'id-ID', { sensitivity: 'base' });
      case 'scripts_desc': {
        const diff = (b.scripts?.length ?? b.scriptCount ?? 0) - (a.scripts?.length ?? a.scriptCount ?? 0);
        return diff !== 0 ? diff : b.timestamp - a.timestamp;
      }
      case 'newest':
      default:
        return b.timestamp - a.timestamp;
    }
  });

  return filtered;
}

export function removeHistorySessions(
  history: HistorySession[],
  sessionIds: string[]
): HistorySession[] {
  if (sessionIds.length === 0) return history;
  const toDelete = new Set(sessionIds);
  return history.filter((s) => !toDelete.has(s.id));
}

export function toggleHistorySelection(selectedIds: string[], sessionId: string): string[] {
  if (selectedIds.includes(sessionId)) {
    return selectedIds.filter((id) => id !== sessionId);
  }
  return [...selectedIds, sessionId];
}

export function toggleSelectAllHistory(selectedIds: string[], visibleIds: string[]): string[] {
  if (visibleIds.length === 0) return selectedIds;
  const selectedSet = new Set(selectedIds);
  const allVisibleSelected = visibleIds.every((id) => selectedSet.has(id));
  if (allVisibleSelected) {
    const visibleSet = new Set(visibleIds);
    return selectedIds.filter((id) => !visibleSet.has(id));
  }
  const merged = new Set(selectedIds);
  for (const id of visibleIds) merged.add(id);
  return Array.from(merged);
}

/**
 * Persists an ordered array (newest-first) to localStorage.
 * If storage quota is exceeded, progressively trims the oldest items from the tail
 * until at least the newest entry fits safely.
 */
export function persistJsonWithQuotaPruning<T>(
  storage: Pick<Storage, 'setItem'> | undefined,
  key: string,
  items: T[],
  normalizeItem?: (item: T) => T
): { saved: boolean; persistedCount: number } {
  if (!storage) return { saved: false, persistedCount: 0 };

  const prepared = normalizeItem ? items.map(normalizeItem) : [...items];
  if (prepared.length === 0) {
    try {
      storage.setItem(key, '[]');
      return { saved: true, persistedCount: 0 };
    } catch {
      return { saved: false, persistedCount: 0 };
    }
  }

  let limit = prepared.length;
  while (limit >= 1) {
    const slice = limit === prepared.length ? prepared : prepared.slice(0, limit);
    try {
      storage.setItem(key, JSON.stringify(slice));
      return { saved: true, persistedCount: slice.length };
    } catch {
      if (limit === 1) break;
      const nextLimit = Math.floor(limit * 0.75);
      limit = nextLimit < limit ? Math.max(1, nextLimit) : limit - 1;
    }
  }

  return { saved: false, persistedCount: 0 };
}

export function saveAffiliateHistory(
  history: HistorySession[],
  storageKey = 'affiliate_script_lab_history',
  maxSessions = 30
): { saved: boolean; persistedCount: number } {
  try {
    if (typeof localStorage === 'undefined') return { saved: false, persistedCount: 0 };
    return persistJsonWithQuotaPruning(localStorage, storageKey, history.slice(0, maxSessions));
  } catch {
    return { saved: false, persistedCount: 0 };
  }
}
