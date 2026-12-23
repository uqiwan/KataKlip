/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAFTAR_ENTRI_KATA_KUNCI,
  cariEntriKataKunci,
  ekstrakKataKunci,
  hitungEntriPerKategori,
  isKataKunciMerek,
  kamusKataKunciPerKategori,
  labelBuktiDariMetadata,
  nilaiKandidatBuktiKataKunci,
  normalisasiKategoriKataKunci,
  normalisasiSegmenKataKunci,
  pecahSubSlotKataKunci,
  pilihKataKunciUtama,
  urutKekuatanKataKunci,
} from './clipcutKataKunci.ts';

const ids = (daftar: { id: string }[]) => daftar.map((k) => k.id);

test('jumlah entri per kategori sesuai dokumen (67/8/12/10/8/8/10)', () => {
  assert.deepEqual(hitungEntriPerKategori(), {
    celana: 67,
    pakaian_umum: 8,
    elektronik: 12,
    skincare: 10,
    sepatu_tas: 8,
    dapur: 8,
    hook: 10,
  });
  assert.equal(DAFTAR_ENTRI_KATA_KUNCI.length, 123);
  // Kelompok celana sesuai rincian dokumen 6+7+9+9+8+5+8+7+8.
  const perKelompok = new Map<string, number>();
  for (const e of kamusKataKunciPerKategori('celana')) {
    perKelompok.set(e.kelompok, (perKelompok.get(e.kelompok) ?? 0) + 1);
  }
  assert.deepEqual(Object.fromEntries(perKelompok), {
    merek_kemasan: 6,
    bahan: 7,
    konstruksi: 9,
    potongan_fit: 9,
    kenyamanan: 8,
    warna_varian: 5,
    pemakaian: 8,
    masalah: 7,
    harga_cta: 8,
  });
  // Setiap entri lengkap: sinonim, visual wajib/terlarang, saran shot.
  for (const e of DAFTAR_ENTRI_KATA_KUNCI) {
    assert.ok(e.sinonim.length > 0, e.id);
    assert.ok(e.visualWajib.length > 0, e.id);
    assert.ok(e.visualTerlarang.length > 0, e.id);
    assert.ok(e.saranShot.length > 0, e.id);
    assert.ok(e.labelBukti.includes(e.id), e.id);
    assert.match(e.id, /^[a-z0-9_]+$/, e.id);
  }
  // Merek dinamis prioritas tertinggi di tiap kategori produk.
  for (const kategori of [
    'celana',
    'pakaian_umum',
    'elektronik',
    'skincare',
    'sepatu_tas',
    'dapur',
  ] as const) {
    const merek = kamusKataKunciPerKategori(kategori).find(
      (e) => e.dinamis === 'merek'
    );
    assert.ok(merek, kategori);
    assert.equal(merek.prioritas, 100, kategori);
    assert.equal(merek.kekuatan, 'keras', kategori);
    assert.equal(merek.kunciSegmen, 'reveal', kategori);
  }
});

test('contoh patokan arufi: bahan, jahitan, merek Riliza, kaki jenjang', () => {
  const bahan = ekstrakKataKunci({ teks: 'Bahannya premium banget' });
  assert.deepEqual(ids(bahan), ['detail_bahan']);
  assert.equal(bahan[0].kekuatan, 'keras');
  assert.match(bahan[0].visualWajib, /Close-up/);

  const jahitan = ekstrakKataKunci({ teks: 'Jahitannya rapi banget' });
  assert.deepEqual(ids(jahitan), ['detail_jahitan']);
  assert.equal(jahitan[0].kekuatan, 'keras');

  const merek = ekstrakKataKunci({
    teks: 'Akhirnya nemu solusi dari Riliza',
    merek: 'Riliza',
    segmen: 'PRODUCT REVEAL + CURIOSITY',
  });
  const utama = pilihKataKunciUtama(merek);
  assert.ok(utama);
  assert.equal(utama.id, 'kemasan_utuh_bermerek');
  assert.equal(utama.merek, 'Riliza');
  assert.ok(isKataKunciMerek(utama));
  assert.match(utama.visualWajib, /plastik bening bertuliskan merek/);
  assert.ok(ids(merek).includes('solusi_kemasan_bermerek'));

  // Tanpa merek dari brief: pola "dari <Merek>" tetap menangkapnya,
  // termasuk variasi "untungnya ada produk ini dari Riliza".
  const merekPola = ekstrakKataKunci({
    teks: 'Untungnya ada produk ini dari Riliza',
  });
  assert.equal(pilihKataKunciUtama(merekPola)?.id, 'kemasan_utuh_bermerek');
  assert.equal(pilihKataKunciUtama(merekPola)?.merek, 'Riliza');

  const jenjang = ekstrakKataKunci({
    teks: 'Dipakai bikin kaki kelihatan jenjang',
  });
  assert.deepEqual(ids(jenjang), ['model_kaki_jenjang']);
  assert.match(jenjang[0].visualWajib, /kaki penuh terlihat/);
});

test('storyboard Riliza dokumen: ekstraksi 9 baris', () => {
  const baris: {
    segmen: string;
    teks: string;
    wajib: string[];
  }[] = [
    {
      segmen: 'HOOK + IDENTITY',
      teks: 'Cowok kantoran, celana kalian masih gampang kusut?',
      wajib: ['hook_identitas', 'masalah_kusut'],
    },
    {
      segmen: 'PRODUCT REVEAL + CURIOSITY',
      teks: 'Akhirnya nemu solusi dari Riliza.',
      wajib: ['solusi_kemasan_bermerek', 'kemasan_utuh_bermerek'],
    },
    {
      segmen: 'PRODUCT REVEAL + DEMONSTRATION',
      teks: 'Kita unboxing dulu ya.',
      wajib: ['unboxing_dibuka'],
    },
    {
      segmen: 'FEATURE DEMONSTRATION',
      teks: 'Bahannya semi wool, teksturnya halus.',
      wajib: ['detail_bahan', 'nama_bahan', 'detail_tekstur'],
    },
    {
      segmen: 'FEATURE DEMONSTRATION',
      teks: 'Jahitannya rapi, kantongnya dalam.',
      wajib: ['detail_jahitan', 'kantong_ditunjukkan'],
    },
    {
      segmen: 'FEATURE DEMONSTRATION',
      teks: 'Pinggangnya full karet, anti begah.',
      wajib: ['karet_pinggang', 'anti_begah'],
    },
    {
      segmen: 'BENEFIT + STYLE PAYOFF',
      teks: 'Dipakai bikin kaki kelihatan jenjang, buat ngantor rapi banget.',
      wajib: ['model_kaki_jenjang', 'suasana_kantor_formal'],
    },
    {
      segmen: 'BENEFIT + SUMMARY',
      teks: 'Adem, nggak gampang kusut seharian.',
      wajib: ['adem_sejuk', 'anti_kusut'],
    },
    {
      segmen: 'CTA',
      teks: 'Lagi diskon, cek keranjang kuning di kiri bawah.',
      wajib: ['diskon_promo', 'gestur_keranjang'],
    },
  ];
  for (const { segmen, teks, wajib } of baris) {
    const hasil = ekstrakKataKunci({ teks, merek: 'Riliza', segmen });
    const terdeteksi = ids(hasil);
    // Kata kunci wajib dokumen muncul sebagai sub-urutan urutan ucapan.
    let pos = -1;
    for (const id of wajib) {
      const berikutnya = terdeteksi.indexOf(id, pos + 1);
      assert.ok(
        berikutnya > pos,
        `${teks} -> ${terdeteksi.join(',')} kurang ${id}`
      );
      pos = berikutnya;
    }
  }
  // Baris 8: "nggak gampang kusut" adalah anti kusut, BUKAN masalah.
  const baris8 = ekstrakKataKunci({
    teks: 'Adem, nggak gampang kusut seharian.',
    merek: 'Riliza',
  });
  assert.ok(!ids(baris8).includes('masalah_kusut'));
  // Baris 2: merek adalah kata kunci utama slot reveal.
  const baris2 = ekstrakKataKunci({
    teks: 'Akhirnya nemu solusi dari Riliza.',
    merek: 'Riliza',
    segmen: 'PRODUCT REVEAL + CURIOSITY',
  });
  assert.equal(pilihKataKunciUtama(baris2)?.id, 'kemasan_utuh_bermerek');
});

test('jangkar detik: word timing dan interpolasi proporsional', () => {
  const teks = 'Bahannya adem, jahitannya rapi';
  const kata = teks.split(' ');
  const kataTiming = kata.map((k, i) => ({
    kata: k,
    mulai: 10 + i,
    selesai: 11 + i,
  }));
  const hasil = ekstrakKataKunci({ teks, kataTiming });
  const bahan = hasil.find((k) => k.id === 'detail_bahan');
  const jahitan = hasil.find((k) => k.id === 'detail_jahitan');
  assert.equal(bahan?.detikJangkar, 10);
  assert.equal(jahitan?.detikJangkar, 12);

  // Tanpa word timing: interpolasi proporsional dalam rentang slot.
  const proporsional = ekstrakKataKunci({
    teks,
    rentangSlot: { mulai: 20, selesai: 24 },
  });
  const jahitan2 = proporsional.find((k) => k.id === 'detail_jahitan');
  assert.ok(jahitan2?.detikJangkar !== null);
  assert.ok((jahitan2?.detikJangkar ?? 0) > 21);
  assert.ok((jahitan2?.detikJangkar ?? 99) < 24);

  // Tanpa timing sama sekali: jangkar null, fraksi tetap ada.
  const tanpa = ekstrakKataKunci({ teks });
  assert.equal(tanpa[0].detikJangkar, null);
  assert.ok(tanpa[0].fraksiPosisi >= 0);
});

test('multi kata kunci keras dipecah berurutan; terlalu pendek digabung', () => {
  const teks = 'Bahannya adem, jahitannya juga rapi, kantongnya dalam';
  const kataKunci = ekstrakKataKunci({
    teks,
    rentangSlot: { mulai: 0, selesai: 6 },
  });
  const sub = pecahSubSlotKataKunci({
    kataKunci,
    rentangSlot: { mulai: 0, selesai: 6 },
  });
  assert.deepEqual(
    sub.map((s) => s.kataKunciUtama?.id),
    ['detail_bahan', 'detail_jahitan', 'kantong_ditunjukkan']
  );
  assert.equal(sub[0].mulai, 0);
  assert.equal(sub[sub.length - 1].selesai, 6);
  for (let i = 1; i < sub.length; i++) {
    assert.equal(sub[i].mulai, sub[i - 1].selesai);
  }
  // Lunak "adem" menempel sebagai pendukung sub-slot terdekat.
  assert.ok(
    sub.some((s) => ids(s.kataKunciPendukung).includes('adem_sejuk'))
  );

  // Slot sangat pendek: digabung, yang menang keras terakhir.
  const pendek = pecahSubSlotKataKunci({
    kataKunci: ekstrakKataKunci({
      teks: 'Bahannya bagus, jahitannya rapi',
      rentangSlot: { mulai: 0, selesai: 0.8 },
    }),
    rentangSlot: { mulai: 0, selesai: 0.8 },
    durasiMinimum: 0.6,
  });
  assert.equal(pendek.length, 1);
  assert.equal(pendek[0].kataKunciUtama?.id, 'detail_jahitan');
  assert.deepEqual(ids(pendek[0].kataKunci), [
    'detail_bahan',
    'detail_jahitan',
  ]);

  // Merek tidak pernah kalah saat penggabungan.
  const denganMerek = pecahSubSlotKataKunci({
    kataKunci: ekstrakKataKunci({
      teks: 'Solusi dari Riliza, bahannya bagus',
      merek: 'Riliza',
      rentangSlot: { mulai: 0, selesai: 0.8 },
    }),
    rentangSlot: { mulai: 0, selesai: 0.8 },
    durasiMinimum: 0.6,
  });
  assert.equal(denganMerek.length, 1);
  assert.equal(denganMerek[0].kataKunciUtama?.id, 'kemasan_utuh_bermerek');

  // Tanpa kata kunci keras: satu sub-slot utuh.
  const lunakSaja = pecahSubSlotKataKunci({
    kataKunci: ekstrakKataKunci({ teks: 'Adem dan nyaman banget' }),
    rentangSlot: [2, 5],
  });
  assert.equal(lunakSaja.length, 1);
  assert.equal(lunakSaja[0].mulai, 2);
  assert.equal(lunakSaja[0].selesai, 5);
  assert.deepEqual(pecahSubSlotKataKunci({ kataKunci: [], rentangSlot: [5, 5] }), []);
});

test('urutan kekuatan: merek > keras terakhir > keras pertama > lunak', () => {
  const hasil = ekstrakKataKunci({
    teks: 'Adem banget, bahannya bagus, jahitannya rapi, dari Riliza',
    merek: 'Riliza',
  });
  assert.equal(pilihKataKunciUtama(hasil)?.id, 'kemasan_utuh_bermerek');
  const tanpaMerek = hasil.filter((k) => !isKataKunciMerek(k));
  assert.equal(pilihKataKunciUtama(tanpaMerek)?.id, 'detail_jahitan');
  const urut = urutKekuatanKataKunci(tanpaMerek);
  assert.deepEqual(ids(urut), ['detail_jahitan', 'detail_bahan', 'adem_sejuk']);
  assert.equal(pilihKataKunciUtama([]), null);
});

test('sinonim ucapan: sleting, ngatung, dan negasi masalah', () => {
  assert.deepEqual(
    ids(ekstrakKataKunci({ teks: 'Sletingnya lancar, nggak macet' })),
    ['resleting_ditunjukkan']
  );
  assert.deepEqual(
    ids(ekstrakKataKunci({ teks: 'Celana lama panjangnya ngatung' })),
    ['masalah_ngatung']
  );
  assert.deepEqual(
    ids(ekstrakKataKunci({ teks: 'Panjangnya pas, nggak ngatung' })),
    ['panjang_semata_kaki']
  );
  assert.deepEqual(
    ids(ekstrakKataKunci({ teks: 'Dijamin nggak nerawang' })),
    ['tidak_nerawang']
  );
  assert.deepEqual(
    ids(ekstrakKataKunci({ teks: 'Bahannya nerawang, malu' })),
    ['detail_bahan', 'masalah_nerawang']
  );
  // "ramah kantong" adalah harga murah, bukan kantong celana.
  assert.deepEqual(
    ids(ekstrakKataKunci({ teks: 'Harganya ramah kantong' })),
    ['harga_murah']
  );
  // Warna dinamis + label bukti warna.
  const warna = ekstrakKataKunci({ teks: 'Yang ini warna navy' });
  assert.equal(warna[0].id, 'warna_disebut');
  assert.equal(warna[0].warna, 'navy');
  assert.ok(warna[0].labelBukti.includes('warna_navy'));
  const duaWarna = ekstrakKataKunci({ teks: 'Ada warna hitam dan krem' });
  assert.deepEqual(
    duaWarna.map((k) => k.warna),
    ['hitam', 'krem']
  );
});

test('panduan visual memperkuat VO dan menambah kata kunci panduan', () => {
  const hasil = ekstrakKataKunci({
    teks: 'Jahitannya rapi banget',
    panduanVisual: 'Close-up jahitan, lalu tangan masuk kantong',
  });
  const jahitan = hasil.find((k) => k.id === 'detail_jahitan');
  assert.equal(jahitan?.sumber, 'vo');
  assert.equal(jahitan?.diperkuatPanduan, true);
  const kantong = hasil.find((k) => k.id === 'kantong_ditunjukkan');
  assert.equal(kantong?.sumber, 'panduan');
  assert.equal(kantong?.detikJangkar, null);
  // VO menang atas khusus panduan untuk kata kunci utama.
  assert.equal(pilihKataKunciUtama(hasil)?.id, 'detail_jahitan');
});

test('kategori lain dan normalisasi kategori/segmen', () => {
  assert.equal(normalisasiKategoriKataKunci('handphone'), 'elektronik');
  assert.equal(normalisasiKategoriKataKunci('serum wajah'), 'skincare');
  assert.equal(normalisasiKategoriKataKunci('sepatu sneakers'), 'sepatu_tas');
  assert.equal(normalisasiKategoriKataKunci('blender dapur'), 'dapur');
  assert.equal(normalisasiKategoriKataKunci('hijab'), 'pakaian_umum');
  assert.equal(normalisasiKategoriKataKunci('celana formal'), 'celana');
  assert.equal(
    normalisasiSegmenKataKunci('PRODUCT REVEAL + CURIOSITY'),
    'reveal'
  );
  assert.equal(normalisasiSegmenKataKunci('HOOK + PROBLEM + AGITATE'), 'masalah');
  assert.equal(normalisasiSegmenKataKunci('DESIRE + CTA'), 'cta');
  assert.equal(normalisasiSegmenKataKunci(null), null);

  const hp = ekstrakKataKunci({
    teks: 'Akhirnya nemu solusi dari Samsung, layarnya mulus',
    kategori: 'handphone',
    merek: 'Samsung',
  });
  assert.equal(pilihKataKunciUtama(hp)?.id, 'kemasan_box_bermerek');
  assert.ok(ids(hp).includes('layar_display'));
  assert.match(pilihKataKunciUtama(hp)?.visualWajib ?? '', /Box/);
});

test('label bukti heuristik Inggris + Indonesia, konservatif', () => {
  const label = (input: Parameters<typeof labelBuktiDariMetadata>[0]) =>
    labelBuktiDariMetadata(input).map((l) => l.label);

  assert.ok(label('close-up stitching seam').includes('detail_jahitan'));
  assert.ok(label('elastic waistband pulled by hand').includes('karet_pinggang'));
  assert.ok(
    label('model full body long legs wearing pants').includes(
      'model_kaki_jenjang'
    )
  );
  assert.ok(
    label({
      teks: 'folded navy pants in clear plastic packaging, brand logo readable',
      visible_text_ocr: ['RILIZA'],
      merek: 'Riliza',
    }).includes('kemasan_utuh_bermerek')
  );
  assert.ok(
    label('celana terlipat dalam plastik bening bertuliskan merek, hangtag terlihat').includes(
      'kemasan_utuh_bermerek'
    )
  );
  assert.ok(
    label({
      visible_objects: ['plastic packaging'],
      keadaanProduk: 'terbungkus',
      merekTerbaca: ['RILIZA'],
      merek: 'Riliza',
    }).includes('kemasan_utuh_bermerek')
  );
  assert.ok(label('hand touching fabric close-up').includes('detail_bahan'));
  assert.ok(label('tangan masuk kantong celana').includes('kantong_ditunjukkan'));
  assert.ok(
    label('hand pointing to bottom left cart').includes('gestur_keranjang')
  );
  assert.ok(label('wrinkled pants shown').includes('masalah_kusut'));
  const antiKusut = label('wrinkle-free pants, tidak kusut');
  assert.ok(antiKusut.includes('anti_kusut'));
  assert.ok(!antiKusut.includes('masalah_kusut'));
  assert.ok(
    label({ teks: 'folded pants', warna_dominan_produk: 'navy' }).includes(
      'warna_navy'
    )
  );

  // Konservatif: kata ambigu tunggal tidak jadi label bukti.
  assert.deepEqual(label('close-up detail model product'), []);
  assert.deepEqual(label('fabric'), []);
  assert.deepEqual(label('pocket'), []);
  assert.deepEqual(label(null), []);
  // Kemasan tanpa identitas merek hanya pendukung, bukan bermerek.
  const kemasanPolos = label('product in plastic packaging');
  assert.ok(kemasanPolos.includes('kemasan_ditunjukkan'));
  assert.ok(!kemasanPolos.includes('kemasan_utuh_bermerek'));
});

test('skor/status bukti: terbukti, pendukung, belum ada, kunci segmen', () => {
  const jahitan = ekstrakKataKunci({ teks: 'Jahitannya rapi' })[0];
  const terbukti = nilaiKandidatBuktiKataKunci({
    kataKunci: jahitan,
    labelBuktiAdegan: labelBuktiDariMetadata('close-up stitching seam'),
    segmen: 'FEATURE DEMONSTRATION',
  });
  assert.equal(terbukti.status, 'terbukti');
  assert.ok(terbukti.skor > 0.8);
  assert.equal(terbukti.terlarangSegmen, false);

  // Detail konstruksi lain hanya pendukung + saran shot jujur.
  const pendukung = nilaiKandidatBuktiKataKunci({
    kataKunci: jahitan,
    labelBuktiAdegan: ['ban_pinggang'],
    segmen: 'FEATURE DEMONSTRATION',
  });
  assert.equal(pendukung.status, 'pendukung');
  assert.ok(pendukung.skor > 0 && pendukung.skor < 0.6);
  assert.match(pendukung.saranShot, /jahitan/);

  const belum = nilaiKandidatBuktiKataKunci({
    kataKunci: jahitan,
    labelBuktiAdegan: ['model_kaki_jenjang'],
    segmen: 'FEATURE DEMONSTRATION',
  });
  assert.equal(belum.status, 'belum_ada');
  assert.equal(belum.skor, 0);
  assert.match(belum.alasan, /belum ada visualnya/);

  // Kata kunci masalah dikunci segmen masalah.
  const kusut = ekstrakKataKunci({
    teks: 'Celana lama gampang kusut',
    segmen: 'HOOK + PROBLEM',
  }).find((k) => k.id === 'masalah_kusut');
  assert.ok(kusut);
  const kusutDiBenefit = nilaiKandidatBuktiKataKunci({
    kataKunci: kusut,
    labelBuktiAdegan: ['masalah_kusut'],
    segmen: 'BENEFIT + SUMMARY',
  });
  assert.equal(kusutDiBenefit.terlarangSegmen, true);
  assert.equal(kusutDiBenefit.skor, 0);
  const kusutDiMasalah = nilaiKandidatBuktiKataKunci({
    kataKunci: kusut,
    labelBuktiAdegan: ['masalah_kusut'],
    segmen: 'HOOK + PROBLEM + AGITATE',
  });
  assert.equal(kusutDiMasalah.status, 'terbukti');

  // Merek dikunci reveal.
  const merek = pilihKataKunciUtama(
    ekstrakKataKunci({ teks: 'Solusi dari Riliza', merek: 'Riliza' })
  );
  assert.ok(merek);
  const merekDiCta = nilaiKandidatBuktiKataKunci({
    kataKunci: merek,
    labelBuktiAdegan: ['kemasan_utuh_bermerek'],
    segmen: 'CTA',
  });
  assert.equal(merekDiCta.terlarangSegmen, true);
  const merekDiReveal = nilaiKandidatBuktiKataKunci({
    kataKunci: merek,
    labelBuktiAdegan: ['kemasan_utuh_bermerek'],
    segmen: 'PRODUCT REVEAL + CURIOSITY',
  });
  assert.equal(merekDiReveal.status, 'terbukti');
  assert.equal(merekDiReveal.skor, 1);
  // Kemasan polos untuk merek hanya pendukung.
  const merekPendukung = nilaiKandidatBuktiKataKunci({
    kataKunci: merek,
    labelBuktiAdegan: ['kemasan_ditunjukkan'],
    segmen: 'PRODUCT REVEAL + CURIOSITY',
  });
  assert.equal(merekPendukung.status, 'pendukung');

  // Kontradiksi warna keras.
  const navy = ekstrakKataKunci({ teks: 'Yang ini warna navy' })[0];
  const kontradiksi = nilaiKandidatBuktiKataKunci({
    kataKunci: navy,
    labelBuktiAdegan: ['warna_hitam'],
  });
  assert.equal(kontradiksi.status, 'belum_ada');
  assert.match(kontradiksi.alasan, /bertentangan/);
  assert.equal(
    nilaiKandidatBuktiKataKunci({
      kataKunci: navy,
      labelBuktiAdegan: ['warna_navy'],
    }).status,
    'terbukti'
  );

  // Bentuk id string + entri kamus juga diterima.
  assert.equal(
    nilaiKandidatBuktiKataKunci({
      kataKunci: 'detail_jahitan',
      labelBuktiAdegan: ['detail_jahitan'],
    }).status,
    'terbukti'
  );
  const entri = cariEntriKataKunci('model_kaki_jenjang', 'celana');
  assert.ok(entri);
  assert.equal(
    nilaiKandidatBuktiKataKunci({
      kataKunci: entri,
      labelBuktiAdegan: ['model_memakai_celana'],
    }).status,
    'pendukung'
  );
});
