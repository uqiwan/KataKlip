import assert from 'node:assert/strict';
import test from 'node:test';
import { rencanakanBaru } from './clipcutPerencanaBaru';
import {
  INVENTARIS_DEMO,
  INVENTARIS_DEMO_BARU,
  INVENTARIS_DETAIL,
  INVENTARIS_DETAIL_BARU,
  KLAUSA_PROYEK01,
} from './clipcutPerencanaBaru.dataset01';

const pasangan = () =>
  rencanakanBaru({
    klausa: KLAUSA_PROYEK01,
    inventaris: [...INVENTARIS_DEMO, ...INVENTARIS_DETAIL],
    kategori: 'celana',
    merek: 'Riliza',
  });

const satuFootage = () =>
  rencanakanBaru({
    klausa: KLAUSA_PROYEK01,
    inventaris: INVENTARIS_DETAIL,
    kategori: 'celana',
    merek: 'Riliza',
  });

function slotKlausa(hasil: ReturnType<typeof pasangan>, id: string) {
  return hasil.slot.filter((s) => s.klausaId === id);
}

test('dataset 01 pasangan: kemasan utuh RILIZA terbukti di slot merek', () => {
  const [slot] = slotKlausa(pasangan(), 'riliza');
  assert.equal(slot.adeganId, 'detail-kemasan-utuh');
  assert.equal(slot.peran, 'reveal_merek');
  assert.ok(
    slot.kataKunci.every((k) => k.status === 'terbukti'),
    JSON.stringify(slot.kataKunci)
  );
  // Kemasan tampil sepanjang slot, termasuk saat nama merek diucapkan.
  assert.ok((slot.jendelaMulai ?? 99) <= 0.7);
});

test('dataset 01 pasangan: reveal lanjutan urutan unboxing, bukan demo', () => {
  const hasil = pasangan();
  // "Penasaran nggak kenapa ini beda?" adalah kalimat tanya jembatan
  // satu tarikan isi rangkaian reveal yang sama, jadi ia bergabung
  // dengan kalimat jumbo-size; gabungannya menjadi urutan unboxing
  // dua potongan membuka -> produk terlipat utuh.
  assert.equal(slotKlausa(hasil, 'penasaran').length, 0);
  assert.deepEqual(
    slotKlausa(hasil, 'jumbo-size').map((s) => s.adeganId),
    ['detail-membuka', 'detail-terlipat-utuh']
  );
});

test('dataset 01 pasangan: jahitan dan pengait terbukti terpisah berurutan', () => {
  const slot = slotKlausa(pasangan(), 'jahitan-pengait');
  assert.equal(slot.length, 2);
  assert.equal(slot[0].adeganId, 'detail-jahitan-kantong');
  assert.equal(slot[1].adeganId, 'detail-pengait-resleting');
  assert.ok(
    slot.every((s) =>
      s.kataKunci
        .filter((k) => k.kekuatan === 'keras')
        .every((k) => k.status === 'terbukti')
    )
  );
});

test('dataset 01 pasangan: celah footage pendukung + flag, bukan klaim palsu', () => {
  const hasil = pasangan();
  const bahan = slotKlausa(hasil, 'bahan')[0];
  assert.equal(bahan.adeganId, 'detail-elus-kain');
  assert.ok(bahan.kataKunci.every((k) => k.status !== 'terbukti'));
  assert.ok(bahan.flag.length > 0);

  const jongkok = slotKlausa(hasil, 'jongkok')[0];
  assert.equal(jongkok.adeganId, 'demo-digerakkan');
  assert.equal(
    jongkok.kataKunci.find((k) => k.id === 'jongkok_dipakai')?.status,
    'pendukung'
  );
  assert.ok(jongkok.flag.some((f) => f.includes('Jongkok')));

  const kaki = slotKlausa(hasil, 'kaki-jenjang')[0];
  assert.equal(kaki.adeganId, 'demo-menjuntai');
  assert.equal(
    kaki.kataKunci.find((k) => k.id === 'model_kaki_jenjang')?.status,
    'pendukung'
  );
  assert.ok(kaki.flag.some((f) => f.includes('Kaki jenjang')));

  const cta = slotKlausa(hasil, 'cta')[0];
  assert.ok(cta.flag.some((f) => f.includes('Keranjang')));
  assert.ok(cta.flag.some((f) => f.includes('Pilihan warna')));
});

test('dataset 01 pasangan: hook demo menarik bergantian, tanpa kemasan', () => {
  const hook = slotKlausa(pasangan(), 'hook');
  // G19: adegan bentang kedua hanya 2 dtk bersih untuk slot
  // 2,59 dtk; hook dipecah ke cutaway menarik berikutnya,
  // bukan slow-mo terlihat/putar-mundur.
  assert.equal(hook.length, 3);
  assert.deepEqual(
    hook.slice(0, 2).map((s) => s.adeganId),
    ['demo-bentang-lebar', 'demo-bentang-lagi']
  );
  assert.ok(!hook.some((s) => String(s.adeganId).includes('kemasan')));
  assert.ok(
    hook.every(
      (s) =>
        (s.jendelaSelesai ?? 0) - (s.jendelaMulai ?? 0) >=
        (s.selesai - s.mulai) / 1.12 - 0.05
    )
  );
});

test('dataset 01: nol kosong/ekor/ulang di kedua mode', () => {
  for (const hasil of [pasangan(), satuFootage()]) {
    assert.deepEqual(hasil.pelanggaran, []);
    const ids = hasil.slot.map((s) => s.adeganId).filter(Boolean);
    assert.ok(!ids.some((id) => String(id).includes('kosong')));
    assert.ok(!ids.some((id) => String(id).includes('ekor')));
    assert.ok(hasil.slot.every((s) => s.adeganId !== null));
    // G19 anti-ulang = jendela final tidak tumpang tindih di
    // footage yang sama (unit unboxing panjang boleh berlanjut
    // dengan jendela/aksi berbeda).
    for (let i = 0; i < hasil.slot.length; i++) {
      for (let j = i + 1; j < hasil.slot.length; j++) {
        const a = hasil.slot[i];
        const b = hasil.slot[j];
        if (!a.footageId || a.footageId !== b.footageId) continue;
        const tumpang =
          Math.min(a.jendelaSelesai ?? 0, b.jendelaSelesai ?? 0) -
          Math.max(a.jendelaMulai ?? 0, b.jendelaMulai ?? 0);
        assert.ok(tumpang <= 0.12, `${a.adeganId} x ${b.adeganId}`);
      }
    }
  }
});

test('dataset 01 satu footage: merek+jahitan tetap terbukti, anti-ulang utuh', () => {
  const hasil = satuFootage();
  assert.equal(slotKlausa(hasil, 'riliza')[0].adeganId, 'detail-kemasan-utuh');
  const jahitan = slotKlausa(hasil, 'jahitan-pengait');
  assert.deepEqual(
    jahitan.map((s) => s.adeganId),
    ['detail-jahitan-kantong', 'detail-pengait-resleting']
  );
  const bahan = slotKlausa(hasil, 'bahan')[0];
  assert.ok(bahan.kataKunci.every((k) => k.status !== 'terbukti'));
  assert.ok(bahan.flag.length > 0);
});

test('perencana baru deterministik: masukan sama keluaran sama', () => {
  assert.deepEqual(pasangan(), pasangan());
  assert.deepEqual(satuFootage(), satuFootage());
});

test('adegan terlarang tidak pernah terpilih walau satu-satunya kandidat', () => {
  const hasil = rencanakanBaru({
    klausa: [
      {
        id: 'bahan',
        teks: 'Bahannya tebal.',
        mulai: 0,
        selesai: 2,
        segmen: 'FEATURE DEMONSTRATION',
      },
    ],
    inventaris: [
      {
        id: 'meja-kosong',
        footageId: 'detail',
        sumber: 'detail',
        mulai: 36,
        selesai: 39,
        puncak: 37.5,
        labelBukti: ['detail_bahan'],
        terlarang: ['kosong'],
      },
    ],
    kategori: 'celana',
  });
  assert.equal(hasil.slot[0].adeganId, null);
  assert.ok(hasil.slot[0].flag.length > 0);
  assert.ok(
    hasil.slot[0].kataKunci.every((k) => k.status === 'belum_ada')
  );
});

const pasanganBaru = () =>
  rencanakanBaru({
    klausa: KLAUSA_PROYEK01,
    inventaris: [...INVENTARIS_DEMO_BARU, ...INVENTARIS_DETAIL_BARU],
    kategori: 'celana',
    merek: 'Riliza',
  });

test('dataset 01 footage baru: empat momen kunci + jongkok terbukti', () => {
  const hasil = pasanganBaru();
  assert.equal(slotKlausa(hasil, 'riliza')[0].adeganId, 'detail-baru-kemasan-utuh');
  // Satu uji kucek membuktikan bahan+nama bahan+tebal+anti kusut
  // dalam satu slot, bukan empat sub-slot yang saling menghabiskan.
  const bahan = slotKlausa(hasil, 'bahan');
  assert.equal(bahan.length, 1);
  assert.ok(bahan[0].kataKunci.every((k) => k.status === 'terbukti'));
  assert.equal(slotKlausa(hasil, 'jongkok')[0].adeganId, 'demo-baru-jongkok');
  assert.deepEqual(
    slotKlausa(hasil, 'jahitan-pengait').map((s) => s.adeganId),
    ['detail-baru-jahitan-ujung', 'detail-baru-furing-pengait']
  );
  const kaki = slotKlausa(hasil, 'kaki-jenjang');
  assert.equal(kaki.length, 1);
  assert.equal(kaki[0].sumber, 'demo');
  assert.ok(kaki[0].kataKunci.every((k) => k.status === 'terbukti'));
  // Pilihan warna terbukti di CTA; gestur keranjang tetap flag jujur.
  const cta = slotKlausa(hasil, 'cta');
  assert.ok(cta.some((s) => s.adeganId === 'detail-baru-pilihan-warna'));
  assert.ok(cta.some((s) => s.flag.some((f) => f.includes('Keranjang'))));
});

test('dataset 01 footage baru: hook presentasi demo, nol pelanggaran', () => {
  const hasil = pasanganBaru();
  assert.ok(slotKlausa(hasil, 'hook').every((s) => s.sumber === 'demo'));
  assert.deepEqual(hasil.pelanggaran, []);
  const ids = hasil.slot.map((s) => s.adeganId).filter(Boolean);
  // Unit terlipat boleh tampil dua jendela berbeda berurutan
  // (lanjutan unboxing); yang dilarang jendela tumpang tindih.
  for (let i = 0; i < hasil.slot.length; i++) {
    for (let j = i + 1; j < hasil.slot.length; j++) {
      const a = hasil.slot[i];
      const b = hasil.slot[j];
      if (!a.footageId || a.footageId !== b.footageId) continue;
      const tumpang =
        Math.min(a.jendelaSelesai ?? 0, b.jendelaSelesai ?? 0) -
        Math.max(a.jendelaMulai ?? 0, b.jendelaMulai ?? 0);
      assert.ok(tumpang <= 0.12, `${a.adeganId} x ${b.adeganId}`);
    }
  }
  assert.ok(!ids.some((id) => String(id).includes('kosong')));
  assert.ok(!ids.some((id) => String(id).includes('ekor')));
});

test('tempo napas footage baru: potongan mengikuti kalimat/frasa VO, bukan minimum detik', () => {
  const hasil = pasanganBaru();
  // G19: membuka hanya 2 dtk bersih untuk slot reveal 2,8 dtk,
  // jadi reveal dipecah membuka -> terlipat (bukan slow-mo
  // terlihat/putar-mundur/plastik kosong).
  assert.equal(hasil.slot.length, 13);
  assert.equal(slotKlausa(hasil, 'penasaran').length, 0);
  const perKlausa = Object.fromEntries(
    [...new Set(hasil.slot.map((s) => s.klausaId))].map((id) => [
      id,
      slotKlausa(hasil, id).length,
    ])
  );
  assert.deepEqual(perKlausa, {
    hook: 2,
    riliza: 1,
    'jumbo-size': 3,
    bahan: 1,
    jongkok: 1,
    'jahitan-pengait': 2,
    profesional: 1,
    'kaki-jenjang': 1,
    cta: 1,
  });

  // Hook tetap dua potongan cepat penghenti scroll dari demo.
  const hook = slotKlausa(hasil, 'hook');
  assert.equal(hook.length, 2);
  assert.ok(hook.every((s) => s.sumber === 'demo'));
  assert.ok(hook.every((s) => s.selesai - s.mulai <= 2.75));

  // Reveal gabungan: batas di frasa sesudah koma kalimat jumbo-size
  // ("...ukuran jumbo, mulai dari size..."), urutan unboxing
  // membuka lalu terlipat, tuntutan keras hanya di potongan pertama.
  const reveal = slotKlausa(hasil, 'jumbo-size');
  assert.deepEqual(
    reveal.map((s) => s.adeganId),
    [
      'detail-baru-membuka',
      'detail-baru-terlipat-hangtag',
      'detail-baru-terlipat-hangtag',
    ]
  );
  assert.equal(reveal[1].mulai, reveal[0].selesai);
  assert.equal(reveal[2].mulai, reveal[1].selesai);
  assert.equal(reveal[2].selesai, 15.3);
  // Jendela sumber reveal maju berurutan: membuka 2-3,79 lalu
  // terlipat 4-5 lalu 6,06-9,94 (tidak mundur, tidak kosong).
  assert.ok((reveal[1].jendelaMulai ?? 0) >= (reveal[0].jendelaSelesai ?? 0));
  assert.ok((reveal[2].jendelaMulai ?? 0) >= (reveal[1].jendelaSelesai ?? 0));
  assert.ok(reveal[0].kataKunci.some((k) => k.kekuatan === 'keras'));

  // Jahitan -> pengait beralih saat frasa pengait mulai diucapkan
  // ("terutama di bagian pengait"), sebelum kata "pengait" sendiri;
  // durasi terukurnya mengikuti frasa itu, bukan penyeimbangan detik.
  const jahitan = slotKlausa(hasil, 'jahitan-pengait');
  assert.equal(jahitan.length, 2);
  assert.ok(Math.abs(jahitan[0].selesai - 24.7) < 0.2, String(jahitan[0].selesai));
  const jangkarPengait =
    jahitan[1].kataKunci.find((k) => k.id === 'pengait_pinggang')
      ?.detikJangkar ?? 0;
  assert.ok(jahitan[0].selesai < jangkarPengait);
  assert.deepEqual(
    jahitan.map((s) => s.adeganId),
    ['detail-baru-jahitan-ujung', 'detail-baru-furing-pengait']
  );
  assert.ok(
    jahitan.every((s) =>
      s.kataKunci
        .filter((k) => k.kekuatan === 'keras')
        .every((k) => k.status === 'terbukti')
    )
  );

  // Momen kunci tetap terbukti sesudah tempo napas.
  assert.equal(
    slotKlausa(hasil, 'riliza')[0].adeganId,
    'detail-baru-kemasan-utuh'
  );
  assert.ok(
    slotKlausa(hasil, 'riliza')[0].kataKunci.every(
      (k) => k.status === 'terbukti'
    )
  );
  const bahan = slotKlausa(hasil, 'bahan');
  assert.equal(bahan.length, 1);
  assert.ok(bahan[0].kataKunci.every((k) => k.status === 'terbukti'));
  assert.equal(slotKlausa(hasil, 'jongkok')[0].adeganId, 'demo-baru-jongkok');
  assert.ok(
    slotKlausa(hasil, 'kaki-jenjang')[0].kataKunci.every(
      (k) => k.status === 'terbukti'
    )
  );
  const cta = slotKlausa(hasil, 'cta');
  assert.equal(cta.length, 1);
  assert.equal(cta[0].adeganId, 'detail-baru-pilihan-warna');
  assert.equal(
    cta[0].kataKunci.find((k) => k.id === 'pilihan_warna')?.status,
    'terbukti'
  );
  assert.ok(cta[0].flag.some((f) => f.includes('Keranjang')));
  assert.deepEqual(hasil.pelanggaran, []);
});

test('tempo napas: kalimat pendek berisi info keras berpembukti tidak digabung', () => {
  const hasil = rencanakanBaru({
    klausa: [
      {
        id: 'reveal',
        teks: 'Ini celana formal khusus ukuran jumbo.',
        mulai: 0,
        selesai: 3,
        segmen: 'PRODUCT REVEAL + CURIOSITY',
      },
      {
        id: 'jahitan-pendek',
        teks: 'Jahitannya rapi.',
        mulai: 3.4,
        selesai: 4.6,
        segmen: 'PRODUCT REVEAL + CURIOSITY',
      },
    ],
    inventaris: [
      {
        id: 'membuka',
        footageId: 'detail',
        sumber: 'detail',
        mulai: 0,
        selesai: 4,
        puncak: 2,
        labelBukti: ['unboxing_dibuka'],
      },
      {
        id: 'jahitan',
        footageId: 'detail',
        sumber: 'detail',
        mulai: 4,
        selesai: 8,
        puncak: 6,
        labelBukti: ['detail_jahitan'],
      },
    ],
    kategori: 'celana',
  });
  // Walau pendek dan segmen sama, kalimat jahitan punya momen bukti
  // sendiri mengikuti kalimatnya.
  assert.equal(slotKlausa(hasil, 'jahitan-pendek').length, 1);
  assert.equal(slotKlausa(hasil, 'jahitan-pendek')[0].adeganId, 'jahitan');
});

test('tempo napas: adegan cukup panjang mengalahkan adegan pendek setara', () => {
  const hasil = rencanakanBaru({
    klausa: [
      {
        id: 'bahan',
        teks: 'Bahannya tebal.',
        mulai: 0,
        selesai: 4.9,
        segmen: 'FEATURE DEMONSTRATION',
      },
    ],
    inventaris: [
      {
        id: 'kucek-pendek',
        footageId: 'detail',
        sumber: 'detail',
        mulai: 0,
        selesai: 2,
        puncak: 1,
        labelBukti: ['detail_bahan', 'kain_tebal'],
        skorKualitas: 10,
      },
      {
        id: 'kucek-panjang',
        footageId: 'detail',
        sumber: 'detail',
        mulai: 10,
        selesai: 16,
        puncak: 13,
        labelBukti: ['detail_bahan', 'kain_tebal'],
        skorKualitas: 8,
      },
    ],
    kategori: 'celana',
  });
  assert.equal(hasil.slot[0].adeganId, 'kucek-panjang');
  assert.ok(
    hasil.slot[0].kataKunci.every((k) => k.status === 'terbukti')
  );
});
