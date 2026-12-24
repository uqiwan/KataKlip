/**
 * Regression tests for Product Reveal + Curiosity continuous unboxing locking
 * and fuzzy brand matching (e.g. "Relliza" in VO vs "RILIZA" on packaging OCR).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  apakahMerekCocokFuzzy,
  deteksiMerekTerpusat,
} from './clipcutKataKunci.ts';
import { cocokkanMerekTerbaca } from './clipcutProductIntro.ts';
import {
  adalahPlastikKosong,
  bangunInventarisBaru,
} from './clipcutPerencanaBaruAdapter.ts';
import {
  rencanakanBaru,
  type AdeganInventaris,
  type KlausaBaru,
} from './clipcutPerencanaBaru.ts';

function adegan(
  p: Partial<AdeganInventaris> &
    Pick<AdeganInventaris, 'id' | 'footageId' | 'sumber' | 'mulai' | 'selesai'>
): AdeganInventaris {
  return {
    puncak: (p.mulai + p.selesai) / 2,
    labelBukti: [],
    skorMenarik: 5,
    skorKualitas: 7,
    ...p,
  };
}

test('fuzzy brand matching matches Relliza/Rilisa to RILIZA without matching Rilana/BRANDLAIN', () => {
  assert.equal(apakahMerekCocokFuzzy('Relliza', 'RILIZA'), true);
  assert.equal(apakahMerekCocokFuzzy('Rilisa', 'RILIZA'), true);
  assert.equal(apakahMerekCocokFuzzy('RILIZA OFFICIAL', 'Relliza'), true);
  assert.equal(apakahMerekCocokFuzzy('Rilana', 'RILIZA'), false);
  assert.equal(apakahMerekCocokFuzzy('BRANDLAIN', 'RILIZA'), false);

  assert.equal(cocokkanMerekTerbaca(['RILIZA'], 'Relliza').status, 'cocok');
  assert.equal(
    cocokkanMerekTerbaca(['Rilana'], 'Riliza', { brandVisibilityScore: 0.9 }).status,
    'beda'
  );

  // deteksiMerekTerpusat preserves spoken VO token when matching OCR variant
  assert.equal(
    deteksiMerekTerpusat({
      teksList: ['Akhirnya nemu solusi dari Relliza.'],
      merekTerbacaList: ['RILIZA'],
    }),
    'Relliza'
  );
});

test('PRODUCT REVEAL + CURIOSITY locks Relliza VO to RILIZA sealed-to-unboxed sequence with zero violations', () => {
  const klausa: KlausaBaru[] = [
    {
      id: 'hook',
      segmen: 'HOOK',
      teks: 'Susah cari celana formal yang nyaman dan nggak sesak pas duduk?',
      mulai: 0,
      selesai: 3.5,
    },
    {
      id: 'reveal-1',
      segmen: 'PRODUCT REVEAL + CURIOSITY',
      teks: 'Akhirnya nemu solusi dari Relliza.',
      mulai: 3.5,
      selesai: 6.2,
    },
    {
      id: 'reveal-2',
      segmen: null,
      teks: 'Pas dibuka kemasannya, produknya kelihatan utuh dan rapi banget.',
      mulai: 6.2,
      selesai: 10.5,
    },
    {
      id: 'cta',
      segmen: 'CTA',
      teks: 'Langsung cek keranjang kuning sekarang.',
      mulai: 10.5,
      selesai: 13.0,
    },
  ];
  const inventaris: AdeganInventaris[] = [
    adegan({
      id: 'demo-hook',
      footageId: 'demo',
      sumber: 'demo',
      mulai: 0,
      selesai: 4.5,
      puncak: 1.8,
      keadaanProduk: 'dipegang_model',
      skorMenarik: 9,
      skorKualitas: 8,
      labelBukti: ['model_memakai_celana'],
    }),
    adegan({
      id: 'static-pack',
      footageId: 'detail-static',
      sumber: 'detail',
      mulai: 0,
      selesai: 2.0,
      puncak: 1.0,
      keadaanProduk: 'terbungkus',
      merekTerbaca: 'RILIZA',
      skorKualitas: 10,
      labelBukti: ['kemasan_utuh_bermerek', 'merek_terbaca'],
    }),
    adegan({
      id: 'static-kosong',
      footageId: 'detail-static',
      sumber: 'detail',
      mulai: 2.0,
      selesai: 5.0,
      terlarang: ['kosong'],
    }),
    adegan({
      id: 'unbox-sealed',
      footageId: 'detail-unbox',
      sumber: 'detail',
      mulai: 0.3,
      selesai: 2.6,
      puncak: 1.4,
      keadaanProduk: 'terbungkus',
      merekTerbaca: 'RILIZA',
      skorKualitas: 8,
      labelBukti: ['kemasan_utuh_bermerek', 'merek_terbaca'],
    }),
    adegan({
      id: 'unbox-open',
      footageId: 'detail-unbox',
      sumber: 'detail',
      mulai: 2.6,
      selesai: 6.2,
      puncak: 4.5,
      keadaanProduk: 'sedang_dibuka',
      skorKualitas: 8,
      labelBukti: ['unboxing_dibuka'],
    }),
    adegan({
      id: 'unbox-shown',
      footageId: 'detail-unbox',
      sumber: 'detail',
      mulai: 6.2,
      selesai: 9.8,
      puncak: 7.8,
      keadaanProduk: 'dikeluarkan',
      skorKualitas: 8,
      labelBukti: ['kemasan_ditunjukkan', 'produk_terlihat'],
    }),
    adegan({
      id: 'demo-cta',
      footageId: 'demo',
      sumber: 'demo',
      mulai: 6.0,
      selesai: 10.0,
      puncak: 8.0,
      keadaanProduk: 'dipakai_model',
      labelBukti: ['model_memakai_celana'],
    }),
  ];

  const hasil = rencanakanBaru({
    klausa,
    inventaris,
    kategori: 'celana',
    modePasangan: true,
  });

  const reveal = hasil.slot.filter((s) => s.peran.startsWith('reveal'));
  assert.equal(reveal.length, 1, JSON.stringify(reveal, null, 2));
  assert.equal(reveal[0].adeganId, 'unbox-sealed');
  assert.ok(Math.abs(reveal[0].mulai - 3.5) < 0.01);
  assert.ok(Math.abs(reveal[0].selesai - 10.5) < 0.01);
  assert.ok(Math.abs((reveal[0].jendelaMulai ?? 99) - 0.3) < 0.05);
  assert.ok((reveal[0].jendelaSelesai ?? 0) >= 6.5, `jendelaSelesai=${reveal[0].jendelaSelesai}`);
  assert.equal(
    reveal[0].flag.some((f) => /tidak cocok/i.test(f)),
    false,
    `Unexpected brand mismatch flag: ${reveal[0].flag.join('; ')}`
  );
  assert.deepEqual(hasil.pelanggaran, []);
});

test('full_unboxing_sequence keeps sealed opening frame and exposes reveal+unboxing labels', () => {
  const inventaris = bangunInventarisBaru([
    {
      id: 'u-full-unbox',
      footageId: 'detail',
      sumber: 'detail',
      mulai: 0.2,
      selesai: 9.2,
      unboxingStage: 'full_unboxing_sequence',
      merekTerbaca: 'RILIZA',
      hasProductVisible: true,
      labelBukti: [],
      teksBukti: 'hands opening sealed RILIZA plastic packaging and showing folded pants clearly',
    },
  ]);

  assert.equal(inventaris.length, 1);
  assert.ok(inventaris[0].labelBukti.includes('kemasan_utuh_bermerek'));
  assert.ok(inventaris[0].labelBukti.includes('unboxing_dibuka'));
  assert.ok(inventaris[0].labelBukti.includes('kemasan_ditunjukkan'));
  assert.ok(inventaris[0].puncak <= 2.0, `Expected early peak for full_unboxing_sequence, got ${inventaris[0].puncak}`);

  const hasil = rencanakanBaru({
    klausa: [
      { id: 'h', segmen: 'HOOK', teks: 'Cari celana rapi?', mulai: 0, selesai: 2.0 },
      {
        id: 'r',
        segmen: 'PRODUCT REVEAL + CURIOSITY',
        teks: 'Akhirnya nemu solusi dari Relliza yang beneran rapi.',
        mulai: 2.0,
        selesai: 9.0,
      },
    ],
    inventaris: [
      adegan({
        id: 'demo-hook',
        footageId: 'demo',
        sumber: 'demo',
        mulai: 0,
        selesai: 3.5,
        puncak: 1.5,
        keadaanProduk: 'dipegang_model',
        skorMenarik: 9,
        labelBukti: ['model_memakai_celana'],
      }),
      ...inventaris,
    ],
    kategori: 'celana',
    modePasangan: true,
  });

  const reveal = hasil.slot.find((s) => s.peran === 'reveal_merek');
  assert.ok(reveal);
  assert.equal(reveal.adeganId, 'u-full-unbox');
  assert.ok(Math.abs((reveal.jendelaMulai ?? 99) - 0.2) < 0.05);
  assert.ok((reveal.jendelaSelesai ?? 0) >= 6.5);
});

test('adalahPlastikKosong keeps active unboxing reveals while rejecting truly empty plastic', () => {
  assert.equal(
    adalahPlastikKosong('empty plastic wrapper removed, revealing folded pants clearly shown'),
    false
  );
  assert.equal(
    adalahPlastikKosong('opening plastic bag and pulling out pants, empty wrapper aside'),
    false
  );
  assert.equal(
    adalahPlastikKosong('plastik kosong di meja, produk sudah dikeluarkan'),
    true
  );
  assert.equal(
    adalahPlastikKosong('unboxing sequence ... only empty plastic packaging left'),
    true
  );
});

test('slotRevealPertama without detected brand still picks continuous branded unboxing over earlier static clip', () => {
  const hasil = rencanakanBaru({
    klausa: [
      { id: 'h', segmen: 'HOOK', teks: 'Sering kesulitan cari celana rapi?', mulai: 0, selesai: 3.0 },
      {
        id: 'r',
        segmen: 'PRODUCT REVEAL + CURIOSITY',
        teks: 'Nah ini dia yang bikin penasaran pas pertama dibuka.',
        mulai: 3.0,
        selesai: 8.5,
      },
      { id: 'c', segmen: 'CTA', teks: 'Cek keranjang sekarang.', mulai: 8.5, selesai: 11.0 },
    ],
    inventaris: [
      adegan({
        id: 'demo-hook',
        footageId: 'demo',
        sumber: 'demo',
        mulai: 0,
        selesai: 4.0,
        puncak: 1.5,
        keadaanProduk: 'dipegang_model',
        skorMenarik: 9,
        labelBukti: ['model_memakai_celana'],
      }),
      adegan({
        id: 'early-static',
        footageId: 'detail-a',
        sumber: 'detail',
        mulai: 0.1,
        selesai: 2.0,
        puncak: 1.0,
        keadaanProduk: 'terbungkus',
        merekTerbaca: 'RILIZA',
        skorKualitas: 8,
        labelBukti: ['kemasan_utuh_bermerek'],
      }),
      adegan({
        id: 'early-kosong',
        footageId: 'detail-a',
        sumber: 'detail',
        mulai: 2.0,
        selesai: 5.0,
        terlarang: ['kosong'],
      }),
      adegan({
        id: 'full-start',
        footageId: 'detail-b',
        sumber: 'detail',
        mulai: 0.6,
        selesai: 2.8,
        puncak: 1.6,
        keadaanProduk: 'terbungkus',
        merekTerbaca: 'RILIZA',
        skorKualitas: 8,
        labelBukti: ['kemasan_utuh_bermerek'],
      }),
      adegan({
        id: 'full-open',
        footageId: 'detail-b',
        sumber: 'detail',
        mulai: 2.8,
        selesai: 6.2,
        puncak: 4.5,
        keadaanProduk: 'sedang_dibuka',
        skorKualitas: 8,
        labelBukti: ['unboxing_dibuka'],
      }),
      adegan({
        id: 'full-shown',
        footageId: 'detail-b',
        sumber: 'detail',
        mulai: 6.2,
        selesai: 9.0,
        puncak: 7.5,
        keadaanProduk: 'dikeluarkan',
        skorKualitas: 8,
        labelBukti: ['kemasan_ditunjukkan', 'produk_terlihat'],
      }),
      adegan({
        id: 'demo-cta',
        footageId: 'demo',
        sumber: 'demo',
        mulai: 5.0,
        selesai: 9.0,
        puncak: 7.0,
        keadaanProduk: 'dipakai_model',
        labelBukti: ['model_memakai_celana'],
      }),
    ],
    kategori: 'celana',
    modePasangan: true,
  });

  const reveal = hasil.slot.find((s) => s.peran.startsWith('reveal'));
  assert.ok(reveal);
  assert.equal(reveal.adeganId, 'full-start');
  assert.ok(Math.abs((reveal.jendelaMulai ?? 99) - 0.6) < 0.05);
  assert.ok((reveal.jendelaSelesai ?? 0) >= 6.0);
});
