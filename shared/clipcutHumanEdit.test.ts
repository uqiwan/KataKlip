/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAFTAR_KATA_JANGKAR,
  deteksiJangkarKata,
  klasifikasiMaksudKlausa,
  kontrakBuktiUntukMaksud,
  rencanakanAntisipasi,
  saranShotUntukKlausa,
  sejajarkanPuncakKeJangkar,
  skorBuktiAdegan,
  type MaksudKlausa,
} from './clipcutHumanEdit.ts';

test('klasifikasi tujuh golongan maksud klausa Bahasa Indonesia', () => {
  const kasus: Array<[string, MaksudKlausa]> = [
    ['Ini dia, kenalin gamisnya, lihat merek dan warnanya', 'menunjukkan'],
    ['Bahannya adem, jahitannya kuat ditarik dan tidak nerawang', 'membuktikan'],
    ['Nyaman banget, lembut di kulit dan ringan dipakai seharian', 'merasakan'],
    ['Lebih adem daripada biasanya, bedanya kerasa banget', 'membandingkan'],
    ['Buruan cek keranjang kuning, stoknya terbatas, langsung checkout', 'mengajak'],
    ['Dulu ribet, panas dan gatal, bahannya juga nerawang', 'masalah'],
    ['Solusinya ini, tanpa ribet tinggal pakai langsung beres', 'solusi'],
  ];
  for (const [teks, maksud] of kasus) {
    const hasil = klasifikasiMaksudKlausa(teks);
    assert.equal(hasil.maksud, maksud, teks);
    assert.ok(hasil.keyakinan > 0.5 && hasil.keyakinan <= 1, `${teks}: keyakinan ${hasil.keyakinan}`);
    assert.ok(hasil.sinyal.length > 0, `${teks}: sinyal harus terisi`);
    assert.ok(hasil.kontrakBukti.deskripsi.length > 10);
  }
});

test('negasi keluhan adalah bukti/solusi, bukan masalah', () => {
  assert.equal(
    klasifikasiMaksudKlausa('Tidak nerawang dan nggak panas sama sekali').maksud,
    'membuktikan'
  );
  assert.equal(klasifikasiMaksudKlausa('Tanpa ribet, bebas gatal').maksud, 'solusi');
  assert.equal(klasifikasiMaksudKlausa('Panas, gatal, dan nerawang banget').maksud, 'masalah');
});

test('prioritas fungsi kalimat: ajakan dan perbandingan menang atas klaim sifat', () => {
  assert.equal(
    klasifikasiMaksudKlausa('Cek keranjang kuning, bahannya adem dan kuat').maksud,
    'mengajak'
  );
  assert.equal(
    klasifikasiMaksudKlausa('Dulu panas dan ribet, sekarang adem dan praktis').maksud,
    'membandingkan'
  );
});

test('panduan visual dan pilar membantu saat klausa lemah, tanpa sinyal default menunjukkan', () => {
  const dariPanduan = klasifikasiMaksudKlausa({
    teksKlausa: 'Yang ini beda',
    panduanVisual: 'close-up tangan menarik bahan, jahitan terlihat',
  });
  assert.equal(dariPanduan.maksud, 'membuktikan');
  assert.ok(dariPanduan.sinyal.some((s) => s.startsWith('panduan:')));

  const dariPilar = klasifikasiMaksudKlausa({ teksKlausa: 'Terakhir ya', pilar: 'penutup' });
  assert.equal(dariPilar.maksud, 'mengajak');

  const kosong = klasifikasiMaksudKlausa('Hmm begitu ya');
  assert.equal(kosong.maksud, 'menunjukkan');
  assert.ok(kosong.keyakinan <= 0.35);
  assert.deepEqual(kosong.sinyal, []);
});

test('kontrak bukti per maksud sesuai gerbangnya', () => {
  assert.equal(kontrakBuktiUntukMaksud('membuktikan').wajibInteraksi, true);
  assert.equal(kontrakBuktiUntukMaksud('menunjukkan').wajibProdukJelas, true);
  assert.equal(kontrakBuktiUntukMaksud('merasakan').wajibPemakaian, true);
  assert.equal(kontrakBuktiUntukMaksud('membandingkan').wajibDuaKeadaan, true);
  assert.equal(kontrakBuktiUntukMaksud('membandingkan').wajibKontras, true);
  assert.equal(kontrakBuktiUntukMaksud('masalah').wajibKontras, true);
  assert.equal(kontrakBuktiUntukMaksud('solusi').wajibKontras, true);
});

test('gerbang membuktikan menolak produk diam dan menerima uji bahan', () => {
  const diam = skorBuktiAdegan('membuktikan', {
    produkJelas: true,
    skalaProduk: 0.5,
    gerakanBermakna: false,
  });
  assert.equal(diam.lolos, false);
  assert.ok(diam.skor <= 0.35, `skor produk diam ${diam.skor} harus dibatasi`);
  assert.ok(diam.kekurangan.some((k) => k.includes('diam')));

  const uji = skorBuktiAdegan('membuktikan', {
    adaUjiBahan: true,
    adaInteraksiTangan: true,
    detailDekat: true,
    produkJelas: true,
    gerakanBermakna: true,
  });
  assert.equal(uji.lolos, true);
  assert.ok(uji.skor >= 0.9);

  // Detail dekat diam saja belum cukup; dengan gerakan menyapu jadi lolos.
  const detailDiam = skorBuktiAdegan('membuktikan', { detailDekat: true, produkJelas: true });
  assert.equal(detailDiam.lolos, false);
  const detailBergerak = skorBuktiAdegan('membuktikan', {
    detailDekat: true,
    produkJelas: true,
    gerakanBermakna: true,
  });
  assert.equal(detailBergerak.lolos, true);
});

test('gerbang maksud lain: produk jelas, pemakaian, dua keadaan, kontras', () => {
  assert.equal(skorBuktiAdegan('menunjukkan', { produkJelas: false }).lolos, false);
  assert.equal(
    skorBuktiAdegan('menunjukkan', { produkJelas: true, skalaProduk: 0.4 }).lolos,
    true
  );
  assert.equal(
    skorBuktiAdegan('merasakan', { produkJelas: true, skalaProduk: 0.5 }).lolos,
    false,
    'rasa tanpa pemakaian tidak lolos'
  );
  assert.equal(
    skorBuktiAdegan('merasakan', { adaModelMemakai: true, produkJelas: true, gerakanBermakna: true })
      .lolos,
    true
  );

  const bandingSebagian = skorBuktiAdegan('membandingkan', {
    kontrasTerbaca: true,
    produkJelas: true,
  });
  assert.equal(bandingSebagian.lolos, false, 'tanpa dua keadaan tidak lolos penuh');
  assert.ok(bandingSebagian.skor > 0.3 && bandingSebagian.skor <= 0.5, 'skor sebagian');
  assert.equal(
    skorBuktiAdegan('membandingkan', {
      adaDuaKeadaan: true,
      kontrasTerbaca: true,
      produkJelas: true,
    }).lolos,
    true
  );

  assert.equal(
    skorBuktiAdegan('masalah', { adaModelMemakai: true, produkJelas: true }).lolos,
    false,
    'masalah tanpa kontras tidak lolos'
  );
  assert.equal(
    skorBuktiAdegan('masalah', {
      kontrasTerbaca: true,
      adaModelMemakai: true,
      produkJelas: true,
    }).lolos,
    true
  );

  // Solusi tanpa kontras: lolos sebagian (skor dibatasi), bukan penuh.
  const solusiSebagian = skorBuktiAdegan('solusi', {
    produkJelas: true,
    adaModelMemakai: true,
    gerakanBermakna: true,
  });
  assert.equal(solusiSebagian.lolos, true);
  assert.ok(solusiSebagian.skor <= 0.62);
  const solusiPenuh = skorBuktiAdegan('solusi', {
    produkJelas: true,
    adaModelMemakai: true,
    kontrasTerbaca: true,
    gerakanBermakna: true,
  });
  assert.ok(solusiPenuh.skor > solusiSebagian.skor);
  assert.equal(skorBuktiAdegan('solusi', { adaModelMemakai: true }).lolos, false);
});

test('jangkar kata penunjuk/bukti/sifat terdeteksi dengan timestamp', () => {
  assert.ok(DAFTAR_KATA_JANGKAR.penunjuk.includes('ini'));
  const jangkar = deteksiJangkarKata([
    { kata: 'Lihat', mulai: 1.0, akhir: 1.3 },
    { kata: 'ini,', mulai: 1.35, akhir: 1.55 },
    { kata: 'bahannya', mulai: 1.6, akhir: 2.0 },
    { kata: 'adem', mulai: 2.05, akhir: 2.4 },
    { kata: 'banget', mulai: 2.45, akhir: 2.8 },
  ]);
  assert.deepEqual(
    jangkar.map((j) => [j.kata, j.detik, j.jenis]),
    [
      ['lihat', 1.0, 'penunjuk'],
      ['ini', 1.35, 'penunjuk'],
      ['bahannya', 1.6, 'bukti'],
      ['adem', 2.05, 'sifat'],
    ]
  );
  assert.deepEqual(deteksiJangkarKata([]), []);
  assert.deepEqual(deteksiJangkarKata(null), []);
});

test('penyelarasan puncak ke jangkar, dibatasi batas dan ekor', () => {
  // Puncak di offset 0,8 dalam jendela; jangkar di 5,0 -> mulai ideal 4,2.
  const pas = sejajarkanPuncakKeJangkar({
    mulaiJendela: 3.0,
    panjang: 2.0,
    puncakDiJendela: 0.8,
    jangkarDetik: 5.0,
    batasAwal: 2.0,
    batasAkhir: 9.0,
  });
  assert.equal(pas.mulai, 4.2);
  assert.equal(pas.geser, 1.2);
  assert.equal(pas.tercapai, true);

  // Ekor mulai 5,5: jendela 2 dtk tidak boleh masuk ekor -> mulai maks 3,5.
  const kenaEkor = sejajarkanPuncakKeJangkar({
    mulaiJendela: 3.0,
    panjang: 2.0,
    puncakDiJendela: 0.8,
    jangkarDetik: 5.0,
    batasAwal: 2.0,
    batasAkhir: 9.0,
    ekorMulai: 5.5,
  });
  assert.equal(kenaEkor.mulai, 3.5);
  assert.ok(kenaEkor.mulai + 2.0 <= 5.5, 'jendela tidak masuk ekor');
  assert.equal(kenaEkor.tercapai, false);

  // Batas awal menahan geser ke kiri.
  const kenaBatas = sejajarkanPuncakKeJangkar({
    mulaiJendela: 3.0,
    panjang: 2.0,
    puncakDiJendela: 0.8,
    jangkarDetik: 2.5,
    batasAwal: 2.0,
    batasAkhir: 9.0,
  });
  assert.equal(kenaBatas.mulai, 2.0);
  assert.equal(kenaBatas.tercapai, false);
});

test('J/L-cut dalam rentang 0,12-0,35 dengan arah yang benar', () => {
  const j = rencanakanAntisipasi({
    batasDetik: 4.0,
    maksudKini: 'masalah',
    maksudBerikut: 'menunjukkan',
  });
  assert.equal(j.jenis, 'J');
  assert.ok(j.offsetDetik <= -0.12 && j.offsetDetik >= -0.35);

  for (const berikut of ['membuktikan', 'mengajak'] as MaksudKlausa[]) {
    const hasil = rencanakanAntisipasi({ batasDetik: 4.0, maksudBerikut: berikut });
    assert.equal(hasil.jenis, 'J', berikut);
    assert.ok(Math.abs(hasil.offsetDetik) >= 0.12 && Math.abs(hasil.offsetDetik) <= 0.35);
  }

  const lRasa = rencanakanAntisipasi({ batasDetik: 4.0, maksudBerikut: 'merasakan' });
  assert.equal(lRasa.jenis, 'L');
  assert.ok(lRasa.offsetDetik >= 0.12 && lRasa.offsetDetik <= 0.35);

  const lMasalahSolusi = rencanakanAntisipasi({
    batasDetik: 4.0,
    maksudKini: 'masalah',
    maksudBerikut: 'solusi',
  });
  assert.equal(lMasalahSolusi.jenis, 'L');
  assert.ok(lMasalahSolusi.offsetDetik >= 0.12 && lMasalahSolusi.offsetDetik <= 0.35);

  // Ritme cepat mempersempit, tetap di atas lantai.
  const cepat = rencanakanAntisipasi({
    batasDetik: 4.0,
    maksudBerikut: 'menunjukkan',
    ritmeCepat: true,
  });
  assert.ok(Math.abs(cepat.offsetDetik) < Math.abs(j.offsetDetik));
  assert.ok(Math.abs(cepat.offsetDetik) >= 0.12);
});

test('J/L-cut ditolak saat ekor/kosong masuk antisipasi atau jeda napas kuat', () => {
  assert.deepEqual(
    rencanakanAntisipasi({
      batasDetik: 4.0,
      maksudBerikut: 'menunjukkan',
      adaEkorAtauKosongDiAntisipasi: true,
    }),
    { jenis: 'lurus', offsetDetik: 0 }
  );
  assert.deepEqual(
    rencanakanAntisipasi({
      batasDetik: 4.0,
      maksudKini: 'masalah',
      maksudBerikut: 'solusi',
      adaEkorAtauKosongDiAntisipasi: true,
    }),
    { jenis: 'lurus', offsetDetik: 0 }
  );
  assert.deepEqual(
    rencanakanAntisipasi({
      batasDetik: 4.0,
      maksudBerikut: 'mengajak',
      jedaNapasDiBatas: true,
    }),
    { jenis: 'lurus', offsetDetik: 0 }
  );
  assert.deepEqual(
    rencanakanAntisipasi({
      batasDetik: 4.0,
      maksudBerikut: 'merasakan',
      jedaNapasDiBatas: 0.4,
    }),
    { jenis: 'lurus', offsetDetik: 0 }
  );
  // Jeda sedang melemahkan tapi tidak membatalkan; jeda kecil diabaikan.
  const sedang = rencanakanAntisipasi({
    batasDetik: 4.0,
    maksudBerikut: 'menunjukkan',
    jedaNapasDiBatas: 0.22,
  });
  assert.equal(sedang.jenis, 'J');
  assert.ok(Math.abs(sedang.offsetDetik) >= 0.12 && Math.abs(sedang.offsetDetik) < 0.22);
  // Batas terlalu dekat awal video: J tidak menarik ke sebelum 0.
  assert.deepEqual(
    rencanakanAntisipasi({ batasDetik: 0.05, maksudBerikut: 'menunjukkan' }),
    { jenis: 'lurus', offsetDetik: 0 }
  );
});

test('saran shot spesifik mengikuti maksud dan isi klausa', () => {
  assert.match(saranShotUntukKlausa('membuktikan', 'bahannya tidak nerawang'), /cahaya/);
  assert.match(saranShotUntukKlausa('membuktikan', 'jahitannya rapi'), /jahitan/);
  assert.match(saranShotUntukKlausa('membuktikan', 'kuat ditarik'), /menarik/);
  assert.match(saranShotUntukKlausa('menunjukkan', 'lihat mereknya'), /merek/);
  assert.match(saranShotUntukKlausa('merasakan', 'lembut di kulit'), /kulit/);
  assert.match(saranShotUntukKlausa('membandingkan', 'lebih adem daripada biasanya'), /dua keadaan/i);
  assert.match(saranShotUntukKlausa('mengajak', 'cek keranjang kuning'), /hero/);
  assert.match(saranShotUntukKlausa('masalah', 'panas dan gatal'), /gerah|gatal/);
  assert.match(saranShotUntukKlausa('solusi', 'solusinya tanpa ribet'), /lega|kontras/);
});
