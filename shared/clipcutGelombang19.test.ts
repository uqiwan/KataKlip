/**
 * Gelombang 19 — regresi serius G18 (uji nyata arufi 2026-12-23):
 * 1. Plastik KOSONG bermerek RILIZA tampil 7,3-12,5 dtk saat VO
 *    "solusi Riliza size 39-50" (video 6b05c403...). Plastik/kemasan
 *    kosong tanpa produk = kosong terlarang walau merek terbaca;
 *    kemasan utuh BERISI produk = reveal sah.
 * 2. Video reverse/boomerang maju-mundur terlihat mainan. Tidak ada
 *    jalur render (server, lokal, fallback, PiP/split, mutasi manual)
 *    yang boleh memakai filter reverse/boomerang lagi; slot lebih
 *    panjang dari adegan bersih dipecah ke adegan pembukti/cutaway
 *    berbeda mengikuti frasa VO, bukan diputar mundur.
 * 3. Bahan wajib kucek bila tersedia, bukan demo hanger.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { rencanakanBaru, type AdeganInventaris, type KlausaBaru } from './clipcutPerencanaBaru';
import { bangunInventarisBaru } from './clipcutPerencanaBaruAdapter';
import { frameKosongPiksel } from './clipcutSceneStructure';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baca = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

test('G19 tidak ada reverse/boomerang di jalur render mana pun', () => {
  const jalurRender = [
    'server/clipcut/edl.ts',
    'server/clipcut/pipeline.ts',
    'server/clipcut/perencana_baru_adapter.ts',
    'server/clipcut/ffmpeg.ts',
    'server/clipcut/project.ts',
    'src/services/clipcutLocalEngine.ts',
    'src/utils/clipcutLocalRenderer.ts',
    'src/utils/clipcutPerencanaBaruLokal.ts',
    'src/utils/clipcutLocalPlanner.ts',
    'src/utils/clipcutQualityAudit.ts',
    'src/utils/clipcutProEditorRules.ts',
    'src/components/clipcut/ClipCutLivePreviewPlayer.tsx',
    'src/components/clipcut/ClipCutVerticalFocusModal.tsx',
    'shared/clipcutCameraMotion.ts',
    'shared/clipcutPerencanaBaru.ts',
  ];
  for (const rel of jalurRender) {
    // Baris yang MENGHAPUS field warisan dari rencana lama adalah
    // bukti pembersihan, bukan jalur render putar-mundur.
    const isi = baca(rel)
      .split('\n')
      .filter((baris) => !/delete\b.*boomerang/i.test(baris))
      .join('\n');
    assert.ok(
      !/boomerang/i.test(isi),
      `${rel} masih menyebut boomerang`
    );
    assert.ok(
      !/\breverse\b/.test(isi.replace(/\.reverse\(\)/g, '')),
      `${rel} masih memakai filter reverse`
    );
  }
});

test('G19 plastik kosong bermerek = kosong terlarang, bukan kemasan utuh', () => {
  const inv = bangunInventarisBaru([
    {
      id: 'plastik-kosong',
      footageId: 'detail',
      sumber: 'detail',
      mulai: 190.9,
      selesai: 199.8,
      puncak: 195,
      labelBukti: ['kemasan_utuh_bermerek', 'merek_terbaca'],
      keadaanProduk: 'terbungkus',
      merekTerbaca: 'RILIZA',
      unboxingStage: 'sealed_package',
      isPackagingHero: true,
      teksBukti:
        'empty white table, only RILIZA plastic packaging in the corner, no product visible, clean bright shot',
    },
    {
      id: 'kemasan-berisi',
      footageId: 'detail',
      sumber: 'detail',
      mulai: 0.5,
      selesai: 3.5,
      puncak: 2,
      labelBukti: [],
      keadaanProduk: 'terbungkus',
      merekTerbaca: 'RILIZA',
      unboxingStage: 'sealed_package',
      isPackagingHero: true,
      teksBukti:
        'tangan meletakkan celana navy masih dalam kemasan plastik bertuliskan RILIZA di meja',
    },
  ]);
  const kosong = inv.find((a) => a.id === 'plastik-kosong');
  assert.ok(kosong, 'unit plastik kosong tetap masuk sebagai penanda');
  assert.ok(
    (kosong.terlarang ?? []).includes('kosong'),
    `plastik kosong wajib terlarang kosong, dapat ${JSON.stringify(kosong.terlarang)}`
  );
  assert.ok(
    !kosong.labelBukti.includes('kemasan_utuh_bermerek'),
    'plastik kosong tidak boleh berlabel kemasan utuh bermerek'
  );
  const berisi = inv.find((a) => a.id === 'kemasan-berisi');
  assert.ok(berisi?.labelBukti.includes('kemasan_utuh_bermerek'));
  assert.equal((berisi?.terlarang ?? []).length, 0);
});

test('G19 frame plastik kosong nyata terdeteksi piksel, kemasan berisi tidak', () => {
  // Terukur dari output nyata 6b05c403 t=10 (plastik kosong RILIZA
  // di pojok meja putih): luma 0,793 di bawah ambang lama 0,80.
  assert.equal(
    frameKosongPiksel({
      t: 10,
      luma: 0.7934,
      centerSharpness: 0.0735,
      edgeDensity: 0.1267,
      motion: 0.0076,
      staticFraction: 0.994,
    }),
    true
  );
  // Ekor demo nyata t=87,5: ruangan kosong statis.
  assert.equal(
    frameKosongPiksel({
      t: 87.5,
      luma: 0.1888,
      centerSharpness: 0.0724,
      edgeDensity: 0.0585,
      motion: 0.0026,
      staticFraction: 1,
    }),
    true
  );
  // Kemasan utuh berisi produk: produk gelap mengisi tengah frame.
  assert.equal(
    frameKosongPiksel({
      t: 2,
      luma: 0.55,
      centerSharpness: 0.24,
      edgeDensity: 0.21,
      motion: 0.05,
      staticFraction: 0.8,
    }),
    false
  );
  // Celana terlipat statis di meja putih: bukan kosong.
  assert.equal(
    frameKosongPiksel({
      t: 8,
      luma: 0.65,
      centerSharpness: 0.2,
      edgeDensity: 0.24,
      motion: 0.01,
      staticFraction: 0.98,
    }),
    false
  );
});

const klausaRiliza: KlausaBaru[] = [
  { id: 'hook', teks: 'Sering kesulitan cari celana formal ukuran jumbo yang nggak bikin gerah?', mulai: 0, selesai: 5.18, segmen: 'HOOK' },
  { id: 'merek', teks: 'Aku baru nemu solusi dari Riliza.', mulai: 6.14, selesai: 8.3, segmen: 'PRODUCT REVEAL + CURIOSITY' },
  { id: 'size', teks: 'Ini celana formal khusus ukuran jumbo, mulai dari size 39 sampai 50. Penasaran nggak kenapa ini beda?', mulai: 8.63, selesai: 15.3, segmen: 'PRODUCT REVEAL + CURIOSITY' },
  { id: 'bahan', teks: 'Bahannya pakai semi wool yang tebal dan nggak gampang kusut.', mulai: 16.03, selesai: 18.88, segmen: 'FEATURE' },
  { id: 'jahitan', teks: 'Jahitannya juga rapi banget, terutama di bagian pengait pinggangnya.', mulai: 23.39, selesai: 26.45, segmen: 'FEATURE' },
  { id: 'jenjang', teks: 'Potongan slimfit-nya bikin kesan kaki lebih jenjang dan proporsional.', mulai: 31.88, selesai: 36.47, segmen: 'FEATURE' },
  { id: 'cta', teks: 'Langsung cek variasi ukuran dan warna di keranjang kiri bawah sekarang.', mulai: 37.12, selesai: 42.36, segmen: 'CTA' },
];

test('G19 unit unboxing panjang berekor plastik kosong: reveal lanjutan tidak masuk ekor, bahan tetap kucek', () => {
  // Pola persis keluhan: satu unit unboxing panjang (induk) yang
  // ekornya plastik kosong berlabel merek; anak kucek berada di
  // dalam rentang induk yang sama.
  const inv: AdeganInventaris[] = [
    { id: 'demo-bentang', footageId: 'demo', sumber: 'demo', mulai: 18, selesai: 24, puncak: 21, labelBukti: ['ukuran_jumbo', 'berdiri_presentasi'], keadaanProduk: 'dipegang_model', skorMenarik: 9, skorKualitas: 8 },
    { id: 'demo-hanger', footageId: 'demo', sumber: 'demo', mulai: 2, selesai: 10, puncak: 6, labelBukti: ['ukuran_jumbo', 'detail_bahan'], keadaanProduk: 'dipegang_model', skorMenarik: 7, skorKualitas: 6, deskripsi: 'Model memegang celana di hanger' },
    { id: 'demo-jenjang', footageId: 'demo', sumber: 'demo', mulai: 70, selesai: 78, puncak: 74, labelBukti: ['model_memakai_celana', 'model_kaki_jenjang', 'slim_fit'], keadaanProduk: 'dipakai_model', skorMenarik: 9, skorKualitas: 8 },
    { id: 'detail-kemasan', footageId: 'detail', sumber: 'detail', mulai: 0.5, selesai: 3.5, puncak: 2, labelBukti: ['kemasan_utuh_bermerek', 'merek_terbaca'], keadaanProduk: 'terbungkus', merekTerbaca: 'RILIZA', skorMenarik: 9, skorKualitas: 9 },
    // Induk unboxing panjang 3,5-40: membuka -> terlipat -> bentang
    // -> kucek -> ekor plastik kosong 36-40 (anak terlarang).
    { id: 'detail-induk-unboxing', footageId: 'detail', sumber: 'detail', mulai: 3.5, selesai: 40, puncak: 8, labelBukti: ['unboxing_dibuka', 'kemasan_ditunjukkan', 'merek_terbaca'], keadaanProduk: 'baru_dibuka', merekTerbaca: 'RILIZA', skorMenarik: 7, skorKualitas: 8 },
    { id: 'detail-ekor-plastik-kosong', footageId: 'detail', sumber: 'detail', mulai: 36, selesai: 40, puncak: 38, labelBukti: ['merek_terbaca'], terlarang: ['kosong'], skorMenarik: 0, skorKualitas: 0 },
    { id: 'detail-kucek', footageId: 'detail', sumber: 'detail', mulai: 28, selesai: 36, puncak: 32, labelBukti: ['uji_kucek', 'detail_bahan', 'anti_kusut', 'detail_tekstur'], keadaanProduk: 'detail', skorMenarik: 9, skorKualitas: 9 },
    { id: 'detail-jahitan', footageId: 'detail', sumber: 'detail', mulai: 48, selesai: 56, puncak: 52, labelBukti: ['detail_jahitan', 'kantong_ditunjukkan'], keadaanProduk: 'detail', skorMenarik: 7, skorKualitas: 8 },
    { id: 'detail-pengait', footageId: 'detail', sumber: 'detail', mulai: 98, selesai: 110, puncak: 104, labelBukti: ['pengait_pinggang', 'detail_jahitan', 'ban_pinggang'], keadaanProduk: 'detail', skorMenarik: 8, skorKualitas: 9 },
    { id: 'detail-warna', footageId: 'detail', sumber: 'detail', mulai: 182, selesai: 191, puncak: 187, labelBukti: ['pilihan_warna'], keadaanProduk: 'detail', skorMenarik: 8, skorKualitas: 8 },
  ];
  const hasil = rencanakanBaru({ klausa: klausaRiliza, inventaris: inv, kategori: 'celana', merek: 'Riliza' });
  assert.deepEqual(hasil.pelanggaran, []);
  for (const s of hasil.slot) {
    assert.ok(s.adeganId, `slot ${s.peran} ${s.mulai} tanpa adegan`);
    assert.notEqual(s.adeganId, 'detail-ekor-plastik-kosong');
    if (s.footageId === 'detail') {
      const masukEkor =
        (s.jendelaMulai ?? 0) < 40 && (s.jendelaSelesai ?? 0) > 36;
      assert.ok(!masukEkor, `jendela ${s.adeganId} ${s.jendelaMulai}-${s.jendelaSelesai} masuk plastik kosong`);
    }
    // Slot terisi footage maju cukup panjang: jendela bersih
    // menutup slot dengan slow-mo sangat terbatas (<=1,12x),
    // bukan reverse/freeze.
    const durSlot = s.selesai - s.mulai;
    const durJendela = (s.jendelaSelesai ?? 0) - (s.jendelaMulai ?? 0);
    assert.ok(
      durJendela * 1.12 >= durSlot - 0.05,
      `slot ${s.peran} ${s.mulai.toFixed(2)} durasi ${durSlot.toFixed(2)} hanya jendela ${durJendela.toFixed(2)} (${s.adeganId})`
    );
  }
  const merek = hasil.slot.find((s) => s.peran === 'reveal_merek');
  assert.equal(merek?.adeganId, 'detail-kemasan');
  const bahan = hasil.slot.filter((s) => s.klausaId === 'bahan');
  assert.ok(
    bahan.some((s) => s.adeganId === 'detail-kucek'),
    `bahan wajib kucek, dapat ${bahan.map((s) => s.adeganId).join(',')}`
  );
  assert.ok(!hasil.slot.some((s) => s.adeganId === 'demo-hanger' && s.klausaId === 'bahan'));
  const cta = hasil.slot.filter((s) => s.klausaId === 'cta');
  assert.ok(cta.some((s) => s.adeganId === 'detail-warna'), 'CTA warna wajib pilihan warna');
});

test('G20 slot reveal panjang: satu unboxing berkesinambungan, bukan dipecah', () => {
  // Aturan G20 menggantikan pemecahan G19: kemasan berisi ->
  // membuka -> terlipat adalah satu take yang sama, jadi slot
  // merek 5,2 dtk dilayani satu jendela sumber berkesinambungan
  // 0,5-5,7, bukan potongan kemasan pendek lalu membuka terpisah.
  const inv: AdeganInventaris[] = [
    { id: 'demo-bentang', footageId: 'demo', sumber: 'demo', mulai: 18, selesai: 26, puncak: 21, labelBukti: ['ukuran_jumbo', 'berdiri_presentasi'], keadaanProduk: 'dipegang_model', skorMenarik: 9, skorKualitas: 8 },
    { id: 'detail-kemasan', footageId: 'detail', sumber: 'detail', mulai: 0.5, selesai: 2.5, puncak: 1.5, labelBukti: ['kemasan_utuh_bermerek', 'merek_terbaca'], keadaanProduk: 'terbungkus', merekTerbaca: 'RILIZA', skorMenarik: 9, skorKualitas: 9 },
    { id: 'detail-membuka', footageId: 'detail', sumber: 'detail', mulai: 2.5, selesai: 6, puncak: 4, labelBukti: ['unboxing_dibuka'], keadaanProduk: 'baru_dibuka', skorMenarik: 7, skorKualitas: 7 },
    { id: 'detail-terlipat', footageId: 'detail', sumber: 'detail', mulai: 6, selesai: 12, puncak: 8, labelBukti: ['kemasan_ditunjukkan', 'merek_terbaca'], keadaanProduk: 'baru_dibuka', merekTerbaca: 'RILIZA', skorMenarik: 7, skorKualitas: 8 },
  ];
  const klausa: KlausaBaru[] = [
    { id: 'hook', teks: 'Susah cari celana jumbo?', mulai: 0, selesai: 3, segmen: 'HOOK' },
    { id: 'merek', teks: 'Untungnya ada solusi celana formal jumbo dari Riliza ini.', mulai: 3.5, selesai: 8.7, segmen: 'PRODUCT REVEAL + CURIOSITY' },
  ];
  const hasil = rencanakanBaru({ klausa, inventaris: inv, kategori: 'celana', merek: 'Riliza' });
  const reveal = hasil.slot.filter((s) => s.klausaId === 'merek');
  assert.equal(reveal.length, 1, `reveal wajib satu adegan panjang, dapat ${reveal.length} slot`);
  assert.equal(reveal[0].adeganId, 'detail-kemasan');
  assert.ok(Math.abs(reveal[0].mulai - 3.5) < 0.01);
  assert.ok(Math.abs(reveal[0].selesai - 8.7) < 0.01);
  assert.ok(Math.abs((reveal[0].jendelaMulai ?? 0) - 0.5) < 0.05);
  assert.ok((reveal[0].jendelaSelesai ?? 0) > 5.5, 'jendela menerus sampai tahapan membuka');
  const durSlot = reveal[0].selesai - reveal[0].mulai;
  const durJendela = (reveal[0].jendelaSelesai ?? 0) - (reveal[0].jendelaMulai ?? 0);
  assert.ok(durJendela * 1.12 >= durSlot - 0.05);
  assert.deepEqual(hasil.pelanggaran, []);
});

test('G19 QC post-render dikalibrasi output: plastik kosong A/B terdeteksi', async () => {
  const { deteksiSegmenKosongTerang } = await import(
    '../server/clipcut/post_render_qc.ts'
  );
  const W = 72;
  const H = 128;
  const fps = 3;
  const buatFrame = (terang: number, gelap: number, tepiTengah: boolean) => {
    const f = new Uint8Array(W * H).fill(180);
    const nTerang = Math.floor(W * H * terang);
    const nGelap = Math.floor(W * H * gelap);
    f.fill(230, 0, nTerang);
    // Gelap produk di tengah frame (bukan pojok).
    let sisa = nGelap;
    for (let y = Math.floor(H * 0.3); y < H * 0.7 && sisa > 0; y++) {
      for (let x = Math.floor(W * 0.3); x < W * 0.7 && sisa > 0; x++, sisa--) {
        f[y * W + x] = tepiTengah && x % 2 === 0 ? 40 : 60;
      }
    }
    return f;
  };
  const gabung = (frames: Uint8Array[]) =>
    Buffer.concat(frames.map((f) => Buffer.from(f)));
  // Audit frame-g19: output A terang 0,596-0,614/gelap 0,021,
  // B terang 0,724-0,742/gelap 0,006, centerEdge ~0.
  for (const [terang, gelap] of [
    [0.6, 0.021],
    [0.73, 0.006],
  ] as const) {
    const buf = gabung(
      Array.from({ length: fps * 3 }, () => buatFrame(terang, gelap, false))
    );
    const seg = deteksiSegmenKosongTerang(buf, fps, W, H);
    assert.equal(seg.length, 1, `terang ${terang}`);
    assert.ok(seg[0].duration >= 2.9);
  }
  // Kemasan berisi (terang 0,48/gelap 0,17) dan terlipat
  // (terang 0,58/gelap 0,20) tidak boleh terflag kosong.
  for (const [terang, gelap] of [
    [0.48, 0.17],
    [0.58, 0.2],
  ] as const) {
    const buf = gabung(
      Array.from({ length: fps * 3 }, () => buatFrame(terang, gelap, true))
    );
    assert.deepEqual(deteksiSegmenKosongTerang(buf, fps, W, H), []);
  }
});

test('G19 penanda piksel lokal: plastik kosong cache lama terlarang', async () => {
  const { penandaTerlarangLokal } = await import(
    '../src/utils/clipcutPerencanaBaruLokal.ts'
  );
  const histKosong = new Array(16).fill(0);
  histKosong[14] = 0.86;
  histKosong[10] = 0.13;
  histKosong[2] = 0.01;
  const evKosong: any = {
    avg_luma: 0.84,
    luma_histogram: histKosong,
    center_sharpness: 0.0,
    edge_density: 0.03,
    event_label: 'RILIZA plastic packaging product on white table',
    has_product_visible: true,
  };
  assert.ok(penandaTerlarangLokal({} as any, evKosong).includes('kosong'));
  const histBerisi = new Array(16).fill(0);
  histBerisi[13] = 0.48;
  histBerisi[2] = 0.17;
  histBerisi[8] = 0.35;
  const evBerisi: any = {
    avg_luma: 0.62,
    luma_histogram: histBerisi,
    center_sharpness: 0.5,
    edge_density: 0.35,
  };
  assert.ok(!penandaTerlarangLokal({} as any, evBerisi).includes('kosong'));
});

test('G19 reservasi bukti keras: kucek tidak dicuri slot tampil lunak', () => {
  const hasil = rencanakanBaru({
    klausa: [
      { id: 'bahan', teks: 'Bahannya tebal dan anti kusut.', mulai: 0, selesai: 4, segmen: 'FEATURE DEMONSTRATION' },
      { id: 'tampil', teks: 'Tampil rapi dan percaya diri.', mulai: 4, selesai: 8, segmen: 'FEATURE DEMONSTRATION' },
    ],
    inventaris: [
      { id: 'kucek', footageId: 'detail', sumber: 'detail', mulai: 28, selesai: 32, puncak: 30, labelBukti: ['uji_kucek', 'detail_bahan', 'anti_kusut'], keadaanProduk: 'detail', skorMenarik: 9, skorKualitas: 9 },
      { id: 'elus-panjang', footageId: 'detail', sumber: 'detail', mulai: 12, selesai: 22, puncak: 17, labelBukti: ['detail_bahan', 'detail_tekstur'], keadaanProduk: 'detail', skorMenarik: 7, skorKualitas: 8 },
      { id: 'bentang', footageId: 'demo', sumber: 'demo', mulai: 18, selesai: 24, puncak: 21, labelBukti: ['berdiri_presentasi'], keadaanProduk: 'dipegang_model', skorMenarik: 8, skorKualitas: 8 },
    ],
    kategori: 'celana',
  });
  assert.equal(hasil.slot.find((s) => s.klausaId === 'bahan')?.adeganId, 'kucek');
  assert.notEqual(hasil.slot.find((s) => s.klausaId === 'tampil')?.adeganId, 'kucek');
});
