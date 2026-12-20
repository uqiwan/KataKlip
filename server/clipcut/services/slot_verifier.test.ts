/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SlotVerifierSlotInput } from '../../../shared/slotVerifier.ts';
import {
  createFileSlotVerifierCache,
  isSlotVerifierEnabled,
  runServerSlotVerifier,
} from './slot_verifier.ts';

const slot: SlotVerifierSlotInput = {
  slotIndex: 0,
  narration: 'Produknya langsung terlihat jelas',
  visualDirection: 'Unboxing dengan merek terbaca',
  structure: { anchor: 'SOLUSI_PRODUK', segmentName: 'Produk sebagai solusi' },
  requiredParts: ['merek'],
  requiredActions: ['membuka_kemasan'],
  frames: [
    { position: 'awal', videoFile: 'unbox.mp4', timestampSec: 0.5 },
    { position: 'tengah', videoFile: 'unbox.mp4', timestampSec: 1.5 },
    { position: 'akhir', videoFile: 'unbox.mp4', timestampSec: 2.5 },
  ],
};

const frameProvider = async () => [
  {
    positions: ['awal', 'tengah', 'akhir'] as Array<'awal' | 'tengah' | 'akhir'>,
    mimeType: 'image/jpeg',
    dataBase64: 'ZmFrZQ==',
  },
];

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'kataklip-slot-verifier-'));
}

test('slot verifier server: flag env default mati, hanya 1/true/yes/on yang mengaktifkan', () => {
  assert.equal(isSlotVerifierEnabled({}), false);
  assert.equal(isSlotVerifierEnabled({ KATAKLIP_SLOT_VERIFIER: '0' }), false);
  assert.equal(isSlotVerifierEnabled({ KATAKLIP_SLOT_VERIFIER: '1' }), true);
  assert.equal(isSlotVerifierEnabled({ KATAKLIP_SLOT_VERIFIER: ' TRUE ' }), true);
  assert.equal(isSlotVerifierEnabled({ KATAKLIP_SLOT_VERIFIER: 'on' }), true);
});

test('slot verifier server: flag mati tidak memanggil vision/frame sama sekali', async () => {
  let calls = 0;
  const report = await runServerSlotVerifier({
    slots: [slot],
    folderCache: tempDir(),
    env: {},
    hasApiKey: true,
    frameProvider: async () => {
      calls++;
      return frameProvider();
    },
    callVision: async () => {
      calls++;
      return { status: 'cocok', skor: 90 };
    },
  });
  assert.equal(calls, 0);
  assert.equal(report.status, 'dilewati');
  assert.equal(report.memblokir_render, false);
});

test('slot verifier server: hasil ter-cache di file, run kedua tanpa panggilan', async () => {
  const folderCache = tempDir();
  let visionCalls = 0;
  const run = (hasApiKey: boolean) =>
    runServerSlotVerifier({
      slots: [slot],
      folderCache,
      env: { KATAKLIP_SLOT_VERIFIER: '1' },
      hasApiKey,
      frameProvider,
      callVision: async () => {
        visionCalls++;
        return '{"status":"cocok","skor":87,"alasan":"Merek terbaca saat unboxing","masalah":""}';
      },
    });

  const first = await run(true);
  assert.equal(first.slot[0].status, 'cocok');
  assert.equal(first.slot[0].sumber, 'vision');
  assert.ok(fs.existsSync(path.join(folderCache, 'slot_verifier_cache.json')));

  // Instance cache baru (seperti proses/run berikutnya), tanpa API key.
  const second = await run(false);
  assert.equal(visionCalls, 1, 'cache file hit tidak boleh memanggil vision lagi');
  assert.equal(second.slot[0].status, 'cocok');
  assert.equal(second.slot[0].sumber, 'cache');
});

test('slot verifier server: cache file rusak diperlakukan kosong, bukan error', () => {
  const folderCache = tempDir();
  fs.writeFileSync(path.join(folderCache, 'slot_verifier_cache.json'), '{rusak', 'utf8');
  const cache = createFileSlotVerifierCache(folderCache);
  assert.equal(cache.get('kunci-apa-pun'), null);
});
