import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createHistorySessionId,
  deduplicateSessionScripts,
  filterAndSortHistory,
  formatHistoryRelativeTime,
  formatHistoryScriptCount,
  getHistoryTimeGroup,
  mergeHistorySessions,
  persistJsonWithQuotaPruning,
  removeHistorySession,
  removeHistorySessions,
  renameHistorySession,
  toggleHistorySelection,
  togglePinnedHistoryId,
  toggleSelectAllHistory,
  upsertHistorySession,
} from './historyHelpers.ts';
import type { HistorySession, ScriptItem } from '../types/index.ts';

function makeScript(idx: number, titleOverride?: string): ScriptItem {
  return {
    id: `script-${idx}`,
    title: titleOverride || `Konsep Video #${idx}`,
    angle: 'Problem-Solution',
    persona: 'Profesional',
    differentiator: `Diff ${idx}`,
    hookType: 'Pain-point callout',
    triggers: ['Curiosity'],
    estimatedDurationSeconds: 30,
    spokenWordCount: 70,
    durationStatus: 'ok',
    segments: [],
    voiceoverOnly: `Narasi konsep ${idx}`,
    qualityChecklist: [],
    warnings: [],
  };
}

function makeSession(
  id: string,
  scripts: ScriptItem[],
  ts = Date.now(),
  productName = 'Riliza Serum'
): HistorySession {
  return {
    id,
    timestamp: ts,
    productName,
    category: 'Skincare',
    scriptCount: scripts.length,
    durationSeconds: 30,
    productBrief: {
      name: productName,
      category: 'Skincare',
      description: 'Serum wajah harian',
      features: [],
      benefits: [],
      audience: 'Umum',
      painPoints: [],
      restrictions: [],
      sources: [],
      conflicts: [],
    },
    config: {
      scriptCount: scripts.length,
      durationSeconds: 30,
      style: 'Natural conversational',
      audiencePersona: 'Auto',
      angleMode: 'auto',
      selectedAngles: [],
      hookType: 'Auto',
      demoMethod: 'Auto',
      ctaType: 'Auto',
      sellingIntensity: 'Balanced',
      priceAnchoringEnabled: false,
      urgencyEnabled: false,
      pronouns: 'aku/saya',
    },
    scripts,
  };
}

test('generating 30 concepts creates 1 session and editing/refining all 30 keeps exactly 1 session', () => {
  const scripts30 = Array.from({ length: 30 }, (_, i) => makeScript(i + 1));
  const sessionId = createHistorySessionId();
  let history: HistorySession[] = [];

  // 1. Initial generation creates 1 session with 30 scripts
  history = upsertHistorySession(history, makeSession(sessionId, scripts30, 1000));
  assert.equal(history.length, 1);
  assert.equal(history[0].id, sessionId);
  assert.equal(history[0].scripts.length, 30);
  assert.equal(history[0].scriptCount, 30);

  // 2. Simulate refining or manually editing every single one of the 30 scripts using same sessionId
  let currentScripts = [...scripts30];
  for (let i = 0; i < 30; i++) {
    currentScripts = currentScripts.map((s, idx) =>
      idx === i ? { ...s, title: `Edited ${s.title}` } : s
    );
    history = upsertHistorySession(history, makeSession(sessionId, currentScripts, 1000 + i + 1));
  }

  // Must STILL be 1 session (not 30 sessions!) with 30 updated scripts
  assert.equal(history.length, 1);
  assert.equal(history[0].id, sessionId);
  assert.equal(history[0].scripts.length, 30);
  assert.equal(history[0].scripts[0].title, 'Edited Konsep Video #1');
  assert.equal(history[0].scripts[29].title, 'Edited Konsep Video #30');

  // 3. A second separate generation run creates a 2nd session (20 concepts)
  const session2Id = createHistorySessionId();
  const scripts20 = Array.from({ length: 20 }, (_, i) => makeScript(i + 1));
  history = upsertHistorySession(history, makeSession(session2Id, scripts20, 5000));
  assert.equal(history.length, 2);
  assert.equal(history[0].scripts.length, 20);
  assert.equal(history[1].scripts.length, 30);
});

test('deduplicateSessionScripts and mergeHistorySessions prevent duplicate IDs', () => {
  const s1 = makeScript(1);
  const s2 = makeScript(2);
  const deduped = deduplicateSessionScripts([s1, s1, s2, s2]);
  assert.equal(deduped.length, 2);

  const cloud = [makeSession('sess-a', [s1], 2000)];
  const local = [makeSession('sess-a', [s1, s2], 1500), makeSession('sess-b', [s2], 1800)];
  const merged = mergeHistorySessions(cloud, local);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'sess-a');
  assert.equal(merged[1].id, 'sess-b');

  const afterRemove = removeHistorySession(merged, 'sess-a');
  assert.equal(afterRemove.length, 1);
  assert.equal(afterRemove[0].id, 'sess-b');
});

test('formatHistoryScriptCount pads single digits with leading zero', () => {
  assert.equal(formatHistoryScriptCount(0), '00 Skrip');
  assert.equal(formatHistoryScriptCount(2), '02 Skrip');
  assert.equal(formatHistoryScriptCount(12), '12 Skrip');
});

test('filterAndSortHistory supports search and all 4 sort options', () => {
  const s1 = makeScript(1);
  const s2 = makeScript(2);
  const s3 = makeScript(3);
  const items = [
    makeSession('a', [s1], 1000, 'Zebra Lampu'),
    makeSession('b', [s1, s2, s3], 3000, 'Alpha Tripod'),
    makeSession('c', [s1, s2], 2000, 'Mic Wireless'),
  ];

  assert.deepEqual(
    filterAndSortHistory(items, '', 'newest').map((x) => x.id),
    ['b', 'c', 'a']
  );
  assert.deepEqual(
    filterAndSortHistory(items, '', 'oldest').map((x) => x.id),
    ['a', 'c', 'b']
  );
  assert.deepEqual(
    filterAndSortHistory(items, '', 'name_asc').map((x) => x.id),
    ['b', 'c', 'a']
  );
  assert.deepEqual(
    filterAndSortHistory(items, '', 'scripts_desc').map((x) => x.id),
    ['b', 'c', 'a']
  );
  assert.deepEqual(
    filterAndSortHistory(items, 'tripod', 'newest').map((x) => x.id),
    ['b']
  );
});

test('multi-select and batch removal work for partial and full selection', () => {
  const s1 = makeScript(1);
  const items = [
    makeSession('s1', [s1], 1000, 'Item 1'),
    makeSession('s2', [s1], 2000, 'Item 2'),
    makeSession('s3', [s1], 3000, 'Item 3'),
  ];

  let selected: string[] = [];
  selected = toggleHistorySelection(selected, 's1');
  selected = toggleHistorySelection(selected, 's3');
  assert.deepEqual(selected, ['s1', 's3']);

  selected = toggleHistorySelection(selected, 's1');
  assert.deepEqual(selected, ['s3']);

  selected = toggleSelectAllHistory(selected, ['s1', 's2', 's3']);
  assert.equal(selected.length, 3);

  selected = toggleSelectAllHistory(selected, ['s1', 's2', 's3']);
  assert.equal(selected.length, 0);

  const afterPartial = removeHistorySessions(items, ['s1', 's3']);
  assert.deepEqual(
    afterPartial.map((x) => x.id),
    ['s2']
  );
});

test('persistJsonWithQuotaPruning trims oldest tail items on QuotaExceededError while keeping newest items', () => {
  const store = new Map<string, string>();
  const mockStorage: Pick<Storage, 'setItem'> = {
    setItem(key: string, value: string) {
      if (value.length > 45) {
        const err = new Error('Quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
      store.set(key, value);
    },
  };

  const items = [
    { id: 'newest-1', payload: 'A' },
    { id: 'mid-2', payload: 'B' },
    { id: 'old-3', payload: 'C' },
    { id: 'oldest-4', payload: 'D' },
  ];

  const result = persistJsonWithQuotaPruning(mockStorage, 'test-history-key', items);
  assert.equal(result.saved, true);
  assert.equal(result.persistedCount, 1);
  const persisted = JSON.parse(store.get('test-history-key') || '[]');
  assert.equal(persisted.length, 1);
  assert.equal(persisted[0].id, 'newest-1');

  const emptyResult = persistJsonWithQuotaPruning(mockStorage, 'test-history-key', []);
  assert.equal(emptyResult.saved, true);
  assert.equal(emptyResult.persistedCount, 0);
  assert.equal(store.get('test-history-key'), '[]');
});

test('upsertHistorySession protects pinned sessions during maxSessions pruning', () => {
  const s1 = makeScript(1);
  let history: HistorySession[] = [
    makeSession('old-pinned', [s1], 1000, 'Disematkan Lama'),
    makeSession('mid-unpinned', [s1], 2000, 'Biasa 2'),
    makeSession('new-unpinned', [s1], 3000, 'Biasa 3'),
  ];

  history = upsertHistorySession(
    history,
    makeSession('newest-4', [s1], 4000, 'Terbaru 4'),
    3,
    ['old-pinned']
  );

  assert.equal(history.length, 3);
  assert.ok(history.some((h) => h.id === 'old-pinned'));
  assert.ok(!history.some((h) => h.id === 'mid-unpinned'));
});

test('renameHistorySession, togglePinnedHistoryId, getHistoryTimeGroup, and formatHistoryRelativeTime work accurately', () => {
  const s1 = makeScript(1);
  const items = [makeSession('r1', [s1], 1000, 'Nama Awal')];
  const renamed = renameHistorySession(items, 'r1', '  Nama Baru  ');
  assert.equal(renamed[0].productName, 'Nama Baru');
  assert.equal(renamed[0].productBrief.name, 'Nama Baru');

  const unchanged = renameHistorySession(renamed, 'r1', '   ');
  assert.equal(unchanged[0].productName, 'Nama Baru');

  let pins: string[] = [];
  pins = togglePinnedHistoryId(pins, 'r1');
  assert.deepEqual(pins, ['r1']);
  pins = togglePinnedHistoryId(pins, 'r1');
  assert.deepEqual(pins, []);

  const now = new Date(2026, 11, 8, 14, 0, 0).getTime();
  assert.equal(getHistoryTimeGroup(now - 10 * 60 * 1000, now), 'Hari Ini');
  assert.equal(getHistoryTimeGroup(now - 24 * 60 * 60 * 1000, now), 'Kemarin');
  assert.equal(getHistoryTimeGroup(now - 4 * 24 * 60 * 60 * 1000, now), '7 Hari Terakhir');
  assert.equal(getHistoryTimeGroup(now - 12 * 24 * 60 * 60 * 1000, now), 'Lebih Lama');

  assert.equal(formatHistoryRelativeTime(now - 20 * 1000, now), 'Baru saja');
  assert.equal(formatHistoryRelativeTime(now - 5 * 60 * 1000, now), '5 mnt lalu');
  assert.equal(formatHistoryRelativeTime(now - 3 * 60 * 60 * 1000, now), '3 jam lalu');
});

