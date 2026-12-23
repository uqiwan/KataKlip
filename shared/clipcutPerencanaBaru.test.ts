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
  // G20: rangkaian reveal+curiosity satu slot unboxing panjang;
  // momen merek/solusi terbukti kemasan berisi, info size di
  // kalimat berikutnya tetap diflag jujur (label ukuran tidak
  // terbaca di footage ini).
  assert.ok(
    slot.kataKunci
      .filter((k) => k.id.includes('kemasan') || k.id.includes('solusi'))
      .every((k) => k.status === 'terbukti'),
    JSON.stringify(slot.kataKunci)
  );
  assert.ok(Math.abs(slot.mulai - 6.14) < 0.01);
  assert.ok(Math.abs(slot.selesai - 15.3) < 0.01);
  // Jendela berkesinambungan dari kemasan pertama tampil melewati
  // membuka sampai produk terlipat tampak.
  assert.ok((slot.jendelaMulai ?? 99) <= 0.7);
  assert.ok((slot.jendelaSelesai ?? 0) > 8);
});

test('dataset 01 pasangan: reveal lanjutan urutan unboxing, bukan demo', () => {
  const hasil = pasangan();
  // G20: kalimat size + "Penasaran nggak kenapa ini beda?" adalah
  // rangkaian reveal+curiosity yang sama dengan kalimat merek:
  // satu adegan unboxing berkesinambungan kemasan -> membuka ->
  // terlipat, bukan potongan membuka/terlipat terpisah dan bukan
  // presentasi demo.
  assert.equal(slotKlausa(hasil, 'penasaran').length, 0);
  assert.equal(slotKlausa(hasil, 'jumbo-size').length, 0);
  const reveal = hasil.slot.filter((s) => s.peran.startsWith('reveal'));
  assert.equal(reveal.length, 1);
  assert.equal(reveal[0].sumber, 'detail');
});

test('dataset 01 pasangan: jahitan dan pengait terbukti satu visual kalimat', () => {
  // G20 tempo kalimat: close-up furing/pengait dalam membuktikan
  // jahitan + pengait sekaligus, jadi satu potongan sepanjang
  // kalimatnya, bukan ganti scene 1,3 dtk di tengah kalimat.
  const slot = slotKlausa(pasangan(), 'jahitan-pengait');
  assert.equal(slot.length, 1);
  assert.equal(slot[0].adeganId, 'detail-furing-pengait-dalam');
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
  // G20: potongan hook kedua dilayani jendela berkesinambungan
  // lipat/goyang -> bentang lagi satu take, bukan fragmen cutaway
  // ketiga dan bukan slow-mo terlihat/putar-mundur.
  assert.equal(hook.length, 2);
  assert.deepEqual(
    hook.map((s) => s.adeganId),
    ['demo-bentang-lebar', 'demo-lipat-goyang']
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
    ['detail-furing-pengait-dalam']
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
  // Jahitan+pengait satu visual furing/pengait sepanjang kalimat.
  assert.deepEqual(
    slotKlausa(hasil, 'jahitan-pengait').map((s) => s.adeganId),
    ['detail-baru-furing-pengait']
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

test('tempo kalimat footage baru: satu kalimat satu potongan, reveal satu unboxing panjang', () => {
  const hasil = pasanganBaru();
  // G20: 9 potongan — hook 2 cepat, reveal+curiosity 1 unboxing
  // berkesinambungan, tiap kalimat isi 1 potongan mengikuti
  // kalimat/jeda napasnya. Tidak ada fragmen 1-1,5 dtk non-Hook.
  assert.equal(hasil.slot.length, 9);
  assert.equal(slotKlausa(hasil, 'penasaran').length, 0);
  assert.equal(slotKlausa(hasil, 'jumbo-size').length, 0);
  const perKlausa = Object.fromEntries(
    [...new Set(hasil.slot.map((s) => s.klausaId))].map((id) => [
      id,
      slotKlausa(hasil, id).length,
    ])
  );
  assert.deepEqual(perKlausa, {
    hook: 2,
    riliza: 1,
    bahan: 1,
    jongkok: 1,
    'jahitan-pengait': 1,
    profesional: 1,
    'kaki-jenjang': 1,
    cta: 1,
  });
  for (const s of hasil.slot.filter((x) => x.peran !== 'hook')) {
    assert.ok(
      s.selesai - s.mulai > 1.5,
      `fragmen non-Hook ${s.klausaId} ${s.selesai - s.mulai}`
    );
  }

  // Hook tetap dua potongan cepat penghenti scroll dari demo.
  const hook = slotKlausa(hasil, 'hook');
  assert.equal(hook.length, 2);
  assert.ok(hook.every((s) => s.sumber === 'demo'));
  assert.ok(hook.every((s) => s.selesai - s.mulai <= 2.75));

  // Reveal satu adegan berkesinambungan: kemasan berisi 0,4 ->
  // membuka -> terlipat/hangtag, jendela sumber satu rentang maju
  // 0,4-9,56 selama kalimat merek+size+penasaran (6,14-15,30).
  const reveal = slotKlausa(hasil, 'riliza');
  assert.equal(reveal.length, 1);
  assert.equal(reveal[0].adeganId, 'detail-baru-kemasan-utuh');
  assert.ok(Math.abs(reveal[0].mulai - 6.14) < 0.01);
  assert.ok(Math.abs(reveal[0].selesai - 15.3) < 0.01);
  assert.ok(Math.abs((reveal[0].jendelaMulai ?? 0) - 0.4) < 0.05);
  assert.ok((reveal[0].jendelaSelesai ?? 0) > 9);

  // Jahitan+pengait satu kalimat satu visual furing/pengait yang
  // membuktikan keduanya sepanjang kalimatnya.
  const jahitan = slotKlausa(hasil, 'jahitan-pengait');
  assert.equal(jahitan.length, 1);
  assert.equal(jahitan[0].adeganId, 'detail-baru-furing-pengait');
  assert.ok(
    jahitan[0].kataKunci
      .filter((k) => k.kekuatan === 'keras')
      .every((k) => k.status === 'terbukti')
  );

  // Momen kunci tetap terbukti sesudah tempo kalimat.
  assert.ok(
    slotKlausa(hasil, 'riliza')[0].kataKunci
      .filter((k) => k.id.includes('kemasan') || k.id.includes('solusi'))
      .every((k) => k.status === 'terbukti')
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
        segmen: 'FEATURE DEMONSTRATION',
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
  // Kalimat jahitan segmen feature sesudah reveal tidak ditelan
  // rangkaian unboxing: ia punya momen bukti sendiri mengikuti
  // kalimatnya walau pendek satu napas.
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
