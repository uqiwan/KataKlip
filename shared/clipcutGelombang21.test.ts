/**
 * Gelombang 21 — rombak pakem mesin edit (anti-regresi G20).
 *
 * Konfigurasi nyata yang dilaporkan arufi 2026-12-23: tempo G20
 * benar, tetapi (1) generate mode pasangan hanya mengambil footage
 * detail (demo hilang/tidak seimbang) dan (2) reveal kemasan plastik
 * berisi bermerek hilang terganti visual lain. Fixture dataset emas
 * lolos karena inventaris manusianya bersih; inventaris vision nyata
 * tidak: adegan detail panjang berlabel kaya dan berkualitas tinggi,
 * adegan demo lebih pendek, merek tidak selalu terdeteksi dari
 * transkrip huruf kecil, dan label kemasan utuh tidak selalu
 * terstruktur. Test ini mereproduksi konfigurasi itu.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  rencanakanBaru,
  type AdeganInventaris,
  type KlausaBaru,
} from './clipcutPerencanaBaru';
import { bangunInventarisBaru } from './clipcutPerencanaBaruAdapter';
import {
  INVENTARIS_DEMO_BARU,
  INVENTARIS_DETAIL_BARU,
  KLAUSA_PROYEK01,
} from './clipcutPerencanaBaru.dataset01';

const klausa = (p: Partial<KlausaBaru> & { id: string }): KlausaBaru => ({
  teks: '',
  mulai: 0,
  selesai: 1,
  ...p,
});

/** Klausa proyek 01 dengan transkrip huruf kecil (SRT nyata). */
const KLAUSA_HURUF_KECIL: KlausaBaru[] = [
  klausa({ id: 'hook', mulai: 0, selesai: 5.18, segmen: 'HOOK', teks: 'sering kesulitan cari celana formal ukuran jumbo yang nggak bikin gerah atau terasa sesak pas dipakai duduk?' }),
  klausa({ id: 'riliza', mulai: 6.14, selesai: 8.3, segmen: 'PRODUCT REVEAL + CURIOSITY', teks: 'aku baru nemu solusi dari riliza.' }),
  klausa({ id: 'size', mulai: 8.63, selesai: 13.51, segmen: 'PRODUCT REVEAL + CURIOSITY', teks: 'ini celana formal khusus ukuran jumbo, mulai dari size 39 sampai 50.' }),
  klausa({ id: 'penasaran', mulai: 14.13, selesai: 15.3, segmen: 'PRODUCT REVEAL + CURIOSITY', teks: 'penasaran nggak kenapa ini beda?' }),
  klausa({ id: 'bahan', mulai: 16.03, selesai: 18.88, segmen: 'FEATURE', teks: 'bahannya pakai semi wool yang tebal dan nggak gampang kusut.' }),
  klausa({ id: 'jongkok', mulai: 19.4, selesai: 22.75, segmen: 'FEATURE', teks: 'pas dipakai jongkok atau aktif bergerak, tetap nyaman dan nggak terasa kaku.', tuntutanEksplisit: [{ id: 'jongkok_dipakai', label: 'Jongkok', kekuatan: 'keras', labelBukti: ['jongkok_dipakai', 'model_memakai_celana'], labelPendukung: ['gerak_aktif'], kataJangkar: 'jongkok' }] }),
  klausa({ id: 'jahitan', mulai: 23.39, selesai: 26.45, segmen: 'FEATURE', teks: 'jahitannya juga rapi banget, terutama di bagian pengait pinggangnya.', tuntutanEksplisit: [{ id: 'pengait_pinggang', label: 'Pengait', kekuatan: 'keras', labelBukti: ['pengait_pinggang'], kataJangkar: 'pengait' }] }),
  klausa({ id: 'profesional', mulai: 27.19, selesai: 31.25, segmen: 'BENEFIT', teks: 'hasilnya? tampilan jadi jauh lebih profesional dan rapi seharian.' }),
  klausa({ id: 'kaki', mulai: 31.88, selesai: 36.47, segmen: 'BENEFIT', teks: 'potongan slimfit-nya beneran bikin kesan kaki lebih jenjang dan proporsional.' }),
  klausa({ id: 'cta', mulai: 37.12, selesai: 42.36, segmen: 'CTA', teks: 'buat yang mau tampil rapi tanpa drama, langsung cek variasi ukuran dan warna di keranjang kiri bawah sekarang.', tuntutanEksplisit: [{ id: 'pilihan_warna', label: 'Pilihan warna', kekuatan: 'keras', labelBukti: ['pilihan_warna'], kataJangkar: 'warna' }] }),
];

/**
 * Inventaris vision nyata yang timpang: detail panjang, label kaya,
 * kualitas/menarik tinggi; demo lebih pendek dan skornya biasa.
 * Inilah yang membuat G20 memilih detail untuk hampir semua slot.
 */
const adegan = (p: Partial<AdeganInventaris> & { id: string }): AdeganInventaris => ({
  footageId: 'detail',
  sumber: 'detail',
  mulai: 0,
  selesai: 5,
  puncak: 2,
  labelBukti: [],
  skorMenarik: 5,
  skorKualitas: 6,
  ...p,
});

const INVENTARIS_TIMPANG: AdeganInventaris[] = [
  // DEMO: presentasi + model memakai, skor vision biasa saja.
  adegan({ id: 'demo-hook', footageId: 'demo', sumber: 'demo', mulai: 18, selesai: 24, puncak: 20, labelBukti: ['ukuran_jumbo', 'slim_fit'], keadaanProduk: 'dipegang_model', skorMenarik: 6, skorKualitas: 6 }),
  adegan({ id: 'demo-hook2', footageId: 'demo', sumber: 'demo', mulai: 26, selesai: 30, puncak: 28, labelBukti: ['ukuran_jumbo'], keadaanProduk: 'dipegang_model', skorMenarik: 5, skorKualitas: 6 }),
  adegan({ id: 'demo-jongkok', footageId: 'demo', sumber: 'demo', mulai: 74, selesai: 78, puncak: 76, labelBukti: ['jongkok_dipakai', 'model_memakai_celana'], keadaanProduk: 'dipakai_model', skorMenarik: 6, skorKualitas: 6 }),
  adegan({ id: 'demo-kaki', footageId: 'demo', sumber: 'demo', mulai: 70, selesai: 74, puncak: 72, labelBukti: ['model_kaki_jenjang', 'model_memakai_celana', 'slim_fit'], keadaanProduk: 'dipakai_model', skorMenarik: 6, skorKualitas: 6 }),
  adegan({ id: 'demo-profesional', footageId: 'demo', sumber: 'demo', mulai: 78, selesai: 83, puncak: 80, labelBukti: ['model_memakai_celana', 'slim_fit'], keadaanProduk: 'dipakai_model', skorMenarik: 5, skorKualitas: 6 }),
  // DETAIL: panjang, label kaya, kualitas + menarik tinggi.
  adegan({ id: 'detail-kemasan', mulai: 0.4, selesai: 2.5, puncak: 1.4, labelBukti: ['kemasan_utuh_bermerek', 'merek_terbaca'], keadaanProduk: 'terbungkus', merekTerbaca: 'RILIZA', skorMenarik: 9, skorKualitas: 9 }),
  adegan({ id: 'detail-unboxing', mulai: 2.5, selesai: 12, puncak: 5, labelBukti: ['unboxing_dibuka', 'kemasan_ditunjukkan', 'ukuran_jumbo', 'slim_fit'], skorMenarik: 9, skorKualitas: 9 }),
  adegan({ id: 'detail-bentang', mulai: 12, selesai: 22, puncak: 16, labelBukti: ['ukuran_jumbo', 'slim_fit', 'detail_bahan', 'detail_tekstur'], skorMenarik: 9, skorKualitas: 10 }),
  adegan({ id: 'detail-kucek', mulai: 28, selesai: 40, puncak: 34, labelBukti: ['uji_kucek', 'detail_bahan', 'anti_kusut'], skorMenarik: 8, skorKualitas: 9 }),
  adegan({ id: 'detail-jahitan', mulai: 48, selesai: 62, puncak: 55, labelBukti: ['detail_jahitan', 'pengait_pinggang'], skorMenarik: 7, skorKualitas: 9 }),
  adegan({ id: 'detail-pinggang', mulai: 80, selesai: 98, puncak: 88, labelBukti: ['detail_jahitan', 'slim_fit', 'ukuran_jumbo'], skorMenarik: 8, skorKualitas: 9 }),
  adegan({ id: 'detail-warna', mulai: 190, selesai: 196, puncak: 193, labelBukti: ['pilihan_warna', 'ukuran_jumbo'], skorMenarik: 8, skorKualitas: 9 }),
  adegan({ id: 'detail-cta', mulai: 142, selesai: 154, puncak: 148, labelBukti: ['ukuran_jumbo', 'slim_fit', 'detail_tekstur'], skorMenarik: 9, skorKualitas: 10 }),
];

test('G21 pasangan timpang: kedua sumber tampil seimbang sesuai peran', () => {
  const hasil = rencanakanBaru({
    klausa: KLAUSA_HURUF_KECIL,
    inventaris: INVENTARIS_TIMPANG,
    kategori: 'celana',
    merek: 'Riliza',
  });
  const perSumber = (s: string) => hasil.slot.filter((x) => x.sumber === s);
  assert.ok(perSumber('demo').length >= 3, `demo tampil ${perSumber('demo').length} slot: ${hasil.slot.map((x) => `${x.klausaId}:${x.sumber}`).join(', ')}`);
  assert.ok(perSumber('detail').length >= 3, 'detail tampil');
  // Hook = peran demo, reveal/bahan/jahitan = peran detail.
  for (const s of hasil.slot.filter((x) => x.peran === 'hook')) {
    assert.equal(s.sumber, 'demo', `hook dari demo, bukan ${s.adeganId}`);
  }
  const reveal = hasil.slot.find((x) => x.peran.startsWith('reveal'));
  assert.equal(reveal?.adeganId, 'detail-kemasan');
  const bahan = hasil.slot.find((x) => x.klausaId === 'bahan');
  assert.equal(bahan?.adeganId, 'detail-kucek');
  const jongkok = hasil.slot.find((x) => x.klausaId === 'jongkok');
  assert.equal(jongkok?.sumber, 'demo');
  const kaki = hasil.slot.find((x) => x.klausaId === 'kaki');
  assert.equal(kaki?.sumber, 'demo');
  // Ringkasan sumber untuk QC: slot + durasi per sumber.
  assert.equal(hasil.ringkasanSumber.pasangan, true);
  assert.equal(hasil.ringkasanSumber.seimbang, true);
  assert.ok(hasil.ringkasanSumber.demo.durasi > 0);
  assert.ok(hasil.ringkasanSumber.detail.durasi > 0);
  assert.deepEqual(hasil.pelanggaran, []);
});

test('G21 reveal: merek huruf kecil tanpa merek brief tetap kemasan utuh', () => {
  const hasil = rencanakanBaru({
    klausa: KLAUSA_HURUF_KECIL,
    inventaris: INVENTARIS_TIMPANG,
    kategori: 'celana',
    merek: null,
  });
  const reveal = hasil.slot.find((x) => x.peran.startsWith('reveal'));
  assert.equal(reveal?.adeganId, 'detail-kemasan', `reveal=${reveal?.adeganId} peran=${reveal?.peran}`);
  // Kemasan berisi tampil saat merek diucapkan (±7,9 dtk) dan
  // unboxing berlanjut satu potongan panjang sesudahnya.
  assert.ok(reveal && reveal.jendelaMulai !== null && reveal.jendelaSelesai !== null);
  const tMerekDiFootage = reveal!.jendelaMulai! + (7.9 - reveal!.mulai);
  assert.ok(tMerekDiFootage >= 0.4 && tMerekDiFootage <= 2.5, `saat merek footage di ${tMerekDiFootage.toFixed(2)} (kemasan 0,4-2,5)`);
  assert.ok(reveal!.selesai - reveal!.mulai >= 8, 'reveal satu unboxing panjang');
});

test('G21 reveal: label kemasan disintesis dari teks bukti vision', () => {
  const inventaris = bangunInventarisBaru([
    {
      id: 'kemasan-blob', footageId: 'detail', sumber: 'detail',
      mulai: 0.4, selesai: 2.5, puncak: 1.4,
      labelBukti: [], keadaanProduk: 'terbungkus',
      merekTerbaca: null, unboxingStage: 'sealed_package',
      isPackagingHero: true, hasProductVisible: true,
      skorMenarik: 9, skorKualitas: 9,
      teksBukti: 'sealed plastic packaging with RILIZA brand text clearly visible, folded navy pants inside the packaging, hand holding the package',
    },
    {
      id: 'bentang', footageId: 'detail', sumber: 'detail',
      mulai: 12, selesai: 30, puncak: 18,
      labelBukti: ['ukuran_jumbo', 'slim_fit'],
      skorMenarik: 9, skorKualitas: 10,
      teksBukti: 'pants stretched wide on table showing jumbo size',
    },
    {
      id: 'demo-hook', footageId: 'demo', sumber: 'demo',
      mulai: 18, selesai: 30, puncak: 22,
      labelBukti: ['ukuran_jumbo'], keadaanProduk: 'dipegang_model',
      skorMenarik: 7, skorKualitas: 7,
      teksBukti: 'model holding pants stretched wide',
    },
  ]);
  const kemasan = inventaris.find((a) => a.id === 'kemasan-blob');
  assert.ok(kemasan?.labelBukti.includes('kemasan_utuh_bermerek'), `label=${kemasan?.labelBukti.join(',')}`);
  const hasil = rencanakanBaru({
    klausa: KLAUSA_HURUF_KECIL.slice(0, 4),
    inventaris,
    kategori: 'celana',
    merek: 'Riliza',
  });
  const reveal = hasil.slot.find((x) => x.peran.startsWith('reveal'));
  assert.equal(reveal?.adeganId, 'kemasan-blob');
});

test('G21 reveal hilang tanpa shot kemasan = flag jujur eksplisit', () => {
  const tanpaKemasan = INVENTARIS_TIMPANG.filter(
    (a) => !a.labelBukti.includes('kemasan_utuh_bermerek')
  );
  const hasil = rencanakanBaru({
    klausa: KLAUSA_HURUF_KECIL,
    inventaris: tanpaKemasan,
    kategori: 'celana',
    merek: 'Riliza',
  });
  const reveal = hasil.slot.find((x) => x.peran.startsWith('reveal'));
  assert.ok(
    reveal?.flag.some((f) => /kemasan/i.test(f)),
    `flag reveal: ${reveal?.flag.join(' | ')}`
  );
});

test('G21 variasi 2 tetap reveal kemasan + kedua sumber', () => {
  const v1 = rencanakanBaru({
    klausa: KLAUSA_PROYEK01,
    inventaris: [...INVENTARIS_DEMO_BARU, ...INVENTARIS_DETAIL_BARU],
    kategori: 'celana',
    merek: 'Riliza',
  });
  const v2 = rencanakanBaru({
    klausa: KLAUSA_PROYEK01,
    inventaris: [...INVENTARIS_DEMO_BARU, ...INVENTARIS_DETAIL_BARU],
    kategori: 'celana',
    merek: 'Riliza',
    variasi: {
      benih: 'g21-uji',
      indeks: 2,
      sebelumnya: v1.slot.map((s) => ({
        peran: s.peran,
        mulaiTimeline: s.mulai,
        adeganId: s.adeganId,
        footageId: s.footageId,
        jendelaMulai: s.jendelaMulai,
        jendelaSelesai: s.jendelaSelesai,
      })),
    },
  });
  for (const [nama, h] of [['v1', v1], ['v2', v2]] as const) {
    assert.ok(h.slot.some((s) => s.sumber === 'demo'), `${nama} demo tampil`);
    assert.ok(h.slot.some((s) => s.sumber === 'detail'), `${nama} detail tampil`);
    const reveal = h.slot.find((s) => s.peran === 'reveal_merek');
    assert.ok(
      reveal?.kataKunci.some((k) => k.status === 'terbukti'),
      `${nama} reveal terbukti`
    );
    assert.equal(h.ringkasanSumber.seimbang, true, `${nama} seimbang`);
  }
});

test('G21 satu footage tetap benar dan tidak diklaim pasangan', () => {
  const hasil = rencanakanBaru({
    klausa: KLAUSA_PROYEK01,
    inventaris: INVENTARIS_DETAIL_BARU,
    kategori: 'celana',
    merek: 'Riliza',
  });
  assert.equal(hasil.ringkasanSumber.pasangan, false);
  assert.ok(hasil.slot.every((s) => s.sumber !== 'demo'));
  const reveal = hasil.slot.find((s) => s.peran === 'reveal_merek');
  assert.ok(reveal?.adeganId?.includes('kemasan'));
});
