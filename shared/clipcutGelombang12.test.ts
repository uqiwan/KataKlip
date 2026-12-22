/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Gelombang 12 (shared): momen reveal dikenali dari isi narasi.
 * Saat VO menyebut solusi/merek ("akhirnya nemu solusi dari Riliza",
 * "untungnya ada produk ini dari Riliza", "nah ini solusinya celana
 * jumbo dari Riliza", "spill celana formal dari Riliza"), visual
 * wajib shot celana navy kemasan plastik bening utuh, teks RILIZA
 * besar + hangtag, tangan memegang baru mau dibuka — biasanya ada
 * di footage detail. Sinyal teks kelas-satu, tier terbungkus
 * bermerek setara full bermerek, reservasi tier >= 2, klasifikasi
 * label Inggris, dan merek huruf kecil ditegakkan di sini.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cocokkanMerekTerbaca,
  ekstrakMerekDisebut,
  isSlotPengenalanProduk,
  isTeksRevealKuat,
  klasifikasiKeadaanProduk,
  nilaiKontrakPeranPengenalan,
  nilaiPengenalanProduk,
  sinyalRevealKuatDariTeks,
  tandaiPeranPengenalanSlot,
} from './clipcutProductIntro.ts';
import { klasifikasiMaksudKlausa } from './clipcutHumanEdit.ts';
import {
  deriveSegmentSubtype,
  inferStructuredSegmentSpec,
} from './clipcutBlueprintSync.ts';
import {
  runUnifiedEditorialBeamSearch,
  tierRevealUtamaKandidat,
} from './clipcutEditorialBrain.ts';

const KALIMAT_REVEAL = [
  'akhirnya nemu solusi dari Riliza',
  'untungnya ada produk ini dari Riliza',
  'nah ini solusinya celana jumbo dari Riliza',
  'spill celana formal dari Riliza',
  // Varian huruf kecil / wajar.
  'akhirnya nemu solusi dari riliza',
  'untungnya ada produk ini dari riliza dong',
  'nah ini solusinya celana jumbo dari riliza',
  'spill celana formal dari riliza dong kak',
  'kenalin celana formal dari riliza',
];

const peran = (slots: any[]) =>
  tandaiPeranPengenalanSlot(slots).map((x) => x.peran);

test('G12 sinyal teks reveal kuat + ekstrak merek huruf kecil, negatif null', () => {
  for (const kalimat of KALIMAT_REVEAL) {
    assert.equal(isTeksRevealKuat(kalimat), true, kalimat);
    assert.equal(sinyalRevealKuatDariTeks(kalimat).merek, 'Riliza', kalimat);
    assert.equal(ekstrakMerekDisebut(kalimat), 'Riliza', kalimat);
    assert.equal(klasifikasiMaksudKlausa(kalimat).maksud, 'solusi', kalimat);
  }
  assert.equal(ekstrakMerekDisebut('spill celana formalnya dari riliza'), 'Riliza');
  assert.equal(ekstrakMerekDisebut('kenalin riliza nih'), 'Riliza');
  // Negatif: kata umum sesudah dari bukan merek, bukan reveal kuat.
  for (const negatif of [
    'spill celana dari bahan katun',
    'solusinya dari bahan alami',
    'untungnya ada produk ini dari toko sebelah',
    'akhirnya nemu solusi dari kemarin',
    'spill dong dari mana belinya',
    'celana ini dari bahan katun adem',
    'aku beli dari kemarin di toko',
  ]) {
    assert.equal(isTeksRevealKuat(negatif), false, negatif);
    assert.equal(ekstrakMerekDisebut(negatif), null, negatif);
  }
});

test('G12 peran: kalimat reveal x segmen nama lain + hook 2 slot + sub_indeks campur', () => {
  for (const kalimat of KALIMAT_REVEAL) {
    // Hook 2 micro-slot, segmen bernama DETAIL subtype detail,
    // panduan campuran detail/demo, klausa merek BUKAN slot pertama
    // segmennya, sub_indeks campur: kalimat reveal tetap utama.
    const hasil = tandaiPeranPengenalanSlot([
      { segmen_indeks: 0, segmen_nama: 'HOOK', segmen_subtype: 'hook', sub_indeks: 0, teks: 'Celana sempit bikin ribet' },
      { segmen_indeks: 0, segmen_nama: 'HOOK', segmen_subtype: 'hook', sub_indeks: 1, teks: 'capek banget kan' },
      { segmen_indeks: 1, segmen_nama: 'DETAIL PRODUK', segmen_subtype: 'detail', sub_indeks: 7, teks: 'lihat dulu tampilannya', visualDirection: 'detail bahan, model memakai produk' },
      { segmen_indeks: 1, segmen_nama: 'DETAIL PRODUK', segmen_subtype: 'detail', sub_indeks: 0, teks: kalimat, visualDirection: 'detail bahan, demo pemakaian' },
      { segmen_indeks: 1, segmen_nama: 'DETAIL PRODUK', segmen_subtype: 'detail', sub_indeks: 3, teks: 'penasaran kan bahannya', visualDirection: 'close up detail jahitan' },
      { segmen_indeks: 2, segmen_nama: 'CTA', segmen_subtype: 'cta', sub_indeks: 0, teks: 'cek keranjang kuning' },
    ]);
    assert.deepEqual(
      hasil.map((x) => x.peran),
      [
        'bukan_pengenalan',
        'bukan_pengenalan',
        'bukan_pengenalan',
        'pengenalan_utama',
        'pengenalan_lanjutan',
        'bukan_pengenalan',
      ],
      kalimat
    );
    assert.equal(hasil[3].teksRevealKuat, true, kalimat);
    assert.equal(hasil[3].merekReveal, 'Riliza', kalimat);

    // Segmen reveal bernama benar tetapi klausa merek kedua:
    // utama menggeser dari slot pertama segmen ke kalimat merek.
    assert.deepEqual(
      peran([
        { segmen_indeks: 0, segmen_nama: 'HOOK', segmen_subtype: 'hook', sub_indeks: 0, teks: 'Stop dulu' },
        { segmen_indeks: 0, segmen_nama: 'HOOK', segmen_subtype: 'hook', sub_indeks: 1, teks: 'jangan skip' },
        { segmen_indeks: 1, segmen_nama: 'PRODUCT REVEAL + CURIOSITY', segmen_subtype: 'reveal_curiosity', sub_indeks: 5, teks: 'penasaran kan ini apa', visualDirection: 'detail bahan' },
        { segmen_indeks: 1, segmen_nama: 'PRODUCT REVEAL + CURIOSITY', segmen_subtype: 'reveal_curiosity', sub_indeks: 0, teks: kalimat, visualDirection: 'model memakai produk, detail bahan' },
        { segmen_indeks: 1, segmen_nama: 'PRODUCT REVEAL + CURIOSITY', segmen_subtype: 'reveal_curiosity', sub_indeks: 1, teks: 'lihat detailnya' },
      ]),
      [
        'bukan_pengenalan',
        'bukan_pengenalan',
        'pengenalan_lanjutan',
        'pengenalan_utama',
        'pengenalan_lanjutan',
      ],
      kalimat
    );

    // isSlotPengenalanProduk sama: lepas indeks global, tidak diveto
    // subtype detail/demo dan panduan campuran.
    assert.equal(
      isSlotPengenalanProduk({
        indeks: 7,
        segmen_subtype: 'detail',
        segmen_nama: 'DETAIL PRODUK',
        pillar: 'penjelasan_produk',
        teks: kalimat,
        visualDirection: 'detail bahan, model memakai produk',
      }),
      true,
      kalimat
    );
    assert.equal(
      isSlotPengenalanProduk({ indeks: 0, pillar: 'hook', teks: kalimat }),
      true,
      kalimat
    );
  }
});

test('G12 peran: urutan grup memakai urutan array, bukan sub_indeks campur', () => {
  assert.deepEqual(
    peran([
      { segmen_indeks: 1, segmen_nama: 'PRODUCT REVEAL', segmen_subtype: 'reveal_curiosity', sub_indeks: 2, teks: 'ini dia' },
      { segmen_indeks: 1, segmen_nama: 'PRODUCT REVEAL', segmen_subtype: 'reveal_curiosity', sub_indeks: 0, teks: 'lihat ini' },
      { segmen_indeks: 1, segmen_nama: 'PRODUCT REVEAL', segmen_subtype: 'reveal_curiosity', sub_indeks: 1, teks: 'penasaran kan' },
    ]),
    ['pengenalan_utama', 'pengenalan_lanjutan', 'pengenalan_lanjutan']
  );
  // Panduan produk sebagai solusi/hangtag/kemasan plastik dipegang
  // adalah pengenalan walau subtype detail + panduan campuran.
  assert.equal(
    isSlotPengenalanProduk({
      segmen_subtype: 'detail',
      visualDirection:
        'detail bahan dulu, lalu produk sebagai solusi: kemasan plastik bening dipegang tangan, hangtag terbaca',
    }),
    true
  );
  assert.deepEqual(
    peran([
      { segmen_indeks: 1, segmen_nama: 'DETAIL', segmen_subtype: 'detail', sub_indeks: 0, teks: 'ini dia', visualDirection: 'kemasan plastik dipegang, hangtag merek terbaca, lalu detail bahan' },
      { segmen_indeks: 1, segmen_nama: 'DETAIL', segmen_subtype: 'detail', sub_indeks: 1, teks: 'bahannya adem', visualDirection: 'detail bahan' },
    ]),
    ['pengenalan_utama', 'pengenalan_lanjutan']
  );
});

test('G12 blueprint: dialog reveal tidak diratakan jadi detail', () => {
  for (const kalimat of KALIMAT_REVEAL) {
    assert.equal(
      deriveSegmentSubtype({
        segmentName: 'DETAIL PRODUK',
        visualDirection: 'close up detail bahan dan jahitan',
        spokenDialogue: kalimat,
      }),
      'reveal_curiosity',
      kalimat
    );
    const spec = inferStructuredSegmentSpec({
      segmentName: 'DETAIL PRODUK',
      visualDirection: 'close up detail bahan, model memakai produk',
      spokenDialogue: kalimat,
      index: 2,
      total: 5,
    });
    assert.equal(spec.segment_subtype, 'reveal_curiosity', kalimat);
    assert.equal(spec.pillar, 'solusi_produk', kalimat);
    assert.notEqual(spec.required_unboxing_stage, 'none', kalimat);
    assert.equal(spec.is_reveal_curiosity, true, kalimat);
  }
  // Nama generik + panduan detail + dialog reveal.
  const generik = inferStructuredSegmentSpec({
    segmentName: 'Segmen 2',
    visualDirection: 'detail bahan jarak dekat',
    spokenDialogue: 'spill celana formal dari riliza',
    index: 1,
    total: 4,
  });
  assert.equal(generik.segment_subtype, 'reveal_curiosity');
  assert.equal(generik.pillar, 'solusi_produk');
  assert.notEqual(generik.required_unboxing_stage, 'none');
  // Panduan produk sebagai solusi/hangtag/kemasan plastik dipegang.
  const panduan = inferStructuredSegmentSpec({
    segmentName: 'DEMO',
    visualDirection:
      'produk sebagai solusi, kemasan plastik bening dipegang tangan dengan hangtag terbaca, lalu demo',
    spokenDialogue: 'ini dia produknya',
    index: 1,
    total: 4,
  });
  assert.equal(panduan.segment_subtype, 'reveal_curiosity');
  assert.equal(panduan.pillar, 'solusi_produk');
  assert.notEqual(panduan.required_unboxing_stage, 'none');
  // AFTER hasil dipakai tetap bukan unboxing.
  const after = inferStructuredSegmentSpec({
    segmentName: 'AFTER + PRODUCT REVEAL',
    visualDirection: 'Hasil dipakai model, full look sesudah memakai',
    spokenDialogue: 'Hasilnya dipakai seharian',
    index: 2,
    total: 4,
  });
  assert.notEqual(after.pillar, 'solusi_produk');
  assert.equal(after.required_unboxing_stage, 'none');
});

const SHOT_PERSIS = {
  keadaanProduk: 'terbungkus',
  merekStatus: 'cocok',
  merekTerbaca: 'RILIZA',
  kemasanUtuh: true,
  isPackagingHero: true,
  unboxingStage: 'sealed_package',
};

test('G12 tier: shot persis terbungkus bermerek setara full bermerek, di atas full tanpa merek/nametag/sealed tanpa merek', () => {
  assert.equal(tierRevealUtamaKandidat(SHOT_PERSIS, 'Riliza'), 3);
  assert.equal(
    tierRevealUtamaKandidat(
      { rangkaianLengkap: true, merekStatus: 'cocok', merekTerbaca: 'RILIZA' },
      'Riliza'
    ),
    3
  );
  // Full tanpa merek terbaca tidak mengalahkan terbungkus bermerek.
  assert.equal(
    tierRevealUtamaKandidat(
      { rangkaianLengkap: true, merekStatus: 'tidak_terbaca' },
      'Riliza'
    ),
    2
  );
  // Nametag / baru dibuka bermerek cocok = 2 (dulu 0).
  assert.equal(
    tierRevealUtamaKandidat(
      { keadaanProduk: 'merek_ditunjukkan', merekStatus: 'cocok', merekTerbaca: 'RILIZA' },
      'Riliza'
    ),
    2
  );
  assert.equal(
    tierRevealUtamaKandidat(
      { keadaanProduk: 'baru_dibuka', merekStatus: 'cocok', merekTerbaca: 'RILIZA' },
      'Riliza'
    ),
    2
  );
  // Sealed tanpa merek terbaca = 2 (dulu 1, kalah full tanpa merek).
  assert.equal(
    tierRevealUtamaKandidat(
      { keadaanProduk: 'terbungkus', merekStatus: 'tidak_terbaca', kemasanUtuh: true, unboxingStage: 'sealed_package' },
      'Riliza'
    ),
    2
  );
  // Lolos lain = 1, bukan pengenalan = 0.
  assert.equal(
    tierRevealUtamaKandidat(
      { keadaanProduk: 'dikeluarkan', merekStatus: 'cocok' },
      'Riliza'
    ),
    1
  );
  assert.equal(
    tierRevealUtamaKandidat(
      { keadaanProduk: 'terbungkus', merekStatus: 'beda', merekTerbaca: 'Lumina' },
      'Riliza'
    ),
    0
  );
  assert.equal(
    tierRevealUtamaKandidat(
      { keadaanProduk: 'terbungkus', merekStatus: 'cocok', isProductInUse: true },
      'Riliza'
    ),
    0
  );
  assert.equal(
    tierRevealUtamaKandidat({ keadaanProduk: 'detail_bahan', merekStatus: 'cocok' }, 'Riliza'),
    0
  );
});

test('G12 kontrak penuh + skor dasar terbungkus tertinggi + brand_visibility besar menambah', () => {
  const metaPersis = {
    content_category: 'detail_produk',
    visual_summary:
      'celana navy dalam kemasan plastik bening utuh, teks RILIZA besar, hangtag, tangan memegang baru mau dibuka',
    visible_text_ocr: ['RILIZA', 'COMFORT FIT'],
    brand_visibility_score: 0.95,
    kategori_produk: 'pakaian celana',
  };
  const nilaiPersis = nilaiPengenalanProduk({
    meta: metaPersis,
    merekDisebut: 'Riliza',
    teksKlausa: 'spill celana formal dari riliza',
  });
  assert.equal(nilaiPersis.keadaan, 'terbungkus');
  assert.equal(nilaiPersis.lolos, true);
  assert.equal(nilaiPersis.merek.status, 'cocok');
  const kontrak = nilaiKontrakPeranPengenalan({
    peran: 'pengenalan_utama',
    nilai: nilaiPersis,
    adaFullBermerek: false,
    adaFullSequence: false,
  });
  assert.equal(kontrak.tingkat, 'penuh');
  assert.equal(kontrak.lolosPenuh, true);
  assert.equal(kontrak.flagQc, null);

  const nametag = nilaiPengenalanProduk({
    meta: {
      keadaan_produk: 'merek_ditunjukkan',
      visible_text_ocr: ['RILIZA'],
      brand_visibility_score: 0.95,
    },
    merekDisebut: 'Riliza',
  });
  const baruDibuka = nilaiPengenalanProduk({
    meta: {
      keadaan_produk: 'baru_dibuka',
      visible_text_ocr: ['RILIZA'],
      brand_visibility_score: 0.95,
    },
    merekDisebut: 'Riliza',
  });
  assert.ok(nilaiPersis.skor >= nametag.skor, `${nilaiPersis.skor} >= ${nametag.skor}`);
  assert.ok(nametag.skor > baruDibuka.skor, `${nametag.skor} > ${baruDibuka.skor}`);

  // Brand visibility besar menambah skor pada keadaan yang sama.
  const merekKecil = nilaiPengenalanProduk({
    meta: {
      keadaan_produk: 'baru_dibuka',
      visible_text_ocr: ['RILIZA'],
      brand_visibility_score: 0.55,
    },
    merekDisebut: 'Riliza',
  });
  assert.ok(baruDibuka.skor > merekKecil.skor);

  // Sealed tanpa merek terbaca bukan penuh.
  const sealedTanpaMerek = nilaiPengenalanProduk({
    meta: { unboxing_stage: 'sealed_package' },
    merekDisebut: 'Riliza',
  });
  assert.equal(
    nilaiKontrakPeranPengenalan({
      peran: 'pengenalan_utama',
      nilai: sealedTanpaMerek,
    }).lolosPenuh,
    false
  );
});

test('G12 klasifikasi label Inggris + blob field vision + OCR hangtag generik', () => {
  const metaInggris = {
    content_category: 'detail_produk',
    scene_class: 'DETAIL',
    affiliate_pillar: 'penjelasan_produk',
    human_presence: 'hands_or_fingers_only',
    visible_objects: [
      'clear plastic packaging',
      'folded navy pants',
      'hangtag',
      'brand label',
    ],
    visual_tags: ['sealed', 'held by hand', 'packaging hero'],
    visible_text_ocr: ['RILIZA', 'COMFORT FIT', 'PREMIUM BRANDED'],
    brand_visibility_score: 0.92,
  };
  assert.equal(klasifikasiKeadaanProduk(metaInggris).keadaan, 'terbungkus');
  const nilai = nilaiPengenalanProduk({
    meta: metaInggris,
    merekDisebut: 'Riliza',
    teksKlausa: 'untungnya ada produk ini dari riliza',
  });
  assert.equal(nilai.lolos, true);
  assert.equal(nilai.merek.status, 'cocok');

  // Label Inggris saja di visible_objects/visual_tags (tanpa ringkasan).
  assert.equal(
    klasifikasiKeadaanProduk({
      content_category: 'detail_produk',
      visible_objects: ['clear plastic packaging', 'folded pants', 'hangtag'],
      visual_tags: ['held by hand'],
      human_presence: 'hands_or_fingers_only',
    }).keadaan,
    'terbungkus'
  );

  // Kata hangtag generik bukan merek beda palsu.
  for (const ocr of [
    ['COMFORT FIT'],
    ['SLIM FIT'],
    ['PREMIUM BRANDED'],
    ['ORIGINAL BRANDED'],
    ['Comfort', 'Fit', 'Premium', 'Branded'],
  ]) {
    assert.equal(
      cocokkanMerekTerbaca(ocr, 'Riliza', { brandVisibilityScore: 0.95 }).status,
      'tidak_terbaca',
      ocr.join(' ')
    );
  }
  // Merek lain yang jelas tetap beda.
  assert.equal(
    cocokkanMerekTerbaca(['LUMINA'], 'Riliza', { brandVisibilityScore: 0.95 }).status,
    'beda'
  );
});

const candBeam = (unitId: number, score: number, extra: any = {}) => ({
  unitId,
  videoId: 0,
  binKey: `b${unitId}`,
  startSec: unitId * 4,
  durationSec: 2.5,
  score,
  shotType: 'medium',
  hasProductVisible: true,
  hardGatePass: true,
  ...extra,
});

test('G12 beam: shot persis menang full tanpa merek + nametag + sealed tanpa merek, tanpa fallback QC', () => {
  const slotUtama = {
    isPriorityHeroSlot: true,
    pillar: 'penjelasan_produk',
    anchorType: 'DETAIL_PRODUK',
    hardGateStrict: true,
    slotIndex: 3,
    segmentIndex: 1,
    segmenNama: 'DETAIL PRODUK',
    segmenSubtype: 'detail',
    pengenalanSubIndeks: 0,
    narrationText: 'spill celana formal dari riliza',
    merekDisebut: 'Riliza',
    visualDirection: 'detail bahan, model memakai produk',
  } as any;
  const persis = candBeam(1, 1, {
    ...SHOT_PERSIS,
    pengenalanLolos: true,
    pengenalanSkor: 98,
  });
  const fullTanpaMerek = candBeam(2, 99, {
    keadaanProduk: 'baru_dibuka',
    pengenalanLolos: true,
    pengenalanSkor: 95,
    merekStatus: 'tidak_terbaca',
    rangkaianLengkap: true,
    unboxingStage: 'full_unboxing_sequence',
  });
  const nametag = candBeam(3, 98, {
    keadaanProduk: 'merek_ditunjukkan',
    pengenalanLolos: true,
    pengenalanSkor: 94,
    merekStatus: 'cocok',
    merekTerbaca: 'RILIZA',
  });
  const sealedTanpaMerek = candBeam(4, 97, {
    keadaanProduk: 'terbungkus',
    pengenalanLolos: true,
    pengenalanSkor: 90,
    merekStatus: 'tidak_terbaca',
    kemasanUtuh: true,
    unboxingStage: 'sealed_package',
  });
  const beam = runUnifiedEditorialBeamSearch({
    slots: [slotUtama],
    scoredMatrix: [[fullTanpaMerek, nametag, sealedTanpaMerek, persis]],
    videoCount: 1,
  });
  assert.deepEqual(beam.pengenalanPeranPerSlot, ['pengenalan_utama']);
  assert.equal(beam.chosenPerSlot[0].candidate.unitId, 1);
  // Terbungkus bermerek = penuh, bukan fallback QC.
  assert.deepEqual(beam.revealUtamaFallbackSlots, []);
});

test('G12 beam reservasi: hook tidak menghabiskan kandidat tier >= 2', () => {
  const slots = [
    {
      isPriorityHeroSlot: true,
      pillar: 'hook',
      anchorType: 'HOOK',
      slotIndex: 0,
      segmentIndex: 0,
      segmenNama: 'HOOK',
      segmenSubtype: 'hook',
      pengenalanSubIndeks: 0,
      narrationText: 'celana sempit bikin ribet',
    },
    {
      isPriorityHeroSlot: true,
      pillar: 'hook',
      anchorType: 'HOOK',
      slotIndex: 1,
      segmentIndex: 0,
      segmenNama: 'HOOK',
      segmenSubtype: 'hook',
      pengenalanSubIndeks: 1,
      narrationText: 'capek banget kan',
    },
    {
      isPriorityHeroSlot: true,
      pillar: 'penjelasan_produk',
      anchorType: 'DETAIL_PRODUK',
      hardGateStrict: true,
      slotIndex: 2,
      segmentIndex: 1,
      segmenNama: 'DETAIL PRODUK',
      segmenSubtype: 'detail',
      pengenalanSubIndeks: 0,
      narrationText: 'akhirnya nemu solusi dari riliza',
      merekDisebut: 'Riliza',
      visualDirection: 'detail bahan, model memakai produk',
    },
  ] as any[];
  const persis = (score: number) =>
    candBeam(1, score, {
      ...SHOT_PERSIS,
      pengenalanLolos: true,
      pengenalanSkor: 98,
      sceneKey: 'kemasan:0:1',
    });
  const biasa = (unitId: number, score: number) =>
    candBeam(unitId, score, {
      keadaanProduk: 'dipakai_model',
      pengenalanLolos: false,
      pengenalanSkor: 20,
      merekStatus: 'tidak_terbaca',
      isProductInUse: true,
    });
  const beam = runUnifiedEditorialBeamSearch({
    slots,
    scoredMatrix: [
      [persis(99), biasa(2, 2)],
      [persis(99), biasa(3, 2)],
      [persis(1), biasa(4, 50)],
    ],
    videoCount: 1,
  });
  assert.deepEqual(beam.pengenalanPeranPerSlot, [
    'bukan_pengenalan',
    'bukan_pengenalan',
    'pengenalan_utama',
  ]);
  assert.deepEqual(
    beam.chosenPerSlot.map((x) => x.candidate.unitId),
    [2, 3, 1]
  );
  assert.deepEqual(beam.revealUtamaFallbackSlots, []);
});
