/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Gelombang 11 (shared): reveal+curiosity nyata masih produk mau
 * dipakai, sedangkan unboxing kemasan utuh bermerek ada di footage
 * detail. Klasifikasi, veto subtype, tier beam, dan allocator
 * diperbaiki agar kemasan utuh bermerek menang di slot pertama
 * reveal dan shot intro tidak yatim.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSlotPengenalanProduk,
  klasifikasiKeadaanProduk,
  nilaiPengenalanProduk,
  tandaiPeranPengenalanSlot,
} from './clipcutProductIntro.ts';
import {
  runUnifiedEditorialBeamSearch,
  tierRevealUtamaKandidat,
} from './clipcutEditorialBrain.ts';
import { allocateFootage } from './clipcutFootageAllocator.ts';

const KEMASAN_CELANA =
  'close up kemasan plastik transparan, celana terlipat di dalam, ' +
  'label merek Riliza pada plastik terbaca jelas';

test('G11 celana kemasan plastik bermerek di footage detail adalah pengenalan', () => {
  const meta = {
    content_category: 'detail_produk',
    visual_summary: KEMASAN_CELANA,
    visible_text_ocr: ['RILIZA'],
    brand_visibility_score: 0.9,
    kategori_produk: 'pakaian celana',
  };
  // Kemasan utuh bermerek = terbungkus + merek cocok (tier sealed
  // beam), bukan merek_ditunjukkan tanpa aksi menunjuk merek.
  assert.equal(klasifikasiKeadaanProduk(meta).keadaan, 'terbungkus');
  const nilai = nilaiPengenalanProduk({ meta, merekDisebut: 'Riliza' });
  assert.equal(nilai.lolos, true);
  assert.equal(nilai.merek.status, 'cocok');

  // Tanpa merek terbaca pun plastik transparan + terlipat = terbungkus.
  assert.equal(
    klasifikasiKeadaanProduk({
      content_category: 'detail_produk',
      visual_summary:
        'kemasan plastik bening, celana terlipat di dalam kemasan',
    }).keadaan,
    'terbungkus'
  );

  // Produk polos terlipat tanpa plastik/kemasan bukan sinyal terbungkus.
  const polos = klasifikasiKeadaanProduk({
    content_category: 'detail_produk',
    visual_summary: 'celana terlipat rapi di atas meja',
  });
  assert.equal(polos.keadaan, 'detail_bahan');
});

test('G11 box elektronik adalah kemasan utuh; handphone polos bukan', () => {
  const meta = {
    content_category: 'detail_produk',
    visual_summary:
      'close up box handphone masih tersegel, logo merek pada kotak terbaca',
    visible_text_ocr: ['NOVAPHONE'],
    brand_visibility_score: 0.88,
  };
  const nilai = nilaiPengenalanProduk({
    meta,
    merekDisebut: 'Novaphone',
    brief: 'handphone elektronik layar besar',
  });
  assert.equal(nilai.keadaan, 'terbungkus');
  assert.equal(nilai.lolos, true);

  // Kategori dari panduan: box generik menjadi box elektronik.
  assert.equal(
    klasifikasiKeadaanProduk(
      {
        visual_summary: 'box di atas meja, logo terbaca jelas',
        visible_text_ocr: ['NOVAPHONE'],
        brand_visibility_score: 0.8,
      },
      { panduanVisual: 'tunjukkan box handphone sebelum dibuka' }
    ).keadaan,
    'terbungkus'
  );

  // Handphone polos yang digunakan bukan pengenalan.
  assert.equal(
    klasifikasiKeadaanProduk({
      visual_summary: 'model menggunakan handphone sambil berjalan',
    }).keadaan,
    'dipakai_model'
  );
  assert.notEqual(
    klasifikasiKeadaanProduk({
      visual_summary: 'handphone polos di atas meja, layar menyala',
    }).keadaan,
    'terbungkus'
  );
});

test('G11 in_use menang atas stage/keadaan kecuali full sequence', () => {
  assert.equal(
    klasifikasiKeadaanProduk({
      unboxing_stage: 'product_reveal',
      is_product_in_use: true,
    }).keadaan,
    'dipakai_model'
  );
  assert.equal(
    klasifikasiKeadaanProduk({
      unboxing_stage: 'sealed_package',
      is_product_in_use: true,
    }).keadaan,
    'dipakai_model'
  );
  assert.equal(
    klasifikasiKeadaanProduk({
      keadaan_produk: 'terbungkus',
      is_product_in_use: true,
      is_packaging_hero: true,
    }).keadaan,
    'dipakai_model'
  );
  assert.equal(
    klasifikasiKeadaanProduk({
      unboxing_stage: 'full_unboxing_sequence',
      is_product_in_use: true,
    }).keadaan,
    'baru_dibuka'
  );
  // Teks sudah dipakai juga membatalkan label stage reveal.
  assert.equal(
    klasifikasiKeadaanProduk({
      unboxing_stage: 'product_reveal',
      visual_summary: 'model memakai celana sambil berjalan',
    }).keadaan,
    'dipakai_model'
  );
});

test('G11 mau/siap dipakai tanpa kemasan utuh adalah demo, bukan reveal', () => {
  for (const visual_summary of [
    'produk mau dipakai model',
    'celana siap dipakai, dipegang model',
    'model hendak memakai produk ini',
  ]) {
    assert.equal(
      klasifikasiKeadaanProduk({
        unboxing_stage: 'product_reveal',
        visual_summary,
      }).keadaan,
      'dipakai_model',
      visual_summary
    );
  }
  // Kemasan utuh yang siap di-unboxing tetap pengenalan.
  assert.equal(
    klasifikasiKeadaanProduk({
      visual_summary: `${KEMASAN_CELANA}, produk siap dipakai sesudah dibuka`,
      visible_text_ocr: ['RILIZA'],
      brand_visibility_score: 0.9,
    }).keadaan,
    'terbungkus'
  );
  // Negasi pakai bukan dipakai.
  assert.equal(
    klasifikasiKeadaanProduk({
      visual_summary: 'kemasan utuh, produk belum dipakai model',
    }).keadaan,
    'terbungkus'
  );
});

test('G11 hero tidak mengalahkan demo_pemakaian tanpa bukti kemasan', () => {
  assert.equal(
    klasifikasiKeadaanProduk({
      is_packaging_hero: true,
      content_category: 'demo_pemakaian',
      visual_summary: 'model berjalan memperagakan celana',
      brand_visibility_score: 0.9,
      visible_text_ocr: ['RILIZA'],
    }).keadaan,
    'dipakai_model'
  );
  // Dengan bukti kemasan utuh, kemasan menang atas label demo.
  assert.equal(
    klasifikasiKeadaanProduk({
      is_packaging_hero: true,
      content_category: 'demo_pemakaian',
      visual_summary: KEMASAN_CELANA,
      visible_text_ocr: ['RILIZA'],
      brand_visibility_score: 0.9,
    }).keadaan,
    'terbungkus'
  );
});

test('G11 detail_produk + kemasan/merek terbaca bukan detail_bahan', () => {
  assert.equal(
    klasifikasiKeadaanProduk({
      content_category: 'detail_produk',
      visual_summary: 'close up kemasan utuh bermerek di atas meja',
      visible_text_ocr: ['RILIZA'],
      brand_visibility_score: 0.85,
    }).keadaan,
    'terbungkus'
  );
  assert.equal(
    klasifikasiKeadaanProduk({
      keadaan_produk: 'detail_bahan',
      visual_summary: KEMASAN_CELANA,
      visible_text_ocr: ['RILIZA'],
      brand_visibility_score: 0.9,
    }).keadaan,
    'terbungkus'
  );
  // Detail bahan murni tetap detail.
  assert.equal(
    klasifikasiKeadaanProduk({
      content_category: 'detail_produk',
      visual_summary: 'close up jahitan dan tekstur kain',
    }).keadaan,
    'detail_bahan'
  );
});

test('G11 veto panduan tidak mengalahkan subtype reveal_curiosity', () => {
  const slots = [
    {
      segmen_indeks: 0,
      segmen_nama: 'Bagian 1',
      segmen_subtype: 'hook',
      sub_indeks: 0,
      teks: 'Stop dulu',
      visualDirection: 'model memakai produk',
    },
    {
      segmen_indeks: 1,
      segmen_nama: 'Bagian 2',
      segmen_subtype: 'reveal_curiosity',
      sub_indeks: 0,
      teks: 'Kenalin Riliza',
      visualDirection: 'detail bahan, model memakai produk',
    },
    {
      segmen_indeks: 1,
      segmen_nama: 'Bagian 2',
      segmen_subtype: 'reveal_curiosity',
      sub_indeks: 1,
      teks: 'Lihat ini',
      visualDirection: 'close up detail jahitan',
    },
  ];
  assert.deepEqual(
    tandaiPeranPengenalanSlot(slots).map((x) => x.peran),
    ['bukan_pengenalan', 'pengenalan_utama', 'pengenalan_lanjutan']
  );
  assert.equal(
    isSlotPengenalanProduk({
      segmen_subtype: 'reveal_curiosity',
      segmen_nama: 'Bagian 2',
      visualDirection: 'detail bahan, model memakai produk',
    }),
    true
  );
  // Subtype solusi biasa tetap bisa diveto panduan eksplisit lain.
  assert.deepEqual(
    tandaiPeranPengenalanSlot([
      {
        segmen_indeks: 1,
        segmen_nama: 'Bagian 2',
        segmen_subtype: 'solusi',
        sub_indeks: 0,
        visualDirection: 'model memakai produk sambil berjalan',
      },
    ]).map((x) => x.peran),
    ['bukan_pengenalan']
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

test('G11/G12 tier beam: full/terbungkus bermerek tertinggi > full tanpa merek > lolos lain', () => {
  assert.equal(
    tierRevealUtamaKandidat(
      { rangkaianLengkap: true, merekStatus: 'cocok' },
      'Riliza'
    ),
    3
  );
  assert.equal(
    tierRevealUtamaKandidat(
      { rangkaianLengkap: true, merekStatus: 'tidak_terbaca' },
      'Riliza'
    ),
    2
  );
  assert.equal(
    tierRevealUtamaKandidat(
      {
        keadaanProduk: 'terbungkus',
        merekStatus: 'cocok',
        merekTerbaca: 'Riliza',
        kemasanUtuh: true,
      },
      'Riliza'
    ),
    3
  );
  assert.equal(
    tierRevealUtamaKandidat(
      { keadaanProduk: 'dikeluarkan', merekStatus: 'cocok' },
      'Riliza'
    ),
    1
  );
  assert.equal(
    tierRevealUtamaKandidat(
      {
        keadaanProduk: 'terbungkus',
        merekStatus: 'cocok',
        isProductInUse: true,
      },
      'Riliza'
    ),
    0
  );
});

test('G11 beam sealed bermerek menang demo dikeluarkan walau skor demo jauh lebih tinggi', () => {
  const slotUtama = {
    isPriorityHeroSlot: true,
    pillar: 'solusi_produk',
    anchorType: 'SOLUSI_PRODUK',
    hardGateStrict: true,
    slotIndex: 1,
    segmentIndex: 1,
    segmenNama: 'Bagian 2',
    segmenSubtype: 'reveal_curiosity',
    pengenalanSubIndeks: 0,
    narrationText: 'Kenalin Riliza',
    merekDisebut: 'Riliza',
    visualDirection: 'detail bahan, model memakai produk',
  } as any;
  const sealed = candBeam(1, 1, {
    keadaanProduk: 'terbungkus',
    pengenalanLolos: true,
    pengenalanSkor: 80,
    merekStatus: 'cocok',
    merekTerbaca: 'Riliza',
    kemasanUtuh: true,
    isPackagingHero: true,
    unboxingStage: 'sealed_package',
  });
  const demoDikeluarkan = candBeam(2, 99, {
    keadaanProduk: 'dikeluarkan',
    pengenalanLolos: true,
    pengenalanSkor: 95,
    merekStatus: 'cocok',
    merekTerbaca: 'Riliza',
    unboxingStage: 'product_reveal',
  });
  const beam = runUnifiedEditorialBeamSearch({
    slots: [slotUtama],
    scoredMatrix: [[demoDikeluarkan, sealed]],
    videoCount: 1,
  });
  assert.equal(beam.chosenPerSlot[0].candidate.unitId, 1);
  assert.deepEqual(beam.pengenalanPeranPerSlot, ['pengenalan_utama']);
  // G12: sealed bermerek adalah reveal penuh, tanpa fallback QC.
  assert.deepEqual(beam.revealUtamaFallbackSlots, []);

  // G12: sealed bermerek setara full bermerek (tier 3), sealed menang skor.
  const full = candBeam(3, 0.5, {
    keadaanProduk: 'baru_dibuka',
    pengenalanLolos: true,
    pengenalanSkor: 98,
    merekStatus: 'cocok',
    merekTerbaca: 'Riliza',
    rangkaianLengkap: true,
    unboxingStage: 'full_unboxing_sequence',
  });
  const beamFull = runUnifiedEditorialBeamSearch({
    slots: [slotUtama],
    scoredMatrix: [[sealed, full]],
    videoCount: 1,
  });
  assert.equal(beamFull.chosenPerSlot[0].candidate.unitId, 1);
  assert.deepEqual(beamFull.revealUtamaFallbackSlots, []);
});

const sumberKemasanCelana = (id: string, filename: string, extra: any = {}) => ({
  id,
  filename,
  content_category: 'detail_produk',
  visual_summary: KEMASAN_CELANA,
  visible_text_ocr: ['RILIZA'],
  brand_visibility_score: 0.9,
  kategoriProduk: 'pakaian celana',
  ...extra,
});

test('G11 allocator surplus near ber-unboxing menggantikan near non-intro', () => {
  const result = allocateFootage({
    scripts: [
      { id: 's1', merekDisebut: 'Riliza', kategoriProduk: 'pakaian celana' },
      { id: 's2', merekDisebut: 'Riliza', kategoriProduk: 'pakaian celana' },
    ],
    sources: [
      { id: 'near-a', filename: 'detail-a.mp4', bucket: 'detail', content_category: 'detail_produk', visual_summary: 'close up jahitan kain' },
      { id: 'near-b', filename: 'detail-b.mp4', bucket: 'detail', content_category: 'detail_produk', visual_summary: 'close up tekstur kain' },
      sumberKemasanCelana('near-z-unboxing', 'detail-z.mp4', { bucket: 'detail' }),
      { id: 'far-a', filename: 'demo-a.mp4', bucket: 'demo', is_product_in_use: true },
      { id: 'far-b', filename: 'demo-b.mp4', bucket: 'demo', is_product_in_use: true },
    ],
    category: 'paired_near_far',
  });
  assert.deepEqual(result.orphanSourceIds, ['near-b']);
  const denganIntro = result.plans.find((p) => p.productIntroStatus === 'ada');
  assert.ok(denganIntro);
  assert.ok(denganIntro.nearIds.includes('near-z-unboxing'));
  assert.deepEqual(denganIntro.introSourceIds, ['near-z-unboxing']);
});

test('G11 allocator hybrid berintro dipasangkan surplus far, bukan orphan', () => {
  const result = allocateFootage({
    scripts: [
      { id: 's1', merekDisebut: 'Riliza' },
      { id: 's2', merekDisebut: 'Riliza' },
    ],
    sources: [
      { id: 'near-a', filename: 'detail-a.mp4', bucket: 'detail', content_category: 'detail_produk', visual_summary: 'close up jahitan kain' },
      { id: 'far-a', filename: 'demo-a.mp4', bucket: 'demo', is_product_in_use: true },
      { id: 'far-b', filename: 'demo-b.mp4', bucket: 'demo', is_product_in_use: true },
      sumberKemasanCelana('hybrid-intro', 'umum-unboxing.mp4', { bucket: 'umum' }),
    ],
    category: 'paired_near_far',
  });
  assert.deepEqual(result.orphanSourceIds, []);
  assert.equal(result.plans.length, 2);
  const denganIntro = result.plans.find((p) => p.productIntroStatus === 'ada');
  assert.ok(denganIntro);
  assert.ok(denganIntro.nearIds.includes('hybrid-intro'));
});

test('G11 allocator hybrid berintro menggantikan near non-intro pasangan utuh', () => {
  const result = allocateFootage({
    scripts: [
      { id: 's1', merekDisebut: 'Riliza' },
      { id: 's2', merekDisebut: 'Riliza' },
    ],
    sources: [
      { id: 'near-a', filename: 'detail-a.mp4', bucket: 'detail', content_category: 'detail_produk', visual_summary: 'close up jahitan kain' },
      { id: 'near-b', filename: 'detail-b.mp4', bucket: 'detail', content_category: 'detail_produk', visual_summary: 'close up tekstur kain' },
      { id: 'far-a', filename: 'demo-a.mp4', bucket: 'demo', is_product_in_use: true },
      { id: 'far-b', filename: 'demo-b.mp4', bucket: 'demo', is_product_in_use: true },
      sumberKemasanCelana('hybrid-intro', 'umum-unboxing.mp4', { bucket: 'umum' }),
    ],
    category: 'paired_near_far',
  });
  assert.equal(result.orphanSourceIds.length, 1);
  assert.ok(!result.orphanSourceIds.includes('hybrid-intro'));
  assert.ok(
    result.warnings.some(
      (w) => w.includes('digantikan footage hybrid beradegan unboxing/merek')
    )
  );
  const denganIntro = result.plans.find((p) => p.productIntroStatus === 'ada');
  assert.ok(denganIntro);
  assert.ok(denganIntro.sourceIds.includes('hybrid-intro'));
});

test('G11 allocator hybrid berintro yang mustahil dipasangkan terflag eksplisit', () => {
  const result = allocateFootage({
    scripts: [{ id: 's1', merekDisebut: 'Riliza' }],
    sources: [
      sumberKemasanCelana('near-intro', 'detail-kemasan.mp4', { bucket: 'detail' }),
      {
        id: 'far-intro',
        filename: 'demo-unboxing.mp4',
        bucket: 'demo',
        unboxing_stage: 'product_reveal',
        is_unboxing_reveal: true,
      },
      sumberKemasanCelana('hybrid-intro', 'umum-unboxing.mp4', { bucket: 'umum' }),
    ],
    category: 'paired_near_far',
  });
  assert.deepEqual(result.orphanSourceIds, ['hybrid-intro']);
  assert.ok(
    result.warnings.some(
      (w) =>
        w.includes('hybrid-intro') &&
        w.includes('beradegan unboxing/merek') &&
        w.includes('shot pengenalan tidak dialokasikan')
    )
  );
  assert.equal(result.plans[0].productIntroStatus, 'ada');
});
