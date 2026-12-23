/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bangunStoryboard,
  klausaMenjanjikanBukti,
  saranShotUntukKlausa,
} from './clipcutStoryboard.ts';

test('storyboard kosong/rusak: baris kosong, tidak siap render, tanpa error', () => {
  for (const input of [null, undefined, []]) {
    const sb = bangunStoryboard(input);
    assert.deepEqual(sb.baris, []);
    assert.equal(sb.ringkasan.total, 0);
    assert.equal(sb.ringkasan.siapRender, false);
  }
});

test('bentuk CoverageQcKlausa: urut slot, skor judge persen, bukti ada', () => {
  const sb = bangunStoryboard([
    {
      slot_index: 1,
      teks_klausa: 'Jahitannya rapi banget',
      klip_terpilih: 'video-a.mp4#shot3',
      alignment: 0.88,
      bagian_cocok: ['jahitan'],
      bagian_hilang: [],
      verifier_status: 'cocok',
      judge_skor: 0.92,
      judge_gate_pass: true,
      judge_failures: [],
    },
    {
      slot_index: 0,
      teks_klausa: 'Pernah ngalamin ini?',
      klip_terpilih: 'video-a.mp4#shot1',
      judge_skor: 85,
      judge_gate_pass: true,
    },
  ]);
  assert.deepEqual(
    sb.baris.map((b) => b.indeks),
    [0, 1]
  );
  assert.equal(sb.baris[1].statusBukti, 'ada');
  assert.equal(sb.baris[1].skorJudge, 92);
  assert.equal(sb.baris[1].adeganLabel, 'video-a.mp4#shot3');
  assert.equal(sb.baris[1].perluPerhatian, false);
  assert.equal(sb.baris[0].skorJudge, 85);
  assert.equal(sb.ringkasan.total, 2);
  assert.equal(sb.ringkasan.siapRender, true);
});

test('klausa membuktikan tanpa bukti tercatat: belum_ada + saran shot spesifik maksud', () => {
  const sb = bangunStoryboard([
    {
      teks: 'Lihat buktinya, bahannya nggak gampang robek',
      maksud: 'membuktikan kekuatan bahan',
    },
  ]);
  assert.equal(sb.baris[0].statusBukti, 'belum_ada');
  assert.equal(sb.baris[0].perluPerhatian, true);
  assert.match(sb.baris[0].saranShot || '', /close-up/i);
  assert.match(sb.baris[0].saranShot || '', /membuktikan kekuatan bahan/);
  assert.match(sb.baris[0].saranShot || '', /nggak gampang robek/);
  assert.equal(sb.ringkasan.belumAda, 1);
  assert.equal(sb.ringkasan.siapRender, false);
});

test('klausa membuktikan dengan judge gagal gerbang: belum_ada walau skor menengah', () => {
  const sb = bangunStoryboard([
    {
      teks_klausa: 'Ini dia buktinya',
      maksud: 'menunjukkan detail jahitan',
      judge_skor: 0.6,
      judge_gate_pass: false,
      judge_failures: ['aksi tidak sesuai klausa'],
    },
  ]);
  assert.equal(sb.baris[0].statusBukti, 'belum_ada');
  assert.ok(sb.baris[0].saranShot);
});

test('buktiAda false eksplisit: belum_ada; saran shot yang sudah ada dipertahankan', () => {
  const sb = bangunStoryboard([
    {
      teks: 'Warnanya ada lima pilihan',
      buktiAda: false,
      saranShot: 'Rekam deretan lima warna di meja putih.',
    },
  ]);
  assert.equal(sb.baris[0].statusBukti, 'belum_ada');
  assert.equal(sb.baris[0].saranShot, 'Rekam deretan lima warna di meja putih.');
});

test('semua kandidat terlarang dari alasan kosong/buram/transisi: belum_ada', () => {
  for (const alasan of [
    'semua kandidat frame kosong',
    'kandidat yang ada buram semua',
    'hanya ada transisi antar-aksi',
    'adegan terlarang untuk slot ini',
  ]) {
    const sb = bangunStoryboard([
      { teks: 'Produknya dipakai tiap hari', alasan, judge_skor: 0.9 },
    ]);
    assert.equal(sb.baris[0].statusBukti, 'belum_ada', alasan);
    assert.ok(sb.baris[0].saranShot, alasan);
  }
  const eksplisit = bangunStoryboard([
    { teks: 'Dipakai tiap hari', semuaKandidatTerlarang: true, buktiAda: true },
  ]);
  assert.equal(eksplisit.baris[0].statusBukti, 'belum_ada');
});

test('alasan negasi "bukan transisi" tidak dianggap kandidat terlarang', () => {
  const sb = bangunStoryboard([
    {
      teks: 'Produk terlihat jelas',
      verifier_status: 'cocok',
      verifier_alasan: 'Produk jelas, bukan transisi, tidak ada frame kosong.',
      judge_skor: 0.9,
      judge_gate_pass: true,
    },
  ]);
  assert.equal(sb.baris[0].statusBukti, 'ada');
});

test('sebagian: skor menengah, verifier ragu, dan bagian hilang', () => {
  const sb = bangunStoryboard([
    { teks: 'Satu', judge_skor: 0.55, judge_gate_pass: true },
    { teks: 'Dua', verifier_status: 'ragu' },
    {
      teks: 'Tiga',
      judge_skor: 0.9,
      judge_gate_pass: true,
      bagian_cocok: ['kerah'],
      bagian_hilang: ['jahitan'],
    },
  ]);
  assert.deepEqual(
    sb.baris.map((b) => b.statusBukti),
    ['sebagian', 'sebagian', 'sebagian']
  );
  assert.equal(sb.ringkasan.sebagian, 3);
  assert.equal(sb.ringkasan.siapRender, false);
  // Saran shot otomatis hanya untuk belum_ada.
  assert.equal(sb.baris[0].saranShot, undefined);
});

test('tanpa data penilaian dan bukan klausa bukti: tidak_diketahui', () => {
  const sb = bangunStoryboard([
    { teks: 'Halo semuanya' },
    { teks: 'Lanjut ya', verifier_status: 'tidak_dinilai' },
  ]);
  assert.deepEqual(
    sb.baris.map((b) => b.statusBukti),
    ['tidak_diketahui', 'tidak_diketahui']
  );
  assert.equal(sb.ringkasan.tidakDiketahui, 2);
  assert.equal(sb.ringkasan.siapRender, false);
});

test('status perlu_footage/tidak_cocok: belum_ada; ringkasan campuran benar', () => {
  const sb = bangunStoryboard([
    { teks: 'A', status: 'lolos', buktiAda: true },
    { teks: 'B', status: 'perlu_footage' },
    { teks: 'C', verifier_status: 'tidak_cocok' },
    { teks: 'D', status: 'peringatan' },
  ]);
  assert.deepEqual(sb.ringkasan, {
    total: 4,
    ada: 1,
    sebagian: 1,
    belumAda: 2,
    tidakDiketahui: 0,
    siapRender: false,
  });
});

test('maksud/thumbnail opsional diteruskan; teks kosong diberi label', () => {
  const sb = bangunStoryboard([
    { maksud: 'hook masalah', thumbnail: 'thumb://shot-1', buktiAda: true },
  ]);
  assert.equal(sb.baris[0].teks, '(teks klausa tidak tersedia)');
  assert.equal(sb.baris[0].maksud, 'hook masalah');
  assert.equal(sb.baris[0].thumbnail, 'thumb://shot-1');
  assert.equal(sb.baris[0].statusBukti, 'ada');
});

test('saranShotUntukKlausa mengikuti maksud', () => {
  assert.match(saranShotUntukKlausa('unboxing solusi produk', 'Ini dia'), /unboxing/i);
  assert.match(saranShotUntukKlausa('hook masalah', 'Pernah?'), /penghenti scroll/i);
  assert.match(saranShotUntukKlausa('cta payoff', 'Buruan'), /keadaan terbaik/i);
  assert.match(saranShotUntukKlausa(null, 'Halo'), /Halo/);
  assert.equal(klausaMenjanjikanBukti('macro_proof', ''), true);
  assert.equal(klausaMenjanjikanBukti('sapaan', 'Halo semua'), false);
});

test('Gelombang 8 storyboard: keadaan + status merek slot pengenalan', () => {
  const sb = bangunStoryboard([
    {
      slot_index: 1,
      teks_klausa: 'Solusinya dari Glowvita',
      slot_pengenalan: true,
      keadaan_produk: 'terbungkus',
      status_merek: 'cocok',
      merek_disebut: 'Glowvita',
      buktiAda: true,
    },
    {
      slot_index: 2,
      teks_klausa: 'Solusinya dari Glowvita',
      slot_pengenalan: true,
      keadaan_produk: 'merek_ditunjukkan',
      status_merek: 'beda',
      merek_disebut: 'Glowvita',
      buktiAda: true,
      judge_skor: 0.95,
    },
    {
      slot_index: 3,
      teks_klausa: 'Solusinya dari Glowvita',
      slot_pengenalan: true,
      keadaan_produk: 'baru_dibuka',
      status_merek: 'tidak_terbaca',
      buktiAda: true,
    },
    {
      slot_index: 4,
      teks_klausa: 'Solusinya dari Glowvita',
      slot_pengenalan: true,
      keadaan_produk: 'dipakai_model',
      status_merek: 'belum_ada_shot',
      merek_disebut: 'Glowvita',
      buktiAda: true,
    },
  ]);
  assert.equal(sb.baris[0].pengenalanProduk?.label, 'Pengenalan: Terbungkus · Merek cocok');
  assert.equal(sb.baris[0].statusBukti, 'ada');
  assert.equal(sb.baris[1].pengenalanProduk?.statusMerek, 'beda');
  assert.equal(sb.baris[1].statusBukti, 'belum_ada');
  assert.match(sb.baris[1].saranShot || '', /kemasan utuh/i);
  assert.equal(sb.baris[2].pengenalanProduk?.statusMerekLabel, 'Merek tidak terbaca');
  assert.equal(sb.baris[2].statusBukti, 'sebagian');
  assert.equal(
    sb.baris[3].pengenalanProduk?.label,
    'Pengenalan: Belum ada shot unboxing/merek'
  );
  assert.equal(sb.baris[3].statusBukti, 'belum_ada');
  assert.match(sb.baris[3].saranShot || '', /Glowvita/);
  assert.equal(sb.ringkasan.pengenalanBermasalah, 2);
  assert.equal(sb.ringkasan.siapRender, false);
});

test('Gelombang 8 storyboard: keadaan dipakai_model di slot pengenalan bukan bukti', () => {
  const sb = bangunStoryboard([
    {
      teks: 'Kenalin produknya',
      pengenalan_produk: {
        slot_pengenalan: true,
        lolos: false,
        keadaan: 'dipakai_model',
        status_merek: 'tidak_terbaca',
      },
      buktiAda: true,
    },
  ]);
  assert.equal(sb.baris[0].statusBukti, 'belum_ada');
  assert.equal(sb.baris[0].pengenalanProduk?.keadaanLabel, 'Sudah dipakai model');
  assert.ok(sb.baris[0].saranShot);
});
