/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Gelombang 16A: diagnosis + perbaikan tiga gejala uji nyata arufi
 * pada mesin baru — (1) detail tidak menampilkan mengucek/meremas
 * kain padahal footage detail penuh adegan itu, (2) beberapa
 * percobaan masih gambar kosong, (3) CTA seharusnya produk
 * terbaik/pilihan warna malah kosong.
 *
 * Reproduksi memakai metadata vision-like yang tidak sempurna persis
 * jalur server/lokal: label heuristik labelBuktiDariMetadata dari
 * deskripsi Inggris/Indonesia, unit induk panjang menimpa anak
 * kucek, unit kosong berlabel netral/positif, CTA ada unit pilihan
 * warna + unit kosong. Sebelum perbaikan: anak kucek dibuang dedup,
 * kucek kedua tanpa label, bahan diisi elusan (anti kusut hanya
 * pendukung), meja kosong berlabel kemasan utuh bermerek mencuri
 * slot merek, CTA diisi unboxing bukan pilihan warna.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { labelBuktiDariMetadata } from './clipcutKataKunci.ts';
import {
  bangunInventarisBaru,
  bangunKlausaBaru,
  penandaTerlarangDariTeks,
  sintesisLabelDariTeks,
  type UnitMentahInventaris,
} from './clipcutPerencanaBaruAdapter.ts';
import {
  hitungJendelaBersih,
  rencanakanBaru,
  type AdeganInventaris,
} from './clipcutPerencanaBaru.ts';

function unit(
  id: string,
  footageId: string,
  sumber: UnitMentahInventaris['sumber'],
  mulai: number,
  selesai: number,
  teks: string,
  ekstra: Partial<UnitMentahInventaris> = {}
): UnitMentahInventaris {
  return {
    id,
    footageId,
    sumber,
    mulai,
    selesai,
    puncak: (mulai + selesai) / 2,
    labelBukti: labelBuktiDariMetadata({
      visual_summary: teks,
      event_label: teks,
      kategori: 'celana',
      merek: 'Riliza',
    }),
    terlarang: [],
    skorMenarik: 4,
    skorKualitas: 6,
    deskripsi: teks,
    teksBukti: teks,
    ...ekstra,
  };
}

/** Skenario reproduksi uji nyata: demo + detail navy footage baru. */
function skenarioReproduksi() {
  const units = [
    unit('demo-hook', 'v0', 'demo', 18, 24, 'model holding pants stretched wide showing jumbo waistband', { skorMenarik: 9, skorKualitas: 8 }),
    unit('demo-hook2', 'v0', 'demo', 26, 30, 'model presenting pants held up wide', { skorMenarik: 8, skorKualitas: 8 }),
    unit('kemasan', 'v1', 'detail', 0, 3, 'hand places sealed plastic packaging with RILIZA text on table', {
      unboxingStage: 'sealed_package',
      merekTerbaca: 'RILIZA',
      isPackagingHero: true,
    }),
    unit('unboxing', 'v1', 'detail', 3, 8, 'opening the plastic packaging and removing the pants'),
    // Induk panjang berlabel generik kaya menimpa anak kucek.
    unit('induk-panjang', 'v1', 'detail', 12, 48, 'pants spread out on table, hand stroking fabric, waistband and pocket shown close-up'),
    unit('anak-kucek', 'v1', 'detail', 28, 40, 'hand crumpling and squeezing the navy fabric, wrinkle test', { skorKualitas: 8 }),
    unit('jahitan', 'v1', 'detail', 48, 62, 'close-up of pocket stitching and seams'),
    unit('kosong-tengah', 'v1', 'detail', 134, 142, 'mostly empty table surface, product moved out of frame', { skorKualitas: 9.5, skorMenarik: 6 }),
    unit('elus', 'v1', 'detail', 142, 154, 'close-up of fabric texture, hand stroking the fabric', { skorKualitas: 9 }),
    unit('kucek2', 'v1', 'detail', 154, 168, 'tangan mengucek dan meremas kain celana lalu melepasnya', { skorKualitas: 8 }),
    unit('pilihan-warna', 'v1', 'detail', 190, 196, 'black, grey and navy pants shown one after another on the table', { skorKualitas: 7 }),
    // Kosong berlabel positif: field terstruktur netral, kualitas tinggi.
    unit('kosong-cta', 'v1', 'detail', 196, 199.83, 'empty white table, only RILIZA plastic packaging in background, clean bright shot', { skorKualitas: 9.5, skorMenarik: 6 }),
  ];
  const inventaris = bangunInventarisBaru(units);
  const klausa = bangunKlausaBaru(
    [
      { teks: 'Sering kesulitan cari celana formal ukuran jumbo?', mulai: 0, akhir: 5.18, segmen: 'HOOK + PROBLEM', peran: 'Hook' },
      { teks: 'Aku baru nemu solusi dari Riliza.', mulai: 6.14, akhir: 8.3, segmen: 'PRODUCT REVEAL + CURIOSITY', peran: 'Solusi' },
      { teks: 'Bahannya pakai semi wool yang tebal dan nggak gampang kusut.', mulai: 16.03, akhir: 18.88, segmen: 'FEATURE DEMONSTRATION', peran: 'Detail' },
      { teks: 'Jahitannya juga rapi banget, terutama di bagian pengait pinggangnya.', mulai: 23.39, akhir: 26.45, segmen: 'FEATURE DEMONSTRATION', peran: 'Detail' },
      { teks: 'Buat yang mau tampil rapi tanpa drama, langsung cek variasi ukuran dan warna di keranjang kiri bawah sekarang.', mulai: 37.12, akhir: 42.36, segmen: 'CTA', peran: 'CTA' },
    ],
    42.36
  ).map((k) => k.klausa);
  const hasil = rencanakanBaru({ klausa, inventaris, kategori: 'celana', merek: 'Riliza' });
  return { inventaris, hasil };
}

test('G16A reproduksi: anak kucek tidak ditelan induk, bahan terbukti kucek', () => {
  const { inventaris, hasil } = skenarioReproduksi();
  const anak = inventaris.find((a) => a.id === 'anak-kucek');
  assert.ok(anak, 'anak kucek masuk inventaris walau di dalam induk panjang');
  assert.ok(anak.labelBukti.includes('uji_kucek'));
  assert.ok(anak.labelBukti.includes('anti_kusut'));
  assert.ok(anak.labelBukti.includes('detail_bahan'));
  const bahan = hasil.slot.find((s) =>
    s.kataKunci.some((k) => k.id === 'detail_bahan')
  );
  assert.ok(bahan);
  assert.ok(
    ['anak-kucek', 'kucek2'].includes(String(bahan.adeganId)),
    `slot bahan diisi kucek, bukan elusan/induk: ${bahan.adeganId}`
  );
  assert.equal(
    bahan.kataKunci.find((k) => k.id === 'anti_kusut')?.status,
    'terbukti'
  );
});

test('G16A reproduksi: meja kosong terlarang, tidak mencuri merek/CTA', () => {
  const { inventaris, hasil } = skenarioReproduksi();
  assert.deepEqual(
    inventaris.find((a) => a.id === 'kosong-cta')?.terlarang,
    ['kosong']
  );
  assert.deepEqual(
    inventaris.find((a) => a.id === 'kosong-tengah')?.terlarang,
    ['kosong']
  );
  const ids = hasil.slot.map((s) => s.adeganId);
  assert.ok(!ids.includes('kosong-cta') && !ids.includes('kosong-tengah'));
  assert.equal(
    hasil.slot.find((s) => s.peran === 'reveal_merek')?.adeganId,
    'kemasan'
  );
  assert.deepEqual(hasil.pelanggaran, []);
});

test('G16A reproduksi: CTA pilihan warna terbukti, gestur tetap flag', () => {
  const { inventaris, hasil } = skenarioReproduksi();
  assert.ok(
    inventaris
      .find((a) => a.id === 'pilihan-warna')
      ?.labelBukti.includes('pilihan_warna')
  );
  const cta = hasil.slot[hasil.slot.length - 1];
  assert.equal(cta.adeganId, 'pilihan-warna');
  assert.equal(
    cta.kataKunci.find((k) => k.id === 'pilihan_warna')?.status,
    'terbukti'
  );
  assert.equal(
    cta.kataKunci.find((k) => k.id === 'gestur_keranjang')?.status,
    'belum_ada'
  );
  assert.ok(cta.flag.some((f) => f.includes('Keranjang')));
});

test('G16A sintesis kucek: varian Inggris/Indonesia, bukan keadaan kusut', () => {
  for (const teks of [
    'hand crumpling the fabric',
    'squeezing the pants fabric to test wrinkles',
    'wrinkle test on the material',
    'tangan meremas kain celana',
    'kain dikucek lalu dilepas',
    'mengucek bahan celana',
    'scrunching up the fabric in one hand',
  ]) {
    const label = new Set<string>();
    sintesisLabelDariTeks(teks, label);
    assert.ok(label.has('uji_kucek'), teks);
    assert.ok(label.has('anti_kusut'), teks);
    assert.ok(label.has('detail_bahan'), teks);
  }
  for (const teks of [
    'wrinkled pants on the table',
    'celana berkerut dan kusut',
    'hand stroking the fabric gently',
    'tidak dikucek, hanya dielus',
  ]) {
    const label = new Set<string>();
    sintesisLabelDariTeks(teks, label);
    assert.ok(!label.has('uji_kucek'), teks);
  }
});

test('G16A sintesis pilihan warna: enumerasi ya, satu warna bukan', () => {
  for (const teks of [
    'black, grey and navy pants shown one after another',
    'hitam, abu, dan navy bergantian ditunjukkan',
    'three colours of the pants in a row',
    'pilihan warna celana dijejerkan',
    'color options displayed side by side',
  ]) {
    const label = new Set<string>();
    sintesisLabelDariTeks(teks, label);
    assert.ok(label.has('pilihan_warna'), teks);
  }
  const satu = new Set<string>(['warna_navy']);
  sintesisLabelDariTeks('navy pants folded on the table', satu);
  assert.ok(!satu.has('pilihan_warna'));
  const duaLabel = new Set<string>(['warna_hitam', 'warna_navy']);
  sintesisLabelDariTeks('pants on the table', duaLabel);
  assert.ok(duaLabel.has('pilihan_warna'));
});

test('G16A penanda kosong/ekor/buram dari teks, campuran tidak dimatikan', () => {
  assert.deepEqual(penandaTerlarangDariTeks('empty white table, clean bright shot'), ['kosong']);
  assert.deepEqual(penandaTerlarangDariTeks('meja putih kosong, hanya plastik RILIZA'), ['kosong']);
  assert.deepEqual(penandaTerlarangDariTeks('model walks out of frame, empty room'), ['kosong', 'ekor']);
  assert.deepEqual(penandaTerlarangDariTeks('blurry close-up of stitching'), ['buram']);
  assert.deepEqual(penandaTerlarangDariTeks('pants in focus, background blur bokeh'), []);
  // Unit campuran produk lalu ekor: tidak dimatikan utuh; segmen
  // kosongnya dijaga unit anak terlarang + jendela bersih.
  assert.deepEqual(
    penandaTerlarangDariTeks('model wearing pants then walks out of frame'),
    []
  );
});

test('G16A dedup: segmen terlarang anak dipertahankan, duplikat generik dibuang', () => {
  const inventaris = bangunInventarisBaru([
    unit('induk', 'v1', 'detail', 180, 199.83, 'folded pants with hangtag, hand stroking fabric, waistband shown'),
    unit('anak-kosong', 'v1', 'detail', 196, 199.83, 'empty white table, only plastic packaging in background'),
    unit('duplikat', 'v1', 'detail', 182, 190, 'hand stroking fabric, waistband shown'),
  ]);
  assert.ok(inventaris.some((a) => a.id === 'induk'));
  assert.deepEqual(
    inventaris.find((a) => a.id === 'anak-kosong')?.terlarang,
    ['kosong']
  );
  assert.ok(!inventaris.some((a) => a.id === 'duplikat'));
});

test('G16A jendela final tidak diperpanjang masuk segmen kosong anak', () => {
  const induk: AdeganInventaris = {
    id: 'induk-cta',
    footageId: 'v1',
    sumber: 'detail',
    mulai: 180,
    selesai: 199.83,
    puncak: 197,
    labelBukti: ['pilihan_warna'],
    skorKualitas: 8,
    skorMenarik: 4,
  };
  const kosong: AdeganInventaris = {
    id: 'kosong-ekor',
    footageId: 'v1',
    sumber: 'detail',
    mulai: 196,
    selesai: 199.83,
    puncak: 198,
    labelBukti: [],
    terlarang: ['kosong'],
  };
  const jendela = hitungJendelaBersih({
    adegan: induk,
    inventaris: [induk, kosong],
    panjang: 5.24,
    mulaiDiinginkan: 194.59,
  });
  assert.ok(jendela.selesai <= 196, `jendela ${jendela.mulai}-${jendela.selesai}`);
  assert.equal(jendela.dipersingkat, false);

  // Rentang bersih lebih pendek dari slot: dipersingkat, bukan
  // diperpanjang masuk kosong.
  const pendek = hitungJendelaBersih({
    adegan: { ...induk, mulai: 193 },
    inventaris: [{ ...induk, mulai: 193 }, kosong],
    panjang: 5.24,
    mulaiDiinginkan: 194.59,
  });
  assert.equal(pendek.dipersingkat, true);
  assert.ok(pendek.selesai <= 196);
});

test('G16A semua kandidat CTA terlarang: slot kosong terflag, bukan gambar kosong', () => {
  const inventaris = bangunInventarisBaru([
    unit('kosong-saja', 'v1', 'detail', 196, 199.83, 'empty white table, only RILIZA plastic packaging in background', { skorKualitas: 9.5 }),
  ]);
  const klausa = bangunKlausaBaru(
    [
      { teks: 'Langsung cek variasi ukuran dan warna di keranjang kiri bawah sekarang.', mulai: 0, akhir: 5, segmen: 'CTA', peran: 'CTA' },
    ],
    5
  ).map((k) => k.klausa);
  const hasil = rencanakanBaru({ klausa, inventaris, kategori: 'celana', merek: 'Riliza' });
  assert.equal(hasil.slot[0].adeganId, null);
  assert.ok(hasil.slot[0].flag.length > 0);
  assert.deepEqual(hasil.pelanggaran, []);
});

test('G16A reservasi: pilihan warna dan kucek tidak dicuri slot lunak/hook', () => {
  const inventaris: AdeganInventaris[] = [
    { id: 'hook-demo', footageId: 'v0', sumber: 'demo', mulai: 0, selesai: 6, puncak: 3, labelBukti: ['ukuran_jumbo'], keadaanProduk: 'dipegang_model', skorMenarik: 9, skorKualitas: 8 },
    { id: 'warna-menarik', footageId: 'v1', sumber: 'detail', mulai: 190, selesai: 196, puncak: 193, labelBukti: ['pilihan_warna', 'ukuran_jumbo'], skorMenarik: 10, skorKualitas: 10 },
    { id: 'kucek-menarik', footageId: 'v1', sumber: 'detail', mulai: 28, selesai: 40, puncak: 34, labelBukti: ['uji_kucek', 'anti_kusut', 'detail_bahan'], skorMenarik: 10, skorKualitas: 10 },
    { id: 'elus', footageId: 'v1', sumber: 'detail', mulai: 142, selesai: 154, puncak: 148, labelBukti: ['detail_bahan', 'detail_tekstur'], skorMenarik: 4, skorKualitas: 9 },
    { id: 'produk-utuh', footageId: 'v1', sumber: 'detail', mulai: 40, selesai: 48, puncak: 44, labelBukti: ['ukuran_jumbo', 'slim_fit'], skorMenarik: 5, skorKualitas: 7 },
  ];
  const klausa = bangunKlausaBaru(
    [
      { teks: 'Sering kesulitan cari celana formal ukuran jumbo?', mulai: 0, akhir: 4, segmen: 'HOOK + PROBLEM', peran: 'Hook' },
      { teks: 'Tampilannya rapi dan profesional seharian.', mulai: 4, akhir: 7, segmen: 'BENEFIT', peran: 'Benefit' },
      { teks: 'Bahannya semi wool dan nggak gampang kusut.', mulai: 7, akhir: 10, segmen: 'FEATURE', peran: 'Detail' },
      { teks: 'Langsung cek variasi ukuran dan warna di keranjang kiri bawah sekarang.', mulai: 10, akhir: 15, segmen: 'CTA', peran: 'CTA' },
    ],
    15
  ).map((k) => k.klausa);
  const hasil = rencanakanBaru({ klausa, inventaris, kategori: 'celana', merek: 'Riliza' });
  const ids = hasil.slot.map((s) => s.adeganId);
  assert.ok(!hasil.slot.filter((s) => s.peran === 'hook').some((s) => s.adeganId === 'warna-menarik'));
  assert.equal(hasil.slot[hasil.slot.length - 1].adeganId, 'warna-menarik');
  assert.ok(ids.includes('kucek-menarik'));
  const bahan = hasil.slot.find((s) => s.kataKunci.some((k) => k.id === 'anti_kusut'));
  assert.equal(bahan?.adeganId, 'kucek-menarik');
  assert.deepEqual(hasil.pelanggaran, []);
});
