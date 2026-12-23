/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adaJedaNapasDiBatas,
  pecahSlotPerJedaDanInformasi,
} from './clipcutBreathSlots.ts';

function assertMonotonicTanpaCelah(
  hasil: Array<{ mulai: number; akhir: number }>,
  mulai: number,
  akhir: number
) {
  assert.equal(hasil[0].mulai, mulai);
  assert.equal(hasil[hasil.length - 1].akhir, akhir);
  for (let i = 1; i < hasil.length; i++) {
    assert.equal(hasil[i].mulai, hasil[i - 1].akhir, 'batas dipakai bersama, tanpa celah/overlap');
    assert.ok(hasil[i].akhir > hasil[i].mulai);
  }
}

test('dua kalimat dengan jeda jelas menjadi dua slot, batas di dalam jeda', () => {
  const hasil = pecahSlotPerJedaDanInformasi(
    [
      {
        mulai: 0,
        akhir: 4.2,
        teks: 'Celana ini bikin sesak banget. Solusinya pakai yang karetnya melar.',
        segmen_indeks: 1,
        affiliate_pillar: 'solusi_produk',
        arahan_visual: 'tunjukkan pinggang celana',
      },
    ],
    [{ start: 1.95, end: 2.25 }]
  );
  assert.equal(hasil.length, 2);
  assertMonotonicTanpaCelah(hasil, 0, 4.2);
  assert.ok(hasil[0].akhir >= 1.97 && hasil[0].akhir <= 2.22, 'cut di titik aman dalam jeda');
  assert.equal(hasil[0].teks, 'Celana ini bikin sesak banget.');
  assert.equal(hasil[1].teks, 'Solusinya pakai yang karetnya melar.');
  assert.equal(hasil[0].alasan_potong, 'awal');
  assert.equal(hasil[1].alasan_potong, 'jeda_napas');
  assert.equal(hasil[1].breath_before_sec, 0.3);
  assert.equal(hasil[0].breath_crossed, false);
  assert.equal(hasil[1].breath_crossed, false);
  // Metadata induk diteruskan ke tiap pecahan.
  assert.equal(hasil[1].segmen_indeks, 1);
  assert.equal(hasil[1].affiliate_pillar, 'solusi_produk');
  assert.equal(hasil[1].arahan_visual, 'tunjukkan pinggang celana');
  assert.equal(hasil[0].parent_indeks, 0);
  assert.equal(hasil[1].sub_indeks, 1);
});

test('satu kalimat dua informasi menjadi dua sub-slot informasi_baru', () => {
  const hasil = pecahSlotPerJedaDanInformasi(
    [
      {
        mulai: 0,
        akhir: 3.6,
        teks: 'Bahannya katun adem dipakai seharian, dan jahitannya rapat nggak gampang lepas.',
      },
    ],
    []
  );
  assert.equal(hasil.length, 2);
  assertMonotonicTanpaCelah(hasil, 0, 3.6);
  assert.equal(hasil[0].teks, 'Bahannya katun adem dipakai seharian,');
  assert.match(hasil[1].teks, /jahitannya rapat/);
  assert.equal(hasil[1].alasan_potong, 'informasi_baru');
  assert.ok(hasil[0].akhir >= 0.9 && hasil[1].akhir - hasil[1].mulai >= 0.9);
});

test('jeda mikro 0.08 dtk tidak memecah slot', () => {
  const hasil = pecahSlotPerJedaDanInformasi(
    [{ mulai: 0, akhir: 2.4, teks: 'Bahannya adem dan nyaman dipakai.' }],
    [{ start: 1.1, end: 1.18 }]
  );
  assert.equal(hasil.length, 1);
  assert.equal(hasil[0].alasan_potong, 'awal');
  assert.equal(hasil[0].breath_crossed, false);
});

test('teks menggantung sebelum jeda tidak dipotong, ditandai breath_crossed', () => {
  const hasil = pecahSlotPerJedaDanInformasi(
    [
      {
        mulai: 0,
        akhir: 3.4,
        teks: 'Celana yang',
        kata: [
          { kata: 'Celana', mulai: 0, akhir: 0.7 },
          { kata: 'yang', mulai: 0.75, akhir: 1.1 },
        ],
      },
    ],
    [{ start: 1.2, end: 1.55 }]
  );
  // Unit pendek tanpa kata sesudah jeda: tidak ada pecahan aman.
  assert.equal(hasil.length, 1);
  assert.equal(hasil[0].breath_crossed, true);
});

test('dangling di tengah kalimat panjang: jeda dilewati, bukan dipotong di kata hubung', () => {
  const teks = 'Aku pakai celana yang karet pinggangnya melar banget dipakai seharian penuh.';
  const kata = teks.split(/\s+/).map((w, i) => ({
    kata: w,
    mulai: Number((i * 0.32).toFixed(2)),
    akhir: Number(((i + 1) * 0.32 - 0.04).toFixed(2)),
  }));
  // Jeda tepat sesudah "yang" (kata ke-4, berakhir ~1.24).
  const hasil = pecahSlotPerJedaDanInformasi(
    [{ mulai: 0, akhir: 3.52, teks, kata }],
    [{ start: 1.26, end: 1.58 }]
  );
  for (const h of hasil) {
    assert.ok(!/\byang$/.test(h.teks.trim()), `pecahan tidak berakhir dangling: ${h.teks}`);
  }
  assert.ok(hasil.some((h) => h.breath_crossed), 'jeda yang diseberangi ditandai untuk QC');
});

test('klausa panjang > maxHold tanpa jeda/informasi baru menjadi cutaway', () => {
  const hasil = pecahSlotPerJedaDanInformasi(
    [
      {
        mulai: 0,
        akhir: 6.4,
        teks: 'Pemandangan pagi itu terasa begitu tenang sekali menemani langkah pelan kami menyusuri jalan kecil desa.',
      },
    ],
    [{ start: 3.05, end: 3.17 }] // jeda mikro di dekat tengah
  );
  assert.ok(hasil.length >= 2);
  assertMonotonicTanpaCelah(hasil, 0, 6.4);
  assert.ok(hasil.every((h) => h.akhir - h.mulai <= 4.0 + 1e-9), 'tidak ada shot monoton > maxHold');
  assert.ok(hasil.some((h) => h.alasan_potong === 'cutaway_panjang'));
});

test('hold eksplisit tidak dipecah cutaway', () => {
  const hasil = pecahSlotPerJedaDanInformasi(
    [
      {
        mulai: 0,
        akhir: 6.4,
        teks: 'Pemandangan pagi itu terasa begitu tenang sekali menemani langkah pelan kami menyusuri jalan kecil desa.',
        hold_eksplisit: true,
      },
    ],
    []
  );
  assert.equal(hasil.length, 1);
});

test('tanpa silences: fallback klausa teks memecah dua kalimat', () => {
  const hasil = pecahSlotPerJedaDanInformasi(
    [
      {
        mulai: 0,
        akhir: 5.0,
        teks: 'Kulitku dulu kusam dan kering banget. Sekarang pakai serum ini wajah terasa lebih cerah.',
      },
    ],
    []
  );
  assert.equal(hasil.length, 2);
  assertMonotonicTanpaCelah(hasil, 0, 5.0);
  assert.equal(hasil[0].teks, 'Kulitku dulu kusam dan kering banget.');
  assert.match(hasil[1].teks, /serum/);
  assert.equal(hasil[1].alasan_potong, 'informasi_baru');
  assert.equal(hasil[1].breath_before_sec, 0);
});

test('pecahan di bawah minChild tidak dipotong walau ada jeda napas', () => {
  const hasil = pecahSlotPerJedaDanInformasi(
    [{ mulai: 0, akhir: 2.6, teks: 'Nah ini dia produknya yang kemarin aku pakai.' }],
    [{ start: 0.45, end: 0.8 }]
  );
  assert.equal(hasil.length, 1);
  assert.equal(hasil[0].breath_crossed, true);
});

test('metadata parent/sub indeks benar untuk banyak unit dan kata teriris selaras', () => {
  const kataA = 'Satu kalimat pertama selesai.'.split(/\s+/).map((w, i) => ({
    kata: w,
    mulai: i * 0.4,
    akhir: (i + 1) * 0.4,
  }));
  const hasil = pecahSlotPerJedaDanInformasi(
    [
      { mulai: 0, akhir: 1.6, teks: 'Satu kalimat pertama selesai.', kata: kataA, teks_asli: 'Satu kalimat pertama selesai.' },
      {
        mulai: 1.6,
        akhir: 5.8,
        teks: 'Bahannya katun adem dipakai seharian, dan jahitannya rapat nggak gampang lepas.',
        teks_asli: 'Bahannya katun adem dipakai seharian, dan jahitannya rapat nggak gampang lepas.',
      },
    ],
    []
  );
  assert.equal(hasil.length, 3);
  assert.deepEqual(
    hasil.map((h) => [h.parent_indeks, h.sub_indeks]),
    [
      [0, 0],
      [1, 0],
      [1, 1],
    ]
  );
  assert.equal(hasil[2].teks_asli, hasil[2].teks);
  assertMonotonicTanpaCelah(hasil, 0, 5.8);
});

test('enabled=false mengembalikan unit apa adanya (kill-switch lokal)', () => {
  const units = [
    { mulai: 0, akhir: 5.0, teks: 'Kalimat pertama selesai. Kalimat kedua dimulai sekarang juga.' },
  ];
  const hasil = pecahSlotPerJedaDanInformasi(units, [{ start: 2.3, end: 2.7 }], {
    enabled: false,
  });
  assert.equal(hasil.length, 1);
  assert.equal(hasil[0].teks, units[0].teks);
  assert.equal((hasil[0] as any).alasan_potong, undefined);
});

test('adaJedaNapasDiBatas menghormati ambang dan jendela batas', () => {
  const silences = [
    { start: 1.95, end: 2.25 },
    { start: 4.0, end: 4.08 },
  ];
  assert.equal(adaJedaNapasDiBatas(silences, 2.1), true);
  assert.equal(adaJedaNapasDiBatas(silences, 1.9), true);
  assert.equal(adaJedaNapasDiBatas(silences, 3.0), false);
  assert.equal(adaJedaNapasDiBatas(silences, 4.04), false, 'jeda mikro bukan jeda napas');
  assert.equal(adaJedaNapasDiBatas(silences, 2.1, 0.4), false, 'ambang lebih besar');
  assert.equal(adaJedaNapasDiBatas([], 2.1), false);
  assert.equal(adaJedaNapasDiBatas(null, 2.1), false);
});
