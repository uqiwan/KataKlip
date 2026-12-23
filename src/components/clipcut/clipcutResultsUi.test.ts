/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { outputVersionTabs, projectMenuItems } from './clipcutResultsUi.ts';

test('G18 tab versi: semua versi terlihat V1/V2/V3, yang aktif ditandai', () => {
  const tabs = outputVersionTabs([{ version: 1 }, { version: 2 }, { version: 3 }], 2, true);
  assert.deepEqual(
    tabs.map((t) => [t.label, t.active]),
    [
      ['V1', false],
      ['V2', true],
      ['V3', false],
    ]
  );
});

test('G18 tab versi: urut naik dan tanpa duplikat walau data server acak', () => {
  const tabs = outputVersionTabs([{ version: 3 }, { version: 1 }, { version: 3 }], 3, true);
  assert.deepEqual(tabs.map((t) => t.label), ['V1', 'V3']);
  assert.equal(tabs.find((t) => t.active)?.version, 3);
});

test('G18 tab versi: output lama tanpa daftar versi tampil sebagai V1 aktif', () => {
  assert.deepEqual(outputVersionTabs([], null, true), [
    { version: 1, label: 'V1', active: true },
  ]);
  assert.deepEqual(outputVersionTabs(undefined, undefined, true), [
    { version: 1, label: 'V1', active: true },
  ]);
});

test('G18 tab versi: belum ada output tidak ada tab; aktif tak dikenal jatuh ke versi terakhir', () => {
  assert.deepEqual(outputVersionTabs([{ version: 1 }], 1, false), []);
  const tabs = outputVersionTabs([{ version: 1 }, { version: 2 }], 99, true);
  assert.equal(tabs.find((t) => t.active)?.version, 2);
  const noActive = outputVersionTabs([{ version: 1 }, { version: 2 }], null, true);
  assert.equal(noActive.find((t) => t.active)?.version, 2);
});

test('G18 menu proyek breadcrumb: isi menu titik tiga lama tidak ada yang hilang', () => {
  const items = projectMenuItems({ hasProjectHub: true, projectCount: 3 });
  assert.deepEqual(
    items.map((i) => i.id),
    [
      'setelan-proyek',
      'proyek-baru',
      'setelan-mesin-kualitas',
      'pusat-proyek',
      'pindah-proyek',
    ]
  );
});

test('G18 menu proyek breadcrumb: tanpa hub dan satu proyek hanya tiga setelan inti', () => {
  const items = projectMenuItems({ hasProjectHub: false, projectCount: 1 });
  assert.deepEqual(
    items.map((i) => i.label),
    ['Setelan Proyek', 'Proyek Baru', 'Setelan Mesin & Kualitas']
  );
});

test('G18 sumber UI hasil: tanpa teks info selesai, tab versi di daftar, tanpa pemilih versi di menu titik tiga', () => {
  const src = readFileSync(new URL('./ClipCutVideoListTab.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /clipcut-results-selesai-strip/);
  assert.doesNotMatch(src, /video final siap diputar dan diunduh/);
  assert.doesNotMatch(src, /Pilih Versi Output/);
  assert.match(src, /clipcut-version-tabs-/);
  assert.match(src, /bg-blue-600 text-white shadow-xs/);
  // Tab versi dirender sebelum empat tombol aksi final.
  assert.ok(src.indexOf('clipcut-version-tabs-') < src.indexOf('clipcut-final-actions-'));
  // Peringatan yang butuh tindakan tetap tampil.
  assert.match(src, /clipcut-quota-blocked-banner/);
});

test('G18 sumber UI suite: baris kartu titik tiga hilang, menu menempel breadcrumb/stepper', () => {
  const suite = readFileSync(new URL('./ClipCutSuite.tsx', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(suite, /data-testid="clipcut-project-switcher"/);
  assert.doesNotMatch(suite, /readyLabel/);
  assert.match(suite, /clipcut-project-menu-btn/);
  assert.match(suite, /onProjectMenuNodeChange/);
  assert.match(app, /trailing=\{currentStep === 5 \? clipcutProjectMenuNode : null\}/);
});
