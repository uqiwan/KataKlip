/**
 * Gelombang 17 Bagian B: ubah variasi benar-benar berbeda tapi
 * tetap pakem. Akar keluhan arufi (varian 1 dan 2 hampir sama):
 * benih/tanda reroll tidak pernah masuk perencana baru yang
 * deterministik, jadi rencana yang sama dihasilkan lagi.
 *
 * Ukuran di dataset emas proyek 01 footage baru (demo hitam
 * dipakai + detail navy): adegan berbeda = id adegan beda dari
 * variasi sebelumnya per slot; jendela berbeda = adegan beda atau
 * awal jendela geser >= 0,4 dtk. Ini bukti fixture inventaris
 * manusia, bukan bukti generate nyata arufi.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  rencanakanBaru,
  tandaVariasiDariSlotRencana,
  type HasilPerencanaBaru,
  type TandaVariasiSebelumnya,
} from './clipcutPerencanaBaru';
import {
  INVENTARIS_DEMO_BARU,
  INVENTARIS_DETAIL_BARU,
  KLAUSA_PROYEK01,
} from './clipcutPerencanaBaru.dataset01';

const pasangan = {
  klausa: KLAUSA_PROYEK01,
  inventaris: [...INVENTARIS_DEMO_BARU, ...INVENTARIS_DETAIL_BARU],
  kategori: 'celana',
  merek: 'Riliza',
};

function tanda(hasil: HasilPerencanaBaru): TandaVariasiSebelumnya[] {
  return hasil.slot.map((s) => ({
    klausaId: s.klausaId,
    peran: s.peran,
    mulaiTimeline: s.mulai,
    adeganId: s.adeganId,
    footageId: s.footageId,
    jendelaMulai: s.jendelaMulai,
    jendelaSelesai: s.jendelaSelesai,
  }));
}

const varian1 = () => rencanakanBaru(pasangan);
const varian2 = (v1: HasilPerencanaBaru, benih = 'reroll-uji-2') =>
  rencanakanBaru({
    ...pasangan,
    variasi: { benih, indeks: 2, sebelumnya: tanda(v1) },
  });

function statusKeras(hasil: HasilPerencanaBaru, klausaId: string) {
  return hasil.slot
    .filter((s) => s.klausaId === klausaId)
    .flatMap((s) => s.kataKunci)
    .filter((k) => k.kekuatan === 'keras');
}

test('G17 reproduksi akar: tanpa variasi rencana deterministik identik', () => {
  const a = varian1();
  const b = varian1();
  assert.deepEqual(
    a.slot.map((s) => [s.adeganId, s.jendelaMulai]),
    b.slot.map((s) => [s.adeganId, s.jendelaMulai])
  );
  assert.equal(a.variasi.aktif, false);
});

test('G17+G21+G22 varian 2 dataset 01: 44,4% adegan / 77,8% jendela berbeda tanpa bocor celah tak terindeks', () => {
  const v1 = varian1();
  const v2 = varian2(v1);
  assert.equal(v2.variasi.aktif, true);
  assert.equal(v2.variasi.indeks, 2);
  // G20 tempo kalimat: 9 potongan (reveal satu unboxing panjang,
  // satu kalimat satu potongan), variasi tetap berbeda dalam
  // pakem yang sama.
  assert.equal(v2.variasi.slotDibandingkan, 9);
  // G21: alternatif variasi tidak boleh melanggar peran sumber
  // pakem 8 (slot model tidak pindah ke detail demi beda).
  // Proteksi celah tak terindeks: rentangBerkesinambungan tidak
  // lagi meluber 0,59 dtk ke celah [67..70] sebelum
  // demo-baru-dipakai-utuh [70..74] (durasi bersih 4,0 dtk <
  // slot kaki-jenjang 4,59 dtk walau slowmo 1,12x), sehingga
  // slot 7 jujur mempertahankan demo-baru-samping-belakang
  // alih-alih mencuri frame tak terindeks.
  assert.equal(v2.variasi.persenAdeganBerbeda, 44.4);
  assert.equal(v2.variasi.persenJendelaBerbeda, 77.8);
  // Slot tanpa alternatif bersih adalah reveal kemasan berisi
  // (2) dan kaki-jenjang (7): diflag jujur, tidak meluber ke
  // celah tak terindeks atau mengganti bukti keras.
  assert.deepEqual(v2.variasi.slotTanpaAlternatif, [2, 7]);
  // Hook benar-benar berganti adegan presentasi demo.
  assert.deepEqual(
    v2.slot.slice(0, 2).map((s) => s.adeganId),
    ['demo-baru-hanger', 'demo-baru-presentasi-hanger']
  );
  // Bahan berganti kucek cadangan; jahitan+pengait tetap visual
  // furing/pengait yang sama dengan jendela digeser (satu-satunya
  // pembukti keduanya sekaligus); kaki jenjang tetap demo
  // samping-belakang bersih tanpa bocor ke celah [67..70].
  assert.equal(v2.slot[3].adeganId, 'detail-baru-kucek-besar');
  assert.equal(v2.slot[5].adeganId, 'detail-baru-furing-pengait');
  assert.ok(
    Math.abs((v2.slot[5].jendelaMulai ?? 0) - (v1.slot[5].jendelaMulai ?? 0)) >= 0.4
  );
  assert.equal(v2.slot[7].adeganId, 'demo-baru-samping-belakang');
  assert.equal(v2.slot[7].sumber, 'demo');
});

test('G17 varian 2 tetap pakem: momen kunci terbukti, tempo sama, nol pelanggaran', () => {
  const v1 = varian1();
  const v2 = varian2(v1);
  // Jumlah bukti keras tidak turun sedikit pun.
  assert.deepEqual(v2.ringkasan, { ...v1.ringkasan, flagTotal: v2.ringkasan.flagTotal });
  assert.equal(v2.ringkasan.kerasTerbukti, v1.ringkasan.kerasTerbukti);
  assert.equal(v2.ringkasan.kerasPendukung, v1.ringkasan.kerasPendukung);
  assert.equal(v2.ringkasan.kerasBelumAda, v1.ringkasan.kerasBelumAda);
  // Reveal kemasan merek saat merek terucap tetap adegan yang sama.
  const merek = v2.slot.find((s) => s.peran === 'reveal_merek')!;
  assert.equal(merek.adeganId, 'detail-baru-kemasan-utuh');
  assert.ok(
    merek.kataKunci
      .filter((k) => k.id.includes('kemasan') || k.id.includes('solusi'))
      .every((k) => k.status === 'terbukti')
  );
  // G20: kemasan berisi tampil dari awal slot reveal panjang dan
  // unboxingnya berjalan berkesinambungan sampai produk tampak,
  // termasuk saat nama merek diucapkan di dalam slot itu.
  assert.ok(Math.abs((merek.jendelaMulai ?? 0) - 0.4) < 0.001);
  assert.ok((merek.jendelaSelesai ?? 0) > 9);
  assert.ok(
    (merek.puncakDiTimeline ?? 0) >= merek.mulai &&
      (merek.puncakDiTimeline ?? 99) <= merek.selesai
  );
  // Bahan kucek, jongkok, jahitan+pengait, kaki jenjang, CTA warna.
  for (const klausa of ['bahan', 'jongkok', 'jahitan-pengait', 'kaki-jenjang']) {
    assert.ok(
      statusKeras(v2, klausa).every((k) => k.status === 'terbukti'),
      `${klausa}: ${JSON.stringify(statusKeras(v2, klausa))}`
    );
  }
  assert.equal(
    statusKeras(v2, 'cta').find((k) => k.id === 'pilihan_warna')?.status,
    'terbukti'
  );
  // Gestur keranjang tetap flag jujur (tidak ada di footage).
  assert.ok(v2.slot[8].flag.some((f) => f.includes('Keranjang')));
  // Tempo jeda napas tidak berubah: batas slot persis sama,
  // hook tetap dua potongan cepat.
  assert.deepEqual(
    v2.slot.map((s) => [s.mulai, s.selesai]),
    v1.slot.map((s) => [s.mulai, s.selesai])
  );
  // Nol kosong/ekor/ulang dalam satu video.
  assert.deepEqual(v2.pelanggaran, []);
  const ids = v2.slot.map((s) => s.adeganId);
  for (let i = 0; i < v2.slot.length; i++) {
    for (let j = i + 1; j < v2.slot.length; j++) {
      const a = v2.slot[i];
      const b = v2.slot[j];
      if (!a.footageId || a.footageId !== b.footageId) continue;
      const tumpang =
        Math.min(a.jendelaSelesai ?? 0, b.jendelaSelesai ?? 0) -
        Math.max(a.jendelaMulai ?? 0, b.jendelaMulai ?? 0);
      assert.ok(tumpang <= 0.12, `${a.adeganId} x ${b.adeganId}`);
    }
  }
  assert.ok(!ids.some((id) => /kosong|ekor/.test(String(id))));
});

test('G17 alternatif tidak ada diflag jujur, tidak dipaksa melanggar', () => {
  const v2 = varian2(varian1());
  const merek = v2.slot[2];
  assert.equal(merek.variasi.berbedaAdegan, false);
  assert.equal(merek.variasi.alternatifTersedia, false);
  assert.ok(merek.flag.some((f) => f.startsWith('Variasi:')));
  // Adegan sama dipertahankan, bukan diganti hangtag/model dipakai.
  assert.equal(merek.adeganId, 'detail-baru-kemasan-utuh');
});

test('G17 varian 3 menghindari varian 1+2 sejauh pembukti tersedia', () => {
  const v1 = varian1();
  const v2 = varian2(v1);
  const v3 = rencanakanBaru({
    ...pasangan,
    variasi: {
      benih: 'reroll-uji-3',
      indeks: 3,
      sebelumnya: [...tanda(v1), ...tanda(v2)],
    },
  });
  // G20: 9 potongan tempo kalimat; dengan proteksi celah tak
  // terindeks [67..70], perbedaan terhadap varian 1+2 sekaligus
  // adalah 33,3% adegan (3/9) / 66,7% jendela (6/9), bukti keras
  // tidak turun.
  assert.equal(v3.variasi.persenAdeganBerbeda, 33.3);
  assert.equal(v3.variasi.persenJendelaBerbeda, 66.7);
  assert.equal(v3.ringkasan.kerasTerbukti, v1.ringkasan.kerasTerbukti);
  assert.deepEqual(v3.pelanggaran, []);
  // Hook varian 3 adalah urutan terbalik varian 1 (susunan beda),
  // jahitan+pengait jendela ketiga dari furing/pengait yang sama,
  // pendukung profesional presentasi hanger demo (peran tetap).
  assert.deepEqual(
    v3.slot.slice(0, 2).map((s) => s.adeganId),
    ['demo-baru-bentang-lagi', 'demo-baru-bentang-pinggang']
  );
  assert.equal(v3.slot[5].adeganId, 'detail-baru-furing-pengait');
  assert.equal(v3.slot[6].adeganId, 'demo-baru-presentasi-hanger');
  assert.equal(v3.slot[6].sumber, 'demo');
  // Terhadap varian 2 saja jendelanya tetap mayoritas berbeda.
  const bedaJendelaVsV2 = v3.slot.filter(
    (s, i) =>
      s.adeganId !== v2.slot[i].adeganId ||
      Math.abs((s.jendelaMulai ?? 0) - (v2.slot[i].jendelaMulai ?? 0)) >= 0.4
  ).length;
  assert.ok(bedaJendelaVsV2 >= 6, `jendela beda vs v2: ${bedaJendelaVsV2}/9`);
});

test('G17 benih deterministik dan benih lain tetap pakem', () => {
  const v1 = varian1();
  const a = varian2(v1, 'benih-a');
  const aUlang = varian2(v1, 'benih-a');
  assert.deepEqual(
    a.slot.map((s) => [s.adeganId, s.jendelaMulai]),
    aUlang.slot.map((s) => [s.adeganId, s.jendelaMulai])
  );
  for (const benih of ['benih-b', 'benih-c', 'benih-d', 'benih-e']) {
    const v = varian2(v1, benih);
    assert.equal(v.ringkasan.kerasTerbukti, v1.ringkasan.kerasTerbukti, benih);
    assert.deepEqual(v.pelanggaran, [], benih);
    assert.ok((v.variasi.persenJendelaBerbeda ?? 0) >= 65, benih);
    assert.equal(v.slot[2].adeganId, 'detail-baru-kemasan-utuh', benih);
  }
});

test('G17 satu footage detail: variasi berbeda, bukti keras tidak turun', () => {
  const satu = { ...pasangan, inventaris: INVENTARIS_DETAIL_BARU };
  const v1 = rencanakanBaru(satu);
  const v2 = rencanakanBaru({
    ...satu,
    variasi: { benih: 'satu-2', indeks: 2, sebelumnya: tanda(v1) },
  });
  assert.equal(v2.variasi.persenAdeganBerbeda, 44.4);
  assert.equal(v2.variasi.persenJendelaBerbeda, 88.9);
  assert.equal(v2.ringkasan.kerasTerbukti, v1.ringkasan.kerasTerbukti);
  assert.deepEqual(v2.pelanggaran, []);
  assert.equal(
    v2.slot.find((s) => s.peran === 'reveal_merek')?.adeganId,
    'detail-baru-kemasan-utuh'
  );
});

test('G17 tanda variasi terbaca dari slot rencana server/lokal', () => {
  const tandaSlot = tandaVariasiDariSlotRencana({
    mulai: 6.14,
    video_id: 1,
    sumber_mulai: 0,
    sumber_durasi: 2,
    perencana_baru: {
      peran: 'reveal_merek',
      adegan_id: 'u11',
      footage_id: 'v1',
    },
  });
  assert.deepEqual(tandaSlot, {
    peran: 'reveal_merek',
    mulaiTimeline: 6.14,
    adeganId: 'u11',
    footageId: 'v1',
    jendelaMulai: 0,
    jendelaSelesai: 2,
  });
});
