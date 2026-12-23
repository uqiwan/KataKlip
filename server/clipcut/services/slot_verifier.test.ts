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
  resolveSlotVerifierMax,
  resolveSlotVerifierMode,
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

test('slot verifier server: mode env 0=off, selective=ragu, selain itu semua slot (G7)', () => {
  assert.equal(resolveSlotVerifierMode({}), 'all');
  assert.equal(resolveSlotVerifierMode({ KATAKLIP_SLOT_VERIFIER: '0' }), 'off');
  assert.equal(resolveSlotVerifierMode({ KATAKLIP_SLOT_VERIFIER: 'off' }), 'off');
  assert.equal(resolveSlotVerifierMode({ KATAKLIP_SLOT_VERIFIER: 'all' }), 'all');
  assert.equal(resolveSlotVerifierMode({ KATAKLIP_SLOT_VERIFIER: '1' }), 'all');
  assert.equal(resolveSlotVerifierMode({ KATAKLIP_SLOT_VERIFIER: ' TRUE ' }), 'all');
  assert.equal(resolveSlotVerifierMode({ KATAKLIP_SLOT_VERIFIER: 'selective' }), 'selective');
  assert.equal(isSlotVerifierEnabled({}), true);
  assert.equal(isSlotVerifierEnabled({ KATAKLIP_SLOT_VERIFIER: '0' }), false);
  assert.equal(resolveSlotVerifierMax({}), 24);
  assert.equal(resolveSlotVerifierMax({ KATAKLIP_SLOT_VERIFIER_MAX: '2' }), 2);
  assert.equal(resolveSlotVerifierMax({ KATAKLIP_SLOT_VERIFIER_MAX: 'rusak' }), 24);
  assert.equal(resolveSlotVerifierMax({ KATAKLIP_SLOT_VERIFIER: 'selective' }), 4);
});

test('slot verifier server: kill-switch =0 nol panggilan vision/frame', async () => {
  let calls = 0;
  const report = await runServerSlotVerifier({
    slots: [{ ...slot, chosenAlignment: 0.3 }],
    folderCache: tempDir(),
    env: { KATAKLIP_SLOT_VERIFIER: '0' },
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
      env: { KATAKLIP_SLOT_VERIFIER: 'all' },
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

test('slot verifier server: mode selective slot yakin tidak diverifikasi, slot ragu ya', async () => {
  let visionCalls = 0;
  let frameCalls = 0;
  const report = await runServerSlotVerifier({
    slots: [
      { ...slot, slotIndex: 0, chosenAlignment: 0.92, alignmentMargin: 0.3, conceptHits: 3, variantKey: 'abu' },
      { ...slot, slotIndex: 1, chosenAlignment: 0.5, alignmentMargin: 0.3, conceptHits: 3, variantKey: 'abu' },
    ],
    folderCache: tempDir(),
    env: { KATAKLIP_SLOT_VERIFIER: 'selective' },
    hasApiKey: true,
    frameProvider: async () => {
      frameCalls++;
      return frameProvider();
    },
    callVision: async () => {
      visionCalls++;
      return { status: 'ragu', skor: 58, alasan: 'Merek kurang terbaca' };
    },
  });
  assert.equal(report.mode, 'selective');
  assert.equal(visionCalls, 1);
  assert.equal(frameCalls, 1);
  assert.equal(report.slot[0].status, 'dilewati');
  assert.equal(report.slot[1].status, 'ragu');
  assert.deepEqual(report.slot_dipilih, [1]);
});

test('slot verifier server: cap KATAKLIP_SLOT_VERIFIER_MAX dan tanpa API key tidak_dinilai', async () => {
  let visionCalls = 0;
  const raguSlots = [0, 1, 2].map((i) => ({
    ...slot,
    slotIndex: i,
    chosenAlignment: 0.4 + i * 0.05,
  }));
  const capped = await runServerSlotVerifier({
    slots: raguSlots,
    folderCache: tempDir(),
    env: { KATAKLIP_SLOT_VERIFIER_MAX: '1' },
    hasApiKey: true,
    frameProvider,
    callVision: async () => {
      visionCalls++;
      return { status: 'cocok', skor: 90 };
    },
  });
  assert.equal(visionCalls, 1, 'cap env 1 dihormati');
  assert.equal(capped.slot_dipilih?.length, 1);

  const noKey = await runServerSlotVerifier({
    slots: raguSlots,
    folderCache: tempDir(),
    env: {},
    hasApiKey: false,
    frameProvider: async () => {
      visionCalls++;
      return frameProvider();
    },
    callVision: async () => {
      visionCalls++;
      return { status: 'cocok', skor: 90 };
    },
  });
  assert.equal(visionCalls, 1, 'tanpa API key nol panggilan frame/vision');
  assert.ok(noKey.slot.every((s) => s.status === 'tidak_dinilai'));
});
