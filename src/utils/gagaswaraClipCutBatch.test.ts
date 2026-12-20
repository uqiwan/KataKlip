import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertBatchVoiceOverParity,
  BatchVoiceOverPartialError,
  validateBatchSpokenText,
} from './gagaswaraClipCutBatch.ts';

test('validateBatchSpokenText rejects empty or whitespace narration explicitly', () => {
  assert.equal(validateBatchSpokenText(''), 'Teks narasi skrip kosong.');
  assert.equal(validateBatchSpokenText('   \n\t  '), 'Teks narasi skrip kosong.');
  assert.equal(validateBatchSpokenText('Halo semua, ini produk terbaik.'), null);
});

test('assertBatchVoiceOverParity passes when every script has audio_base64', () => {
  assert.doesNotThrow(() => {
    assertBatchVoiceOverParity(3, [
      { audio_base64: 'AAAA' },
      { audio_base64: 'BBBB' },
      { audio_base64: 'CCCC' },
    ]);
  });
});

test('assertBatchVoiceOverParity fails when count mismatches or any audio is missing', () => {
  assert.throws(
    () => assertBatchVoiceOverParity(3, [{ audio_base64: 'AAAA' }, { audio_base64: 'BBBB' }]),
    /tidak sama/i
  );
  assert.throws(
    () =>
      assertBatchVoiceOverParity(3, [
        { audio_base64: 'AAAA' },
        { audio_base64: '   ' },
        { audio_base64: 'CCCC' },
      ]),
    /skrip ke-2/i
  );
  assert.throws(
    () => assertBatchVoiceOverParity(2, [undefined, { audio_base64: 'BBBB' }]),
    /skrip ke-1/i
  );
});

test('BatchVoiceOverPartialError reports X dari N siap and keeps failed item metadata', () => {
  const err = new BatchVoiceOverPartialError({
    readyCount: 4,
    total: 5,
    failedItems: [
      {
        index: 2,
        scriptId: 'scr-3',
        title: 'Angle Promo',
        status: 'failed',
        error: 'Rate exceeded',
      },
    ],
    itemsStatus: [
      { index: 0, scriptId: 'scr-1', title: 'S1', status: 'ready' },
      { index: 1, scriptId: 'scr-2', title: 'S2', status: 'ready' },
      { index: 2, scriptId: 'scr-3', title: 'Angle Promo', status: 'failed', error: 'Rate exceeded' },
      { index: 3, scriptId: 'scr-4', title: 'S4', status: 'ready' },
      { index: 4, scriptId: 'scr-5', title: 'S5', status: 'ready' },
    ],
  });

  assert.equal(err.name, 'BatchVoiceOverPartialError');
  assert.equal(err.readyCount, 4);
  assert.equal(err.total, 5);
  assert.equal(err.failedItems.length, 1);
  assert.equal(err.isMissingKey, false);
  assert.match(err.message, /4 dari 5 voice over siap/i);
});
