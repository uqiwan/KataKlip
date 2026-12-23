/**
 * Gelombang 18A: akar layar kosong uji nyata G17.
 *
 * Bukti nyata (frame-matching 2fps + piksel):
 * - Output 75: kosong 19,0-22,7 dtk = detail sumber 190,9-199,83
 *   (meja putih, hanya plastik RILIZA di pojok).
 * - Output 13: kosong 34,5-40,57 dtk (ekor CTA) = rentang kosong
 *   yang sama di sumber.
 * - Sumber detail juga kosong 156,6-159,7 dan 178,1-182,1 yang
 *   tidak tercatat inventaris lama.
 *
 * Fixture G16 melewatkannya karena unit kosong selalu ada di
 * inventaris dengan teks eksplisit "empty white table, only ...".
 * Nyatanya segmen kosong bisa (a) tidak menjadi unit vision sama
 * sekali, (b) berlabel netral/positif tanpa kata "empty/kosong",
 * (c) menjadi ekor unit induk campuran produk->kosong, dan
 * (d) jendela bersih lebih pendek dari slot lalu render
 * memperpanjang masuk footage berikutnya.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { labelBuktiDariMetadata } from './clipcutKataKunci.ts';
import {
  bangunInventarisBaru,
  bangunKlausaBaru,
  penandaTerlarangDariTeks,
  type UnitMentahInventaris,
} from './clipcutPerencanaBaruAdapter.ts';
import {
  hitungJendelaBersih,
  rencanakanBaru,
  type AdeganInventaris,
} from './clipcutPerencanaBaru.ts';
import {
  deteksiRentangKosongPiksel,
  frameKosongPiksel,
  shapeCandidateWindow,
  type SceneFrameSignal,
} from './clipcutSceneStructure.ts';

function unit(
  id: string,
  mulai: number,
  selesai: number,
  teks: string,
  ekstra: Partial<UnitMentahInventaris> = {}
): UnitMentahInventaris {
  return {
    id,
    footageId: 'v1',
    sumber: 'detail',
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

test('G18 teks netral/positif meja kosong tetap terlarang', () => {
  const kosong = [
    'white table surface with RILIZA packaging in the corner, clean bright product shot',
    'meja putih dengan plastik RILIZA di pojok, tampilan bersih dan terang',
    'plain white background, branded packaging visible in the background',
    'clean bright shot of the table top, packaging in background',
    'latar putih bersih, kemasan bermerek terlihat di latar belakang',
    'bright clean surface, no hands in frame, packaging at the edge',
  ];
  for (const teks of kosong) {
    assert.ok(
      penandaTerlarangDariTeks(teks).includes('kosong'),
      `harus terlarang: ${teks}`
    );
  }
  // Unit campuran produk nyata di meja yang sama tidak dimatikan.
  assert.deepEqual(
    penandaTerlarangDariTeks(
      'tangan memegang celana navy di atas meja putih, plastik RILIZA di pojok'
    ),
    []
  );
  assert.deepEqual(
    penandaTerlarangDariTeks(
      'hand holding navy pants on a white table, RILIZA packaging in the corner'
    ),
    []
  );
});

/** Sinyal frame 6fps meniru metrik nyata detail (meja putih kosong). */
function sinyalKosong(t: number): SceneFrameSignal {
  return {
    t,
    motion: 0.001,
    sharpness: 0.13,
    centerSharpness: 0.045,
    edgeDensity: 0.12,
    luma: 0.84,
    staticFraction: 0.99,
    shake: 0,
    // Metadata vision unit induk: produk terlihat (di bagian lain unit).
    productVisible: true,
    meaningfulActivity: true,
  };
}
function sinyalProduk(t: number): SceneFrameSignal {
  return {
    t,
    motion: 0.08,
    sharpness: 0.24,
    centerSharpness: 0.2,
    edgeDensity: 0.26,
    luma: 0.62,
    staticFraction: 0.7,
    shake: 0,
    productVisible: true,
    meaningfulActivity: true,
  };
}

test('G18 piksel kosong mengalahkan label produk unit induk', () => {
  assert.equal(frameKosongPiksel(sinyalKosong(195)), true);
  assert.equal(frameKosongPiksel(sinyalProduk(188)), false);
  // Celana terlipat statis di meja (169-176 nyata): bukan kosong.
  assert.equal(
    frameKosongPiksel({
      t: 172,
      motion: 0.001,
      sharpness: 0.215,
      centerSharpness: 0.195,
      edgeDensity: 0.236,
      luma: 0.65,
      staticFraction: 0.99,
      productVisible: true,
    }),
    false
  );
  // Ekor demo ruangan gelap kosong (84-87,7 nyata).
  assert.equal(
    frameKosongPiksel({
      t: 86,
      motion: 0.001,
      sharpness: 0.07,
      centerSharpness: 0.05,
      edgeDensity: 0.06,
      luma: 0.19,
      staticFraction: 0.99,
      productVisible: true,
    }),
    true
  );
});

test('G18 rentang kosong piksel terdeteksi dari metrik frame', () => {
  const signals: SceneFrameSignal[] = [];
  for (let t = 186; t < 191; t += 1 / 6) signals.push(sinyalProduk(t));
  for (let t = 191; t < 199.83; t += 1 / 6) signals.push(sinyalKosong(t));
  const rentang = deteksiRentangKosongPiksel(signals);
  assert.equal(rentang.length, 1);
  assert.ok(rentang[0].mulai <= 191.1, `mulai ${rentang[0].mulai}`);
  assert.ok(rentang[0].selesai >= 199.5, `selesai ${rentang[0].selesai}`);
});

test('G18 jendela unit campuran dipotong sebelum ekor kosong piksel', () => {
  const signals: SceneFrameSignal[] = [];
  for (let t = 182; t < 191; t += 1 / 6) signals.push(sinyalProduk(t));
  for (let t = 191; t < 199.83; t += 1 / 6) signals.push(sinyalKosong(t));
  const shaped = shapeCandidateWindow(182, 199.83, signals, {
    allowStaticProduct: true,
  });
  assert.equal(shaped.hardReject, false);
  assert.ok(
    shaped.endSec <= 191.2,
    `jendela harus berhenti sebelum kosong, dapat ${shaped.endSec}`
  );
  // Unit yang seluruhnya kosong piksel ditolak keras walau labelnya
  // produk terlihat + aktivitas bermakna dari unit induk.
  const kosongSaja = shapeCandidateWindow(
    191,
    199.83,
    signals.filter((s) => s.t >= 191),
    { allowStaticProduct: true }
  );
  assert.equal(kosongSaja.hardReject, true);
});

test('G18 induk campuran + penanda kosong piksel: jendela tidak masuk kosong', () => {
  const induk: AdeganInventaris = {
    id: 'warna-induk',
    footageId: 'v1',
    sumber: 'detail',
    mulai: 182,
    selesai: 199.83,
    puncak: 189,
    labelBukti: ['pilihan_warna'],
    skorKualitas: 8,
    skorMenarik: 6,
  };
  const penanda: AdeganInventaris = {
    id: 'kosong-piksel-190.9',
    footageId: 'v1',
    sumber: 'detail',
    mulai: 190.9,
    selesai: 199.83,
    puncak: 195,
    labelBukti: [],
    terlarang: ['kosong'],
  };
  // Slot CTA panjang 6 dtk: rentang bersih induk hanya 182-190,9.
  const jendela = hitungJendelaBersih({
    adegan: induk,
    inventaris: [induk, penanda],
    panjang: 6,
    mulaiDiinginkan: 188,
  });
  assert.ok(jendela.selesai <= 190.9 + 0.001, `selesai ${jendela.selesai}`);
  assert.ok(jendela.mulai >= 182);
});

test('G18 perencana memilih adegan bersih cukup panjang, bukan induk berekor kosong', () => {
  const units = [
    unit('kemasan', 0, 3, 'hand places sealed plastic packaging with RILIZA text on table', {
      unboxingStage: 'sealed_package',
      merekTerbaca: 'RILIZA',
      isPackagingHero: true,
    }),
    // Induk pilihan warna campuran: bersih 182-190,9 lalu kosong.
    // Skor kualitas lebih tinggi dari alternatif bersih.
    unit(
      'warna-induk',
      182,
      199.83,
      'black, grey and navy pants shown one after another on the table',
      { skorKualitas: 9, puncak: 189 }
    ),
    unit(
      'kosong-piksel',
      190.9,
      199.83,
      'white table surface with RILIZA packaging in the corner, clean bright shot',
      { skorKualitas: 9.5 }
    ),
    // Alternatif pilihan warna bersih utuh yang cukup panjang.
    unit(
      'warna-bersih',
      40,
      48,
      'black, grey and navy pants shown one after another, hand presenting each color',
      { skorKualitas: 6 }
    ),
  ];
  const inventaris = bangunInventarisBaru(units);
  assert.ok(
    inventaris.find((a) => a.id === 'kosong-piksel')?.terlarang?.includes('kosong'),
    'penanda kosong netral harus terlarang'
  );
  const klausa = bangunKlausaBaru(
    [
      {
        teks: 'Buat yang mau tampil rapi, langsung cek variasi warna di keranjang kiri bawah sekarang juga ya.',
        mulai: 34,
        akhir: 40.57,
        segmen: 'CTA',
        peran: 'CTA',
      },
    ],
    40.57
  ).map((k) => k.klausa);
  const hasil = rencanakanBaru({
    klausa,
    inventaris,
    kategori: 'celana',
    merek: 'Riliza',
  });
  for (const s of hasil.slot) {
    assert.notEqual(s.adeganId, 'kosong-piksel');
    if (s.jendelaMulai != null && s.jendelaSelesai != null) {
      const masukKosong =
        s.footageId === 'v1' &&
        Math.min(s.jendelaSelesai, 199.83) - Math.max(s.jendelaMulai, 190.9) > 0.12;
      assert.equal(masukKosong, false, `jendela ${s.jendelaMulai}-${s.jendelaSelesai} masuk kosong`);
    }
  }
  assert.deepEqual(hasil.pelanggaran, []);
});
