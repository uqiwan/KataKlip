/**
 * Gelombang 20 — tempo kalimat (revisi arufi atas output G19):
 * di luar Hook durasi potongan menyesuaikan kalimat/jeda napas VO,
 * jangan 1-1,5 dtk sudah ganti scene. Hook pengecualian boleh cepat.
 * Product reveal + curiosity: satu adegan unboxing berkesinambungan
 * panjang — kemasan berisi -> kreator membuka -> produk tampak —
 * selama kalimat reveal+curiosity, bukan potongan pendek terpisah.
 * Angka detik di test ini hanya mengukur hasil; penentunya struktur
 * kalimat/frasa VO dan kesinambungan footage.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  rencanakanBaru,
  type AdeganInventaris,
  type KlausaBaru,
} from './clipcutPerencanaBaru';
import {
  INVENTARIS_DEMO_BARU,
  INVENTARIS_DETAIL_BARU,
  KLAUSA_PROYEK01,
} from './clipcutPerencanaBaru.dataset01';

const pasanganBaru = () =>
  rencanakanBaru({
    klausa: KLAUSA_PROYEK01,
    inventaris: [...INVENTARIS_DEMO_BARU, ...INVENTARIS_DETAIL_BARU],
    kategori: 'celana',
    merek: 'Riliza',
  });

test('G20 dataset 01: reveal+curiosity satu adegan unboxing berkesinambungan panjang', () => {
  const hasil = pasanganBaru();
  const reveal = hasil.slot.filter(
    (s) => s.peran === 'reveal_merek' || s.peran === 'reveal_lanjutan'
  );
  // Satu potongan dari kalimat merek sampai akhir curiosity
  // (6,14-15,30), bukan kemasan pendek lalu membuka/terlipat terpisah.
  assert.equal(reveal.length, 1, JSON.stringify(reveal, null, 1));
  const slot = reveal[0];
  assert.ok(Math.abs(slot.mulai - 6.14) < 0.01);
  assert.ok(Math.abs(slot.selesai - 15.3) < 0.01);
  assert.equal(slot.adeganId, 'detail-baru-kemasan-utuh');
  // Jendela sumber berkesinambungan: mulai saat kemasan berisi
  // pertama tampil (0,4) dan berjalan maju melewati membuka (2-4)
  // sampai produk terlipat/hangtag tampak, tanpa lompatan potongan.
  assert.ok(
    Math.abs((slot.jendelaMulai ?? 99) - 0.4) < 0.05,
    `jendela mulai ${slot.jendelaMulai}`
  );
  assert.ok(
    (slot.jendelaSelesai ?? 0) - (slot.jendelaMulai ?? 0) >=
      (slot.selesai - slot.mulai) / 1.12 - 0.05,
    'jendela berkesinambungan menutup slot reveal tanpa slow-mo terlihat'
  );
  assert.ok((slot.jendelaSelesai ?? 0) > 4, 'sampai tahapan membuka/produk tampak');
  // Saat nama merek diucapkan kemasan berisi masih tampil.
  const jangkarMerek =
    slot.kataKunci.find((k) => k.id.includes('kemasan'))?.detikJangkar ?? 0;
  const sumberSaatMerek =
    (slot.jendelaMulai ?? 0) + (jangkarMerek - slot.mulai);
  assert.ok(
    sumberSaatMerek >= 0.4 && sumberSaatMerek <= 2.5,
    `sumber saat merek ${sumberSaatMerek} wajib kemasan berisi 0,4-2,5`
  );
  assert.ok(
    slot.kataKunci
      .filter((k) => k.id.includes('kemasan') || k.id.includes('solusi'))
      .every((k) => k.status === 'terbukti')
  );
});

test('G20 dataset 01: tidak ada fragmen pendek non-Hook; potongan mengikuti kalimat', () => {
  const hasil = pasanganBaru();
  const nonHook = hasil.slot.filter((s) => s.peran !== 'hook');
  for (const s of nonHook) {
    const dur = s.selesai - s.mulai;
    assert.ok(
      dur > 1.5,
      `potongan non-Hook ${s.klausaId} ${s.mulai.toFixed(2)}-${s.selesai.toFixed(2)} hanya ${dur.toFixed(2)} dtk (${s.adeganId})`
    );
  }
  // Satu kalimat = satu potongan untuk kalimat isi dataset ini.
  const perKlausa = new Map<string, number>();
  for (const s of nonHook) perKlausa.set(s.klausaId, (perKlausa.get(s.klausaId) ?? 0) + 1);
  for (const [id, n] of perKlausa) {
    assert.equal(n, 1, `klausa ${id} terpecah ${n} potongan`);
  }
  // Hook tetap boleh cepat bergantian.
  const hook = hasil.slot.filter((s) => s.peran === 'hook');
  assert.ok(hook.length >= 2);
  assert.deepEqual(hasil.pelanggaran, []);
});

test('G20 dataset 01: momen kunci terbukti dalam tempo kalimat', () => {
  const hasil = pasanganBaru();
  const per = (id: string) => hasil.slot.filter((s) => s.klausaId === id);
  assert.equal(per('bahan')[0].adeganId, 'detail-baru-kucek-ujung');
  assert.ok(per('bahan')[0].kataKunci.every((k) => k.status === 'terbukti'));
  // Jahitan + pengait satu kalimat: satu visual yang membuktikan
  // keduanya, bukan ganti scene 1,3 dtk di tengah kalimat.
  const jahitan = per('jahitan-pengait');
  assert.equal(jahitan.length, 1);
  assert.ok(
    jahitan[0].kataKunci
      .filter((k) => k.kekuatan === 'keras')
      .every((k) => k.status === 'terbukti'),
    JSON.stringify(jahitan[0].kataKunci)
  );
  assert.ok(
    per('kaki-jenjang')[0].kataKunci.every((k) => k.status === 'terbukti')
  );
  assert.equal(per('cta')[0].adeganId, 'detail-baru-pilihan-warna');
  assert.equal(
    per('cta')[0].kataKunci.find((k) => k.id === 'pilihan_warna')?.status,
    'terbukti'
  );
});

test('G20 slot kalimat panjang dari adegan pendek: jendela menerus kronologis, bukan fragmen cutaway', () => {
  // Pola G19: slot isi 4,8 dtk, pembukti hanya segmen 1,6 dtk,
  // tetapi footage yang sama berlanjut bersih sesudahnya (produk
  // tetap tampil). G19 memecah jadi potongan 1,6 + sisa; G20
  // menjalankan satu jendela berkesinambungan mengikuti kalimat.
  const klausa: KlausaBaru[] = [
    {
      id: 'bahan',
      teks: 'Bahannya pakai semi wool yang tebal dan nggak gampang kusut.',
      mulai: 0,
      selesai: 4.8,
      segmen: 'FEATURE DEMONSTRATION',
    },
  ];
  const inv: AdeganInventaris[] = [
    { id: 'kucek-pendek', footageId: 'detail', sumber: 'detail', mulai: 28, selesai: 29.6, puncak: 28.8, labelBukti: ['uji_kucek', 'detail_bahan', 'anti_kusut', 'kain_tebal'], keadaanProduk: 'detail', skorMenarik: 9, skorKualitas: 9 },
    { id: 'bentang-lanjutan', footageId: 'detail', sumber: 'detail', mulai: 29.6, selesai: 36, puncak: 32, labelBukti: ['detail_tekstur'], keadaanProduk: 'detail', skorMenarik: 6, skorKualitas: 8 },
    { id: 'kosong-sesudah', footageId: 'detail', sumber: 'detail', mulai: 36, selesai: 39, puncak: 37, labelBukti: [], terlarang: ['kosong'], skorMenarik: 0, skorKualitas: 0 },
  ];
  const hasil = rencanakanBaru({ klausa, inventaris: inv, kategori: 'celana' });
  assert.equal(hasil.slot.length, 1, JSON.stringify(hasil.slot));
  const s = hasil.slot[0];
  assert.equal(s.adeganId, 'kucek-pendek');
  assert.ok((s.jendelaSelesai ?? 0) <= 36, 'tidak masuk kosong');
  assert.ok(
    (s.jendelaSelesai ?? 0) - (s.jendelaMulai ?? 0) >= 4.8 / 1.12 - 0.05
  );
  assert.deepEqual(hasil.pelanggaran, []);
});

test('G20 pecahan terpaksa hanya di batas frasa/kalimat, sisa bukan fragmen', () => {
  // Kesinambungan footage putus oleh kosong sesudah 3,5 dtk bersih:
  // slot kalimat 6 dtk harus dipecah, tetapi batasnya di batas
  // frasa VO (koma, timing kata: frasa berakhir 2,2 / 4,4), bukan
  // di titik habisnya jendela sumber (3,5) di tengah frasa kedua.
  const kata = [
    'Bahannya', 'tebal,', 'nggak', 'gampang', 'kusut,',
    'dan', 'tetap', 'nyaman', 'dipakai', 'seharian.',
  ];
  const klausa: KlausaBaru[] = [
    {
      id: 'isi',
      teks: kata.join(' '),
      mulai: 0,
      selesai: 6,
      segmen: 'FEATURE DEMONSTRATION',
      kataTiming: kata.map((k, i) => ({
        kata: k,
        mulai: i * 0.6,
        selesai: i * 0.6 + 0.55,
      })),
    },
  ];
  const inv: AdeganInventaris[] = [
    { id: 'kucek', footageId: 'detail', sumber: 'detail', mulai: 28, selesai: 31.5, puncak: 29.5, labelBukti: ['uji_kucek', 'detail_bahan', 'anti_kusut', 'kain_tebal'], keadaanProduk: 'detail', skorMenarik: 9, skorKualitas: 9 },
    { id: 'kosong-tengah', footageId: 'detail', sumber: 'detail', mulai: 31.5, selesai: 34, puncak: 32, labelBukti: [], terlarang: ['kosong'], skorMenarik: 0, skorKualitas: 0 },
    { id: 'bentang-panjang', footageId: 'detail', sumber: 'detail', mulai: 40, selesai: 48, puncak: 44, labelBukti: ['detail_tekstur', 'ukuran_jumbo'], keadaanProduk: 'detail', skorMenarik: 6, skorKualitas: 8 },
  ];
  const hasil = rencanakanBaru({ klausa, inventaris: inv, kategori: 'celana' });
  assert.ok(hasil.slot.length >= 2, JSON.stringify(hasil.slot));
  // Batas potongan pertama = awal frasa berikutnya menurut timing
  // kata ("dan" mulai 3,0? frasa koma kedua sesudah "kusut," kata
  // ke-6 mulai 3,0) atau frasa pertama ("nggak" mulai 1,2) —
  // yang penting batas frasa, bukan 3,5 titik habis jendela.
  const batas = hasil.slot[0].selesai;
  assert.ok(
    [1.2, 3.0].some((b) => Math.abs(batas - b) < 0.05),
    `batas potongan ${batas} bukan batas frasa VO`
  );
  for (const s of hasil.slot) {
    assert.ok(
      s.selesai - s.mulai > 1.5,
      `fragmen ${s.mulai}-${s.selesai} (${s.adeganId})`
    );
    const durJendela = (s.jendelaSelesai ?? 0) - (s.jendelaMulai ?? 0);
    assert.ok(durJendela * 1.12 >= s.selesai - s.mulai - 0.05);
  }
  assert.deepEqual(hasil.pelanggaran, []);
});

test('G20 variasi tetap berbeda dalam pakem tempo kalimat', () => {
  const inv = [...INVENTARIS_DEMO_BARU, ...INVENTARIS_DETAIL_BARU];
  const v1 = pasanganBaru();
  const tanda = v1.slot.map((s) => ({
    klausaId: s.klausaId,
    peran: s.peran,
    mulaiTimeline: s.mulai,
    adeganId: s.adeganId,
    footageId: s.footageId,
    jendelaMulai: s.jendelaMulai,
    jendelaSelesai: s.jendelaSelesai,
  }));
  const v2 = rencanakanBaru({
    klausa: KLAUSA_PROYEK01,
    inventaris: inv,
    kategori: 'celana',
    merek: 'Riliza',
    variasi: { benih: 'g20-uji', indeks: 2, sebelumnya: tanda },
  });
  // Tempo sama (satu potongan per kalimat, reveal satu adegan),
  // pilihan adegan/jendela berubah di slot yang punya alternatif setara.
  assert.equal(v2.slot.length, v1.slot.length);
  assert.ok(
    v2.slot.filter((s) => s.peran !== 'hook').every((s) => s.selesai - s.mulai > 1.5)
  );
  assert.equal(
    v2.slot.filter((s) => s.peran.startsWith('reveal')).length,
    1
  );
  assert.ok(
    (v2.variasi.persenJendelaBerbeda ?? 0) > 0,
    JSON.stringify(v2.variasi)
  );
  assert.deepEqual(v2.pelanggaran, []);
});

test('G20 pecahan terpaksa tidak menyisakan potongan kilasan kalimat jembatan', () => {
  const hasil = rencanakanBaru({
    klausa: [
      {
        id: 'profesional',
        teks: 'Hasilnya? Jahitannya rapi dan tampilannya jauh lebih profesional seharian.',
        mulai: 27.19,
        selesai: 31.25,
        segmen: 'BENEFIT + STYLE PAYOFF',
      },
    ],
    inventaris: [
      { id: 'pinggang', footageId: 'detail', sumber: 'detail', mulai: 15, selesai: 17.4, puncak: 16, labelBukti: ['detail_jahitan', 'ban_pinggang'], keadaanProduk: 'detail', skorMenarik: 4, skorKualitas: 6 },
      { id: 'kosong', footageId: 'detail', sumber: 'detail', mulai: 17.4, selesai: 20, puncak: 18, labelBukti: [], terlarang: ['kosong'], skorMenarik: 0, skorKualitas: 0 },
      { id: 'bentang', footageId: 'detail', sumber: 'detail', mulai: 40, selesai: 46, puncak: 43, labelBukti: ['ukuran_jumbo'], keadaanProduk: 'detail', skorMenarik: 6, skorKualitas: 8 },
    ],
    kategori: 'celana',
  });
  assert.ok(hasil.slot.length >= 2, JSON.stringify(hasil.slot));
  for (const s of hasil.slot) {
    assert.ok(
      s.selesai - s.mulai > 1.5,
      `potongan kilasan ${s.mulai}-${s.selesai}`
    );
  }
});
