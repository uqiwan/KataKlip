/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAntiDuplicatePromptSummary,
  buildPreviousWaveContext,
  computeHookSimilarity,
  computeWaveParity,
  deriveAngleTag,
  findClosestPreviousHookMatch,
  formatHierarchyScriptCode,
  formatWaveCode,
  migrateLegacyDataToHierarchy,
} from './projectHierarchy.ts';
import {
  buildDownloadVideoStem,
  buildHierarchyVideoStem,
  buildProductTag,
  buildProjectZipFilename,
  sanitizeAngleTag,
} from './scriptNaming.ts';

test('formatWaveCode and formatHierarchyScriptCode format consistently', () => {
  assert.equal(formatWaveCode(1), 'G01');
  assert.equal(formatWaveCode(2), 'G02');
  assert.equal(formatWaveCode(12), 'G12');
  assert.equal(formatHierarchyScriptCode(1), 'S01');
  assert.equal(formatHierarchyScriptCode(3), 'S03');
  assert.equal(formatHierarchyScriptCode(3, 'V2'), 'S03-V2');
});

test('buildProductTag, sanitizeAngleTag, and buildHierarchyVideoStem match spec', () => {
  assert.equal(buildProductTag('Celana Formal Ukuran Jumbo untuk Pria', 'Celana Formal'), 'JumboPria');
  assert.equal(sanitizeAngleTag('Problem-Masalah'), 'Problem');
  assert.equal(sanitizeAngleTag('UGC / Review Jujur'), 'UGC');
  assert.equal(deriveAngleTag('Problem / Solusi'), 'Problem');

  const stem = buildHierarchyVideoStem({
    projectName: 'Celana Formal',
    productName: 'Celana Formal Ukuran Jumbo untuk Pria',
    waveNumber: 2,
    order: 3,
    angle: 'Problem-Masalah',
  });
  assert.equal(stem, 'CelanaFormal_JumboPria_G02_S03_Problem');
});

test('buildDownloadVideoStem keeps backward compatibility and uses hierarchy when wave is present', () => {
  const legacyStem = buildDownloadVideoStem({
    order: 1,
    rawTitle: 'Review Jujur Serum Vitamin C',
  });
  assert.match(legacyStem, /^S01_/);

  const hierarchyStem = buildDownloadVideoStem({
    projectName: 'Celana Formal',
    productName: 'Celana Formal Ukuran Jumbo untuk Pria',
    waveCode: 'G02',
    order: 3,
    angle: 'Problem-Masalah',
  });
  assert.equal(hierarchyStem, 'CelanaFormal_JumboPria_G02_S03_Problem');
});

test('buildProjectZipFilename produces canonical wave ZIP name', () => {
  const zipName = buildProjectZipFilename('Celana Formal', 'Proyek', {
    productName: 'Celana Formal Ukuran Jumbo untuk Pria',
    waveCode: 'G02',
    batchDate: new Date('2026-05-12T00:00:00Z'),
  });
  assert.equal(zipName, 'CelanaFormal_JumboPria_G02_20260512.zip');
});

test('computeWaveParity detects complete, rendering, vo_ready, and partial states', () => {
  assert.equal(
    computeWaveParity({ scripts: 5, voReady: 5, videoPlanned: 5, videoRendered: 5, videoFailed: 0 }).status,
    'complete'
  );
  assert.equal(
    computeWaveParity({ scripts: 5, voReady: 5, videoPlanned: 5, videoRendered: 2, videoFailed: 0, renderingCount: 1 }).status,
    'rendering'
  );
  assert.equal(
    computeWaveParity({ scripts: 5, voReady: 5, videoPlanned: 0, videoRendered: 0, videoFailed: 0 }).status,
    'vo_ready'
  );
  assert.equal(
    computeWaveParity({ scripts: 5, voReady: 2, videoPlanned: 0, videoRendered: 0, videoFailed: 0 }).status,
    'vo_partial'
  );
  assert.equal(
    computeWaveParity({ scripts: 5, voReady: 5, videoPlanned: 5, videoRendered: 4, videoFailed: 1 }).status,
    'failed'
  );
});

test('hook similarity and anti-duplication prompt summary catch near-duplicate hooks', () => {
  const oldHook = 'Capek cari celana formal ukuran jumbo yang nyaman dipakai seharian di kantor?';
  const similarHook = 'Capek cari celana formal ukuran jumbo yang nyaman dipakai di kantor seharian?';
  const freshHook = 'Ini alasan kenapa bahan katun stretch bikin aktivitas kerja terasa jauh lebih ringan.';

  assert.ok(computeHookSimilarity(oldHook, similarHook) >= 0.65);
  assert.ok(computeHookSimilarity(oldHook, freshHook) < 0.45);

  const history = [
    {
      waveId: 'w1',
      waveCode: 'G01',
      scriptId: 's1',
      scriptCode: 'S01',
      angle: 'Problem-Masalah',
      angleTag: 'Problem',
      hookOpeningLine: oldHook,
      titleSummary: 'Masalah Celana Formal Sempit',
      createdAt: 1000,
    },
  ];
  const warning = findClosestPreviousHookMatch(similarHook, history, 'w2');
  assert.ok(warning && warning.matchedWaveCode === 'G01');

  const ctx = buildPreviousWaveContext({
    angleHistory: history,
    availableAngles: ['Problem-Masalah', 'UGC', 'Comparison'],
    nextWaveNumber: 2,
  });
  assert.ok(ctx);
  assert.equal(ctx.waveNumber, 2);
  const promptNote = buildAntiDuplicatePromptSummary(ctx);
  assert.ok(promptNote.includes('G02'));
  assert.ok(promptNote.includes('Capek cari celana formal'));
});

test('migrateLegacyDataToHierarchy orders waves oldest-to-newest, isolates orphans, and is idempotent', () => {
  const input = {
    savedProducts: [
      {
        productId: 'prod-1',
        name: 'Celana Formal Jumbo Pria',
        category: 'Fashion',
        updatedAt: 2000,
      },
    ],
    affiliateHistory: [
      {
        id: 'sess-newer',
        productId: 'prod-1',
        productName: 'Celana Formal Jumbo Pria',
        timestamp: 2000,
        scripts: [
          { id: 'ns1', title: 'S1 Baru', angle: 'UGC', voiceoverOnly: 'Halo guys ini review jujur celana formal.' },
        ],
      },
      {
        id: 'sess-older',
        productId: 'prod-1',
        productName: 'Celana Formal Jumbo Pria',
        timestamp: 1000,
        scripts: [
          { id: 'os1', title: 'S1 Lama', angle: 'Problem-Masalah', voiceoverOnly: 'Paha sering sesak pakai celana kantor?' },
          { id: 'os2', title: 'S2 Lama', angle: 'Demo', voiceoverOnly: 'Lihat elastisitas pinggang celana ini.' },
        ],
      },
    ],
    creatorHistory: [],
    clipcutProjects: [
      {
        campaign: {
          id: 'orphan-camp-1',
          title: 'Proyek Lama Video',
          nama_produk: 'Proyek Lama Video',
        },
        videos: [
          { id: 'v1', title: 'S1', order: 1, status: 'selesai', has_output: true },
          { id: 'v2', title: 'S2', order: 2, status: 'selesai', has_output: true },
        ],
      },
    ],
  };

  const first = migrateLegacyDataToHierarchy(input);
  assert.equal(first.stats.wavesCreated, 3);
  assert.equal(first.stats.orphanCampaigns, 1);

  const olderWave = first.snapshot.waves.find((w) => w.sourceSessionId === 'sess-older');
  const newerWave = first.snapshot.waves.find((w) => w.sourceSessionId === 'sess-newer');
  assert.equal(olderWave?.waveCode, 'G01');
  assert.equal(newerWave?.waveCode, 'G02');
  assert.equal(olderWave?.counts.scripts, 2);
  assert.equal(newerWave?.counts.scripts, 1);

  const archiveProj = first.snapshot.projects.find((p) => p.name === 'Arsip ClipCut');
  assert.ok(archiveProj);

  const second = migrateLegacyDataToHierarchy({
    ...input,
    existing: first.snapshot,
  });
  assert.equal(second.snapshot.projects.length, first.snapshot.projects.length);
  assert.equal(second.snapshot.products.length, first.snapshot.products.length);
  assert.equal(second.snapshot.waves.length, first.snapshot.waves.length);
  assert.equal(second.snapshot.scriptUnits.length, first.snapshot.scriptUnits.length);
});
