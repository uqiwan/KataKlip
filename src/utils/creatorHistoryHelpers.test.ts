/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CREATOR_HISTORY_STORAGE_KEY,
  createCreatorHistorySessionFromProject,
  filterAndSortCreatorHistory,
  formatCreatorHistoryAsText,
  prepareCreatorProjectAsNewDraft,
  prepareCreatorProjectForPrompter,
  removeCreatorHistorySession,
  removeCreatorHistorySessions,
  renameCreatorHistorySession,
  upsertCreatorHistorySession,
} from './creatorHistoryHelpers.ts';
import { createEmptyCreatorProject } from './creatorHelpers.ts';
import type { CreatorHistorySession, CreatorScriptVersion } from '../types/creator.ts';

function makeCreatorVersion(num: number, title?: string): CreatorScriptVersion {
  return {
    id: `cver-${num}`,
    versionNumber: num,
    title: title || `Skrip Kreator #${num}`,
    narration: `Ini narasi bersih untuk skrip konten kreator nomor ${num}.`,
    segments: [
      {
        segmentNumber: 1,
        segmentName: 'HOOK',
        timeRange: '0-5 detik',
        narration: `Ini narasi bersih untuk skrip konten kreator nomor ${num}.`,
        visualNote: 'Close up',
        overlayText: `Overlay ${num}`,
        audioNote: 'BGM pelan',
      },
    ],
    cta: 'Simpan video ini',
    references: [],
    accuracyNotes: {
      sourceFacts: [],
      interpretationsOrOpinions: [],
      unverifiedClaims: [],
      limitations: [],
    },
    outputMode: 'with_production_notes',
    wordCount: 10,
    estimatedDurationSeconds: 15,
    createdAt: 1000 + num,
  };
}

test('CREATOR_HISTORY_STORAGE_KEY is strictly separate from Affiliator storage key', () => {
  assert.notEqual(CREATOR_HISTORY_STORAGE_KEY, 'affiliate_script_lab_history');
  assert.equal(CREATOR_HISTORY_STORAGE_KEY, 'gagaswara_creator_history');
});

test('createCreatorHistorySessionFromProject skips projects without scriptVersions and captures projects with scripts', () => {
  const emptyProj = createEmptyCreatorProject('Draft Kosong');
  assert.equal(createCreatorHistorySessionFromProject(emptyProj), null);

  const projWithScript = createEmptyCreatorProject('Proyek Edukasi Finansial');
  projWithScript.brief.topicAndCore.workingTitle = 'Cara Mengatur Gaji UMR';
  projWithScript.brief.categoryAndNiche.category = 'Keuangan';
  projWithScript.scriptVersions = [makeCreatorVersion(1), makeCreatorVersion(2)];
  projWithScript.selectedScriptVersionId = 'cver-2';

  const session = createCreatorHistorySessionFromProject(projWithScript, 5000);
  assert.ok(session);
  assert.equal(session.id, projWithScript.projectId);
  assert.equal(session.title, 'Cara Mengatur Gaji UMR');
  assert.equal(session.category, 'Keuangan');
  assert.equal(session.scriptCount, 2);
  assert.equal(session.timestamp, 5000);
});

test('upsertCreatorHistorySession updates in-place without duplicating same projectId', () => {
  const proj = createEmptyCreatorProject('Proyek Satu');
  proj.brief.topicAndCore.workingTitle = 'Judul Awal';
  proj.scriptVersions = [makeCreatorVersion(1)];
  const first = createCreatorHistorySessionFromProject(proj, 1000)!;

  let history = upsertCreatorHistorySession([], first);
  assert.equal(history.length, 1);

  proj.brief.topicAndCore.workingTitle = 'Judul Revisi';
  proj.scriptVersions = [makeCreatorVersion(1), makeCreatorVersion(2)];
  const second = createCreatorHistorySessionFromProject(proj, 2000)!;
  history = upsertCreatorHistorySession(history, second);

  assert.equal(history.length, 1);
  assert.equal(history[0].title, 'Judul Revisi');
  assert.equal(history[0].scriptCount, 2);
});

test('prepareCreatorProjectForPrompter always opens Step 4 Prompter with approved brief and selected narration', () => {
  const proj = createEmptyCreatorProject('Proyek Tersimpan');
  proj.currentStep = 1;
  proj.isBriefApproved = false;
  proj.scriptVersions = [makeCreatorVersion(1, 'Hook Pertama'), makeCreatorVersion(2, 'Hook Kedua')];
  proj.selectedScriptVersionId = 'cver-2';
  proj.finalNarration = '';

  const session = createCreatorHistorySessionFromProject(proj, 3000)!;
  const loaded = prepareCreatorProjectForPrompter(session);

  assert.equal(loaded.currentStep, 4);
  assert.equal(loaded.isBriefApproved, true);
  assert.equal(loaded.selectedScriptVersionId, 'cver-2');
  assert.ok(loaded.finalNarration.includes('nomor 2'));
});

test('filterAndSortCreatorHistory and removal helpers work across search, sort, single, and batch delete', () => {
  const makeEntry = (id: string, title: string, ts: number, count: number): CreatorHistorySession => {
    const p = createEmptyCreatorProject(title);
    p.projectId = id;
    p.brief.topicAndCore.workingTitle = title;
    p.scriptVersions = Array.from({ length: count }, (_, i) => makeCreatorVersion(i + 1));
    return createCreatorHistorySessionFromProject(p, ts)!;
  };

  const items = [
    makeEntry('c1', 'Zebra Storytelling', 1000, 1),
    makeEntry('c2', 'Alpha Podcast Tips', 3000, 3),
    makeEntry('c3', 'Belajar Kamera HP', 2000, 2),
  ];

  assert.deepEqual(
    filterAndSortCreatorHistory(items, '', 'newest').map((x) => x.id),
    ['c2', 'c3', 'c1']
  );
  assert.deepEqual(
    filterAndSortCreatorHistory(items, '', 'oldest').map((x) => x.id),
    ['c1', 'c3', 'c2']
  );
  assert.deepEqual(
    filterAndSortCreatorHistory(items, '', 'name_asc').map((x) => x.id),
    ['c2', 'c3', 'c1']
  );
  assert.deepEqual(
    filterAndSortCreatorHistory(items, '', 'scripts_desc').map((x) => x.id),
    ['c2', 'c3', 'c1']
  );
  assert.deepEqual(
    filterAndSortCreatorHistory(items, 'kamera', 'newest').map((x) => x.id),
    ['c3']
  );

  const afterOne = removeCreatorHistorySession(items, 'c1');
  assert.equal(afterOne.length, 2);

  const afterBatch = removeCreatorHistorySessions(items, ['c1', 'c3']);
  assert.deepEqual(
    afterBatch.map((x) => x.id),
    ['c2']
  );
});

test('creator history supports pin-protected pruning, rename, duplicate-to-draft, and text export', () => {
  const makeEntry = (id: string, title: string, ts: number): CreatorHistorySession => {
    const p = createEmptyCreatorProject(title);
    p.projectId = id;
    p.brief.topicAndCore.workingTitle = title;
    p.scriptVersions = [makeCreatorVersion(1, `${title} v1`)];
    return createCreatorHistorySessionFromProject(p, ts)!;
  };

  let history: CreatorHistorySession[] = [
    makeEntry('pin-old', 'Pinned Lama', 1000),
    makeEntry('unpin-mid', 'Unpinned Mid', 2000),
    makeEntry('unpin-new', 'Unpinned New', 3000),
  ];

  history = upsertCreatorHistorySession(
    history,
    makeEntry('newest', 'Newest Entry', 4000),
    3,
    ['pin-old']
  );
  assert.equal(history.length, 3);
  assert.ok(history.some((x) => x.id === 'pin-old'));
  assert.ok(!history.some((x) => x.id === 'unpin-mid'));

  const renamed = renameCreatorHistorySession(history, 'pin-old', 'Judul Kreator Baru');
  const pinnedTarget = renamed.find((x) => x.id === 'pin-old')!;
  assert.equal(pinnedTarget.title, 'Judul Kreator Baru');
  assert.equal(pinnedTarget.project.brief.topicAndCore.workingTitle, 'Judul Kreator Baru');

  const draft = prepareCreatorProjectAsNewDraft(pinnedTarget);
  assert.notEqual(draft.projectId, pinnedTarget.id);
  assert.equal(draft.currentStep, 2);
  assert.equal(draft.isBriefApproved, false);
  assert.equal(draft.scriptVersions.length, 0);
  assert.ok(draft.projectName.endsWith('(Salinan)'));

  const exported = formatCreatorHistoryAsText(pinnedTarget);
  assert.ok(exported.includes('Judul Kreator Baru'));
  assert.ok(exported.includes('[Versi 1]'));
});
