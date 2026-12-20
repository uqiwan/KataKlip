/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SWAP_BIAS_CAP,
  computeSwapBias,
  emptySwapLearningState,
  rankCandidatesWithSwapBias,
  recordSwapLearningEvent,
  resetSwapLearning,
  sanitizeSwapLearningState,
  setSwapLearningEnabled,
  type SwapLearningState,
} from './swapLearning.ts';

const pattern = {
  anchor: 'DETAIL_PRODUK',
  segmentName: 'Detail bahan',
  segmentSubtype: 'detail',
  structureName: 'Affiliate standar',
  peranAlur: 'Bukti',
};

function stateWithSwaps(count: number): SwapLearningState {
  let state = emptySwapLearningState();
  for (let i = 0; i < count; i++) {
    state = recordSwapLearningEvent(state, {
      pattern,
      preferred: {
        parts: ['jahitan', 'kerah'],
        actions: ['meregangkan_bahan'],
        tags: ['close_up_bahan'],
        shotType: 'close-up',
        videoFile: `detail_${i}.mp4`,
      },
      rejected: { parts: ['kemasan'], shotType: 'wide', videoFile: 'kemasan.mp4' },
      now: new Date(1_700_000_000_000 + i * 1000),
      id: `swap_${i}`,
    });
  }
  return state;
}

const matchingCandidate = {
  parts: ['jahitan'],
  actions: ['meregangkan_bahan'],
  tags: ['close_up_bahan'],
  shotType: 'close-up',
  videoFile: 'lain.mp4',
};

test('swap learning: state kosong/nonaktif memberi bias tepat 0 (perilaku lama)', () => {
  assert.equal(
    computeSwapBias(emptySwapLearningState(), { pattern, candidate: matchingCandidate }),
    0
  );
  assert.equal(
    computeSwapBias(null, { pattern, candidate: matchingCandidate }),
    0
  );
  const disabled = setSwapLearningEnabled(stateWithSwaps(3), false);
  assert.equal(
    computeSwapBias(disabled, { pattern, candidate: matchingCandidate }),
    0
  );
});

test('swap learning: pola struktur/bagian/aksi sama memberi bias positif kecil', () => {
  const bias = computeSwapBias(stateWithSwaps(1), {
    pattern,
    candidate: matchingCandidate,
    hardGatePass: true,
    strict: true,
  });
  assert.ok(bias > 0, `bias harus positif, dapat ${bias}`);
  assert.ok(bias <= SWAP_BIAS_CAP);
  // Satu swap tidak boleh membalik urutan yang jelas: jauh di bawah cap.
  assert.ok(bias < SWAP_BIAS_CAP * 0.6, `satu swap terlalu kuat: ${bias}`);
});

test('swap learning: bias ter-cap walau swap searah sangat banyak', () => {
  const bias = computeSwapBias(stateWithSwaps(80), {
    pattern,
    candidate: { ...matchingCandidate, parts: ['jahitan', 'kerah'] },
    hardGatePass: true,
    strict: true,
  });
  assert.ok(bias > 0);
  assert.ok(bias <= SWAP_BIAS_CAP, `bias ${bias} melewati cap ${SWAP_BIAS_CAP}`);
});

test('swap learning: kandidat mirip yang ditolak mendapat bias negatif ter-cap', () => {
  const bias = computeSwapBias(stateWithSwaps(10), {
    pattern,
    candidate: { parts: ['kemasan'], shotType: 'wide', videoFile: 'kemasan.mp4' },
    hardGatePass: true,
    strict: true,
  });
  assert.ok(bias < 0);
  assert.ok(bias >= -SWAP_BIAS_CAP);
});

test('swap learning: pola struktur berbeda tidak menerima bias', () => {
  const bias = computeSwapBias(stateWithSwaps(5), {
    pattern: { anchor: 'CTA', segmentName: 'Penutup', peranAlur: 'CTA' },
    candidate: matchingCandidate,
    hardGatePass: true,
    strict: true,
  });
  assert.equal(bias, 0);
});

test('swap learning: gate keras tetap menang — kandidat gagal gate bias 0 dan tidak pernah di depan', () => {
  const state = stateWithSwaps(80);
  const failingBias = computeSwapBias(state, {
    pattern,
    candidate: matchingCandidate,
    hardGatePass: false,
    strict: true,
  });
  assert.equal(failingBias, 0);

  // Bahkan bila bias maksimum dipaksakan dari luar, urutan gate menang.
  const ranked = rankCandidatesWithSwapBias(
    [
      { id: 'gagal', score: 1.2, hardGatePass: false, bias: SWAP_BIAS_CAP },
      { id: 'lolos', score: 0.4, hardGatePass: true, bias: 0 },
    ],
    { strict: true }
  );
  assert.equal(ranked[0].id, 'lolos');

  // Di antara kandidat lolos gate, bias boleh menentukan urutan dekat.
  const rankedPassing = rankCandidatesWithSwapBias(
    [
      { id: 'a', score: 0.5, hardGatePass: true, bias: 0 },
      { id: 'b', score: 0.49, hardGatePass: true, bias: SWAP_BIAS_CAP },
    ],
    { strict: true }
  );
  assert.equal(rankedPassing[0].id, 'b');
});

test('swap learning: reset mengosongkan bias, nonaktif mempertahankan data', () => {
  const state = stateWithSwaps(3);
  const reset = resetSwapLearning(state);
  assert.equal(reset.events.length, 0);
  assert.equal(
    computeSwapBias(reset, { pattern, candidate: matchingCandidate }),
    0
  );
  const disabled = setSwapLearningEnabled(state, false);
  assert.equal(disabled.events.length, 3);
  const reEnabled = setSwapLearningEnabled(disabled, true);
  assert.ok(
    computeSwapBias(reEnabled, { pattern, candidate: matchingCandidate }) > 0
  );
});

test('swap learning: pencatatan tanpa identitas pola/sinyal diabaikan, duplikat tidak menumpuk', () => {
  const empty = emptySwapLearningState();
  assert.equal(
    recordSwapLearningEvent(empty, { pattern: {}, preferred: { tags: ['x'] } }),
    empty
  );
  assert.equal(
    recordSwapLearningEvent(empty, { pattern, preferred: {} }),
    empty
  );
  let state = recordSwapLearningEvent(empty, {
    pattern,
    preferred: { tags: ['close_up'] },
    now: new Date(1_700_000_000_000),
    id: 'satu',
  });
  state = recordSwapLearningEvent(state, {
    pattern,
    preferred: { tags: ['close_up'] },
    now: new Date(1_700_000_100_000),
    id: 'dua',
  });
  assert.equal(state.events.length, 1);
  assert.equal(state.events[0].id, 'dua');
});

test('swap learning: sanitize JSON persisten rusak menjadi state aman', () => {
  assert.deepEqual(sanitizeSwapLearningState(null).events, []);
  assert.deepEqual(sanitizeSwapLearningState('rusak').events, []);
  const parsed = sanitizeSwapLearningState({
    enabled: false,
    events: [
      { id: 'ok', pattern, preferred: { parts: ['Jahitan'] } },
      { id: 'tanpa-pola', pattern: {}, preferred: { parts: ['jahitan'] } },
      'bukan-objek',
    ],
  });
  assert.equal(parsed.enabled, false);
  assert.equal(parsed.events.length, 1);
  assert.deepEqual(parsed.events[0].preferred.parts, ['jahitan']);
});
