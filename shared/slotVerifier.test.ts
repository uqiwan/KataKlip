/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSlotVerifierCacheKey,
  buildSlotVerifierPrompt,
  createMemorySlotVerifierCache,
  nilaiKeraguanSlotVerifier,
  parseSlotVerifierResponse,
  pilihSlotVerifierRagu,
  verifySlotsWithVision,
  type SlotVerifierSlotInput,
} from './slotVerifier.ts';

function slotInput(idx: number, narration = 'Jahitannya rapi dan kuat'): SlotVerifierSlotInput {
  return {
    slotIndex: idx,
    narration,
    visualDirection: 'Close-up jahitan saat bahan diregangkan',
    structure: {
      anchor: 'DETAIL_PRODUK',
      segmentName: 'Detail bahan',
      segmentSubtype: 'detail',
      structureName: 'Affiliate standar',
      peranAlur: 'Bukti',
    },
    requiredParts: ['jahitan'],
    requiredActions: ['meregangkan_bahan'],
    frames: [
      { position: 'awal', videoFile: 'detail.mp4', timestampSec: 1.1 },
      { position: 'tengah', videoFile: 'detail.mp4', timestampSec: 2.0 },
      { position: 'akhir', videoFile: 'detail.mp4', timestampSec: 2.9 },
    ],
  };
}

const frameProvider = async () => [
  {
    positions: ['awal', 'tengah', 'akhir'] as Array<'awal' | 'tengah' | 'akhir'>,
    mimeType: 'image/jpeg',
    dataBase64: 'ZmFrZQ==',
  },
];

test('verifier parser: JSON valid, pagar kode, verdict lama, dan skor saja', () => {
  const ok = parseSlotVerifierResponse(
    '{"status":"cocok","skor":88,"alasan":"Jahitan terlihat jelas","masalah":"","catatan_frame":{"awal":"produk masuk","tengah":"jahitan dekat","akhir":"tetap fokus"}}'
  );
  assert.equal(ok?.status, 'cocok');
  assert.equal(ok?.skor, 88);
  assert.equal(ok?.masalah, null);
  assert.equal(ok?.catatanFrame.tengah, 'jahitan dekat');

  const fenced = parseSlotVerifierResponse(
    'Berikut hasilnya:\n```json\n{"verdict":"SALAH","match_score":30,"reason":"Frame kosong","issue":"Tidak ada produk"}\n```'
  );
  assert.equal(fenced?.status, 'tidak_cocok');
  assert.equal(fenced?.skor, 30);
  assert.equal(fenced?.masalah, 'Tidak ada produk');

  const scoreOnly = parseSlotVerifierResponse({ skor: 63 });
  assert.equal(scoreOnly?.status, 'ragu');

  const statusOnly = parseSlotVerifierResponse({ status: 'ragu', alasan: 'Agak jauh' });
  assert.equal(statusOnly?.skor, 62);

  assert.equal(parseSlotVerifierResponse('bukan json'), null);
  assert.equal(parseSlotVerifierResponse({ tidak_ada: 'apa-apa' }), null);
  assert.equal(parseSlotVerifierResponse(null), null);
});

test('verifier prompt memuat narasi, panduan visual, struktur, bagian dan aksi wajib', () => {
  const prompt = buildSlotVerifierPrompt(slotInput(0));
  assert.match(prompt, /Jahitannya rapi/);
  assert.match(prompt, /Close-up jahitan/);
  assert.match(prompt, /DETAIL_PRODUK/);
  assert.match(prompt, /Detail bahan/);
  assert.match(prompt, /jahitan/);
  assert.match(prompt, /meregangkan_bahan/);
  assert.match(prompt, /AWAL, TENGAH, dan AKHIR/);
});

test('verifier cache key berubah bila narasi/frame berubah, stabil bila sama', () => {
  const a = buildSlotVerifierCacheKey(slotInput(0));
  assert.equal(a, buildSlotVerifierCacheKey(slotInput(0)));
  assert.notEqual(a, buildSlotVerifierCacheKey(slotInput(0, 'Narasi lain sama sekali')));
  const moved = slotInput(0);
  moved.frames = moved.frames.map((f) => ({ ...f, timestampSec: (f.timestampSec || 0) + 3 }));
  assert.notEqual(a, buildSlotVerifierCacheKey(moved));
});

test('verifier nonaktif: dilewati tanpa menyentuh frame/vision', async () => {
  let frameCalls = 0;
  let visionCalls = 0;
  const report = await verifySlotsWithVision({
    slots: [slotInput(0), slotInput(1)],
    enabled: false,
    hasApiKey: true,
    frameProvider: async () => {
      frameCalls++;
      return frameProvider();
    },
    callVision: async () => {
      visionCalls++;
      return { status: 'cocok', skor: 90 };
    },
  });
  assert.equal(frameCalls, 0);
  assert.equal(visionCalls, 0);
  assert.equal(report.status, 'dilewati');
  assert.equal(report.memblokir_render, false);
  assert.equal(report.statistik.panggilan_vision, 0);
});

test('verifier tanpa API key: cache miss tidak_dinilai tanpa panggilan', async () => {
  let visionCalls = 0;
  const report = await verifySlotsWithVision({
    slots: [slotInput(0)],
    enabled: true,
    hasApiKey: false,
    cache: createMemorySlotVerifierCache(),
    frameProvider,
    callVision: async () => {
      visionCalls++;
      return { status: 'cocok', skor: 90 };
    },
  });
  assert.equal(visionCalls, 0);
  assert.equal(report.slot[0].status, 'tidak_dinilai');
  assert.match(report.slot[0].alasan, /API key/);
});

test('verifier cache hit: run kedua tanpa panggilan vision, juga tanpa API key', async () => {
  const cache = createMemorySlotVerifierCache();
  let visionCalls = 0;
  const callVision = async () => {
    visionCalls++;
    return { status: 'ragu', skor: 60, alasan: 'Jahitan agak jauh', masalah: 'Kurang dekat' };
  };
  const first = await verifySlotsWithVision({
    slots: [slotInput(0)],
    enabled: true,
    hasApiKey: true,
    cache,
    frameProvider,
    callVision,
  });
  assert.equal(visionCalls, 1);
  assert.equal(first.slot[0].status, 'ragu');
  assert.equal(first.slot[0].sumber, 'vision');

  const second = await verifySlotsWithVision({
    slots: [slotInput(0)],
    enabled: true,
    hasApiKey: false,
    cache,
    frameProvider: async () => {
      throw new Error('frame tidak boleh diekstrak pada cache hit');
    },
    callVision,
  });
  assert.equal(visionCalls, 1, 'cache hit tidak boleh menambah panggilan');
  assert.equal(second.slot[0].status, 'ragu');
  assert.equal(second.slot[0].sumber, 'cache');
  assert.equal(second.statistik.dari_cache, 1);
  assert.deepEqual(second.slot_bermasalah, [0]);
});

test('verifier tidak memblokir: vision error/timeout/frame gagal menjadi tidak_dinilai', async () => {
  const report = await verifySlotsWithVision({
    slots: [slotInput(0), slotInput(1), slotInput(2)],
    enabled: true,
    hasApiKey: true,
    cache: createMemorySlotVerifierCache(),
    frameProvider: async (slot) => {
      if (slot.slotIndex === 2) return null;
      return frameProvider();
    },
    callVision: async ({ slot }) => {
      if (slot.slotIndex === 0) throw new Error('quota habis');
      return { status: 'cocok', skor: 91, alasan: 'Selaras' };
    },
  });
  assert.equal(report.slot[0].status, 'tidak_dinilai');
  assert.equal(report.slot[1].status, 'cocok');
  assert.equal(report.slot[2].status, 'tidak_dinilai');
  assert.equal(report.memblokir_render, false);
  assert.equal(report.dapat_dilanjutkan, true);
  assert.equal(report.statistik.gagal, 2);

  const timeoutReport = await verifySlotsWithVision({
    slots: [slotInput(0)],
    enabled: true,
    hasApiKey: true,
    timeoutMs: 20,
    frameProvider,
    callVision: () => new Promise(() => {}),
  });
  assert.equal(timeoutReport.slot[0].status, 'tidak_dinilai');
  assert.match(timeoutReport.slot[0].alasan, /timeout/);
});

test('verifier hasil gagal tidak di-cache sehingga bisa dicoba lagi', async () => {
  const cache = createMemorySlotVerifierCache();
  let visionCalls = 0;
  const run = () =>
    verifySlotsWithVision({
      slots: [slotInput(0)],
      enabled: true,
      hasApiKey: true,
      cache,
      frameProvider,
      callVision: async () => {
        visionCalls++;
        if (visionCalls === 1) throw new Error('sementara gagal');
        return { status: 'cocok', skor: 90, alasan: 'Selaras' };
      },
    });
  assert.equal((await run()).slot[0].status, 'tidak_dinilai');
  assert.equal(cache.size(), 0);
  assert.equal((await run()).slot[0].status, 'cocok');
  assert.equal(visionCalls, 2);
});

test('verifier selektif: kriteria ragu, slot yakin tidak dipilih, cap dihormati', () => {
  const yakin = nilaiKeraguanSlotVerifier({
    slotIndex: 0, chosenAlignment: 0.9, alignmentMargin: 0.2,
    conceptHits: 3, variantKey: 'abu', establishedVariantKey: 'abu',
  });
  assert.equal(yakin.ragu, false);

  const kriteria = [
    nilaiKeraguanSlotVerifier({ slotIndex: 1, chosenAlignment: 0.61 }),
    nilaiKeraguanSlotVerifier({ slotIndex: 2, alignmentMargin: 0.07 }),
    nilaiKeraguanSlotVerifier({ slotIndex: 3, conceptHits: 0 }),
    nilaiKeraguanSlotVerifier({
      slotIndex: 4, variantKey: 'navy', establishedVariantKey: 'abu',
    }),
    nilaiKeraguanSlotVerifier({ slotIndex: 5, variantKey: null }),
  ];
  assert.deepEqual(
    kriteria.map((k) => k.alasan[0]),
    [
      'alignment_rendah',
      'margin_tipis',
      'concept_hits_nol',
      'varian_beralih',
      'varian_tak_dikenal',
    ]
  );
  // Sinyal tidak diisi tidak menghukum; produk tanpa varian bisa ditandai.
  assert.equal(nilaiKeraguanSlotVerifier({ slotIndex: 6 }).ragu, false);
  assert.equal(
    nilaiKeraguanSlotVerifier({ slotIndex: 7, variantKey: null, variantKnown: true }).ragu,
    false
  );

  const pilihan = pilihSlotVerifierRagu(
    [
      { slotIndex: 0, chosenAlignment: 0.95, alignmentMargin: 0.3, conceptHits: 2 },
      { slotIndex: 1, chosenAlignment: 0.5 },
      { slotIndex: 2, chosenAlignment: 0.4 },
      { slotIndex: 3, conceptHits: 0 },
    ],
    2
  );
  assert.equal(pilihan.terpilih.length, 2, 'cap 2 dihormati');
  assert.ok(!pilihan.terpilih.some((a) => a.slotIndex === 0));
  assert.deepEqual(
    pilihan.dilewatiYakin.map((a) => a.slotIndex),
    [0]
  );
});

test('verifier selektif: slot yakin tidak diverifikasi, slot ragu diverifikasi', async () => {
  let frameCalls = 0;
  let visionCalls = 0;
  const yakin = {
    ...slotInput(0),
    chosenAlignment: 0.92, alignmentMargin: 0.25, conceptHits: 3,
    variantKey: 'abu',
  };
  const ragu = {
    ...slotInput(1),
    chosenAlignment: 0.5, alignmentMargin: 0.2, conceptHits: 2,
    variantKey: 'abu',
  };
  const report = await verifySlotsWithVision({
    slots: [yakin, ragu],
    enabled: true,
    mode: 'selective',
    hasApiKey: true,
    cache: createMemorySlotVerifierCache(),
    frameProvider: async () => {
      frameCalls++;
      return frameProvider();
    },
    callVision: async () => {
      visionCalls++;
      return { status: 'ragu', skor: 60, alasan: 'Kurang dekat' };
    },
  });
  assert.equal(visionCalls, 1);
  assert.equal(frameCalls, 1, 'frame slot yakin tidak diekstrak');
  assert.equal(report.slot[0].status, 'dilewati');
  assert.match(report.slot[0].alasan, /cukup yakin/);
  assert.equal(report.slot[1].status, 'ragu');
  assert.deepEqual(report.slot_dipilih, [1]);
  assert.deepEqual(report.slot_dilewati_yakin, [0]);
  assert.deepEqual(report.slot[1].alasan_keraguan, ['alignment_rendah']);
});

test('verifier selektif: cap membatasi panggilan dan tanpa API key tidak_dinilai nol panggilan', async () => {
  let visionCalls = 0;
  const slots = [0, 1, 2].map((i) => ({
    ...slotInput(i),
    chosenAlignment: 0.4 + i * 0.05,
  }));
  const capped = await verifySlotsWithVision({
    slots,
    enabled: true,
    mode: 'selective',
    maxSlots: 1,
    hasApiKey: true,
    cache: createMemorySlotVerifierCache(),
    frameProvider,
    callVision: async () => {
      visionCalls++;
      return { status: 'cocok', skor: 90 };
    },
  });
  assert.equal(visionCalls, 1, 'cap 1 = satu panggilan vision');
  assert.equal(capped.slot_dipilih?.length, 1);
  assert.ok(
    capped.slot.some((s) => /di luar cap/.test(s.alasan)),
    'slot ragu di luar cap dinyatakan eksplisit'
  );

  let frameCalls = 0;
  const noKey = await verifySlotsWithVision({
    slots: [{ ...slotInput(0), chosenAlignment: 0.5 }],
    enabled: true,
    mode: 'selective',
    hasApiKey: false,
    cache: createMemorySlotVerifierCache(),
    frameProvider: async () => {
      frameCalls++;
      return frameProvider();
    },
    callVision: async () => {
      visionCalls++;
      return { status: 'cocok', skor: 90 };
    },
  });
  assert.equal(frameCalls, 0);
  assert.equal(visionCalls, 1, 'tanpa API key tidak ada panggilan baru');
  assert.equal(noKey.slot[0].status, 'tidak_dinilai');
});

test('verifier prompt memuat konteks varian slot tetangga', async () => {
  const prompt = buildSlotVerifierPrompt({
    ...slotInput(1),
    variantKey: 'navy',
    neighborVariants: [
      { slotIndex: 0, variantKey: 'abu' },
      { slotIndex: 2, variantKey: 'abu' },
    ],
  });
  assert.match(prompt, /Varian\/warna dominan produk yang diharapkan.*navy/);
  assert.match(prompt, /Konteks varian slot tetangga: slot 1=abu, slot 3=abu/);

  // Konteks tetangga juga diisi otomatis dari variantKey slot sekitar.
  let promptTertangkap = '';
  await verifySlotsWithVision({
    slots: [
      { ...slotInput(0), variantKey: 'abu', chosenAlignment: 0.9 },
      { ...slotInput(1), variantKey: 'navy', chosenAlignment: 0.5 },
    ],
    enabled: true,
    mode: 'selective',
    hasApiKey: true,
    cache: createMemorySlotVerifierCache(),
    frameProvider,
    callVision: async ({ prompt: p }) => {
      promptTertangkap = p;
      return { status: 'ragu', skor: 55, alasan: 'Varian beralih' };
    },
  });
  assert.match(promptTertangkap, /slot 1=abu/);
});

test('Gelombang 7: rerank semua slot menghormati cap biaya, slot ragu diprioritaskan', async () => {
  let calls = 0;
  const report = await verifySlotsWithVision({
    slots: [0, 1, 2, 3].map((i) => ({
      ...slotInput(i),
      chosenAlignment: i === 3 ? 0.4 : 0.95,
    })),
    enabled: true,
    mode: 'all',
    maxSlots: 2,
    hasApiKey: true,
    cache: createMemorySlotVerifierCache(),
    frameProvider,
    callVision: async () => {
      calls++;
      return { status: 'cocok', skor: 90 };
    },
  });
  assert.equal(calls, 2);
  assert.ok(report.slot_dipilih?.includes(3), 'slot ragu harus diprioritaskan dalam cap');
});
