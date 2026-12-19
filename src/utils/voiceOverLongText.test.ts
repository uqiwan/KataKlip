/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VO_DEFAULT_CHUNK_MAX_CHARS,
  concatenateWavBase64Strings,
  ensureWavUint8Array,
  parseWavUint8Array,
  splitVoiceOverTextIntoChunks,
  uint8ArrayToBase64Universal,
} from './voiceOverLongText.ts';

test('splitVoiceOverTextIntoChunks preserves every word of a 20,000-character long script', () => {
  const sentence =
    'Mengatur anggaran rumah tangga membutuhkan disiplin pencatatan harian agar setiap pos pengeluaran tetap terkendali.';
  const longParagraph = Array.from({ length: 12 }, () => sentence).join(' ');
  const fullScript = Array.from({ length: 16 }, () => longParagraph).join('\n\n');

  assert.ok(fullScript.length > 18000);

  const chunks = splitVoiceOverTextIntoChunks(fullScript, VO_DEFAULT_CHUNK_MAX_CHARS);
  assert.ok(chunks.length >= 8);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= VO_DEFAULT_CHUNK_MAX_CHARS);
  }

  const originalWords = fullScript.trim().split(/\s+/);
  const rejoinedWords = chunks.join('\n\n').trim().split(/\s+/);
  assert.deepEqual(rejoinedWords, originalWords);
});

test('concatenateWavBase64Strings combines multiple WAV buffers with clean RIFF header and silence gap', () => {
  const pcm1 = new Uint8Array(4800); // 100ms @ 24kHz 16-bit mono
  pcm1.fill(0x11);
  const pcm2 = new Uint8Array(9600); // 200ms @ 24kHz 16-bit mono
  pcm2.fill(0x22);

  const wav1 = ensureWavUint8Array(pcm1, 24000, 1, 16);
  const wav2 = ensureWavUint8Array(pcm2, 24000, 1, 16);

  const b64_1 = uint8ArrayToBase64Universal(wav1);
  const b64_2 = uint8ArrayToBase64Universal(wav2);

  const mergedB64 = concatenateWavBase64Strings([b64_1, b64_2], 100);
  const mergedBytes = new Uint8Array(Buffer.from(mergedB64, 'base64'));
  const parsed = parseWavUint8Array(mergedBytes);

  // 100ms silence gap @ 24kHz 16-bit mono = 2400 frames * 2 bytes = 4800 bytes
  const expectedGapBytes = 4800;
  assert.equal(parsed.sampleRate, 24000);
  assert.equal(parsed.channels, 1);
  assert.equal(parsed.bitsPerSample, 16);
  assert.equal(parsed.pcmData.length, pcm1.length + expectedGapBytes + pcm2.length);
  assert.equal(parsed.pcmData[0], 0x11);
  assert.equal(parsed.pcmData[pcm1.length], 0x00); // silence gap
  assert.equal(parsed.pcmData[pcm1.length + expectedGapBytes], 0x22);
});
