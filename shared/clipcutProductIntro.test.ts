/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bentukJendelaUnboxingMikro,
  cekKesinambunganKemasan,
  cocokkanMerekTerbaca,
  durasiMinimumPengenalan,
  ekstrakMerekDisebut,
  isKeadaanPengenalan,
  isRangkaianUnboxingLengkap,
  isSlotPengenalanProduk,
  klasifikasiKeadaanProduk,
  nilaiPengenalanProduk,
  prioritasKeadaanPengenalan,
  saranShotPengenalanProduk,
} from './clipcutProductIntro.ts';

test('klasifikasi enam golongan keadaan dari metadata vision lama', () => {
  assert.equal(
    klasifikasiKeadaanProduk({ unboxing_stage: 'sealed_package' }).keadaan,
    'terbungkus'
  );
  assert.equal(
    klasifikasiKeadaanProduk({ unboxing_stage: 'product_reveal' }).keadaan,
    'dikeluarkan'
  );
  assert.equal(
    klasifikasiKeadaanProduk({ unboxing_stage: 'opening_process' }).keadaan,
    'baru_dibuka'
  );
  assert.equal(
    klasifikasiKeadaanProduk({
      is_packaging_hero: true,
      brand_visibility_score: 0.9,
      visible_text_ocr: ['RILIZA'],
    }).keadaan,
    'merek_ditunjukkan'
  );
  assert.equal(
    klasifikasiKeadaanProduk({ is_product_in_use: true }).keadaan,
    'dipakai_model'
  );
  assert.equal(
    klasifikasiKeadaanProduk({
      content_category: 'detail_produk',
      visual_summary: 'close up jahitan dan tekstur kain',
    }).keadaan,
    'detail_bahan'
  );
  assert.equal(klasifikasiKeadaanProduk({}).keadaan, 'lainnya');
  assert.equal(klasifikasiKeadaanProduk(null).sumber, 'tidak_diketahui');
});

test('field keadaan eksplisit Indonesia/Inggris dan camelCase didukung', () => {
  assert.equal(
    klasifikasiKeadaanProduk({ keadaan_produk: 'masih terbungkus' }).keadaan,
    'terbungkus'
  );
  assert.equal(
    klasifikasiKeadaanProduk({ productState: 'brand shown' }).keadaan,
    'merek_ditunjukkan'
  );
  assert.equal(
    klasifikasiKeadaanProduk({ produk_keadaan: 'baru_dibuka' }).keadaan,
    'baru_dibuka'
  );
  assert.equal(
    klasifikasiKeadaanProduk({ keadaanProduk: 'dipakai model' }).sumber,
    'metadata'
  );
});

test('dipakai eksplisit mengalahkan kemasan generik, stage spesifik tetap dipercaya', () => {
  const konflik = klasifikasiKeadaanProduk({
    is_product_in_use: true,
    is_packaging_hero: true,
    brand_visibility_score: 0.9,
  });
  assert.equal(konflik.keadaan, 'dipakai_model');

  const rangkaian = klasifikasiKeadaanProduk({
    unboxing_stage: 'full_unboxing_sequence',
    is_product_in_use: true,
  });
  assert.equal(rangkaian.keadaan, 'baru_dibuka');
  assert.equal(
    isRangkaianUnboxingLengkap({ unboxingStage: 'full_unboxing_sequence' }),
    true
  );
});

test('heuristik teks Indonesia/Inggris tanpa label keadaan', () => {
  assert.equal(
    klasifikasiKeadaanProduk({
      visual_summary: 'tangan menunjuk nametag merek sampai terbaca jelas',
    }).keadaan,
    'merek_ditunjukkan'
  );
  assert.equal(
    klasifikasiKeadaanProduk({
      event_label: 'model memakai celana sambil berjalan',
    }).keadaan,
    'dipakai_model'
  );
  assert.equal(
    klasifikasiKeadaanProduk({
      visible_actions: ['membuka kemasan', 'merobek segel plastik'],
    }).keadaan,
    'baru_dibuka'
  );
  assert.equal(
    klasifikasiKeadaanProduk({
      visualSummary: 'woman taking the product out of the box',
    }).keadaan,
    'dikeluarkan'
  );
  assert.equal(
    klasifikasiKeadaanProduk({
      visual_summary: 'kemasan utuh produk di atas meja',
    }).keadaan,
    'terbungkus'
  );
  assert.equal(
    klasifikasiKeadaanProduk({
      visual_summary: 'macro jahitan rapat dan tekstur kain',
      macro_detail_quality: 0.9,
    }).keadaan,
    'detail_bahan'
  );
});

test('prioritas keadaan pengenalan berurutan, keadaan lain nol', () => {
  assert.ok(prioritasKeadaanPengenalan('terbungkus') > 0);
  assert.ok(
    prioritasKeadaanPengenalan('dikeluarkan') >
      prioritasKeadaanPengenalan('terbungkus')
  );
  assert.ok(
    prioritasKeadaanPengenalan('baru_dibuka') >
      prioritasKeadaanPengenalan('dikeluarkan')
  );
  assert.ok(
    prioritasKeadaanPengenalan('merek_ditunjukkan') >
      prioritasKeadaanPengenalan('baru_dibuka')
  );
  assert.equal(prioritasKeadaanPengenalan('dipakai_model'), 0);
  assert.equal(isKeadaanPengenalan('terbungkus'), true);
  assert.equal(isKeadaanPengenalan('detail_bahan'), false);
});

test('ekstrak merek disebut: pola dari/merek/spill, petunjuk brief menang', () => {
  assert.equal(
    ekstrakMerekDisebut('Solusinya celana ini dari Riliza, adem banget.'),
    'Riliza'
  );
  assert.equal(
    ekstrakMerekDisebut('produk yang kemarin aku pakai dari riliza'),
    'Riliza'
  );
  assert.equal(ekstrakMerekDisebut('ini merek Riliza yang lagi viral'), 'Riliza');
  assert.equal(ekstrakMerekDisebut('spill mereknya dong, Riliza'), 'Riliza');
  assert.equal(ekstrakMerekDisebut('spill Riliza dong kak'), 'Riliza');
  // Petunjuk brief menang atas teks.
  assert.equal(
    ekstrakMerekDisebut('solusinya dari Riliza', 'Lumina'),
    'Lumina'
  );
  assert.equal(ekstrakMerekDisebut('apa saja', { merek: 'Riliza' }), 'Riliza');
  // Kata umum tidak tertangkap sebagai merek.
  assert.equal(ekstrakMerekDisebut('celana ini dari bahan katun adem'), null);
  assert.equal(ekstrakMerekDisebut('aku beli dari kemarin di toko'), null);
  assert.equal(ekstrakMerekDisebut('bahannya adem dipakai seharian'), null);
  assert.equal(ekstrakMerekDisebut(''), null);
});

test('cocokkan merek terbaca: fuzzy cocok, beda dengan visibilitas, generik bukan beda', () => {
  assert.equal(cocokkanMerekTerbaca(['RILIZA'], 'Riliza').status, 'cocok');
  const fuzzy = cocokkanMerekTerbaca(['Rilisa'], 'Riliza');
  assert.equal(fuzzy.status, 'cocok');
  assert.ok(fuzzy.skor >= 0.8 && fuzzy.skor < 1);

  const beda = cocokkanMerekTerbaca(['Lumina'], 'Riliza', {
    brandVisibilityScore: 0.9,
  });
  assert.equal(beda.status, 'beda');

  // Tanpa konteks visibilitas, OCR asing konservatif: bukan kontradiksi.
  assert.equal(cocokkanMerekTerbaca(['Lumina'], 'Riliza').status, 'tidak_terbaca');
  // Token generik kemasan bukan merek beda.
  assert.equal(
    cocokkanMerekTerbaca(['ukuran L', 'netto 100 ml', 'BPOM', 'halal', 'navy'], 'Riliza', {
      brand_visibility_score: 0.95,
    }).status,
    'tidak_terbaca'
  );
  assert.equal(cocokkanMerekTerbaca([], 'Riliza').status, 'tidak_terbaca');
  assert.equal(cocokkanMerekTerbaca('RILIZA SERUM', 'Riliza').status, 'cocok');
});

test('nilai pengenalan menolak dipakai dan memilih terbungkus', () => {
  const dipakai = nilaiPengenalanProduk({
    meta: { is_product_in_use: true, visual_summary: 'model memakai celana' },
    teksKlausa: 'Solusinya celana dari Riliza',
  });
  assert.equal(dipakai.lolos, false);
  assert.ok(dipakai.gagal.length > 0);

  const terbungkus = nilaiPengenalanProduk({
    meta: { unboxing_stage: 'sealed_package' },
    teksKlausa: 'Solusinya celana dari Riliza',
  });
  assert.equal(terbungkus.lolos, true);
  assert.ok(terbungkus.skor > dipakai.skor);

  const detail = nilaiPengenalanProduk({
    meta: { content_category: 'detail_produk' },
  });
  assert.equal(detail.lolos, false);
});

test('nilai pengenalan: merek cocok tertinggi, beda gagal keras, tanpa OCR tetap lolos', () => {
  const cocok = nilaiPengenalanProduk({
    meta: {
      unboxing_stage: 'full_unboxing_sequence',
      is_packaging_hero: true,
      brand_visibility_score: 0.92,
      visible_text_ocr: ['RILIZA'],
    },
    merekDisebut: 'Riliza',
  });
  assert.equal(cocok.lolos, true);
  assert.equal(cocok.merek.status, 'cocok');
  assert.equal(cocok.rangkaianLengkap, true);

  const tanpaOcr = nilaiPengenalanProduk({
    meta: { unboxing_stage: 'full_unboxing_sequence' },
    merekDisebut: 'Riliza',
  });
  assert.equal(tanpaOcr.lolos, true);
  assert.equal(tanpaOcr.merek.status, 'tidak_terbaca');
  assert.ok(tanpaOcr.skor < cocok.skor);
  assert.ok(tanpaOcr.alasan.some((a) => /belum terbaca/.test(a)));

  const beda = nilaiPengenalanProduk({
    meta: {
      is_packaging_hero: true,
      brand_visibility_score: 0.9,
      visible_text_ocr: ['Lumina'],
    },
    merekDisebut: 'Riliza',
  });
  assert.equal(beda.lolos, false);
  assert.equal(beda.merek.status, 'beda');
  assert.ok(beda.gagal.some((g) => /berbeda/.test(g)));
});

test('deteksi slot pengenalan dan override panduan visual', () => {
  assert.equal(
    isSlotPengenalanProduk({ pillar: 'solusi_produk', indeks: 1 }),
    true
  );
  assert.equal(isSlotPengenalanProduk({ pillar: 'SOLUSI_PRODUK' }), true);
  assert.equal(
    isSlotPengenalanProduk({ anchorType: 'solusi', indeks: 1 }),
    true
  );
  assert.equal(
    isSlotPengenalanProduk({
      maksud: 'menunjukkan_solusi',
      indeks: 1,
      teks: 'Solusinya celana dari Riliza',
    }),
    true
  );
  assert.equal(
    isSlotPengenalanProduk({ indeks: 1, teks: 'Ini dia solusinya dari Riliza' }),
    true
  );
  assert.equal(isSlotPengenalanProduk({ pillar: 'hook', indeks: 0 }), false);
  assert.equal(isSlotPengenalanProduk({ pillar: 'detail_produk', indeks: 2 }), false);

  // Panduan eksplisit menang atas pillar solusi.
  assert.equal(
    isSlotPengenalanProduk({
      pillar: 'solusi_produk',
      indeks: 1,
      visualDirection: 'model memakai produk sambil berjalan',
    }),
    false
  );
  assert.equal(
    isSlotPengenalanProduk({
      pillar: 'solusi_produk',
      visualDirection: 'close up detail jahitan dan tekstur kain',
    }),
    false
  );
  assert.equal(
    isSlotPengenalanProduk({
      pillar: 'solusi_produk',
      visualDirection: 'tunjukkan keranjang kuning, checkout sekarang',
    }),
    false
  );
  assert.equal(
    isSlotPengenalanProduk({
      indeks: 3,
      visualDirection: 'unboxing kemasan utuh lalu tunjukkan merek/nametag',
    }),
    true
  );
  assert.equal(
    isSlotPengenalanProduk({
      pillar: 'solusi_produk',
      visualDirection: 'jangan dipakai dulu, tunjukkan kemasan utuh dan mereknya',
    }),
    true
  );
});

test('jendela unboxing mikro mulai awal rangkaian dan berhenti sebelum dipakai', () => {
  const jendela = bentukJendelaUnboxingMikro({
    mulai: 2,
    akhir: 12,
    awalRangkaian: 3.5,
    puncak: 5.6,
    mulaiDipakai: 6.4,
    durasiTarget: 2.4,
  });
  assert.equal(jendela.mulai, 3.5, 'mulai di awal rangkaian, bukan tengah robekan');
  assert.ok(jendela.akhir > 5.6, 'berhenti sesudah puncak reveal');
  assert.ok(jendela.akhir <= 6.4, 'berhenti sebelum produk mulai dipakai');

  const tanpaPuncak = bentukJendelaUnboxingMikro({
    mulai: 0,
    akhir: 9,
    awalRangkaian: 1,
    mulaiDipakai: 4,
  });
  assert.equal(tanpaPuncak.mulai, 1);
  assert.ok(tanpaPuncak.akhir <= 4);
  assert.ok(tanpaPuncak.akhir - tanpaPuncak.mulai <= 2.2 + 1e-9);

  // Clamp: awal rangkaian di luar sumber dan puncak melebihi dipakai.
  const clamp = bentukJendelaUnboxingMikro({
    mulai: 5,
    akhir: 8,
    awalRangkaian: 2,
    puncak: 7.8,
    mulaiDipakai: 7,
  });
  assert.equal(clamp.mulai, 5);
  assert.ok(clamp.akhir <= 7);

  const kosong = bentukJendelaUnboxingMikro({ mulai: 3, akhir: 3 });
  assert.equal(kosong.mulai, kosong.akhir);
});

test('kesinambungan kemasan: warna beda gagal, tidak diketahui lolos', () => {
  assert.equal(
    cekKesinambunganKemasan(
      { warna_dominan_produk: 'navy', varian_label: 'navy' },
      { warna_dominan_produk: 'navy', varian_label: 'biru dongker' }
    ).lolos,
    true
  );
  const beda = cekKesinambunganKemasan(
    { warna_dominan_produk: 'navy' },
    { warnaDominanProduk: 'mocha' }
  );
  assert.equal(beda.lolos, false);
  assert.ok(beda.perbedaan.length > 0);

  assert.equal(
    cekKesinambunganKemasan({ warna_dominan_produk: 'navy' }, {}).lolos,
    true
  );
  assert.equal(cekKesinambunganKemasan({}, {}).lolos, true);
  // Keluarga warna generik bukan kontradiksi.
  assert.equal(
    cekKesinambunganKemasan(
      { warna_dominan_produk: 'abu-abu' },
      { warna_dominan_produk: 'abu muda' }
    ).lolos,
    true
  );
  // Ukuran varian eksplisit berbeda gagal.
  assert.equal(
    cekKesinambunganKemasan(
      { varian_label: 'ukuran L' },
      { varian_label: 'ukuran XL' }
    ).lolos,
    false
  );
});

test('saran shot spesifik dan durasi minimum pengenalan', () => {
  const saran = saranShotPengenalanProduk('Riliza');
  assert.match(saran, /kemasan utuh Riliza/);
  assert.match(saran, /merek\/nametag Riliza/);
  assert.match(saran, /sebelum produk dipakai/);
  assert.match(saranShotPengenalanProduk(), /kemasan utuh/);

  assert.equal(durasiMinimumPengenalan(4), 2.2);
  assert.equal(durasiMinimumPengenalan(1.5), 1.5);
  assert.equal(durasiMinimumPengenalan(0), 0);
  assert.equal(durasiMinimumPengenalan(Number.NaN), 0);
});
