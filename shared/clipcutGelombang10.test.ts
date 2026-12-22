/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  antiUlangAktif,
  auditJendelaFinal,
  bentrok,
  cariJendelaBebas,
  hitungFlagPakaiUlang,
  tegakkanAntiUlang,
} from './clipcutAntiUlangAdegan.ts';
import {
  ekstrakMerekDisebut,
  nilaiJendelaRevealUtama,
  nilaiKontrakPeranPengenalan,
  nilaiPengenalanProduk,
  revealAwalAktif,
  tandaiPeranPengenalanSlot,
} from './clipcutProductIntro.ts';
import {
  deriveSegmentSubtype,
  inferStructuredSegmentSpec,
} from './clipcutBlueprintSync.ts';
import {
  evaluateCoverageQc,
  evaluateTrueFootageShortage,
  runUnifiedEditorialBeamSearch,
} from './clipcutEditorialBrain.ts';

const peran = (slots: any[]) => tandaiPeranPengenalanSlot(slots).map((x) => x.peran);

test('G10 peran: reveal multi-slot utama hanya slot pertama segmen', () => {
  assert.deepEqual(
    peran([
      { segmen_indeks: 0, segmen_nama: 'HOOK', segmen_subtype: 'hook', sub_indeks: 0, teks: 'Stop dulu' },
      { segmen_indeks: 1, segmen_nama: 'PRODUCT REVEAL + CURIOSITY', segmen_subtype: 'reveal_curiosity', sub_indeks: 0, teks: 'Kenalin Riliza', visualDirection: 'Reveal produk, sorot detail bahan' },
      { segmen_indeks: 1, segmen_nama: 'PRODUCT REVEAL + CURIOSITY', segmen_subtype: 'reveal_curiosity', sub_indeks: 1, teks: 'Lihat tampilannya', visualDirection: 'detail bahan' },
      { segmen_indeks: 1, segmen_nama: 'PRODUCT REVEAL + CURIOSITY', segmen_subtype: 'reveal_curiosity', sub_indeks: 2, teks: 'Penasaran kan', visualDirection: 'close-up' },
      { segmen_indeks: 2, segmen_nama: 'DETAIL', segmen_subtype: 'detail', sub_indeks: 0, teks: 'Jahitannya rapi' },
    ]),
    ['bukan_pengenalan', 'pengenalan_utama', 'pengenalan_lanjutan', 'pengenalan_lanjutan', 'bukan_pengenalan']
  );
});

test('G10 peran: nama segmen saja, panduan campuran, hook dua micro-slot', () => {
  assert.deepEqual(
    peran([
      { segmen_indeks: 0, segmen_nama: 'HOOK', sub_indeks: 0, teks: 'Masalahnya' },
      { segmen_indeks: 0, segmen_nama: 'HOOK', sub_indeks: 1, teks: 'capek banget' },
      { segmen_indeks: 1, segmen_nama: 'Product Reveal', sub_indeks: 0, teks: 'Ini dia', visualDirection: 'Reveal produk lalu detail bahan' },
      { segmen_indeks: 1, segmen_nama: 'Product Reveal', sub_indeks: 1, teks: 'Detailnya', visualDirection: 'detail bahan' },
    ]),
    ['bukan_pengenalan', 'bukan_pengenalan', 'pengenalan_utama', 'pengenalan_lanjutan']
  );
  assert.equal(ekstrakMerekDisebut('Kenalin Riliza, celana adem ini'), 'Riliza');
  assert.equal(revealAwalAktif({ KATAKLIP_REVEAL_AWAL: '0' }), false);
  assert.equal(antiUlangAktif({ KATAKLIP_ANTI_ULANG: '0' }), false);
});

test('G10 blueprint: reveal/solution/after/feature', () => {
  assert.equal(deriveSegmentSubtype({ segmentName: 'PRODUCT REVEAL + CURIOSITY' }), 'reveal_curiosity');
  assert.equal(deriveSegmentSubtype({ segmentName: 'PRODUCT SOLUTION' }), 'solusi');
  assert.equal(deriveSegmentSubtype({ segmentName: 'FEATURE DEMONSTRATION' }), 'demo');
  const reveal = inferStructuredSegmentSpec({
    segmentName: 'PRODUCT REVEAL + CURIOSITY',
    visualDirection: 'Kemasan utuh dibuka sampai merek terbaca lalu detail',
    spokenDialogue: 'Kenalin Riliza',
    index: 1,
    total: 4,
  });
  assert.equal(reveal.segment_subtype, 'reveal_curiosity');
  assert.equal(reveal.is_reveal_curiosity, true);
  assert.equal(reveal.target_full_unboxing_sequence, true);
  assert.equal(reveal.required_unboxing_stage, 'full_unboxing_sequence');
  const solution = inferStructuredSegmentSpec({
    segmentName: 'PRODUCT SOLUTION',
    visualDirection: 'Produk sebagai solusi, kemasan bermerek',
    spokenDialogue: 'Solusinya ini',
    index: 1,
    total: 4,
  });
  assert.equal(solution.pillar, 'solusi_produk');
  const after = inferStructuredSegmentSpec({
    segmentName: 'AFTER + PRODUCT REVEAL',
    visualDirection: 'Hasil dipakai model, full look sesudah memakai',
    spokenDialogue: 'Hasilnya dipakai seharian',
    index: 2,
    total: 4,
  });
  assert.notEqual(after.required_unboxing_stage, 'full_unboxing_sequence');
  assert.notEqual(after.pillar, 'solusi_produk');
  const feature = inferStructuredSegmentSpec({
    segmentName: 'FEATURE DEMONSTRATION',
    visualDirection: 'Demonstrasi fitur produk',
    spokenDialogue: 'Fiturnya begini',
    index: 2,
    total: 4,
  });
  assert.equal(feature.segment_subtype, 'demo');
});

test('G10 kontrak: tanpa full fallback QC, merek beda gagal, terbungkus tanpa OCR bukan penuh', () => {
  const terbungkus = nilaiPengenalanProduk({
    meta: { unboxing_stage: 'sealed_package' },
    merekDisebut: 'Riliza',
    teksKlausa: 'Kenalin Riliza',
  });
  const tanpaFull = nilaiKontrakPeranPengenalan({
    peran: 'pengenalan_utama',
    nilai: terbungkus,
    adaFullBermerek: false,
    adaFullSequence: false,
  });
  assert.equal(tanpaFull.lolosPenuh, false);
  assert.equal(tanpaFull.tingkat, 'fallback_qc');
  const beda = nilaiPengenalanProduk({
    meta: {
      unboxing_stage: 'full_unboxing_sequence',
      visible_text_ocr: ['Lumina'],
      brand_visibility_score: 0.95,
    },
    merekDisebut: 'Riliza',
    teksKlausa: 'Kenalin Riliza',
  });
  assert.equal(beda.lolos, false);
  assert.equal(
    nilaiKontrakPeranPengenalan({ peran: 'pengenalan_utama', nilai: beda, adaFullBermerek: true, adaFullSequence: true }).lolosPenuh,
    false
  );
});

test('G10 jendela reveal: puncak di luar jendela digeser atau terflag', () => {
  const geser = nilaiJendelaRevealUtama({
    mulai: 0,
    durasi: 2,
    puncak: 3.2,
    awalRangkaian: 0,
    rentangMulai: 0,
    rentangAkhir: 5,
  });
  assert.ok(geser.mulaiGeser != null);
  assert.ok(3.2 >= geser.mulaiGeser! && 3.2 <= geser.mulaiGeser! + 2);
  const mustahil = nilaiJendelaRevealUtama({
    mulai: 0,
    durasi: 1,
    puncak: 4,
    awalRangkaian: 0,
    rentangMulai: 0,
    rentangAkhir: 2,
  });
  assert.equal(mustahil.flagQc, 'puncak_reveal_di_luar_jendela');
});

const candBeam = (unitId: number, score: number, extra: any = {}) => ({
  unitId,
  videoId: extra.videoId ?? 0,
  binKey: `b${unitId}`,
  startSec: extra.startSec ?? unitId * 4,
  durationSec: 2.5,
  score,
  shotType: 'medium',
  hasProductVisible: true,
  hardGatePass: true,
  ...extra,
});
const fullCand = (unitId: number, score: number, extra: any = {}) =>
  candBeam(unitId, score, {
    keadaanProduk: 'baru_dibuka',
    pengenalanLolos: true,
    pengenalanSkor: 98,
    merekStatus: 'cocok',
    merekTerbaca: 'Riliza',
    rangkaianLengkap: true,
    sceneKey: `unboxing:0:${unitId}`,
    unboxingStage: 'full_unboxing_sequence',
    ...extra,
  });
const biasaCand = (unitId: number, score: number, extra: any = {}) =>
  candBeam(unitId, score, {
    keadaanProduk: 'detail_bahan',
    pengenalanLolos: false,
    pengenalanSkor: 20,
    merekStatus: 'tidak_terbaca',
    ...extra,
  });

test('G10 beam: tiga slot reveal, full jatuh slot utama walau skor lanjutan lebih tinggi', () => {
  const slots = [0, 1, 2].map((sub) => ({
    isPriorityHeroSlot: true,
    pillar: 'solusi_produk',
    anchorType: 'SOLUSI_PRODUK',
    hardGateStrict: sub === 0,
    slotIndex: sub + 1,
    segmentIndex: 1,
    segmenNama: 'PRODUCT REVEAL + CURIOSITY',
    segmenSubtype: 'reveal_curiosity',
    pengenalanSubIndeks: sub,
    pengenalanPeran: sub === 0 ? 'pengenalan_utama' : 'pengenalan_lanjutan',
    narrationText: 'Kenalin Riliza',
    merekDisebut: 'Riliza',
  })) as any[];
  const full = fullCand(1, 1);
  const beam = runUnifiedEditorialBeamSearch({
    slots,
    scoredMatrix: [
      [full, biasaCand(2, 2)],
      [fullCand(1, 99), biasaCand(3, 2)],
      [fullCand(1, 99), biasaCand(4, 2)],
    ],
    videoCount: 1,
  });
  assert.equal(beam.chosenPerSlot[0].candidate.unitId, 1);
  assert.notEqual(beam.chosenPerSlot[1].candidate.unitId, 1);
  assert.notEqual(beam.chosenPerSlot[2].candidate.unitId, 1);
  assert.deepEqual(beam.revealUtamaFallbackSlots, []);
});

test('G10 beam: full tidak diambil hook/detail/CTA sebelum utama', () => {
  const slots = [
    { isPriorityHeroSlot: true, pillar: 'hook', anchorType: 'HOOK', slotIndex: 0, pengenalanPeran: 'bukan_pengenalan', narrationText: 'Stop' },
    { isPriorityHeroSlot: true, pillar: 'solusi_produk', anchorType: 'SOLUSI_PRODUK', slotIndex: 1, pengenalanPeran: 'pengenalan_utama', narrationText: 'Kenalin Riliza', merekDisebut: 'Riliza' },
    { isPriorityHeroSlot: false, pillar: 'penjelasan_produk', anchorType: 'DETAIL_PRODUK', slotIndex: 2, pengenalanPeran: 'bukan_pengenalan', narrationText: 'Detail' },
    { isPriorityHeroSlot: true, pillar: 'penutup', anchorType: 'CTA', slotIndex: 3, pengenalanPeran: 'bukan_pengenalan', narrationText: 'Checkout' },
  ] as any[];
  const beam = runUnifiedEditorialBeamSearch({
    slots,
    scoredMatrix: [
      [fullCand(1, 99), biasaCand(2, 2)],
      [fullCand(1, 1), biasaCand(3, 2)],
      [fullCand(1, 99), biasaCand(4, 2)],
      [fullCand(1, 99), biasaCand(5, 2)],
    ],
    videoCount: 1,
  });
  assert.deepEqual(beam.chosenPerSlot.map((x) => x.candidate.unitId), [2, 1, 4, 5]);
});

test('G10 beam: tanpa full fallback QC terflag', () => {
  const beam = runUnifiedEditorialBeamSearch({
    slots: [{
      isPriorityHeroSlot: true,
      pillar: 'solusi_produk',
      anchorType: 'SOLUSI_PRODUK',
      slotIndex: 1,
      pengenalanPeran: 'pengenalan_utama',
      narrationText: 'Kenalin Riliza',
      merekDisebut: 'Riliza',
    }] as any[],
    scoredMatrix: [[candBeam(1, 5, {
      keadaanProduk: 'terbungkus',
      pengenalanLolos: true,
      pengenalanSkor: 62,
      merekStatus: 'tidak_terbaca',
    })]],
    videoCount: 1,
  });
  assert.deepEqual(beam.revealUtamaFallbackSlots, [0]);
});

test('G10 anti-ulang modul: overlap, scene disjoint, dhash, duplikat file, celah, hold, callback', () => {
  assert.equal(bentrok({ videoId: 1, mulai: 0, durasi: 2 }, { videoId: 1, mulai: 1.8, durasi: 2 }).bentrok, true);
  assert.equal(bentrok({ videoId: 1, mulai: 0, durasi: 1, sceneKey: 'unboxing:1:1' }, { videoId: 1, mulai: 5, durasi: 1, sceneKey: 'unboxing:1:1' }).sebab, 'adegan_sama');
  assert.equal(bentrok({ videoId: 1, mulai: 0, durasi: 1, dhash: '0123456789abcdef' }, { videoId: 2, mulai: 0, durasi: 1, dhash: '0123456789abcdee' }).sebab, 'frame_mirip');
  assert.equal(bentrok({ videoId: 1, kunciSumber: 'a'.repeat(64), mulai: 0, durasi: 2 }, { videoId: 2, kunciSumber: 'a'.repeat(64), mulai: 1, durasi: 2 }).bentrok, true);
  assert.equal(bentrok({ videoId: 1, mulai: 0, durasi: 2 }, { videoId: 1, mulai: 2.2, durasi: 2 }).sebab, 'celah_terlalu_rapat');
  assert.equal(bentrok({ videoId: 1, mulai: 0, durasi: 2, holdGroupId: 'h1', sceneKey: 's' }, { videoId: 1, mulai: 2, durasi: 2, holdGroupId: 'h1', sceneKey: 's' }).bentrok, false);
  assert.equal(bentrok({ videoId: 1, mulai: 0, durasi: 2 }, { videoId: 1, mulai: 0, durasi: 2, callbackEksplisit: true }).bentrok, false);
  const bebas = cariJendelaBebas({
    videoId: 1,
    rentangEvent: { mulai: 0, akhir: 10 },
    durasi: 2,
    terpakai: [{ videoId: 1, mulai: 0, durasi: 2, slotIndeks: 0 }],
    mulaiDiinginkan: 0,
    slotIndeks: 1,
  });
  assert.ok(bebas && bebas.mulai >= 2.42);
});

test('G10 anti-ulang: satu unboxing dua slot + footage lain -> kandidat bebas, tanpa footage lain flag stok', () => {
  const slotUtama = {
    indeks: 0,
    krusial: true,
    jendela: { videoId: 1, mulai: 0, durasi: 2, sceneKey: 'unboxing:1:1', slotIndeks: 0 },
  };
  const denganLain = tegakkanAntiUlang([
    slotUtama,
    {
      indeks: 1,
      jendela: { videoId: 1, mulai: 3, durasi: 2, sceneKey: 'unboxing:1:1', slotIndeks: 1 },
      alternatif: [
        { jendela: { videoId: 2, mulai: 0, durasi: 2, slotIndeks: 1 }, skor: 80, data: { video_id: 2 } },
      ],
    },
  ]);
  assert.equal(denganLain.kekurangan.ada, false);
  assert.equal((denganLain.diganti.get(1)?.data as any).video_id, 2);
  const tanpaLain = tegakkanAntiUlang([
    slotUtama,
    { indeks: 1, jendela: { videoId: 1, mulai: 3, durasi: 2, sceneKey: 'unboxing:1:1', slotIndeks: 1 } },
  ]);
  assert.equal(tanpaLain.kekurangan.ada, true);
  assert.equal(tanpaLain.kekurangan.pasangan[0].sebab, 'stok_habis');
  assert.deepEqual(hitungFlagPakaiUlang([
    { videoId: 1, mulai: 0, durasi: 2, slotIndeks: 0 },
    { videoId: 1, mulai: 1, durasi: 2, slotIndeks: 1 },
  ]).map((x) => x.pakaiUlang), [true, true]);
});

test('G10 anti-ulang: slot terkunci tidak digeser dan terflag', () => {
  const hasil = tegakkanAntiUlang([
    { indeks: 0, terkunci: true, jendela: { videoId: 1, mulai: 0, durasi: 2, slotIndeks: 0, terkunci: true } },
    {
      indeks: 1,
      terkunci: true,
      jendela: { videoId: 1, mulai: 1, durasi: 2, slotIndeks: 1, terkunci: true },
      rentangEvent: { mulai: 0, akhir: 10 },
    },
  ]);
  assert.equal(hasil.digeser.size, 0);
  assert.equal(hasil.kekurangan.pasangan[0].sebab, 'terkunci');
  assert.equal(auditJendelaFinal([
    { videoId: 1, mulai: 0, durasi: 2, slotIndeks: 0 },
    { videoId: 1, mulai: 5, durasi: 2, slotIndeks: 1 },
  ]).length, 0);
});

test('G10 beam bersih menang emergency dan pool dilebarkan sebelum reuse', () => {
  const slots = [
    { isPriorityHeroSlot: false, anchorType: 'PENDUKUNG', slotIndex: 0 },
    { isPriorityHeroSlot: false, anchorType: 'PENDUKUNG', slotIndex: 1 },
  ] as any[];
  const beam = runUnifiedEditorialBeamSearch({
    slots,
    scoredMatrix: [
      [candBeam(1, 10, { startSec: 0 }), candBeam(2, 1, { startSec: 5 })],
      [
        candBeam(1, 99, { startSec: 0, hardGatePass: true }),
        candBeam(3, 1, { startSec: 10, hardGatePass: false }),
      ],
    ],
    videoCount: 1,
    strictNoReuse: true,
  } as any);
  assert.notEqual(beam.chosenPerSlot[0].candidate.unitId, beam.chosenPerSlot[1].candidate.unitId);
  assert.equal(beam.overlapReuseCount, 0);
});

test('G10 shortage/QC: overlap tidak ditelan durasi cukup, keunikan perlu footage', () => {
  assert.equal(evaluateTrueFootageShortage({
    totalUniqueSourceDuration: 100,
    durAudio: 10,
    slots: [
      { video_id: 1, sumber_mulai: 0, sumber_durasi: 2 },
      { video_id: 1, sumber_mulai: 1, sumber_durasi: 2 },
    ],
  }), true);
  const report = evaluateCoverageQc([
    {
      slotIndex: 0,
      segmentKey: 1,
      segmentLabel: 'PRODUCT REVEAL + CURIOSITY',
      requiredDurationSec: 2,
      chosenGatePass: true,
      chosenAlignment: 0.9,
      candidates: [{ key: 'unit:1', durationSec: 3, hardGatePass: true, usable: true }],
      pengenalanPeran: 'pengenalan_utama',
      rangkaianLengkap: false,
      adaFullBermerek: true,
      adeganBerulangDengan: [1],
    } as any,
    {
      slotIndex: 1,
      segmentKey: 1,
      segmentLabel: 'PRODUCT REVEAL + CURIOSITY',
      requiredDurationSec: 2,
      chosenGatePass: true,
      chosenAlignment: 0.9,
      candidates: [{ key: 'unit:2', durationSec: 3, hardGatePass: true, usable: true }],
      pengenalanPeran: 'pengenalan_lanjutan',
      rangkaianLengkap: true,
      adaFullBermerek: true,
      adeganBerulangDengan: [0],
    } as any,
  ]);
  assert.equal(report.status, 'perlu_footage');
  assert.ok(report.kekurangan_adegan_unik?.ada);
  assert.match(report.pesan_satu_baris || report.pesan.join(' '), /adegan yang sama|tambah footage/i);
});
