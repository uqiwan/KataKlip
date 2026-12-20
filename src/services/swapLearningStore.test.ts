/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSwapBias } from '../../shared/swapLearning.ts';
import {
  loadSwapLearningState,
  recordSwapLearning,
  resetSwapLearningStore,
  setSwapLearningStoreEnabled,
  type SwapLearningStorage,
} from './swapLearningStore.ts';

function fakeStorage(): SwapLearningStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  };
}

const pattern = { anchor: 'SOLUSI_PRODUK', segmentName: 'Produk sebagai solusi' };

test('swap store: catat -> bias terbaca, reset & nonaktif bekerja', () => {
  const storage = fakeStorage();
  assert.equal(loadSwapLearningState(storage).events.length, 0);

  recordSwapLearning(
    {
      pattern,
      preferred: { tags: ['unboxing', 'merek_jelas'], shotType: 'medium' },
      rejected: { tags: ['broll'], shotType: 'wide' },
    },
    storage
  );
  const loaded = loadSwapLearningState(storage);
  assert.equal(loaded.events.length, 1);
  const bias = computeSwapBias(loaded, {
    pattern,
    candidate: { tags: ['unboxing'], shotType: 'medium' },
    hardGatePass: true,
    strict: true,
  });
  assert.ok(bias > 0);

  setSwapLearningStoreEnabled(false, storage);
  assert.equal(loadSwapLearningState(storage).enabled, false);
  assert.equal(loadSwapLearningState(storage).events.length, 1);

  resetSwapLearningStore(storage);
  const afterReset = loadSwapLearningState(storage);
  assert.equal(afterReset.events.length, 0);
  assert.equal(afterReset.enabled, false, 'reset mempertahankan status nonaktif');
});

test('swap store: storage rusak/tidak ada tidak throw dan memberi state kosong', () => {
  const broken: SwapLearningStorage = {
    getItem: () => '{bukan json',
    setItem: () => {
      throw new Error('kuota penuh');
    },
    removeItem: () => {},
  };
  assert.equal(loadSwapLearningState(broken).events.length, 0);
  const next = recordSwapLearning(
    { pattern, preferred: { tags: ['unboxing'] } },
    broken
  );
  assert.equal(next.events.length, 1);
  assert.equal(loadSwapLearningState(null).events.length, 0);
});
