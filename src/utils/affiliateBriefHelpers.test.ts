import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProductBrief } from '../types/index.ts';
import {
  addUniqueBriefPoint,
  getBriefSummaryMetrics,
  removeBriefPointAt,
  sanitizeBriefPoints,
  updateBriefPointAt,
} from './affiliateBriefHelpers.ts';

function makeBrief(overrides: Partial<ProductBrief> = {}): ProductBrief {
  return {
    name: 'Lampu Belajar LED',
    category: 'Elektronik',
    description: 'Lampu meja lipat rechargeable',
    features: ['3 tingkat kecerahan', 'Baterai 8 jam'],
    benefits: ['Mata tidak cepat lelah'],
    audience: 'Mahasiswa kost',
    painPoints: ['Kamar kost redup'],
    restrictions: [],
    sources: [],
    conflicts: [],
    ...overrides,
  };
}

test('addUniqueBriefPoint trims input and avoids case-insensitive duplicates', () => {
  const initial = ['Tahan air', 'Ringan'];
  assert.deepEqual(addUniqueBriefPoint(initial, '  ringan  '), initial);
  assert.deepEqual(addUniqueBriefPoint(initial, '   '), initial);
  assert.deepEqual(addUniqueBriefPoint(initial, 'Hemat listrik'), ['Tahan air', 'Ringan', 'Hemat listrik']);
});

test('updateBriefPointAt, removeBriefPointAt, and sanitizeBriefPoints maintain clean point lists', () => {
  const updated = updateBriefPointAt(['A', 'B', 'C'], 1, 'B2');
  assert.deepEqual(updated, ['A', 'B2', 'C']);

  const removed = removeBriefPointAt(updated, 0);
  assert.deepEqual(removed, ['B2', 'C']);

  assert.deepEqual(sanitizeBriefPoints(['  Satu  ', '', '   ', 'Dua']), ['Satu', 'Dua']);
});

test('getBriefSummaryMetrics calculates counts and clear readiness text', () => {
  const emptyName = getBriefSummaryMetrics(makeBrief({ name: '   ' }));
  assert.equal(emptyName.hasName, false);
  assert.equal(emptyName.readinessText, 'Isi Nama Produk terlebih dahulu untuk melanjutkan.');

  const populated = getBriefSummaryMetrics(
    makeBrief({
      currentPrice: 'Rp49.000',
      restrictions: ['Jangan klaim waterproof'],
    })
  );
  assert.equal(populated.hasName, true);
  assert.equal(populated.featureCount, 2);
  assert.equal(populated.benefitCount, 1);
  assert.equal(populated.hasPricing, true);
  assert.equal(populated.restrictionCount, 1);
  assert.equal(
    populated.readinessText,
    'Brief siap: 2 fitur · 1 manfaat · promo terisi · 1 pantangan'
  );
});
