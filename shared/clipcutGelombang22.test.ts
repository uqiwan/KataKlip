/**
 * Gelombang 22 — kunci reveal + tempo, terutama mode pasangan
 * demo+detail. Reproduksi konfigurasi meleset dari audit celah
 * (R1-R8, T1-T6): kemasan berlabel murni di reveal_lanjutan,
 * segmen kosong/asing, merek tanpa pola "dari", kemasan berlabel
 * tumpang tindih (reservasi), fragmen jeda koma, rentang bersih
 * pendek mode pasangan, satu sisi pasangan gugur label.
 * Setiap kasus di sini GAGAL di Gelombang 21 dan wajib LOLOS
 * sesudah perbaikan, tanpa menggeser pakem lain.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  rencanakanBaru,
  type AdeganInventaris,
  type KlausaBaru,
} from './clipcutPerencanaBaru';
import {
  bangunInventarisBaru,
  bangunKlausaBaru,
  type UnitMentahInventaris,
} from './clipcutPerencanaBaruAdapter';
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
const adegan = (
  p: Partial<AdeganInventaris> & { id: string }
): AdeganInventaris => ({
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

/** Inventaris pasangan minimal yang sehat. */
const PASANGAN_SEHAT: AdeganInventaris[] = [
  adegan({ id: 'demo-hook', footageId: 'demo', sumber: 'demo', mulai: 0, selesai: 6, puncak: 3, labelBukti: ['ukuran_jumbo', 'berdiri_presentasi'], keadaanProduk: 'dipegang_model', skorMenarik: 9, skorKualitas: 8 }),
  adegan({ id: 'demo-kaki', footageId: 'demo', sumber: 'demo', mulai: 10, selesai: 16, puncak: 13, labelBukti: ['model_kaki_jenjang', 'model_memakai_celana', 'slim_fit'], keadaanProduk: 'dipakai_model', skorMenarik: 7, skorKualitas: 8 }),
  adegan({ id: 'demo-cta', footageId: 'demo', sumber: 'demo', mulai: 20, selesai: 26, puncak: 23, labelBukti: ['model_memakai_celana', 'ukuran_jumbo'], keadaanProduk: 'dipakai_model', skorMenarik: 6, skorKualitas: 8 }),
  adegan({ id: 'detail-kemasan', mulai: 0.4, selesai: 2.5, puncak: 1.4, labelBukti: ['kemasan_utuh_bermerek'], keadaanProduk: 'terbungkus', merekTerbaca: 'RILIZA', skorKualitas: 9 }),
  adegan({ id: 'detail-unboxing', mulai: 2.5, selesai: 12, puncak: 6, labelBukti: ['unboxing_dibuka'], keadaanProduk: 'baru_dibuka', skorKualitas: 8 }),
  adegan({ id: 'detail-kucek', mulai: 20, selesai: 28, puncak: 24, labelBukti: ['uji_kucek', 'detail_bahan', 'anti_kusut'], skorKualitas: 9 }),
  adegan({ id: 'detail-jahitan', mulai: 30, selesai: 38, puncak: 34, labelBukti: ['detail_jahitan', 'pengait_pinggang'], skorKualitas: 9 }),
  adegan({ id: 'detail-warna', mulai: 40, selesai: 46, puncak: 43, labelBukti: ['pilihan_warna'], skorKualitas: 8 }),
];

const KLAUSA_DASAR: KlausaBaru[] = [
  klausa({ id: 'hook', mulai: 0, selesai: 5, segmen: 'HOOK', teks: 'Sering kesulitan cari celana formal ukuran jumbo yang sesak pas dipakai duduk?' }),
  klausa({ id: 'reveal', mulai: 5.5, selesai: 8, segmen: 'PRODUCT REVEAL + CURIOSITY', teks: 'Aku baru nemu solusi dari Riliza.' }),
  klausa({ id: 'bahan', mulai: 9, selesai: 12, segmen: 'FEATURE', teks: 'Bahannya semi wool tebal dan nggak gampang kusut.' }),
  klausa({ id: 'kaki', mulai: 13, selesai: 17, segmen: 'BENEFIT', teks: 'Potongan slimfit-nya bikin kesan kaki lebih jenjang.' }),
  klausa({ id: 'cta', mulai: 18, selesai: 22, segmen: 'CTA', teks: 'Langsung cek variasi warna di keranjang kiri bawah sekarang.', tuntutanEksplisit: [{ id: 'pilihan_warna', label: 'Pilihan warna', kekuatan: 'keras', labelBukti: ['pilihan_warna'], kataJangkar: 'warna' }] }),
];

test('G22 R1: reveal_lanjutan kemasan berlabel murni tidak dibuang filter unboxing', () => {
  // Merek tidak terucap dengan pola apa pun; slot reveal pertama
  // adalah reveal_lanjutan. Kemasan hanya berlabel kemasan+merek
  // persis hasil sintesis adapter, ada unit unboxing lain.
  const hasil = rencanakanBaru({
    klausa: KLAUSA_DASAR.map((k) =>
      k.id === 'reveal'
        ? { ...k, teks: 'Nah ini dia yang kemarin aku cari-cari selama ini.' }
        : k
    ),
    inventaris: PASANGAN_SEHAT,
    kategori: 'celana',
  });
  const reveal = hasil.slot.find((s) => s.peran.startsWith('reveal'));
  assert.ok(reveal, 'slot reveal lahir');
  assert.equal(reveal.adeganId, 'detail-kemasan');
  assert.deepEqual(hasil.pelanggaran, []);
});

test('G22 R2: klausa pertama reveal-kuat segmen kosong bukan Hook', () => {
  const hasil = rencanakanBaru({
    klausa: [
      klausa({ id: 'awal', mulai: 0, selesai: 2.5, segmen: null, teks: 'Akhirnya nemu solusi dari Riliza.' }),
      klausa({ id: 'bahan', mulai: 3, selesai: 6, segmen: null, teks: 'Bahannya semi wool tebal dan nggak gampang kusut.' }),
      klausa({ id: 'kaki', mulai: 7, selesai: 11, segmen: null, teks: 'Potongan slimfit-nya bikin kesan kaki lebih jenjang.' }),
    ],
    inventaris: PASANGAN_SEHAT,
    kategori: 'celana',
  });
  assert.notEqual(hasil.slot[0].peran, 'hook');
  assert.equal(hasil.slot[0].adeganId, 'detail-kemasan');
});

test('G22 R2: tuntutan kemasan (spill) menaikkan peran jadi reveal walau segmen asing', () => {
  const hasil = rencanakanBaru({
    klausa: [
      klausa({ id: 'hook', mulai: 0, selesai: 4, segmen: 'HOOK', teks: 'Sering kesulitan cari celana jumbo yang sesak?' }),
      klausa({ id: 'spill', mulai: 4.5, selesai: 7, segmen: 'PENJELASAN', teks: 'Spill celana formalnya dong, ini yang paling dicari.' }),
      klausa({ id: 'bahan', mulai: 8, selesai: 11, segmen: 'PENJELASAN', teks: 'Bahannya semi wool tebal dan nggak gampang kusut.' }),
    ],
    inventaris: PASANGAN_SEHAT,
    kategori: 'celana',
  });
  const spill = hasil.slot.find((s) => s.klausaId === 'spill');
  assert.ok(spill);
  assert.ok(spill.peran.startsWith('reveal'), `peran spill=${spill.peran}`);
  assert.equal(spill.adeganId, 'detail-kemasan');
});

test('G22 R4: panduan tahap 4 kemasan bermerek menciptakan tuntutan reveal', () => {
  const hasil = rencanakanBaru({
    klausa: [
      klausa({ id: 'hook', mulai: 0, selesai: 4, segmen: 'HOOK', teks: 'Sering kesulitan cari celana jumbo yang sesak?' }),
      klausa({
        id: 'pengantar',
        mulai: 4.5,
        selesai: 7.5,
        segmen: 'PENJELASAN',
        teks: 'Yang ini beda dari yang lain, serius deh.',
        panduanVisual: 'Tampilkan kemasan utuh bermerek, produk masih terbungkus rapi baru mau dibuka',
      }),
      klausa({ id: 'bahan', mulai: 8, selesai: 11, segmen: 'PENJELASAN', teks: 'Bahannya semi wool tebal dan nggak gampang kusut.' }),
    ],
    inventaris: PASANGAN_SEHAT,
    kategori: 'celana',
  });
  const slot = hasil.slot.find((s) => s.klausaId === 'pengantar');
  assert.ok(slot);
  assert.ok(slot.peran.startsWith('reveal'), `peran=${slot.peran}`);
  assert.equal(slot.adeganId, 'detail-kemasan');
});

test('G22 R3: merek tanpa pola "dari" terdeteksi (namanya / ini / solusi + merek)', () => {
  for (const teks of [
    'Akhirnya ketemu, namanya Riliza, celana jumbo yang aku cari.',
    'Ini Riliza, celana formal jumbo yang kemarin viral.',
    'Untungnya ada solusi Riliza buat masalah ini.',
    'Kenalin Riliza, celana formal khusus ukuran jumbo.',
  ]) {
    const hasil = rencanakanBaru({
      klausa: [
        klausa({ id: 'hook', mulai: 0, selesai: 4, segmen: 'HOOK', teks: 'Sering kesulitan cari celana jumbo yang sesak?' }),
        klausa({ id: 'reveal', mulai: 4.5, selesai: 8, segmen: 'PENJELASAN', teks }),
        klausa({ id: 'bahan', mulai: 9, selesai: 12, segmen: 'PENJELASAN', teks: 'Bahannya semi wool tebal dan nggak gampang kusut.' }),
      ],
      inventaris: PASANGAN_SEHAT,
      kategori: 'celana',
    });
    const reveal = hasil.slot.find((s) => s.klausaId === 'reveal');
    assert.ok(reveal, teks);
    assert.equal(reveal.peran, 'reveal_merek', teks);
    assert.equal(reveal.adeganId, 'detail-kemasan', teks);
  }
});

test('G22 R3: kata umum sesudah "dari/punya" tidak mengunci merek yang salah', () => {
  const hasil = rencanakanBaru({
    klausa: [
      klausa({ id: 'hook', mulai: 0, selesai: 5, segmen: 'HOOK', teks: 'Capek dari masalah celana sesak yang punya kantong sempit?' }),
      klausa({ id: 'reveal', mulai: 5.5, selesai: 8.5, segmen: 'PENJELASAN', teks: 'punya kantong sempit terus? ini solusinya dari riliza.' }),
      klausa({ id: 'bahan', mulai: 9, selesai: 12, segmen: 'PENJELASAN', teks: 'Bahannya semi wool tebal dan nggak gampang kusut.' }),
    ],
    inventaris: PASANGAN_SEHAT,
    kategori: 'celana',
  });
  const reveal = hasil.slot.find((s) => s.klausaId === 'reveal');
  assert.equal(reveal?.peran, 'reveal_merek');
  assert.equal(reveal?.adeganId, 'detail-kemasan');
  // Jangkar merek di kata Riliza (akhir kalimat), bukan "kantong".
  const jangkarMerek = reveal?.kataKunci.find((k) => /riliza/i.test(k.label));
  assert.ok(jangkarMerek, JSON.stringify(reveal?.kataKunci));
  assert.ok((jangkarMerek.detikJangkar ?? 0) > 7.5, `jangkar=${jangkarMerek.detikJangkar}`);
  // Hook tidak boleh jadi reveal merek karena "dari masalah".
  assert.equal(hasil.slot[0].peran, 'hook');
});

test('G22 R6: kemasan berlabel tumpang tindih tidak kalah reservasi warna/kucek', () => {
  const inventaris = PASANGAN_SEHAT.map((a) =>
    a.id === 'detail-kemasan'
      ? { ...a, labelBukti: ['kemasan_utuh_bermerek', 'pilihan_warna', 'uji_kucek'] }
      : a
  );
  const hasil = rencanakanBaru({
    klausa: KLAUSA_DASAR,
    inventaris,
    kategori: 'celana',
  });
  const reveal = hasil.slot.find((s) => s.peran === 'reveal_merek');
  assert.equal(reveal?.adeganId, 'detail-kemasan');
});

test('G22 R5: label kemasan lahir dari redaksi vision wajar + keadaan terstruktur', () => {
  const unit = (p: Partial<UnitMentahInventaris>): UnitMentahInventaris => ({
    id: 'u1',
    footageId: 'detail',
    sumber: 'detail',
    mulai: 0,
    selesai: 3,
    labelBukti: [],
    ...p,
  });
  const kasus: Array<[string, Partial<UnitMentahInventaris>]> = [
    ['folded pants inside clear plastic, RILIZA printed big on the front', {}],
    ['celana terlipat dalam plastik bening bertuliskan RILIZA, tangan memegang', {}],
    ['produk masih terbungkus plastik berlabel merek, belum dibuka', {}],
    ['sealed box with brand logo clearly visible on top', {}],
    ['kemasan plastik berlabel, produk terlipat di dalamnya', {}],
    ['wrapped product packaging with logo, held up to camera', {}],
    ['', { unboxingStage: 'sealed', merekTerbaca: 'RILIZA' }],
    ['', { keadaanProduk: 'terbungkus', merekTerbaca: 'RILIZA' }],
    ['', { keadaanProduk: 'in_packaging', isPackagingHero: true, hasProductVisible: true }],
  ];
  for (const [blob, ekstra] of kasus) {
    const inv = bangunInventarisBaru([unit({ teksBukti: blob, ...ekstra })]);
    assert.ok(
      inv[0]?.labelBukti.includes('kemasan_utuh_bermerek'),
      `blob="${blob}" ekstra=${JSON.stringify(ekstra)} label=${inv[0]?.labelBukti}`
    );
  }
  // Hangtag saja / produk dipakai bukan kemasan utuh.
  const hangtag = bangunInventarisBaru([
    unit({ teksBukti: 'hangtag label merek terlihat dekat, celana dibentangkan' }),
  ]);
  assert.ok(!hangtag[0]?.labelBukti.includes('kemasan_utuh_bermerek'));
  const dipakai = bangunInventarisBaru([
    unit({
      teksBukti: 'model memakai celana, logo merek terlihat di pinggang',
      isProductInUse: true,
      keadaanProduk: 'dipakai_model',
      merekTerbaca: 'RILIZA',
    }),
  ]);
  assert.ok(!dipakai[0]?.labelBukti.includes('kemasan_utuh_bermerek'));
});

test('G22 R5/R7: merek terbaca tidak cocok kalah dari kemasan merek cocok + flag sebab', () => {
  const inventaris: AdeganInventaris[] = [
    ...PASANGAN_SEHAT.filter((a) => a.id !== 'detail-kemasan'),
    adegan({ id: 'detail-kemasan-salah', mulai: 0.2, selesai: 2.2, puncak: 1.2, labelBukti: ['kemasan_utuh_bermerek', 'merek_terbaca'], keadaanProduk: 'terbungkus', merekTerbaca: 'BRANDLAIN', skorKualitas: 10 }),
    adegan({ id: 'detail-kemasan-benar', footageId: 'detail2', mulai: 0.4, selesai: 2.5, puncak: 1.4, labelBukti: ['kemasan_utuh_bermerek'], keadaanProduk: 'terbungkus', merekTerbaca: 'RILIZA', skorKualitas: 6 }),
  ];
  const hasil = rencanakanBaru({
    klausa: KLAUSA_DASAR,
    inventaris,
    kategori: 'celana',
    merek: 'Riliza',
  });
  const reveal = hasil.slot.find((s) => s.peran === 'reveal_merek');
  assert.equal(reveal?.adeganId, 'detail-kemasan-benar');
});

test('G22 pasangan: satu sisi gugur label = pelanggaran terlihat, bukan diam-diam tunggal', () => {
  const inventaris = PASANGAN_SEHAT.map((a) =>
    a.sumber === 'demo' ? { ...a, terlarang: ['kosong' as const] } : a
  );
  const hasil = rencanakanBaru({
    klausa: KLAUSA_DASAR,
    inventaris,
    kategori: 'celana',
    modePasangan: true,
  } as any);
  assert.equal(hasil.ringkasanSumber.pasangan, true);
  assert.equal(hasil.ringkasanSumber.seimbang, false);
  assert.ok(
    hasil.pelanggaran.some((p) => /demo/.test(p)),
    `pelanggaran=${hasil.pelanggaran}`
  );
});

test('G22 pasangan: peran sumber isi tidak kalah label kaya sumber salah', () => {
  // Slot kaki jenjang (peran demo): detail berlabel sama + kaya +
  // kualitas tinggi tidak boleh mencuri dari demo pembukti setara.
  const inventaris: AdeganInventaris[] = [
    ...PASANGAN_SEHAT,
    adegan({ id: 'detail-kaki-kaya', mulai: 50, selesai: 58, puncak: 54, labelBukti: ['model_kaki_jenjang', 'model_memakai_celana', 'slim_fit', 'ukuran_jumbo', 'detail_bahan'], keadaanProduk: 'dipakai_model', skorMenarik: 9, skorKualitas: 10 }),
  ];
  const hasil = rencanakanBaru({
    klausa: KLAUSA_DASAR,
    inventaris,
    kategori: 'celana',
  });
  const kaki = hasil.slot.find((s) => s.klausaId === 'kaki');
  assert.equal(kaki?.sumber, 'demo', `kaki=${kaki?.adeganId}`);
  // Slot bahan (peran detail): demo kucek kaya tidak mencuri.
  const inventaris2: AdeganInventaris[] = [
    ...PASANGAN_SEHAT,
    adegan({ id: 'demo-kucek-kaya', footageId: 'demo', sumber: 'demo', mulai: 30, selesai: 38, puncak: 34, labelBukti: ['uji_kucek', 'detail_bahan', 'anti_kusut', 'ukuran_jumbo'], skorMenarik: 9, skorKualitas: 10 }),
  ];
  const hasil2 = rencanakanBaru({
    klausa: KLAUSA_DASAR,
    inventaris: inventaris2,
    kategori: 'celana',
  });
  const bahan = hasil2.slot.find((s) => s.klausaId === 'bahan');
  assert.equal(bahan?.sumber, 'detail', `bahan=${bahan?.adeganId}`);
});

test('G22 tempo: fragmen jeda koma digabung jadi satu kalimat (adapter)', () => {
  const terpetakan = bangunKlausaBaru([
    { teks: 'Jahitannya juga rapi banget,', mulai: 0, akhir: 1.3, segmen: 'FEATURE' },
    // Jeda koma alami 0,5 dtk di tengah kalimat yang sama.
    { teks: 'terutama di bagian pengait pinggangnya.', mulai: 1.8, akhir: 3.4, segmen: 'FEATURE' },
    { teks: 'Hasilnya tampilan jauh lebih profesional.', mulai: 4, akhir: 6.5, segmen: 'BENEFIT' },
  ]);
  assert.equal(terpetakan.length, 2, JSON.stringify(terpetakan.map((t) => t.klausa.teks)));
  assert.match(terpetakan[0].klausa.teks, /pengait/);
});

test('G22 tempo: segmen kosong tidak menggagalkan gabung fragmen/jembatan', () => {
  const hasil = rencanakanBaru({
    klausa: [
      klausa({ id: 'hook', mulai: 0, selesai: 4, segmen: 'HOOK', teks: 'Sering kesulitan cari celana jumbo yang sesak?' }),
      klausa({ id: 'reveal', mulai: 4.5, selesai: 7, segmen: 'PRODUCT REVEAL + CURIOSITY', teks: 'Aku baru nemu solusi dari Riliza.' }),
      klausa({ id: 'jembatan', mulai: 7.5, selesai: 8.6, segmen: null, teks: 'Penasaran nggak kenapa ini beda?' }),
      klausa({ id: 'bahan', mulai: 9, selesai: 12, segmen: null, teks: 'Bahannya semi wool tebal dan nggak gampang kusut.' }),
      klausa({ id: 'kaki', mulai: 13, selesai: 17, segmen: null, teks: 'Potongan slimfit-nya bikin kesan kaki lebih jenjang.' }),
    ],
    inventaris: PASANGAN_SEHAT,
    kategori: 'celana',
  });
  // Jembatan penasaran bukan potongan 1,1 dtk sendiri di luar Hook:
  // ia menyatu ke rangkaian reveal atau ke kalimat berikutnya.
  const pendekNonHook = hasil.slot.filter(
    (s) => s.peran !== 'hook' && s.selesai - s.mulai < 1.5
  );
  assert.deepEqual(
    pendekNonHook.map((s) => `${s.klausaId}:${s.peran}:${(s.selesai - s.mulai).toFixed(2)}`),
    []
  );
  assert.deepEqual(hasil.pelanggaran, []);
});

test('G22 tempo: dua kata kunci keras satu frasa tanpa batas frasa tidak dipecah pendek', () => {
  const hasil = rencanakanBaru({
    klausa: [
      klausa({ id: 'hook', mulai: 0, selesai: 4, segmen: 'HOOK', teks: 'Sering kesulitan cari celana jumbo yang sesak?' }),
      klausa({ id: 'reveal', mulai: 4.5, selesai: 7, segmen: 'PRODUCT REVEAL + CURIOSITY', teks: 'Aku baru nemu solusi dari Riliza.' }),
      // Jahitan + kantong dalam satu frasa tanpa koma/pengantar:
      // satu visual kalimat, bukan dua potongan 1-1,5 dtk.
      klausa({ id: 'jahitan-kantong', mulai: 8, selesai: 11, segmen: 'FEATURE', teks: 'Jahitan kantongnya rapi dan kuat banget.' }),
      klausa({ id: 'kaki', mulai: 12, selesai: 16, segmen: 'BENEFIT', teks: 'Potongan slimfit-nya bikin kesan kaki lebih jenjang.' }),
    ],
    inventaris: [
      ...PASANGAN_SEHAT,
      adegan({ id: 'detail-kantong', mulai: 48, selesai: 54, puncak: 51, labelBukti: ['kantong_ditunjukkan'], skorKualitas: 9 }),
    ],
    kategori: 'celana',
  });
  const slotJk = hasil.slot.filter((s) => s.klausaId === 'jahitan-kantong');
  assert.equal(slotJk.length, 1, JSON.stringify(slotJk));
  assert.deepEqual(hasil.pelanggaran, []);
});

test('G22 tempo pasangan: rentang bersih pendek dipecah hanya batas frasa atau terflag', () => {
  // Slot bahan kalimat panjang; pembukti kucek rentang bersihnya
  // pendek (dipotong segmen kosong), tidak ada batas frasa yang
  // terisi: pemecahan tengah frasa wajib terflag kekurangan.
  const inventaris: AdeganInventaris[] = [
    ...PASANGAN_SEHAT.filter((a) => a.id !== 'detail-kucek'),
    adegan({ id: 'detail-kucek-pendek', mulai: 20, selesai: 21.2, puncak: 20.6, labelBukti: ['uji_kucek', 'detail_bahan', 'anti_kusut'], skorKualitas: 9 }),
    adegan({ id: 'detail-kosong-sesudah-kucek', mulai: 21.2, selesai: 26, puncak: 23, labelBukti: [], terlarang: ['kosong'] }),
    adegan({ id: 'detail-bentang', mulai: 60, selesai: 68, puncak: 64, labelBukti: ['detail_tekstur', 'ukuran_jumbo'], skorKualitas: 8 }),
  ];
  const hasil = rencanakanBaru({
    klausa: KLAUSA_DASAR.map((k) =>
      k.id === 'bahan'
        ? { ...k, mulai: 9, selesai: 14, teks: 'Bahannya pakai semi wool yang tebal banget, dan nggak gampang kusut sama sekali.' }
        : k
    ),
    inventaris,
    kategori: 'celana',
  });
  const slotBahan = hasil.slot.filter((s) => s.klausaId === 'bahan');
  // Bila dipecah di tengah frasa, flag kekurangan wajib ada.
  if (slotBahan.length > 1) {
    assert.ok(
      slotBahan.some((s) => s.flag.some((f) => /tengah frasa/i.test(f))),
      `flag=${JSON.stringify(slotBahan.map((s) => s.flag))}`
    );
  }
  // Invariant tempo: tidak ada pelanggaran tempo tak terjelaskan.
  assert.deepEqual(
    hasil.pelanggaran.filter((p) => /tempo|frasa/i.test(p)),
    []
  );
});

test('G22 variasi: alternatif memakai rentang bersih, bukan panjang segmen', () => {
  // Pilihan terbaik segmen panjang tetapi bersihnya pendek karena
  // kosong anak; alternatif segmen pendek bersih penuh. Variasi
  // tidak boleh menolak alternatif bersih hanya karena segmennya
  // lebih pendek dari slot.
  const inventaris: AdeganInventaris[] = [
    ...PASANGAN_SEHAT.filter((a) => a.id !== 'detail-kucek'),
    adegan({ id: 'detail-kucek-induk', mulai: 20, selesai: 34, puncak: 22, labelBukti: ['uji_kucek', 'detail_bahan', 'anti_kusut'], skorKualitas: 10 }),
    adegan({ id: 'detail-kosong-sebelum', mulai: 16, selesai: 20, puncak: 18, labelBukti: [], terlarang: ['kosong'] }),
    adegan({ id: 'detail-kosong-anak', mulai: 23, selesai: 34, puncak: 28, labelBukti: [], terlarang: ['kosong'] }),
    adegan({ id: 'detail-kucek-bersih', footageId: 'detail2', mulai: 0, selesai: 3, puncak: 1.5, labelBukti: ['uji_kucek', 'detail_bahan', 'anti_kusut'], skorKualitas: 9 }),
  ];
  const klausaBahan = KLAUSA_DASAR.map((k) =>
    k.id === 'bahan' ? { ...k, mulai: 9, selesai: 12.5 } : k
  );
  const v1 = rencanakanBaru({ klausa: klausaBahan, inventaris, kategori: 'celana' });
  const bahanV1 = v1.slot.find((s) => s.klausaId === 'bahan');
  const v2 = rencanakanBaru({
    klausa: klausaBahan,
    inventaris,
    kategori: 'celana',
    variasi: {
      benih: 'g22',
      indeks: 2,
      sebelumnya: v1.slot.map((s) => ({
        klausaId: s.klausaId,
        peran: s.peran,
        mulaiTimeline: s.mulai,
        adeganId: s.adeganId,
        footageId: s.footageId,
        jendelaMulai: s.jendelaMulai,
        jendelaSelesai: s.jendelaSelesai,
      })),
    },
  });
  const bahanV2 = v2.slot.find((s) => s.klausaId === 'bahan');
  assert.ok(bahanV1 && bahanV2);
  // Jendela bahan V2 bersih penuh menutup slot (tidak dipersingkat
  // oleh kosong anak) atau adegannya berbeda dari V1.
  const durSlot = bahanV2.selesai - bahanV2.mulai;
  const durJendela = (bahanV2.jendelaSelesai ?? 0) - (bahanV2.jendelaMulai ?? 0);
  assert.notEqual(bahanV2.adeganId, bahanV1.adeganId,
    `V1=${bahanV1.adeganId} V2=${bahanV2.adeganId} jendela=${durJendela} slot=${durSlot}`);
});

test('G22 dataset 01 pasangan: reveal kemasan, kedua sumber, tempo kalimat, deterministik', () => {
  const input = {
    klausa: KLAUSA_PROYEK01,
    inventaris: [...INVENTARIS_DEMO_BARU, ...INVENTARIS_DETAIL_BARU],
    kategori: 'celana',
    merek: 'Riliza',
  };
  const a = rencanakanBaru(input);
  const b = rencanakanBaru(input);
  assert.deepEqual(a, b, 'konfigurasi sama deterministik');
  assert.deepEqual(a.pelanggaran, []);
  assert.equal(a.ringkasanSumber.pasangan, true);
  assert.ok(a.ringkasanSumber.demo.slot > 0 && a.ringkasanSumber.detail.slot > 0);
  const reveal = a.slot.find((s) => s.peran === 'reveal_merek');
  assert.ok(reveal);
  const adeganReveal = input.inventaris.find((x) => x.id === reveal.adeganId);
  assert.ok(adeganReveal?.labelBukti.includes('kemasan_utuh_bermerek'));
  // Puncak kemasan mendarat dekat jangkar merek.
  const jangkar = reveal.kataKunci.find((k) => k.detikJangkar !== null);
  assert.ok(reveal.puncakDiTimeline !== null);
  if (jangkar?.detikJangkar != null) {
    assert.ok(
      Math.abs(reveal.puncakDiTimeline - jangkar.detikJangkar) <= 0.85,
      `puncak=${reveal.puncakDiTimeline} jangkar=${jangkar.detikJangkar}`
    );
  }
});
